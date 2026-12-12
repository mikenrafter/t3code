import { expect, it } from "vite-plus/test";
import { insertContextDividers } from "./context-dividers";

// why: loading a partial history must not place old crossings at the top of the loaded page.
// catches: prepending every historical marker shows a boundary from before the loaded conversation.
it("positions boundaries between rows and omits unloaded history", () => {
  const feed = [
    { type: "pending-fold" as const, id: "a", messageId: "a", createdAt: "2026-12-11T00:00:02Z" },
    { type: "pending-fold" as const, id: "b", messageId: "b", createdAt: "2026-12-11T00:00:04Z" },
  ];
  expect(
    insertContextDividers(feed, [
      { id: "old", tokens: 100_000, createdAt: "2026-12-11T00:00:01Z" },
      { id: "visible", tokens: 200_000, createdAt: "2026-12-11T00:00:03Z" },
      { id: "live", tokens: 300_000, createdAt: "2026-12-11T00:00:05Z" },
    ]).map(({ id }) => id),
  ).toEqual(["a", "visible", "b", "live"]);
});
