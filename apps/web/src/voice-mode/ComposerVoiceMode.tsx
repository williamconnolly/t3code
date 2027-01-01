import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { AuthProvidersManageScope } from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { useGT } from "gt-react";
import { AudioLinesIcon, SquareIcon } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { Button } from "../components/ui/button";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { toastManager } from "../components/ui/toast";
import { useStableCallback } from "../hooks/useStableCallback";
import { newMessageId } from "../lib/utils";
import { registerCommands } from "../shortcuts/dispatcher";
import { serverEnvironment } from "../state/server";
import { useEnvironmentScope } from "../state/session";
import { threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { DEFAULT_INTERACTION_MODE } from "../types";
import type { LiveFailure } from "./liveSession";
import {
  disableVoiceMode,
  enableVoiceMode,
  getVoiceModeView,
  registerVoiceModeHost,
  subscribeVoiceMode,
} from "./voiceModeStore";

export function useLiveView() {
  return useSyncExternalStore(subscribeVoiceMode, getVoiceModeView);
}

export function useComposerVoiceMode(props: {
  offered: boolean;
  threadRef: ScopedThreadRef;
  disabled: boolean;
  running: boolean;
  modelSelection: ModelSelection;
  runtimeMode: RuntimeMode;
  terminalOpen: boolean;
  embedded: boolean;
}) {
  const gt = useGT();
  const { environmentId, threadId } = props.threadRef;
  const permitted = useEnvironmentScope(environmentId, AuthProvidersManageScope) && props.offered;
  const exchangeSession = useAtomCommand(serverEnvironment.startLiveVoice, {
    reportFailure: false,
  });
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const view = useLiveView();
  const active = view.phase !== "off" && view.threadKey === scopedThreadKey(props.threadRef);
  const available = useStableCallback(() => permitted && !props.disabled);
  const exchange = useStableCallback(async (sdp: string, signal: AbortSignal) => {
    const result = await exchangeSession({ environmentId, input: { sdp } }, { signal });
    if (result._tag === "Failure") throw new Error("Live session unavailable");
    return result.value;
  });
  const submit = useStableCallback(async (text: string) => {
    if (!available() || props.running) return null;
    const messageId = newMessageId();
    const result = await startTurn({
      environmentId,
      input: {
        threadId,
        message: { messageId, role: "user", text, attachments: [] },
        modelSelection: props.modelSelection,
        runtimeMode: props.runtimeMode,
        interactionMode: DEFAULT_INTERACTION_MODE,
        dispatchMode: "start",
        createdAt: new Date().toISOString(),
      },
    });
    return result._tag === "Failure" ? null : messageId;
  });
  const fail = useStableCallback((reason: LiveFailure) => {
    const messages = {
      key: gt`Set up a private OpenAI key on the thread server at ~/.config/t3code/openai-live-key (mode 600).`,
      openai: gt`OpenAI could not start GPT-Live. Check your API key and billing.`,
      microphone: gt`Allow microphone access and try again.`,
      playback: gt`Could not play the voice reply.`,
      connection: gt`GPT-Live disconnected. Start voice mode to reconnect.`,
      limit: gt`The 10-minute voice session ended.`,
    };
    toastManager.add({
      type: reason === "limit" ? "info" : "error",
      title: gt`GPT-Live`,
      description: messages[reason],
    });
  });
  const toggle = useStableCallback(() =>
    active ? disableVoiceMode(props.threadRef) : enableVoiceMode(props.threadRef),
  );
  const context = useStableCallback(() => ({ terminalOpen: props.terminalOpen }));
  const { embedded } = props;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bind this visible composer's voice session and release the microphone when its thread leaves
  useEffect(() => {
    if (!permitted) return;
    const unregister = registerVoiceModeHost({
      ref: { environmentId, threadId },
      available,
      exchange,
      submit,
      fail,
    });
    const unbind = registerCommands(
      {
        "composer.voiceMode": (event) => {
          event.preventDefault();
          if (!event.repeat) toggle();
        },
      },
      {
        when: (event) =>
          Boolean(
            event.target instanceof Element && event.target.closest("[data-side-chat-pane]"),
          ) === embedded,
        context,
      },
    );
    return () => {
      unbind();
      unregister();
    };
  }, [
    permitted,
    environmentId,
    threadId,
    available,
    exchange,
    submit,
    fail,
    toggle,
    context,
    embedded,
  ]);
  if (!permitted) return null;
  const label = active ? gt`End voice mode` : gt`Start voice mode`;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size={active ? "sm" : "icon-sm"}
          variant={active ? "secondary" : "ghost"}
          aria-label={label}
          aria-pressed={active}
          disabled={!active && props.disabled}
          onClick={toggle}
        />
      }
      label={
        active
          ? label
          : gt`Start GPT-Live. Audio and agent replies go to OpenAI. API charges apply.`
      }
    >
      {active ? (
        <>
          <SquareIcon className="fill-current" />
          {view.phase === "connecting" ? gt`Connecting…` : gt`GPT-Live`}
        </>
      ) : (
        <AudioLinesIcon />
      )}
    </SharedTooltipTrigger>
  );
}
