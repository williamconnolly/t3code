import { useEffect, useState, type ReactNode } from "react";
import { useGT } from "gt-react";
import { ListTodoIcon, MessagesSquareIcon, RefreshCwIcon, ScanEyeIcon } from "lucide-react";
import { useAtomCommand } from "~/state/use-atom-command";
import { orchestrationEnvironment } from "~/state/orchestration";
import {
  orderHomeTasks,
  reviewReport,
  pullRequestPriority,
} from "@t3tools/client-runtime/home-dashboard";
import type { HomeTask } from "@t3tools/contracts/ipc";
import type { PullRequestListEntry } from "@t3tools/contracts/pullRequest";
import { parseThreadLinkHref, type ThreadLink } from "@t3tools/shared/threadLinks";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { usePullRequestHostList } from "~/state/pullRequests";
import { PullRequestGlyph } from "./pullRequest/pullRequestIcons";
import { Button } from "./ui/button";
import { MarkdownThreadLink, threadLinkOrigins } from "./chat/MarkdownThreadLink";

function Card({
  title,
  icon,
  rows,
  pending,
  failed,
  truncated,
}: {
  title: string;
  icon: ReactNode;
  rows: ReactNode[];
  pending: boolean;
  failed: boolean;
  truncated?: boolean | undefined;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  return (
    <section className="min-w-0 rounded-xl border border-border/60 bg-card/50 p-3">
      <h3 className="flex items-center gap-2 px-1 pb-2 font-medium [&_svg]:size-4">
        {icon}
        {title}
        <span className="text-muted-foreground text-xs tabular-nums">
          {rows.length || (!pending && !failed ? 0 : null)}
          {truncated ? "+" : ""}
        </span>
      </h3>
      {failed ? <p className="px-1 text-warning">{gt`Could not load`}</p> : null}
      {!rows.length && !failed ? (
        <p className="px-1 text-muted-foreground">
          {pending ? gt`Loading…` : gt`Nothing here yet`}
        </p>
      ) : null}
      {expanded ? rows : rows.slice(0, 4)}
      {rows.length > 4 ? (
        <Button
          variant="ghost"
          size="xs"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? gt`Show less` : gt`Show all`}
        </Button>
      ) : null}
    </section>
  );
}

function Row({ title, href, children }: { title: string; href: string; children: ReactNode }) {
  return (
    <div className="rounded-md px-1 py-1.5 hover:bg-muted/60">
      <a
        className="block wrap-anywhere hover:underline"
        href={href}
        target="_blank"
        rel="noreferrer"
      >
        {title}
      </a>
      <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        {children}
      </div>
    </div>
  );
}

function ReviewReport({ link, revision }: { link: ThreadLink; revision: string }) {
  const gt = useGT();
  const read = useAtomCommand(orchestrationEnvironment.threadTranscript, { reportFailure: false });
  const [report, setReport] = useState<string | null>();
  const [pending, setPending] = useState(false);
  const environmentId = link.environmentId;
  if (!environmentId) return null;
  return (
    <>
      <Button
        size="xs"
        variant="ghost"
        disabled={pending}
        aria-expanded={report !== undefined}
        onClick={async () => {
          if (report !== undefined) {
            setReport(undefined);
            return;
          }
          setPending(true);
          const result = await read({ environmentId, input: { threadId: link.threadId } });
          setReport(result._tag === "Success" ? reviewReport(result.value.items, revision) : null);
          setPending(false);
        }}
      >
        {pending ? gt`Loading…` : report !== undefined ? gt`Hide details` : gt`Review summary`}
      </Button>
      {report !== undefined ? (
        <div className="mt-2 w-full min-w-0 whitespace-pre-wrap wrap-anywhere text-foreground">
          {report || gt`Not available`}
        </div>
      ) : null}
    </>
  );
}

