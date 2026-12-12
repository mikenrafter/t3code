import type { OrchestrationV2ProviderTurn } from "@t3tools/contracts";
import { CONTEXT_DIVIDER_TOKENS } from "./contextUsageHistory.ts";

export interface ContextUsageDivider {
  readonly id: string;
  readonly createdAt: string;
  readonly tokens: number;
}

export function deriveContextUsageDividers(
  turns: ReadonlyArray<OrchestrationV2ProviderTurn>,
): ReadonlyArray<ContextUsageDivider> {
  const samples = turns
    .flatMap((turn) =>
      (turn.contextUsageHistory ?? (turn.tokenUsage === undefined ? [] : [turn.tokenUsage])).map(
        (sample, index) => ({
          ...sample,
          reset: "reset" in sample && sample.reset === true,
          providerThreadId: turn.providerThreadId,
          id: `${turn.id}:${index}`,
        }),
      ),
    )
    .sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt));
  const previousBands = new Map<string, number>();
  const dividers: ContextUsageDivider[] = [];
  for (const sample of samples) {
    const band = Math.floor(sample.usedTokens / CONTEXT_DIVIDER_TOKENS);
    const previous = previousBands.get(sample.providerThreadId) ?? 0;
    if (!sample.reset) {
      for (let crossed = previous + 1; crossed <= band; crossed += 1) {
        const tokens = crossed * CONTEXT_DIVIDER_TOKENS;
        dividers.push({
          id: `context:${sample.id}:${tokens}`,
          tokens,
          createdAt: sample.updatedAt,
        });
      }
    }
    previousBands.set(sample.providerThreadId, band);
  }
  return dividers;
}
