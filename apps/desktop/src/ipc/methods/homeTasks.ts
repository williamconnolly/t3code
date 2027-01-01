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
        due: Schema.optional(Schema.NullOr(Schema.Struct({ date: Schema.String }))),
        description: Schema.optional(Schema.String),
        labels: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
      }),
    ),
  ),
);
const labelsFromJson = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        id: Schema.String,
      }),
    ),
  ),
);

// Keep credentials, notes and unrelated links on the desktop side of the bridge.
function homeTasks(tasksJson: string, labelsJson: string): HomeTask[] {
  const labels = new Map(labelsFromJson(labelsJson).map(({ id, name }) => [id, name]));
  return tasksFromJson(tasksJson).map((task): HomeTask => {
    const tags = new Set(task.labels?.map((id) => labels.get(id)));
    const note = task.description ?? "";
    const match =
      tags.has("github-review") &&
      /^(https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+) @ ([a-f0-9]{40})(?:\s|$)/i.exec(note);
    const thread = match
      ? note.match(/https:\/\/app\.t3\.codes\/threads\/[\w-]+\/[\w%.-]+/g)?.at(-1)
      : null;
    return {
      id: task.id,
      title: task.title,
      created: task.created_at,
      due: task.due?.date ?? null,
      review: match
        ? {
            url: match[1]!,
            revision: match[2]!,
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
  const [tasks, labels] = yield* Effect.all(
    [list(["list", "--sort", "urgency"]), list(["label", "list"])],
    { concurrency: 2 },
  );
  return yield* Effect.try({
    try: () => homeTasks(tasks, labels),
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
