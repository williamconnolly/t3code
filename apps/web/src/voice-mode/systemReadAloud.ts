import type { ReadAloudState } from "@t3tools/client-runtime/voice-mode";

const idle: ReadAloudState = { id: null, status: "idle" };
const listeners = new Set<() => void>();
let state = idle;
let current: SpeechSynthesisUtterance | null = null;

function publish(next: ReadAloudState) {
  state = next;
  for (const listener of listeners) listener();
}

function stop() {
  if (current) {
    current = null;
    speechSynthesis.cancel();
  }
  if (state !== idle) publish(idle);
}

export const readAloudController = {
  getSnapshot: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  async start(id: string, markdown: string) {
    stop();
    const text = markdown
      .replace(/```[\s\S]*?```/g, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .trim();
    if (!text) return;
    const utterance = new SpeechSynthesisUtterance(text);
    current = utterance;
    utterance.onstart = () => {
      if (current === utterance) publish({ id, status: "playing" });
    };
    utterance.onend = () => {
      if (current !== utterance) return;
      current = null;
      publish(idle);
    };
    utterance.onerror = (event) => {
      if (current !== utterance) return;
      current = null;
      publish({ id, status: "error", error: event.error });
    };
    publish({ id, status: "loading" });
    speechSynthesis.speak(utterance);
  },
  stop,
};
