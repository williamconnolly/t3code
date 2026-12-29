import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { MessageId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentThreadDetails, environmentThreadShells } from "../state/threads";
import { connectLive, type LiveFailure } from "./liveSession";

type Host = {
  ref: ScopedThreadRef;
  exchange: Parameters<typeof connectLive>[0]["exchange"];
  submit: (prompt: string) => Promise<MessageId | null>;
  available: () => boolean;
  fail: (error: LiveFailure) => void;
};
const listeners = new Set<() => void>();
const hosts = new Map<string, Host>();
let current: { host: Host; controller: AbortController } | null = null;
type View = { phase: "off" } | { phase: "connecting" | "live"; threadKey: string };
let view: View = { phase: "off" };
function notify() {
  for (const fn of listeners) fn();
}
export function getVoiceModeView() {
  return view;
}
export function subscribeVoiceMode(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function voiceModeHostAvailable(ref: ScopedThreadRef | null) {
  return ref !== null && hosts.has(scopedThreadKey(ref));
}
export function registerVoiceModeHost(host: Host) {
  const key = scopedThreadKey(host.ref);
  hosts.set(key, host);
  notify();
  return () => {
    if (hosts.get(key) === host) hosts.delete(key);
    if (current?.host === host) disableVoiceMode();
    notify();
  };
}
export function disableVoiceMode(ref?: ScopedThreadRef) {
  if (!current || (ref && scopedThreadKey(current.host.ref) !== scopedThreadKey(ref))) return;
  const { controller } = current;
  current = null;
  view = { phase: "off" };
  controller.abort();
  notify();
}

function observeReply(
  ref: ScopedThreadRef,
  messageId: MessageId,
  signal: AbortSignal,
  report: (text: string) => void,
) {
  const timeline = environmentThreadDetails.timelineVisibleTurnItemsAtom(ref);
  const shell = environmentThreadShells.quietThreadShellAtom(ref);
  return new Promise<string>((resolve) => {
    let waiting = false;
    const check = () => {
      const rows = appAtomRegistry.get(timeline);
      const request = rows.find(
        ({ item }) => item.type === "user_message" && item.messageId === messageId,
      )?.item;
      if (request?.type !== "user_message" || !request.runId) return;
      const state = appAtomRegistry.get(shell);
      if (state?.latestRun?.runId === request.runId) {
        if (["failed", "interrupted", "cancelled", "rolled_back"].includes(state.latestRun.status))
          return finish("The agent stopped without completing the task.");
        const blocked = state.hasPendingApprovals || state.hasPendingUserInput;
        if (blocked && !waiting)
          report(
            "The agent needs your input in the thread. Use the on-screen controls to continue.",
          );
        waiting = blocked;
      }
      for (const { item } of rows.toReversed()) {
        if (
          item.type === "assistant_message" &&
          item.runId === request.runId &&
          !item.streaming &&
          item.phase !== "commentary" &&
          item.delivery !== "async" &&
          item.text.trim()
        ) {
          finish(item.text.slice(0, 6000));
          return;
        }
      }
    };
    const offTimeline = appAtomRegistry.subscribe(timeline, check);
    const offShell = appAtomRegistry.subscribe(shell, check);
    const cancel = () => finish("");
    function finish(text: string) {
      offTimeline();
      offShell();
      signal.removeEventListener("abort", cancel);
      resolve(text);
    }
    signal.addEventListener("abort", cancel, { once: true });
    check();
  });
}
export function enableVoiceMode(ref: ScopedThreadRef) {
  const threadKey = scopedThreadKey(ref);
  const host = hosts.get(threadKey);
  if (!host?.available()) return;
  disableVoiceMode();
  const controller = new AbortController();
  const { signal } = controller;
  current = { controller, host };
  view = { phase: "connecting", threadKey };
  notify();
  const fail = (reason: LiveFailure) => {
    if (signal.aborted) return;
    disableVoiceMode();
    host.fail(reason);
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      event.stopPropagation();
      disableVoiceMode();
    }
  };
  window.addEventListener("keydown", escape, { capture: true, signal });
  window.addEventListener("pagehide", () => disableVoiceMode(), { signal });
  void connectLive({
    signal,
    fail,
    exchange: host.exchange,
    ready: () => {
      view = { phase: "live", threadKey };
      notify();
    },
    delegate: async (prompt, report) => {
      const id = await host.submit(prompt);
      if (!id || signal.aborted)
        // oxlint-disable-next-line t3code/no-untranslated-copy -- protocol feedback to the Live model
        return "No request sent. Check whether the thread is busy or waiting for input.";
      return observeReply(ref, id, signal, report);
    },
  }).catch(() => fail("connection"));
}
