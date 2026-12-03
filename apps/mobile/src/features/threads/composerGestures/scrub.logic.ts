export interface ScrubRow {
  readonly id: string;
  readonly kind: "user" | "answer" | "agent" | "tool";
}

export interface VerticalBounds {
  readonly top: number;
  readonly bottom: number;
}

export interface VisibleRow extends VerticalBounds {
  readonly index: number;
}

interface ScrubRange {
  readonly first: number;
  readonly stop: number;
  readonly end: number;
  readonly requestOlderHistory?: true;
}

export interface ScrubState {
  readonly rows: readonly ScrubRow[];
  readonly range: ScrubRange;
  readonly selectedId: string | undefined;
  readonly step: number;
  readonly carry: number;
  readonly holdingStop: boolean;
}

export function isOwnCheckIn(row: ScrubRow | undefined): boolean {
  "worklet";
  return row?.kind === "user" || row?.kind === "answer";
}

export function findScrubRange(
  rows: readonly ScrubRow[],
  measuredRows: readonly VisibleRow[],
  viewport: VerticalBounds,
  hasOlderHistory = false,
): ScrubRange | null {
  "worklet";
  const middle = (viewport.top + viewport.bottom) / 2;
  let oldest = rows.length;
  let newest = -1;
  let first = -1;
  let nearest = Infinity;
  for (const row of measuredRows) {
    const entry = rows[row.index];
    if (!entry || row.bottom <= viewport.top || row.top >= viewport.bottom) continue;
    oldest = Math.min(oldest, row.index);
    newest = Math.max(newest, row.index);
    const distance = Math.abs((row.top + row.bottom) / 2 - middle);
    if (entry.kind !== "tool" && distance < nearest) {
      nearest = distance;
      first = row.index;
    }
  }
  if (newest < 0) return null;

  let stop = oldest;
  while (stop > 0 && !isOwnCheckIn(rows[stop])) stop -= 1;
  let end = newest;
  while (end + 1 < rows.length && !isOwnCheckIn(rows[end + 1])) end += 1;
  if (first < 0) {
    for (const row of measuredRows) {
      if (row.index < stop || row.index > end || rows[row.index]?.kind === "tool") continue;
      const distance = Math.abs((row.top + row.bottom) / 2 - middle);
      if (distance < nearest) {
        first = row.index;
        nearest = distance;
      }
    }
    if (first < 0)
      first = rows.findIndex((row, index) => index >= stop && index <= end && row.kind !== "tool");
    if (first < 0) return null;
  }
  return hasOlderHistory && !isOwnCheckIn(rows[stop])
    ? { stop, first, end, requestOlderHistory: true }
    : { stop, first, end };
}

function olderCost(row: ScrubRow | undefined, atStart: boolean): number {
  "worklet";
  return !atStart && isOwnCheckIn(row) ? 2 : 1;
}

export function startScrub(
  rows: readonly ScrubRow[],
  range: ScrubRange,
  fingerRoom: number,
): ScrubState {
  "worklet";
  let units = 0;
  let from = range.first;
  for (let index = from - 1; index >= range.stop; index -= 1) {
    if (rows[index]?.kind === "tool") continue;
    units += olderCost(rows[from], from === range.first);
    from = index;
  }
  const step = Math.max(10, Math.min(26, (fingerRoom * 0.6) / Math.max(1, units)));
  return { rows, range, selectedId: rows[range.first]?.id, step, carry: 0, holdingStop: false };
}

export function rebaseScrub(state: ScrubState, rows: readonly ScrubRow[]): ScrubState {
  "worklet";
  const { range } = state;
  const stop = rows.findIndex((row) => row.id === state.rows[range.stop]?.id);
  const first = rows.findIndex((row) => row.id === state.rows[range.first]?.id);
  const end = rows.findIndex((row) => row.id === state.rows[range.end]?.id);
  if (stop < 0 || first < stop || end < first || !rows.some((row) => row.id === state.selectedId)) {
    return state;
  }
  return { ...state, rows, range: { ...range, stop, first, end } };
}

export function moveScrub(
  state: ScrubState,
  deltaTowardOlder: number,
): {
  readonly state: ScrubState;
  readonly steps: readonly { readonly messageId: string; readonly haptic: "selection" | "rigid" }[];
} {
  "worklet";
  const { rows, range, step } = state;
  let selected = rows.findIndex((row) => row.id === state.selectedId);
  let carry = state.carry + deltaTowardOlder;
  const steps: { messageId: string; haptic: "selection" | "rigid" }[] = [];
  let holdingStop = state.holdingStop;

  while (carry !== 0 && selected >= 0) {
    const direction = carry > 0 ? -1 : 1;
    let target = selected + direction;
    while (target >= range.stop && target <= range.end && rows[target]?.kind === "tool") {
      target += direction;
    }
    const row = rows[target];
    if (!row || target < range.stop || target > range.end) {
      holdingStop = direction === -1;
      carry = 0;
      break;
    }
    const cost =
      direction === -1 ? step * olderCost(rows[selected], selected === range.first) : step / 1.5;
    if (Math.abs(carry) < cost) break;
    selected = target;
    holdingStop = target === range.stop;
    carry += direction * cost;
    steps.push({ messageId: row.id, haptic: isOwnCheckIn(row) ? "rigid" : "selection" });
  }

  return { state: { ...state, selectedId: rows[selected]?.id, carry, holdingStop }, steps };
}

export function scrubScrollDelta(
  viewport: VerticalBounds,
  selected: VerticalBounds,
  previewBottom?: number,
): number {
  "worklet";
  const inset = (viewport.bottom - viewport.top) * 0.15;
  const top = Math.max(
    viewport.top + inset,
    previewBottom === undefined ? -Infinity : previewBottom + 8,
  );
  const bottom = viewport.bottom - inset;
  if (selected.top < top) return selected.top - top;
  return Math.max(0, Math.min(selected.bottom - bottom, selected.top - top));
}
