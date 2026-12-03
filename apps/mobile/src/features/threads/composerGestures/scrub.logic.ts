export interface ScrubRow {
  readonly id: string;
  readonly kind: "user" | "answer" | "agent" | "tool";
}

interface VerticalBounds {
  readonly top: number;
  readonly bottom: number;
}

interface VisibleRow extends VerticalBounds {
  readonly index: number;
}

interface ScrubRange {
  readonly first: number;
  readonly stop: number;
  readonly end: number;
  readonly requestOlderHistory?: true;
}

interface ScrubState {
  readonly rows: readonly ScrubRow[];
  readonly range: ScrubRange;
  readonly selectedId: string | undefined;
  readonly step: number;
  readonly carry: number;
  readonly holdingStop: boolean;
}

export function findScrubRange(
  _rows: readonly ScrubRow[],
  _measuredRows: readonly VisibleRow[],
  _viewport: VerticalBounds,
  _hasOlderHistory = false,
): ScrubRange | null {
  return null;
}

export function startScrub(
  rows: readonly ScrubRow[],
  range: ScrubRange,
  _fingerRoom: number,
): ScrubState {
  return { rows, range, selectedId: rows[range.first]?.id, step: 0, carry: 0, holdingStop: false };
}

export function rebaseScrub(state: ScrubState, _rows: readonly ScrubRow[]): ScrubState {
  return state;
}

export function moveScrub(
  state: ScrubState,
  _deltaTowardOlder: number,
): {
  readonly state: ScrubState;
  readonly steps: readonly { readonly messageId: string; readonly haptic: "selection" | "rigid" }[];
} {
  return { state, steps: [] };
}

export function scrubScrollDelta(
  _viewport: VerticalBounds,
  _selected: VerticalBounds,
  _previewBottom?: number,
): number {
  return 0;
}
