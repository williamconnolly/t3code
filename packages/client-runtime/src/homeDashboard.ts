import type { HomeTask } from "@t3tools/contracts/ipc";
import type { PullRequestListEntry } from "@t3tools/contracts/pullRequest";

export function orderHomeTasks(tasks: readonly HomeTask[]) {
  const reviews = new Map<string, HomeTask>();
  const todos: HomeTask[] = [];
  for (const task of tasks) {
    if (!task.review) {
      todos.push(task);
      continue;
    }
    const key = task.review.url.toLowerCase();
    const prior = reviews.get(key);
    if (!prior || prior.created < task.created) reviews.set(key, task);
  }
  // OpenTodo supplies urgency order. A new head supersedes work on the old revision.
  const rank = (task: HomeTask) => {
    switch (task.review?.state) {
      case "needs-input":
      case "failed":
        return 0;
      case "linked":
        return 1;
      default:
        return 2;
    }
  };
  return {
    todos,
    reviews: [...reviews.values()].sort((a, b) => rank(a) - rank(b) || b.created - a.created),
  };
}

export function pullRequestPriority(
  pr: Pick<PullRequestListEntry, "checksState" | "mergeability" | "reviewDecision" | "isDraft">,
) {
  if (pr.isDraft) return 3;
  if (
    pr.mergeability === "conflicting" ||
    pr.reviewDecision === "changes-requested" ||
    pr.checksState === "failing"
  )
    return 0;
  if (pr.reviewDecision === "approved" && pr.checksState === "passing") return 1;
  return 2;
}

// The worker reuses one thread across pushes. Never show findings for a different head.
export function reviewReport(
  items: ReadonlyArray<{
    item: { type: string; streaming?: boolean | undefined; text?: string | undefined };
  }>,
  revision: string,
) {
  const marker = "REVIEW_COMPLETE " + revision;
  for (let i = items.length - 1; i >= 0; i--) {
    const { item } = items[i]!;
    if (item.type !== "assistant_message" || item.streaming || !item.text) continue;
    const text = item.text.trimEnd();
    if (text.endsWith("\n" + marker)) return text.slice(0, -marker.length).trim();
  }
  return null;
}

export function workProject(repository: string | null | undefined, name: string) {
  return repository
    ? /^sema4ai\//i.test(repository)
    : /^(blockparty|sema4ai-backend|sema4ai-gateway|moonraker|s4apex)$/i.test(name);
}

export function homeQueue(tasks: readonly HomeTask[], work: boolean, name: string) {
  const { reviews, todos } = orderHomeTasks(tasks);
  const recent = todos
    .filter((t) => (t.projects?.[0] === "Work") === work)
    .sort((a, b) => b.created - a.created);
  const project = recent.filter((t) =>
    t.projects?.slice(1).some((p) => p.toLowerCase() === name.toLowerCase()),
  );
  const section = (title: string) => recent.filter((t) => t.projects?.[0] === title);
  const forgotten = project.filter((t) => !t.due && !t.thread && !t.activity).reverse();
  return {
    reviews: reviews.filter((t) => /^https:\/\/github\.com\/sema4ai\//i.test(t.review!.url)),
    recent,
    project,
    forgotten,
    section,
  };
}

export function homeStacks<T extends PullRequestListEntry>(entries: readonly T[]) {
  const groups = new Map<string, T[]>();
  for (const pr of entries) {
    if (pr.host.toLowerCase() !== "github.com" || !/^sema4ai\//i.test(pr.repository)) continue;
    const key = pr.stack
      ? pr.repository.toLowerCase() + "#stack-" + pr.stack.number
      : pr.url.toLowerCase();
    const group = groups.get(key) ?? [];
    if (!group.some((p) => p.number === pr.number)) group.push(pr);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => group.sort((a, b) => (a.stack?.position ?? 0) - (b.stack?.position ?? 0)))
    .sort(
      (a, b) =>
        Math.min(...a.map(pullRequestPriority)) - Math.min(...b.map(pullRequestPriority)) ||
        b[0]!.updatedAt.localeCompare(a[0]!.updatedAt),
    );
}

export function privateFindings(report: string) {
  return report.split("\n").flatMap((line) => {
    const match = /^PRIVATE (#\d+) (.+)$/.exec(line);
    return match ? [match[1] + " " + match[2]] : [];
  });
}
