import * as DateTime from "effect/DateTime";
import { act, type CSSProperties, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vite-plus/test";

import type { ThreadPanelShell } from "@t3tools/contracts";
import { ThreadInboxPanels } from "./ThreadInboxPanels";

vi.mock("gt-react-native", () => ({
  useGT: () => (message: string) => message,
}));
vi.mock("react-native", () => ({
  View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("react-native-svg", () => ({
  default: () => null,
  Line: () => null,
  Polygon: () => null,
  Circle: () => null,
  Rect: () => null,
}));
vi.mock("../../components/ui/AppText", () => ({
  AppText: ({ children, style }: { children: ReactNode; style?: CSSProperties }) => (
    <span style={style}>{children}</span>
  ),
}));

const updatedAt = DateTime.makeUnsafe("2026-12-03T10:00:00Z");
const panel = (
  kind: ThreadPanelShell["kind"],
  short: string,
  order: number,
): ThreadPanelShell => ({
  key: kind,
  kind,
  source: "test",
  short,
  placement: { bar: true, inbox: true, order },
  updatedAt,
});

function inboxLines(status: "running" | "idle") {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() =>
    root.render(
      <ThreadInboxPanels
        thread={
          {
            runtime: { status },
            panels: [panel("estimate", "Fresh APK", 10), panel("waiting", "Sol fix", 30)],
          } as never
        }
        queue={{ done: 3, total: 6 }}
      />,
    ),
  );
  const lines = Array.from(container.querySelectorAll("span")).map(
    (node) => [node.textContent, node.style.color] as const,
  );
  act(() => root.unmount());
  vi.unstubAllGlobals();
  return lines;
}

describe("thread inbox panel line", () => {
  // WHY: The idle line is a single faint colour and the wait item reads Idle (spec A16).
  // # catches: a running short form on a stopped thread, or accent colours on an idle row.
  it("fades the whole line and replaces the wait item with Idle when the thread is idle", () => {
    expect(inboxLines("idle")).toEqual([
      ["⏱ Fresh APK", "rgb(109, 109, 115)"],
      ["☑ 3/6", "rgb(109, 109, 115)"],
      ["◌ Idle", "rgb(109, 109, 115)"],
    ]);
    expect(inboxLines("running")).toEqual([
      ["⏱ Fresh APK", "rgb(245, 180, 0)"],
      ["☑ 3/6", "rgb(79, 209, 165)"],
      ["● Sol fix", "rgb(110, 168, 255)"],
    ]);
  });
});
