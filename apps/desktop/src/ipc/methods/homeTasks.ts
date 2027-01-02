import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { HomeTaskSchema, type HomeTask } from "@t3tools/contracts/ipc";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { HOME_TASKS_CHANNEL } from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";

const tasksFromJson = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({
        id: Schema.String,
        title: Schema.String,
        created_at: Schema.Number,
        project_id: Schema.optional(Schema.NullOr(Schema.String)),
        due: Schema.optional(Schema.NullOr(Schema.Struct({ date: Schema.String }))),
        description: Schema.optional(Schema.NullOr(Schema.String)),
        labels: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
      }),
    ),
  ),
);
const namesFromJson = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        parent_id: Schema.optional(Schema.NullOr(Schema.String)),
        id: Schema.String,
      }),
    ),
  ),
);

const contextKinds = {
  finding: "finding",
  why: "why",
  "next step": "next-step",
  "last result": "last-result",
} as const;

// Send only explicitly labeled context. Keep the original notes and unrelated links local.
function taskContext(note: string): NonNullable<HomeTask["context"]> {
  const context = new Map<NonNullable<HomeTask["context"]>[number]["kind"], string>();
  for (const match of note.matchAll(
    /^\s*(Finding|Why|Next step|Last result):[ \t]+([^\r\n]+)$/gim,
  )) {
    const label = match[1]?.toLowerCase() as keyof typeof contextKinds;
    const value = match[2]?.trim();
    if (value && !context.has(contextKinds[label]))
      context.set(contextKinds[label], value.slice(0, 240));
  }
  return Array.from(context, ([kind, text]) => ({ kind, text }));
}

function homeTasks(tasksJson: string, labelsJson: string, projectsJson: string): HomeTask[] {
  const labels = new Map(namesFromJson(labelsJson).map(({ id, name }) => [id, name]));
  const projects = new Map(namesFromJson(projectsJson).map((p) => [p.id, p]));
  return tasksFromJson(tasksJson).map((task): HomeTask => {
    const tags = new Set(task.labels?.map((id) => labels.get(id)));
    const note = task.description ?? "";
    const match =
      tags.has("github-review") &&
      /^(https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+) @ ([a-f0-9]{40})(?:\s|$)/i.exec(note);
    const snapshot = match
      ? [
          ...note.matchAll(/^Review snapshot ([a-f0-9]{40}): (\d+) pending, (\d+) private$/gim),
        ].findLast((m) => m[1] === match[2])
      : undefined;
    const path: string[] = [];
    const seen = new Set<string>();
    let id = task.project_id;
    while (id && !seen.has(id)) {
      seen.add(id);
      const project = projects.get(id);
      if (!project) break;
      path.unshift(project.name);
      id = project.parent_id;
    }
    const thread = note.match(/https:\/\/app\.t3\.codes\/threads\/[\w-]+\/[\w%.-]+/g)?.at(-1);
    const context = match ? [] : taskContext(note);
    return {
      projects: path,
      ...(thread ? { thread } : {}),
      ...(context.length ? { context } : {}),
      activity: tags.has("failed")
        ? "failed"
        : tags.has("needs-input")
          ? "needs-input"
          : tags.has("running")
            ? "running"
            : tags.has("shopping-manual")
              ? "manual"
              : thread
                ? "linked"
                : tags.has("ready")
                  ? "ready"
                  : undefined,
      id: task.id,
      title: task.title,
      created: task.created_at,
      due: task.due?.date ?? null,
      review: match
        ? {
            url: match[1]!,
            revision: match[2]!,
            ...(snapshot
              ? { snapshot: { pending: Number(snapshot[2]), private: Number(snapshot[3]) } }
              : {}),
            thread: thread ?? null,
            state: tags.has("failed")
              ? "failed"
              : tags.has("needs-input")
                ? "needs-input"
                : tags.has("running")
                  ? "running"
                  : thread
                    ? "linked"
                    : "queued",
          }
        : null,
    };
  });
}

const readHomeTasks = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const path = yield* Path.Path;
  const bin = path.join(yield* HostProcess.HomeDirectory, ".local/bin/ot");
  const list = (args: string[]) =>
    spawner.string(
      ChildProcess.make(bin, ["--json", ...args], {
        stdin: "ignore",
        stderr: "ignore",
        forceKillAfter: "1 second",
      }),
    );
  const [tasks, labels, projects] = yield* Effect.all(
    [list(["list", "--sort", "urgency"]), list(["label", "list"]), list(["project", "list"])],
    { concurrency: 3 },
  );
  return yield* Effect.try({
    try: () => homeTasks(tasks, labels, projects),
    catch: () => "invalid-opentodo-response" as const,
  });
}).pipe(
  Effect.timeout("8 seconds"),
  Effect.orElseSucceed(() => null),
);

export const getHomeTasks = DesktopIpc.makeIpcMethod({
  channel: HOME_TASKS_CHANNEL,
  payload: Schema.Void,
  result: Schema.NullOr(Schema.Array(HomeTaskSchema)),
  handler: () => readHomeTasks,
});
