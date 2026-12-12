import type { ContextUsageDivider } from "@t3tools/shared/contextUsageDividers";
import type { ThreadFeedRow } from "./pending-thread-feed";

export function insertContextDividers(
  feed: ReadonlyArray<ThreadFeedRow>,
  dividers: ReadonlyArray<ContextUsageDivider>,
): ReadonlyArray<ThreadFeedRow> {
  if (dividers.length === 0 || feed.length === 0) return feed;
  const firstTime = Date.parse(feed[0]!.createdAt);
  const pending = dividers.filter((divider) => Date.parse(divider.createdAt) >= firstTime);
  const result: ThreadFeedRow[] = [];
  let index = 0;
  for (const row of feed) {
    while (
      index < pending.length &&
      Date.parse(pending[index]!.createdAt) < Date.parse(row.createdAt)
    ) {
      result.push({ ...pending[index++]!, type: "context-divider" });
    }
    result.push(row);
  }
  while (index < pending.length) result.push({ ...pending[index++]!, type: "context-divider" });
  return result;
}
