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
