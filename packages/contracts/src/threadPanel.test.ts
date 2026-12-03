import { Schema } from "effect";
import { describe, expect, it } from "vite-plus/test";
import { ThreadPanelJson, waitingPanelIdleSince } from "./threadPanel.ts";

const decode = Schema.decodeUnknownSync(ThreadPanelJson);
const waiting = (data: Record<string, string>) =>
  decode({
    key: "vigil",
    kind: "waiting",
    source: "vigil",
    title: "Running now",
    short: "Sol fix ~9m",
    placement: { bar: true, inbox: true, order: 30 },
    updatedAt: "2026-12-03T13:00:00.000Z",
    data,
  });

describe("waitingPanelIdleSince", () => {
  // why: the shell projection and the phone must read vigil's idle form (A16) by one rule.
  // # catches: treating any waiting panel, or an "Idle" label still carrying an end time, as idle.
  it("returns startedAt only for the Idle label without an expected end", () => {
    const idle = waiting({ label: "Idle", startedAt: "2026-12-03T12:19:00.000Z" });
    expect(waitingPanelIdleSince(idle)?.toString()).toContain("2026-12-03T12:19:00");
    expect(
      waitingPanelIdleSince(
        waiting({
          label: "Idle",
          startedAt: "2026-12-03T12:19:00.000Z",
          expectEndAt: "2026-12-03T13:19:00.000Z",
        }),
      ),
    ).toBeUndefined();
    expect(
      waitingPanelIdleSince(waiting({ label: "Sol fix", startedAt: "2026-12-03T12:19:00.000Z" })),
    ).toBeUndefined();
  });
});
