import {
  guestBrowserCanSendDirectly,
  type GuestParticipant,
  type ThreadGuestShare,
} from "@t3tools/contracts/guestShare";
import type { GuestShareView, GuestThreadModel } from "@t3tools/contracts/guestStream";
import type { OrchestrationV2AppThread } from "@t3tools/contracts/orchestrationV2";
import type { ServerProvider } from "@t3tools/contracts/server";

/** The thread's model as the owner's composer labels it, from the configured providers. */
export function guestThreadModel(
  selection: OrchestrationV2AppThread["modelSelection"],
  providers: ReadonlyArray<Pick<ServerProvider, "instanceId" | "driver" | "models">>,
): GuestThreadModel {
  const provider = providers.find((candidate) => candidate.instanceId === selection.instanceId);
  const model = provider?.models.find((candidate) => candidate.slug === selection.model);
  return {
    driver: provider?.driver ?? null,
    name: model?.name ?? selection.model,
    ...(model?.shortName === undefined ? {} : { shortName: model.shortName }),
    ...(model?.subProvider === undefined ? {} : { subProvider: model.subProvider }),
  };
}

export function guestMessagesFor(
  share: ThreadGuestShare,
  participant: GuestParticipant | undefined,
) {
  return share.reusable
    ? participant === undefined
      ? []
      : share.messages.filter((message) => message.participant?.sessionId === participant.sessionId)
    : share.messages;
}

/** The share as its guest sees it, or null before the guest has joined. */
export function guestShareView(
  thread: OrchestrationV2AppThread,
  model: GuestThreadModel,
  participant?: GuestParticipant,
): GuestShareView | null {
  const share = thread.guestShare;
  if (!share) return null;
  const guestName = participant?.name ?? share.guestName;
  if (!share.viewOnly && guestName === null) return null;
  return {
    shareId: share.id,
    title: thread.title,
    guestName,
    ...(share.viewOnly ? { viewOnly: share.viewOnly } : {}),
    ...(guestBrowserCanSendDirectly(share, participant) ? { canSendDirectly: true } : {}),
    expiresAt: share.expiresAt,
    messages: guestMessagesFor(share, participant).map(
      ({ participant: _participant, ...message }) => message,
    ),
    model,
  };
}
