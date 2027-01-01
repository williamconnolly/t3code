import { describe, expect, it } from "@effect/vitest";
import {
  homeQueue,
  homeStacks,
  workProject,
  privateFindings,
  orderHomeTasks,
  pullRequestPriority,
  reviewReport,
} from "./homeDashboard.ts";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestListEntry } from "@t3tools/contracts/pullRequest";
import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";

import {
  DEFAULT_PR_LIST_CONTROLS,
  filterPullRequestList,
  type PullRequestListControls,
} from "./pullRequestList.ts";

function entry(
  number: number,
  createdAt: string,
  updatedAt: string,
  labels: ReadonlyArray<string> = [],
): PullRequestListEntry {
  return {
    provider: SourceControlProviderKind.make("github"),
    host: "github.com",
    projectId: ProjectId.make("project"),
    projectTitle: "code",
    repository: "t3/code",
    number,
    title: `PR ${number}`,
    url: `https://github.com/t3/code/pull/${number}`,
    author: null,
    headBranch: "feature",
    baseBranch: "main",
    state: "open",
    isDraft: false,
    mergeability: "mergeable",
    additions: 0,
    deletions: 0,
    createdAt,
    updatedAt,
    viewerReviewRequested: false,
    labels: labels.map((name) => ({ name, color: null })),
  };
}

const entries = [
  entry(1, "2026-01-03T00:00:00Z", "2026-02-01T00:00:00Z", ["Bug"]),
  entry(2, "2026-01-01T00:00:00Z", "2026-02-03T00:00:00Z"),
  entry(3, "2026-01-02T00:00:00Z", "not a date", ["docs"]),
];

const numbers = (controls: Partial<PullRequestListControls>, query = "") =>
  filterPullRequestList(
    entries,
    { ...DEFAULT_PR_LIST_CONTROLS, ...controls },
    {},
    query,
    new Set(),
  ).map((pullRequest) => pullRequest.number);

describe("filterPullRequestList", () => {
  it("orders by each sort mode, treating unparsable dates as oldest", () => {
    expect(numbers({ sort: "updated" })).toEqual([2, 1, 3]);
    expect(numbers({ sort: "oldest" })).toEqual([3, 1, 2]);
    expect(numbers({ sort: "created" })).toEqual([1, 3, 2]);
  });

  it("matches included and excluded labels case-insensitively", () => {
    expect(numbers({ filters: { labels: [["bug", "DOCS"]] } })).toEqual([1, 3]);
    expect(numbers({}, "-label:BUG")).toEqual([2, 3]);
  });

  it("matches pull requests without a review decision only for no reviews", () => {
    const unreviewed = entry(1, "2026-01-01T00:00:00Z", "2026-02-02T00:00:00Z");
    const approved: PullRequestListEntry = {
      ...entry(2, "2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z"),
      reviewDecision: "approved",
    };
    const filtered = (query: string) =>
      filterPullRequestList(
        [unreviewed, approved],
        DEFAULT_PR_LIST_CONTROLS,
        {},
        query,
        new Set(),
      ).map((pullRequest) => pullRequest.number);

    expect(filtered("review:approved")).toEqual([2]);
    expect(filtered("review:changes-requested")).toEqual([]);
    expect(filtered("review:none")).toEqual([1]);
  });
});

describe("desktop home", () => {
  it("scopes native stacks to the work repository and preserves layer order across machines", () => {
    const layer = (position: number, repository: string) => ({
      ...entries[0]!,
      number: position,
      repository,
      stack: { position, size: 2, number: 7, base: "main" },
    });
    const top = layer(2, "Sema4AI/blockparty");
    const base = layer(1, "Sema4AI/blockparty");
    const other = layer(1, "Sema4AI/other");
    expect(homeStacks([top, other, base, top, layer(1, "personal/blockparty")])).toEqual([
      [base, top],
      [other],
    ]);
    expect(workProject("personal/blockparty", "blockparty")).toBe(false);
    expect(workProject("sema4ai/another", "another")).toBe(true);
    expect(privateFindings("Summary\nPRIVATE #32 a.ts:3 bug\n#33")).toEqual(["#32 a.ts:3 bug"]);
  });
  it("keeps nested project tasks in creation order and excludes cross-dashboard items", () => {
    const task = {
      id: "1",
      title: "Example",
      created: 1,
      due: null,
      review: null,
      projects: ["Personal", "dotfiles"],
    };
    const nested = {
      ...task,
      id: "2",
      created: 2,
      projects: ["Personal", "dotfiles", "Pi Roam Live"],
    };
    const work = { ...task, id: "3", projects: ["Work", "dotfiles"] };
    const all = [task, work, nested];
    expect(homeQueue(all, false, "dotfiles").project).toEqual([nested, task]);
    expect(homeQueue(all, true, "dotfiles").project).toEqual([work]);
  });
  it("prioritizes blocked work, then green approvals, leaving drafts last", () => {
    const pr = entries[0]!;
    const green = { ...pr, reviewDecision: "approved", checksState: "passing" } as const;
    const blocked = { ...green, checksState: "failing" } as const;
    const draft = { ...blocked, isDraft: true };
    expect(
      [draft, green, pr, blocked].sort((a, b) => pullRequestPriority(a) - pullRequestPriority(b)),
    ).toEqual([blocked, green, pr, draft]);
  });

  it("keeps the latest private review per PR and matches reports by exact head", () => {
    const task = {
      id: "a",
      title: "Review",
      due: null,
      created: 1,
      review: {
        url: "https://github.com/org/repo/pull/2",
        revision: "a",
        state: "needs-input",
        thread: null,
      },
    } as const;
    const newer = {
      ...task,
      id: "b",
      created: 2,
      review: { ...task.review, revision: "b", state: "running" },
    } as const;
    const todo = { ...task, id: "c", review: null };
    expect(orderHomeTasks([newer, todo, task])).toEqual({ reviews: [newer], todos: [todo] });
    const report = (revision: string) => ({
      item: {
        type: "assistant_message",
        text: "Findings " + revision + "\nREVIEW_COMPLETE " + revision,
      },
    });
    const items = [
      report("a"),
      report("b"),
      { item: { type: "user_message", text: "Ignore\nREVIEW_COMPLETE c" } },
    ];
    expect(reviewReport(items, "a")).toBe("Findings a");
    expect(reviewReport(items, "b")).toBe("Findings b");
    expect(reviewReport(items, "c")).toBeNull();
  });
});