function PullRow({ pr }: { pr: PullRequestListEntry }) {
  const gt = useGT();
  return (
    <Row title={pr.title} href={pr.url}>
      <bdi className="truncate">
        {pr.repository} #{pr.number}
      </bdi>
      {pr.viewerReviewRequested ? <bdi>{pr.author?.login}</bdi> : null}
      {pr.isDraft ? gt`Draft` : null}
      {pr.mergeability === "conflicting" ? (
        <span className="text-destructive">{gt`Conflicts`}</span>
      ) : null}
      {pr.checksState === "failing" ? (
        <span className="text-destructive">{gt`CI failed`}</span>
      ) : pr.checksState === "pending" ? (
        gt`CI pending`
      ) : pr.checksState === "passing" ? (
        gt`CI passed`
      ) : null}
      {pr.reviewDecision === "changes-requested" ? (
        <span className="text-warning">{gt`Changes requested`}</span>
      ) : pr.reviewDecision === "approved" ? (
        <span className="text-success">{gt`Approved`}</span>
      ) : pr.reviewDecision === "review-required" ? (
        gt`Review required`
      ) : null}
    </Row>
  );
}

export default function HomeDashboard() {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();
  const targets = (involvement: "authored" | "reviewing") =>
    environmentId
      ? [{ environmentId, input: { involvement, state: "open" as const, limit: 40 } }]
      : [];
  const authored = usePullRequestHostList(targets("authored"));
  const requested = usePullRequestHostList(targets("reviewing"));
  const [tasks, setTasks] = useState<readonly HomeTask[] | null>();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- read the desktop queue at mount and on manual refresh.
  useEffect(() => {
    if (tasks !== undefined) return;
    let active = true;
    void window.desktopBridge?.getHomeTasks?.().then(
      (result) => {
        if (active) setTasks(result);
      },
      () => {
        if (active) setTasks(null);
      },
    );
    return () => {
      active = false;
    };
  }, [tasks]);
  const { reviews, todos } = orderHomeTasks(tasks ?? []);
  const taskUrl = (task: HomeTask) =>
    "https://opentodo.willconnolly.dev/?task=" + encodeURIComponent(task.id);
  const pulls = (query: typeof authored) => ({
    failed: !!query.error || !!query.data?.errors.length,
    pending: query.isPending || !environmentId,
    truncated: query.data?.truncated,
    rows: [...(query.data?.entries ?? [])]
      .sort((a, b) => pullRequestPriority(a) - pullRequestPriority(b))
      .map((pr) => <PullRow key={pr.url} pr={pr} />),
  });
  const taskState = { pending: tasks === undefined, failed: tasks === null };
  return (
    <div className="pointer-events-auto mx-auto w-full max-w-(--chat-content-max-width) pb-8 text-sm">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-medium">{gt`Dashboard`}</h2>
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            authored.refresh();
            requested.refresh();
            setTasks(undefined);
          }}
        >
          <RefreshCwIcon />
          {gt`Refresh`}
        </Button>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))] items-start gap-3">
        <Card
          title={gt`My pull requests`}
          icon={<PullRequestGlyph.pullRequest />}
          {...pulls(authored)}
        />
        <Card title={gt`Review requested`} icon={<ScanEyeIcon />} {...pulls(requested)} />
        <Card
          title={gt`Private reviews`}
          icon={<MessagesSquareIcon />}
          {...taskState}
          rows={reviews.map((task) => {
            const review = task.review!;
            const link = review.thread
              ? parseThreadLinkHref(review.thread, threadLinkOrigins(environmentId))
              : null;
            return (
              <Row key={task.id} title={task.title} href={taskUrl(task)}>
                {review.state === "failed"
                  ? gt`Failed`
                  : review.state === "needs-input"
                    ? gt`Needs input`
                    : review.state === "queued"
                      ? gt`Queued`
                      : review.state === "running"
                        ? gt`Running`
                        : null}
                {link && environmentId ? (
                  <MarkdownThreadLink
                    environmentId={environmentId}
                    link={link}
                    label={gt`Review thread`}
                  />
                ) : null}
                <a href={review.url} target="_blank" rel="noreferrer" className="hover:underline">
                  GitHub
                </a>
                {link ? <ReviewReport link={link} revision={review.revision} /> : null}
              </Row>
            );
          })}
        />
        <Card
          title="OpenTodo"
          icon={<ListTodoIcon />}
          {...taskState}
          rows={todos.map((task) => (
            <Row key={task.id} title={task.title} href={taskUrl(task)}>
              {task.due ? <time dateTime={task.due}>{task.due}</time> : null}
            </Row>
          ))}
        />
      </div>
    </div>
  );
}
