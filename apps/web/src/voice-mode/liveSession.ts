import { randomUUID } from "../lib/utils";
import { chooseRecordingMicrophone } from "../speech/browserMicrophones";

export type LiveFailure = "key" | "openai" | "microphone" | "playback" | "connection" | "limit";
type Options = {
  signal: AbortSignal;
  exchange: (
    sdp: string,
    signal: AbortSignal,
  ) => Promise<{ sdp: string } | { error: "key" | "openai" }>;
  delegate: (prompt: string, report: (result: string) => void) => Promise<string>;
  ready: () => void;
  fail: (reason: LiveFailure) => void;
};

export function liveEvents(
  options: Pick<Options, "delegate" | "ready" | "fail" | "signal">,
  send: (data: string) => void,
) {
  const seen = new Set<string>();
  let transcript = "";
  let pending = false;
  return (data: string) => {
    if (options.signal.aborted) return;
    let event: { type?: string; delta?: string; delegation?: { id?: string; target?: string } };
    try {
      event = JSON.parse(data);
    } catch {
      return;
    }
    switch (event?.type) {
      case "session.started":
        options.ready();
        break;
      case "session.closed":
      case "error":
        options.fail("connection");
        break;
      case "session.input_transcript.delta":
        if (typeof event.delta === "string") transcript += event.delta;
        break;
      case "session.delegation.created": {
        const id = event.delegation?.id;
        if (!id || event.delegation?.target !== "client" || seen.has(id)) return;
        seen.add(id);
        const report = (content: string) => {
          if (!options.signal.aborted)
            send(
              JSON.stringify({
                type: "session.commentary.append",
                event_id: randomUUID(),
                delegation_id: id,
                content,
              }),
            );
        };
        const prompt = transcript.trim();
        transcript = "";
        if (!prompt || pending) {
          report(
            pending
              ? "The previous task is still running. This request was not sent. Ask the user to repeat it when the agent finishes."
              : "No transcript received. Ask the speaker to repeat the request.",
          );
          return;
        }
        pending = true;
        void options
          .delegate(prompt, report)
          .then(report, () =>
            report("The agent could not confirm this request. Check the thread before retrying."),
          )
          .finally(() => {
            pending = false;
          });
      }
    }
  };
}

export async function connectLive(options: Options) {
  const { signal, fail } = options;
  const micId = await chooseRecordingMicrophone();
  if (signal.aborted) return;
  const stream = await navigator.mediaDevices
    .getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        ...(micId ? { deviceId: { ideal: micId } } : {}),
      },
    })
    .catch(() => null);
  if (!stream) return fail("microphone");
  const release = () => stream.getTracks().forEach((track) => track.stop());
  if (signal.aborted) return release();
  signal.addEventListener("abort", release, { once: true });
  const peer = new RTCPeerConnection();
  const player = new Audio();
  const events = peer.createDataChannel("oai-events");
  let limit: number | undefined;
  const timeout = window.setTimeout(() => fail("connection"), 35000);
  signal.addEventListener(
    "abort",
    () => {
      window.clearTimeout(timeout);
      window.clearTimeout(limit);
      if (events.readyState === "open") events.send(JSON.stringify({ type: "session.close" }));
      peer.close();
      player.srcObject = null;
    },
    { once: true },
  );
  peer.ontrack = ({ track, streams }) => {
    if (signal.aborted) return;
    player.srcObject = streams[0] ?? new MediaStream([track]);
    void player.play().catch(() => fail("playback"));
  };
  peer.onconnectionstatechange = () => {
    if (peer.connectionState === "failed") fail("connection");
  };
  events.onclose = () => fail("connection");
  const receive = liveEvents(
    {
      ...options,
      ready: () => {
        clearTimeout(timeout);
        limit = window.setTimeout(() => fail("limit"), 600000);
        options.ready();
      },
    },
    (data) => {
      if (events.readyState === "open") events.send(data);
    },
  );
  events.onmessage = ({ data }) => {
    if (typeof data === "string") receive(data);
  };
  for (const track of stream.getAudioTracks()) peer.addTrack(track, stream);
  await peer.setLocalDescription(await peer.createOffer());
  if (peer.iceGatheringState !== "complete")
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        peer.onicegatheringstatechange = null;
        resolve();
      };
      const timer = setTimeout(done, 2000);
      signal.addEventListener("abort", done, { once: true });
      peer.onicegatheringstatechange = () => {
        if (peer.iceGatheringState === "complete") done();
      };
    });
  if (signal.aborted) return;
  const sdp = peer.localDescription?.sdp;
  if (!sdp) return fail("connection");
  const result = await options.exchange(sdp, signal);
  if (signal.aborted) return;
  if ("error" in result) return fail(result.error);
  await peer.setRemoteDescription({ type: "answer", sdp: result.sdp });
}
