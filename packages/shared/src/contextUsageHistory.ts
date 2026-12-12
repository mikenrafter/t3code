import type { OrchestrationV2ProviderTurn } from "@t3tools/contracts";

export const CONTEXT_DIVIDER_TOKENS = 100_000;

// CLAIM(context-history): unchanged bands retain their first timestamp; retries and stale reports
// cannot append samples [contextUsageHistory.test.ts].
export function retainContextUsageHistory(
  next: OrchestrationV2ProviderTurn,
  current?: OrchestrationV2ProviderTurn,
): OrchestrationV2ProviderTurn {
  const tokenUsage =
    current?.tokenUsage !== undefined &&
    (next.tokenUsage === undefined ||
      Date.parse(current.tokenUsage.updatedAt) > Date.parse(next.tokenUsage.updatedAt))
      ? current.tokenUsage
      : next.tokenUsage;
  let history = next.contextUsageHistory ?? current?.contextUsageHistory ?? [];
  const previous = history.at(-1);
  // ↳ CLAIM(context-history)
  if (
    tokenUsage !== undefined &&
    (previous === undefined ||
      Date.parse(tokenUsage.updatedAt) > Date.parse(previous.updatedAt) ||
      (!previous.reset && tokenUsage.updatedAt === previous.updatedAt)) &&
    (previous === undefined ||
      Math.floor(previous.usedTokens / CONTEXT_DIVIDER_TOKENS) !==
        Math.floor(tokenUsage.usedTokens / CONTEXT_DIVIDER_TOKENS))
  ) {
    history = [...history, { usedTokens: tokenUsage.usedTokens, updatedAt: tokenUsage.updatedAt }];
  }
  return {
    ...next,
    ...(tokenUsage === undefined ? {} : { tokenUsage }),
    ...(history.length === 0 ? {} : { contextUsageHistory: history }),
  };
}
