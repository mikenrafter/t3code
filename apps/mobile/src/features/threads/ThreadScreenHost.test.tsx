import { RegistryContext } from "@effect/atom-react";
import { AsyncResult, type Atom, AtomRegistry } from "effect/reactivity";
import { act, useEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vite-plus/test";

import { mobilePreferencesAtom } from "../../state/preferences";
import type { ThreadDetailScreenProps } from "./ThreadDetailScreen";
import { ThreadScreenBinding, ThreadScreenHost } from "./ThreadScreenHost";

const screen = vi.hoisted(() => ({
  mounts: 0,
  renders: 0,
  props: null as null | Record<string, unknown>,
}));

vi.mock("../../state/preferences", async () => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  return {
    mobilePreferencesAtom: Atom.make(
      AsyncResult.success<{ composerGesturesEnabled?: boolean }>({}),
    ),
  };
});
vi.mock("./composerGestures/ComposerGestureViewport", () => ({
  ComposerGestureViewport: ({ children }: { children: ReactNode }) => (
    <div data-gesture-viewport>{children}</div>
  ),
}));
vi.mock("react-native", () => ({
  View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../components/ui/ScreenContent", () => ({
  ScreenContent: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./ThreadDetailScreen", () => ({
  ThreadDetailScreen: (props: Record<string, unknown>) => {
    useEffect(() => {
      screen.mounts += 1;
    }, []);
    screen.renders += 1;
    screen.props = props;
    return null;
  },
}));

const threadSource = { lineage: { relationshipToParent: null } };

function Controller(props: {
  readonly title: string;
  readonly feed: ReadonlyArray<string>;
  readonly onSendMessage: () => string;
  readonly threadId?: string;
  readonly draft?: boolean;
}) {
  return (
    <ThreadScreenBinding
      header={<h1>{props.title}</h1>}
      {...({
        selectedThread: {
          environmentId: "env",
          id: props.threadId ?? "a",
          source: threadSource,
        },
        draftMode: props.draft ? { content: () => null } : undefined,
        selectedThreadFeed: props.feed,
        onSendMessage: props.onSendMessage,
      } as unknown as ThreadDetailScreenProps)}
    />
  );
}

describe("ThreadScreenHost", () => {
  it("re-renders the thread screen only when its data changes", () => {
    screen.renders = 0;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
    const container = document.createElement("div");
    const root = createRoot(container);
    using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
    const render = (title: string, feed: ReadonlyArray<string>, reply: string) =>
      act(() =>
        root.render(
          <ThreadScreenHost>
            <Controller title={title} feed={feed} onSendMessage={() => reply} />
          </ThreadScreenHost>,
        ),
      );

    render("First", ["a", "b"], "first");
    expect(screen.renders).toBe(1);
    const firstFeed = screen.props?.selectedThreadFeed;

    // A new handler and an equal feed array keep the screen as it is.
    render("First", ["a", "b"], "second");
    expect(screen.renders).toBe(1);
    const onSendMessage = screen.props?.onSendMessage as () => string;
    expect(onSendMessage()).toBe("second");

    // A header-only change updates the header without the screen.
    render("Renamed", ["a", "b"], "second");
    expect(screen.renders).toBe(1);
    expect(container.textContent).toBe("Renamed");

    render("Renamed", ["a", "b", "c"], "second");
    expect(screen.renders).toBe(2);
    expect(screen.props?.selectedThreadFeed).not.toBe(firstFeed);
    expect(screen.props?.selectedThreadFeed).toEqual(["a", "b", "c"]);
  });

  it("keeps a handler taken on one thread bound to that thread", () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
    const root = createRoot(document.createElement("div"));
    using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
    const render = (threadId: string, reply: string) =>
      act(() =>
        root.render(
          <ThreadScreenHost>
            <Controller title="t" feed={[]} threadId={threadId} onSendMessage={() => reply} />
          </ThreadScreenHost>,
        ),
      );

    render("a", "from a");
    const sendOnA = screen.props!.onSendMessage as () => string;
    // A send awaiting input on thread A must not run thread B's handler once B is shown.
    render("b", "from b");
    expect(sendOnA()).toBe("from a");
    const sendOnB = screen.props!.onSendMessage as () => string;
    expect(sendOnB()).toBe("from b");
  });

  it("keeps the thread screen mounted when a draft goes live with composer gestures enabled", () => {
    // # catches: switching wrapper types when the draft becomes gesture-eligible
    screen.mounts = 0;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
    const registry = AtomRegistry.make();
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    const root = createRoot(document.createElement("div"));
    using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
    const preferences = mobilePreferencesAtom as Atom.Writable<
      AsyncResult.AsyncResult<{ composerGesturesEnabled?: boolean }>
    >;
    registry.set(preferences, AsyncResult.success({ composerGesturesEnabled: true }));
    const render = (draft: boolean) =>
      act(() =>
        root.render(
          <RegistryContext.Provider value={registry}>
            <ThreadScreenHost>
              <Controller title="Thread A" feed={[]} onSendMessage={() => "sent"} draft={draft} />
            </ThreadScreenHost>
          </RegistryContext.Provider>,
        ),
      );

    render(true);
    expect(screen.props?.draftMode).toBeDefined();
    expect(screen.props?.gestureListRef).toBeUndefined();
    expect(screen.mounts).toBe(1);

    render(false);
    expect(screen.props?.draftMode).toBeUndefined();
    expect(screen.props?.gestureListRef).toBeDefined();
    expect(screen.mounts).toBe(1);
  });

  it("mounts the composer gesture viewport only after the lab is enabled", () => {
    // # catches: a default or persisted false preference that mounts the gesture viewport
    // # reaches: the live thread outlet before and after changing the device preference
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
    const registry = AtomRegistry.make();
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    const container = document.createElement("div");
    const root = createRoot(container);
    using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
    act(() =>
      root.render(
        <RegistryContext.Provider value={registry}>
          <ThreadScreenHost>
            <Controller title="Thread A" feed={[]} onSendMessage={() => "sent"} />
          </ThreadScreenHost>
        </RegistryContext.Provider>,
      ),
    );
    expect(container.querySelector("[data-gesture-viewport]")).toBeNull();
    expect(container.querySelector("h1")?.textContent).toBe("Thread A");

    const preferences = mobilePreferencesAtom as Atom.Writable<
      AsyncResult.AsyncResult<{ composerGesturesEnabled?: boolean }>
    >;
    act(() => registry.set(preferences, AsyncResult.success({ composerGesturesEnabled: true })));
    expect(container.querySelector("[data-gesture-viewport] h1")?.textContent).toBe("Thread A");

    act(() => registry.set(preferences, AsyncResult.success({ composerGesturesEnabled: false })));
    expect(container.querySelector("[data-gesture-viewport]")).toBeNull();
  });
});
