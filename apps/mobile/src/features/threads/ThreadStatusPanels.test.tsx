import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vite-plus/test";

import type { ThreadPanel } from "@t3tools/contracts";
import { ThreadStatusPanels } from "./ThreadStatusPanels";

const native = vi.hoisted(() => ({
  webView: vi.fn(),
  removeAlert: vi.fn(),
}));

vi.mock("gt-react-native", () => ({
  useGT:
    () =>
    (message: string, values: Record<string, unknown> = {}) =>
      message.replace(/\{(\w+)\}/g, (token, key: string) => String(values[key] ?? token)),
}));
vi.mock("react-native", () => ({
  Alert: { alert: native.removeAlert },
  Keyboard: { dismiss: vi.fn() },
  Pressable: ({
    accessibilityLabel,
    children,
    onPress,
    onLongPress,
    testID,
    style,
  }: {
    accessibilityLabel?: string;
    children?: ReactNode;
    onPress?: () => void;
    onLongPress?: () => void;
    testID?: string;
    style?: React.CSSProperties;
  }) => (
    <div
      data-pressable
      data-testid={testID}
      aria-label={accessibilityLabel}
      onClick={onPress}
      onDoubleClick={onLongPress}
      style={style}
    >
      {children}
    </div>
  ),
  Modal: ({ children }: { children: ReactNode }) => <section>{children}</section>,
  ScrollView: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("react-native-webview", () => ({
  WebView: (props: unknown) => {
    native.webView(props);
    return <div data-testid="web-view" />;
  },
}));
vi.mock("react-native-svg", () => ({
  default: () => null,
  Defs: () => null,
  LinearGradient: () => null,
  Rect: () => null,
  Stop: () => null,
  Line: () => null,
  Polygon: () => null,
  Circle: () => null,
}));
vi.mock("uniwind", () => ({
  useResolveClassNames: () => ({ backgroundColor: "#121213" }),
}));
vi.mock("../../components/ui/AppText", () => ({
  AppText: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
vi.mock("../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../components/ui/Sheet", () => ({
  Sheet: ({ title, children }: { title: string; children: ReactNode }) => (
    <section aria-label={title}>{children}</section>
  ),
}));
vi.mock("../../components/ui/useBarInset", () => ({ useSheetContentBottomInset: () => 18 }));
vi.mock("../../lib/appState", () => ({ useAppActive: () => false }));
vi.mock("./ThreadQuestionAndWorkQueue", () => ({ WorkQueueRows: () => null }));

const thread = { environmentId: EnvironmentId.make("local"), threadId: ThreadId.make("thread") };
const updatedAt = DateTime.makeUnsafe("2026-12-03T10:00:00Z");
const review: ThreadPanel = {
  key: "review",
  kind: "review",
  placement: { bar: false, inbox: false, order: 40 },
  title: "Open review",
  source: "review-ledger",
  short: "R1 meets bar",
  data: { axes: ["Quality"], bar: [8], rounds: [{ name: "R1", scores: [8] }], open: 0 },
  updatedAt,
  html: { path: "/tmp/review.html" },
};
const estimate: ThreadPanel = {
  key: "estimate",
  kind: "estimate",
  placement: { bar: true, inbox: true, order: 10 },
  title: "APK estimate",
  source: "agentpace",
  short: "APK",
  data: {
    startedAt: updatedAt,
    p50At: updatedAt,
    p80At: updatedAt,
    nowPhase: "Phase-marker",
    behindS: 720,
  },
  updatedAt,
};

function renderPanels() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  return {
    render(
      written: readonly ThreadPanel[],
      options: {
        viewUrl?: (target: typeof thread & { key: string }) => Promise<string>;
        canViewWritten?: boolean;
      } = {},
    ) {
      act(() =>
        root.render(
          <ThreadStatusPanels
            thread={thread}
            written={written}
            questions={[]}
            queue={undefined}
            idle={false}
            canViewWritten={options.canViewWritten ?? true}
            canRemoveWritten
            actions={
              options.viewUrl ? { viewUrl: options.viewUrl, remove: async () => {} } : undefined
            }
            canOpenQuestion={() => false}
            onOpenQuestion={() => {}}
            onJump={() => {}}
          />,
        ),
      );
    },
    container,
    press(label: string) {
      const element = container.querySelector<HTMLElement>(
        `[data-pressable][aria-label="${label}"]`,
      );
      if (!element) throw new Error(`Missing pressable ${label}`);
      element.click();
    },
    [Symbol.dispose]() {
      act(() => root.unmount());
      vi.unstubAllGlobals();
    },
  };
}

describe("thread status sheet", () => {
  // WHY: The real bar opens every card and a live replacement updates card content and order.
  // # catches: hard-coded mock-up content, stale card state, or reusing the bar filter in the sheet.
  it("opens and reconciles the native cards when panels are reordered, renamed and added", () => {
    using screen = renderPanels();
    screen.render([review, estimate]);
    expect(
      screen.container.querySelector<HTMLElement>('[data-testid="thread-status-bar"]')?.style
        .height,
    ).toBe("38px");
    expect(screen.container.textContent).not.toContain(review.short);
    act(() => screen.press("Thread status"));
    const titles = () =>
      Array.from(screen.container.querySelectorAll('section [data-testid^="thread-panel-"]')).map(
        (node) => [node.getAttribute("data-testid"), node.firstChild?.textContent],
      );
    expect(titles()).toEqual(
      [
        ["thread-panel-estimate", "APK estimate· agentpace"],
        ["thread-panel-review", "Open review· review-ledger"],
      ].map(([key, text]) => [key, expect.stringContaining(text!)]),
    );
    screen.render([
      estimate,
      { ...review, title: "Updated review", placement: { ...review.placement, order: 5 } },
      {
        ...estimate,
        key: "another",
        title: "Another estimate",
        placement: { ...estimate.placement, order: 7 },
      },
    ]);
    expect(titles().map(([key]) => key)).toEqual([
      "thread-panel-review",
      "thread-panel-another",
      "thread-panel-estimate",
    ]);
    expect(screen.container.textContent).toContain("Updated review");
    expect(screen.container.textContent).toContain("Another estimate");
  });

  // WHY: The signed-off sheet shows plain bordered cards and one estimate value line (v8 .pc, .val).
  // # catches: a coloured left stripe, a separate phase or behind line, or a text-link Full view.
  it("draws neutral cards with a one-line estimate and a pill Full view button", () => {
    using screen = renderPanels();
    screen.render([estimate, review], { viewUrl: async () => "https://relay.example/view" });
    act(() => screen.press("Thread status"));
    const card = screen.container.querySelector<HTMLElement>(
      '[data-testid="thread-panel-estimate"]',
    )!;
    expect(card.style.borderLeftWidth).toBe("");
    expect(card.textContent).toContain("· 80% by");
    expect(card.textContent).toContain("· 12 min behind");
    expect(card.textContent).not.toContain("Phase-marker");
    const button = screen.container.querySelector<HTMLElement>(
      '[aria-label="Full view: Open review"]',
    )!;
    expect(button.style.backgroundColor).toBe("rgb(38, 38, 42)");
  });

  // WHY: Full view asks for a per-panel signed URL and withholds its control on linked threads.
  // # catches: WebView source using the stored filesystem path, or allowing its signed permit to change.
  it("opens only the signed document and closes back to the status sheet", async () => {
    using screen = renderPanels();
    const uri = "https://relay.example/api/threads/thread/panels/review/view?permit=valid";
    const viewUrl = vi.fn(async () => uri);
    screen.render([review], { viewUrl, canViewWritten: false });
    act(() => screen.press("Thread status"));
    expect(screen.container.querySelector('[aria-label="Full view: Open review"]')).toBeNull();
    screen.render([review], { viewUrl });
    await act(async () => screen.press("Full view: Open review"));
    expect(viewUrl).toHaveBeenCalledExactlyOnceWith({ ...thread, key: "review" });
    const input = native.webView.mock.lastCall?.[0];
    expect(input?.source).toEqual({ uri });
    expect(input?.onMessage).toBeUndefined();
    expect(input?.onShouldStartLoadWithRequest({ url: uri + "#section" })).toBe(true);
    expect(input?.onShouldStartLoadWithRequest({ url: uri.replace("valid", "altered") })).toBe(
      false,
    );
    act(() => screen.press("Close"));
    expect(screen.container.querySelector('[data-testid="web-view"]')).toBeNull();
    expect(screen.container.querySelector('section[aria-label="Thread status"]')).not.toBeNull();
  });
});
