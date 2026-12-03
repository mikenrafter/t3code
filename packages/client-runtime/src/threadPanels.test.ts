import { describe, expect, it } from "vite-plus/test";
import { orderThreadPanels, threadPanelAge, threadPanelIsIdle } from "./threadPanels.ts";

describe("thread panel presentation", () => {
  // why: the sheet keeps panels hidden from the bar, and ties have a stable key order.
  // # catches: sorting by arrival order or filtering hidden panels out of the sheet.
  it("orders written and populated derived panels, keeping each one's bar placement", () => {
    const written = [
      { key: "vigil", placement: { order: 30, bar: true } },
      { key: "review", placement: { order: 20, bar: false } },
      { key: "estimate", placement: { order: 20, bar: true } },
    ];
    const entries = orderThreadPanels(written, { openQuestionCount: 1, workQueueItemCount: 1 });
    expect(entries.map((entry) => entry.key)).toEqual([
      "questions",
      "estimate",
      "review",
      "work-queue",
      "vigil",
    ]);
    expect(entries.filter((entry) => entry.bar).map((entry) => entry.key)).toEqual([
      "questions",
      "estimate",
      "work-queue",
      "vigil",
    ]);
    expect(orderThreadPanels([], { openQuestionCount: 0, workQueueItemCount: 0 })).toEqual([]);
  });

  // why: a run that is waiting still counts as active, and an unused thread is idle.
  // # catches: treating an absent runtime as active or treating waiting as complete.
  it("uses the inbox run activity predicate", () => {
    expect(threadPanelIsIdle(null)).toBe(true);
    expect(threadPanelIsIdle({ status: "completed" })).toBe(true);
    expect(threadPanelIsIdle({ status: "waiting" })).toBe(false);
  });

  // why: labels should advance at exact minute and hour boundaries.
  // # catches: rounding to the nearest minute or showing 60 minutes.
  it("computes age units without rounding up", () => {
    expect(threadPanelAge(0, 59_999)).toEqual({ unit: "just-now" });
    expect(threadPanelAge(0, 60_000)).toEqual({ unit: "minutes", count: 1 });
    expect(threadPanelAge(0, 3_599_999)).toEqual({ unit: "minutes", count: 59 });
    expect(threadPanelAge(0, 3_600_000)).toEqual({ unit: "hours", count: 1 });
  });
});
