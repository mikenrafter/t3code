export type ScrubRow = "user" | "answer" | "agent" | "tool";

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
}

interface ScrubState {
  readonly rows: readonly ScrubRow[];
  readonly range: ScrubRange;
  readonly selected: number;
  readonly step: number;
  readonly carry: number;
  readonly holdingStop: boolean;
}

export function findScrubRange(
  _rows: readonly ScrubRow[],
  _measuredRows: readonly VisibleRow[],
  _viewport: VerticalBounds,
): ScrubRange | null {
  return null;
}

export function startScrub(
  rows: readonly ScrubRow[],
  range: ScrubRange,
  _fingerRoom: number,
): ScrubState {
  return { rows, range, selected: range.first, step: 0, carry: 0, holdingStop: false };
}

export function moveScrub(
  state: ScrubState,
  _deltaTowardOlder: number,
): {
  readonly state: ScrubState;
  readonly steps: readonly { readonly index: number; readonly haptic: "selection" | "rigid" }[];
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
