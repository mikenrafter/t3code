import { describe, expect, it } from "vite-plus/test";

import { orderThreadPanels } from "@t3tools/client-runtime/thread-panels";

import { isPanelViewNavigation, radarPoint } from "./panels.logic";

describe("thread panels", () => {
  // WHY: The card and bar order must follow live placement data and keep hidden cards in the sheet.
  // # catches: fixture order, filtering out unpinned panels everywhere, or misplacing derived panels.
  it("orders a changed panel set around the two derived cards", () => {
    const estimate = {
      kind: "estimate" as const,
      key: "agentpace",
      placement: { order: 10, bar: true },
    };
    const waiting = { kind: "waiting" as const, key: "vigil", placement: { order: 30, bar: true } };
    const review = { kind: "review" as const, key: "review", placement: { order: 5, bar: false } };
    const derived = { openQuestionCount: 2, workQueueItemCount: 6 };
    expect(orderThreadPanels([waiting, estimate], derived).map(({ key }) => key)).toEqual([
      "questions",
      "agentpace",
      "work-queue",
      "vigil",
    ]);
    expect(
      orderThreadPanels(
        [waiting, review, { ...estimate, placement: { order: 50, bar: true } }],
        derived,
      ).map(({ key }) => key),
    ).toEqual(["questions", "review", "work-queue", "vigil", "agentpace"]);
  });

  // WHY: Radars use the axis count and a radius of size / 2 - 2, with the first axis at twelve o'clock.
  // # catches: hard-coded five-axis geometry or stretching the 20px glyph to its border.
  it("plots the same scores at the mock-up's angles at both sizes", () => {
    expect(radarPoint(20, 4, 0, 10).map(Math.round)).toEqual([10, 2]);
    expect(radarPoint(96, 4, 1, 5).map(Math.round)).toEqual([71, 48]);
    expect(radarPoint(96, 2, 1, 5).map(Math.round)).toEqual([48, 71]);
  });

  // WHY: Only the authorized thread/key route can load in the panel WebView.
  // # catches: prefix matching, trusting a local file path, or allowing a different panel on the same host.
  it("allows same-page anchors and rejects navigation to other resources", () => {
    const uri = "https://relay.example/api/threads/thread%2F1/panels/review/view?grant=abc";
    expect(isPanelViewNavigation(uri, uri)).toBe(true);
    expect(isPanelViewNavigation(uri, uri + "#findings")).toBe(true);
    expect(
      [
        uri.replace("/view", "/view/extra"),
        uri.replace("grant=abc", "grant=other"),
        uri.replace("review", "vigil"),
        uri.replace("relay.example", "other.example"),
        "file:///tmp/review.html",
        "data:text/html,hi",
      ].map((destination) => isPanelViewNavigation(uri, destination)),
    ).toEqual(Array(6).fill(false));
  });
});
