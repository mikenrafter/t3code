// Logs feed scroll jumps the reader did not make, with what the list was doing, so a
// snap to the bottom can be traced from an exported device log. Costs one comparison
// per scroll event; the context is only built when a jump is reported.

const JUMP_PX = 150;
const RECENT_MS = 1_000;
const REPORT_GAP_MS = 500;
const SIZE_CHANGES_KEPT = 6;

export interface FeedJumpSizeChange {
  readonly key: string;
  readonly type: string;
  readonly from: number;
  readonly to: number;
}

export function createFeedJumpTrace(
  report: (line: string) => void = (line) => console.info(line),
  now: () => number = () => performance.now(),
) {
  let readerScrolling = false;
  let momentum = false;
  let lastScroll: number | undefined;
  let lastScope: string | undefined;
  let lastReportAt = Number.NEGATIVE_INFINITY;
  let lastProgrammatic: { readonly cause: string; readonly at: number } | undefined;
  const sizeChanges: Array<FeedJumpSizeChange & { readonly at: number }> = [];

  return {
    dragStart: () => {
      readerScrolling = true;
    },
    dragEnd: () => {
      readerScrolling = false;
    },
    momentumStart: () => {
      momentum = true;
    },
    momentumEnd: () => {
      momentum = false;
    },
    /** Marks a scroll the app starts itself, such as a jump to a message. */
    programmatic: (cause: string) => {
      lastProgrammatic = { cause, at: now() };
    },
    sizeChanged: (change: FeedJumpSizeChange) => {
      sizeChanges.push({ ...change, at: now() });
      if (sizeChanges.length > SIZE_CHANGES_KEPT) sizeChanges.shift();
    },
    /** `scope` names the thread; a different thread starts a fresh trace. */
    scrolled: (scope: string, offset: number, context: () => Record<string, unknown>) => {
      if (scope !== lastScope) {
        lastScope = scope;
        lastScroll = undefined;
        sizeChanges.length = 0;
        lastProgrammatic = undefined;
      }
      const previous = lastScroll;
      lastScroll = offset;
      if (previous === undefined || readerScrolling || momentum) return;
      if (Math.abs(offset - previous) < JUMP_PX) return;
      const at = now();
      if (at - lastReportAt < REPORT_GAP_MS) return;
      lastReportAt = at;
      const recent = (since: number) => at - since <= RECENT_MS;
      report(
        `[feed-jump] ${JSON.stringify({
          from: Math.round(previous),
          to: Math.round(offset),
          delta: Math.round(offset - previous),
          programmatic:
            lastProgrammatic && recent(lastProgrammatic.at) ? lastProgrammatic.cause : null,
          resized: sizeChanges
            .filter((change) => recent(change.at))
            .map(({ key, type, from, to }) => ({
              key,
              type,
              from: Math.round(from),
              to: Math.round(to),
            })),
          ...context(),
        })}`,
      );
    },
  };
}

export type FeedJumpTrace = ReturnType<typeof createFeedJumpTrace>;
