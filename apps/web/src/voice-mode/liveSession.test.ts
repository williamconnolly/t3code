import { expect, it, vi } from "vite-plus/test";
import { liveEvents } from "./liveSession";

function fixture() {
  const controller = new AbortController();
  const send = vi.fn();
  const delegate = vi.fn(async (text: string) => "answer " + text);
  const receive = liveEvents(
    { signal: controller.signal, delegate, ready: vi.fn(), fail: vi.fn() },
    send,
  );
  const input = (delta: string) =>
    receive(JSON.stringify({ type: "session.input_transcript.delta", delta }));
  const ask = (id: string) =>
    receive(
      JSON.stringify({ type: "session.delegation.created", delegation: { id, target: "client" } }),
    );
  return { controller, send, delegate, input, ask, receive };
}
it("submits only user speech once per delegation and returns a correlated answer", async () => {
  const { send, delegate, input, ask, receive } = fixture();
  input("hello");
  receive(JSON.stringify({ type: "session.output_transcript.delta", delta: "ignored" }));
  input(" agent");
  ask("one");
  ask("one");
  await Promise.all(delegate.mock.results.map((r) => r.value));
  expect(delegate).toHaveBeenCalledTimes(1);
  expect(delegate.mock.calls[0]?.[0]).toBe("hello agent");
  expect(JSON.parse(send.mock.calls[0]?.[0])).toMatchObject({
    type: "session.commentary.append",
    delegation_id: "one",
    content: "answer hello agent",
  });
});
it("ignores empty requests, overlapping turns and late results after hangup", async () => {
  const { controller, delegate, send, input, ask } = fixture();
  ask("empty");
  input("first");
  ask("first");
  input("second");
  ask("second");
  controller.abort();
  input("third");
  ask("third");
  await Promise.all(delegate.mock.results.map((r) => r.value));
  expect(delegate).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledTimes(2);
});
