import { createMemoryHistory } from "@tanstack/react-router";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import appCss from "~/index.css?inline";

import { AppRoot } from "~/AppRoot";
// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { useRightPanelStore } from "~/rightPanelStore";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { act, render } from "../../test/render";

// The socket is the only fake layer.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig, DEFAULT_KEYBINDINGS } =
    await import("@t3tools/shared/keybindings");
  const keybindings = compileResolvedKeybindingsConfig([
    ...DEFAULT_KEYBINDINGS.filter(({ key }) =>
      ["cmd+arrowup", "cmd+arrowdown", "mod+arrowdown"].includes(key),
    ),
    { key: "mod+shift+]", command: "thread.next", when: "!previewFocus && !previewOpen" },
    { key: "mod+1", command: "thread.jump.1", when: "!previewFocus" },
  ]);
  return { ...actual, primaryServerKeybindingsAtom: Atom.make(keybindings) };
});

it("limits Cmd+Up and Cmd+Down navigation to the thread panel", async () => {
  using cleanup = new DisposableStack();
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  cleanup.defer(() => style.remove());
  const [first, second] = [threadWithHistory("thread-a", 28), threadWithHistory("thread-b", 1)];
  using _environment = installFakeEnvironment([first, second]);
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1400, 900);
  const firstPath = `/${ENVIRONMENT_ID}/${first.id}`;
  const secondPath = `/${ENVIRONMENT_ID}/${second.id}`;
  const router = getRouter(createMemoryHistory({ initialEntries: [firstPath] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });

  const conversation = page.getByRole("region", { name: "Conversation", exact: true });
  await expect.element(conversation).toBeVisible();
  const scroll = await vi.waitFor(() => {
    const viewport = conversation.element().querySelector<HTMLElement>(".messages-timeline-scroll");
    expect(viewport).not.toBeNull();
    expect(viewport!.scrollHeight).toBeGreaterThan(viewport!.clientHeight);
    return viewport!;
  });
  const press = async (target: Element, key: "ArrowUp" | "ArrowDown") => {
    const event = new KeyboardEvent("keydown", {
      key,
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    await act(() => target.dispatchEvent(event));
    return event;
  };
  await act(() => {
    (conversation.element() as HTMLElement).focus();
    scroll.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -300 }));
    scroll.scrollTop -= 300;
  });
  await vi.waitFor(() =>
    expect(scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop).toBeGreaterThan(100),
  );
  expect((await press(conversation.element(), "ArrowUp")).defaultPrevented).toBe(false);
  expect((await press(conversation.element(), "ArrowDown")).defaultPrevented).toBe(true);
  await vi.waitFor(() => {
    expect(scroll.scrollTop + scroll.clientHeight).toBeGreaterThanOrEqual(scroll.scrollHeight - 1);
  });
  expect(router.history.location.pathname).toBe(firstPath);

  const sidebar = page
    .getByRole("navigation", { name: "Threads", exact: true })
    .element() as HTMLElement;
  await act(() => sidebar.focus());
  expect((await press(sidebar, "ArrowUp")).defaultPrevented).toBe(true);
  await vi.waitFor(() => expect(router.history.location.pathname).toBe(secondPath));
  expect((await press(sidebar, "ArrowDown")).defaultPrevented).toBe(true);
  await vi.waitFor(() => expect(router.history.location.pathname).toBe(firstPath));
});

it("leaves thread shortcuts and their hints to the preview when their rules exclude it", async () => {
  const [first, second] = [threadWithHistory("thread-a", 1), threadWithHistory("thread-b", 1)];
  using _environment = installFakeEnvironment([first, second]);
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1400, 900);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${first.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByText(`Thread ${second.id}`).first()).toBeVisible();

  const previewChrome = document.createElement("div");
  previewChrome.dataset.previewPanelMode = "browser";
  previewChrome.innerHTML = '<button type="button">Reload</button>';
  document.body.append(previewChrome);
  using _chrome = { [Symbol.dispose]: () => previewChrome.remove() };

  const press = () => userEvent.keyboard("{Control>}{Shift>}]{/Shift}{/Control}");
  const jumpHint = () => document.querySelector("[data-jump-hint]");
  const whileHoldingControl = async (assertJumpHints: () => void) => {
    // Every deadline reads as due on subscribe, so hints skip the hold delay.
    let now = Date.parse("2026-01-01T00:00:00.000Z");
    using _clock = vi.spyOn(Date, "now").mockImplementation(() => (now += 1000));
    await userEvent.keyboard("{Control>}");
    await act(() => {});
    await vi.waitFor(assertJumpHints);
    await userEvent.keyboard("{/Control}");
  };
  const firstPath = `/${ENVIRONMENT_ID}/${first.id}`;

  await userEvent.click(page.getByRole("button", { name: "Reload" }));
  await press();
  expect(router.history.location.pathname).toBe(firstPath);
  await whileHoldingControl(() => expect(jumpHint()).toBeNull());

  const firstRef = scopeThreadRef(ENVIRONMENT_ID, first.id);
  await act(() => useRightPanelStore.getState().openBrowser(firstRef, null));
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  await press();
  expect(router.history.location.pathname).toBe(firstPath);

  await act(() => useRightPanelStore.getState().close(firstRef));
  await press();
  await vi.waitFor(() =>
    expect(router.history.location.pathname).toBe(`/${ENVIRONMENT_ID}/${second.id}`),
  );
  await whileHoldingControl(() => expect(jumpHint()).not.toBeNull());
});

it("waits on thread navigation shortcuts while a confirmation dialog is open", async () => {
  const [first, second] = [threadWithHistory("thread-a", 1), threadWithHistory("thread-b", 1)];
  using _environment = installFakeEnvironment([first, second]);
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1400, 900);
  const firstPath = `/${ENVIRONMENT_ID}/${first.id}`;
  const secondPath = `/${ENVIRONMENT_ID}/${second.id}`;
  const router = getRouter(createMemoryHistory({ initialEntries: [firstPath] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByText(`Thread ${second.id}`).first()).toBeVisible();

  const dialog = document.createElement("div");
  dialog.setAttribute("role", "alertdialog");
  dialog.innerHTML = '<button type="button">Cancel</button>';
  document.body.append(dialog);
  using _dialog = { [Symbol.dispose]: () => dialog.remove() };

  const events: KeyboardEvent[] = [];
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "]" || event.key === "}" || event.key === "1") {
      events.push(event);
    }
  };
  window.addEventListener("keydown", onKeyDown);
  using _listener = { [Symbol.dispose]: () => window.removeEventListener("keydown", onKeyDown) };

  await userEvent.click(page.getByRole("button", { name: "Cancel" }));
  await userEvent.keyboard("{Control>}{Shift>}]{/Shift}{/Control}");
  expect(router.history.location.pathname).toBe(firstPath);
  expect(events.at(-1)?.defaultPrevented).toBe(true);

  dialog.remove();
  await userEvent.keyboard("{Control>}{Shift>}]{/Shift}{/Control}");
  await vi.waitFor(() => expect(router.history.location.pathname).toBe(secondPath));

  document.body.append(dialog);
  await userEvent.click(page.getByRole("button", { name: "Cancel" }));
  await userEvent.keyboard("{Control>}1{/Control}");
  expect(router.history.location.pathname).toBe(secondPath);
  expect(events.at(-1)?.defaultPrevented).toBe(true);
});
