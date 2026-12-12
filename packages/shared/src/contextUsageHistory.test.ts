import { describe, expect, it } from "vite-plus/test";
import {
  NodeId,
  ProviderThreadId,
  ProviderTurnId,
  type OrchestrationV2ProviderTurn,
} from "@t3tools/contracts";
import { retainContextUsageHistory } from "./contextUsageHistory.ts";
import { deriveContextUsageDividers } from "./contextUsageDividers.ts";

function turn(
  tokens: number,
  second: number,
  id = "turn-1",
  provider = "main",
): OrchestrationV2ProviderTurn {
  return {
    id: ProviderTurnId.make(id),
    providerThreadId: ProviderThreadId.make(provider),
    nodeId: NodeId.make("node"),
    runAttemptId: null,
    nativeTurnRef: null,
    ordinal: 1,
    status: "running",
    startedAt: null,
    completedAt: null,
    tokenUsage: {
      usedTokens: tokens,
      updatedAt: `2026-12-11T00:00:${String(second).padStart(2, "0")}.000Z`,
    },
  };
}

describe("context dividers", () => {
  // why: a live turn can cross several boundaries; updates in one band must not move its line.
  // proves: CLAIM(context-history)
  // catches: retaining only the most recent report erases the 100k crossing timestamp.
  it("keeps the first report in each band and survives a terminal update without usage", () => {
    let saved = retainContextUsageHistory(turn(99_999, 0));
    for (const [tokens, second] of [
      [100_000, 1],
      [149_000, 2],
      [299_999, 3],
    ] as const) {
      saved = retainContextUsageHistory(turn(tokens, second), saved);
    }
    saved = retainContextUsageHistory(
      { ...turn(0, 4), tokenUsage: undefined, status: "completed" },
      saved,
    );
    expect(
      deriveContextUsageDividers([saved]).map(({ tokens, createdAt }) => [tokens, createdAt]),
    ).toEqual([
      [100_000, "2026-12-11T00:00:01.000Z"],
      [200_000, "2026-12-11T00:00:03.000Z"],
    ]);
    expect(saved.contextUsageHistory).toHaveLength(3);
  });

  // why: compaction must rearm a boundary even when the first post-compaction report has the same band as before.
  // catches: ignoring reset samples loses the second 100k crossing.
  it("rearms crossings after compaction within one turn", () => {
    let saved = retainContextUsageHistory(turn(120_000, 1));
    saved = retainContextUsageHistory(
      {
        ...saved,
        contextUsageHistory: [
          ...saved.contextUsageHistory!,
          { usedTokens: 30_000, updatedAt: "2026-12-11T00:00:02.000Z", reset: true },
        ],
      },
      saved,
    );
    saved = retainContextUsageHistory(turn(120_000, 3), saved);
    saved = retainContextUsageHistory(turn(305_000, 4), saved);
    expect(deriveContextUsageDividers([saved]).map(({ tokens }) => tokens)).toEqual([
      100_000, 100_000, 200_000, 300_000,
    ]);
  });

  // why: retries and delayed provider reports must not duplicate or relocate already shown boundaries.
  // proves: CLAIM(context-history)
  // catches: appending every report makes same-band tool updates grow the history.
  it("ignores stale and repeated reports and bounds same-band history growth", () => {
    let saved = retainContextUsageHistory(turn(110_000, 10));
    for (let second = 11; second < 59; second += 1)
      saved = retainContextUsageHistory(turn(150_000, second), saved);
    saved = retainContextUsageHistory(turn(250_000, 2), saved);
    saved = retainContextUsageHistory(turn(110_000, 10), saved);
    expect(saved.contextUsageHistory).toEqual([
      { usedTokens: 110_000, updatedAt: "2026-12-11T00:00:10.000Z" },
    ]);
    expect(deriveContextUsageDividers([saved]).map(({ tokens }) => tokens)).toEqual([100_000]);
  });

  // why: turns share a provider session's context, whereas a new session starts its own sequence.
  // catches: resetting the count on every turn produces duplicate 100k lines.
  it("joins turns chronologically while keeping provider sessions independent", () => {
    expect(
      deriveContextUsageDividers([
        turn(210_000, 5, "later"),
        turn(130_000, 3, "other", "second-session"),
        turn(150_000, 2, "earlier"),
        turn(99_999, 1, "initial"),
      ]).map(({ tokens, createdAt }) => [tokens, createdAt]),
    ).toEqual([
      [100_000, "2026-12-11T00:00:02.000Z"],
      [100_000, "2026-12-11T00:00:03.000Z"],
      [200_000, "2026-12-11T00:00:05.000Z"],
    ]);
  });

  // why: providers can emit two reports during one clock tick; the second can cross a boundary.
  // catches: requiring a strictly later timestamp silently loses the only 100k report.
  it("retains a crossing when reports share a timestamp", () => {
    const before = retainContextUsageHistory(turn(99_999, 1));
    const crossed = retainContextUsageHistory(turn(100_000, 1), before);
    expect(deriveContextUsageDividers([crossed]).map(({ tokens }) => tokens)).toEqual([100_000]);
    expect(crossed.contextUsageHistory).toHaveLength(2);
  });
});
