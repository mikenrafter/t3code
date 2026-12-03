export interface ThreadSwitchTrack {
  readonly threadIds: readonly string[];
  readonly width: number;
}

interface ThreadSwitchState extends ThreadSwitchTrack {
  readonly originId: string;
  readonly origin: number;
  readonly startedAt: number;
  readonly committedId: string;
  readonly committed: number;
  readonly anchorDeltaX: number;
}

export function startThreadSwitch(
  track: ThreadSwitchTrack,
  originId: string,
  startedAt: number,
): ThreadSwitchState {
  "worklet";
  const origin = track.threadIds.indexOf(originId);
  return {
    ...track,
    originId,
    origin,
    startedAt,
    committedId: originId,
    committed: origin,
    anchorDeltaX: 0,
  };
}

export function rebaseThreadSwitch(
  state: ThreadSwitchState,
  track: ThreadSwitchTrack,
): ThreadSwitchState {
  "worklet";
  const origin = track.threadIds.indexOf(state.originId);
  const selected = track.threadIds.indexOf(state.committedId);
  const committed =
    selected < 0 || origin < 0
      ? origin
      : selected + Math.floor(state.committed / state.threadIds.length) * track.threadIds.length;
  return {
    ...state,
    ...track,
    origin,
    committed,
    committedId: selected < 0 || origin < 0 ? state.originId : state.committedId,
  };
}

export function moveThreadSwitch(
  state: ThreadSwitchState,
  translationX: number,
): {
  readonly state: ThreadSwitchState;
  readonly destination: number;
  readonly motion: "follow" | "spring";
  readonly haptic?: "selection" | "heavy";
} {
  "worklet";
  const count = state.threadIds.length;
  if (count < 2 || state.origin < 0 || state.width <= 0) {
    return { state, destination: state.origin, motion: "follow" };
  }
  const delta = (state.anchorDeltaX - translationX) / state.width;
  if (Math.abs(delta) * 4 <= 0.55) {
    return { state, destination: state.committed + delta, motion: "follow" };
  }
  const committed = state.committed + Math.sign(delta);
  const committedId = state.threadIds[threadIndex(committed, count)] ?? state.originId;
  return {
    state: { ...state, committed, committedId, anchorDeltaX: translationX },
    destination: committed,
    motion: "spring",
    haptic:
      Math.floor(committed / count) === Math.floor(state.committed / count) ? "selection" : "heavy",
  };
}

export const THREAD_LOOP_GAP = 84;

export function threadIndex(position: number, count: number): number {
  "worklet";
  return ((position % count) + count) % count;
}

export function threadSwitchOffset(track: ThreadSwitchTrack, position: number): number {
  "worklet";
  const count = track.threadIds.length;
  if (count < 2) return position * track.width;
  const base = Math.floor(position);
  const loop = Math.floor(base / count);
  const crossesLoop = threadIndex(base, count) === count - 1;
  return position * track.width + (loop + (crossesLoop ? position - base : 0)) * THREAD_LOOP_GAP;
}

export function releaseThreadSwitch(
  state: ThreadSwitchState,
  releasedAt: number,
): { readonly position: number; readonly threadId: string } {
  "worklet";
  const delta = state.committed - state.origin;
  if (releasedAt - state.startedAt >= 500 || Math.abs(delta) <= 1) {
    return { position: state.committed, threadId: state.committedId };
  }
  const position = state.origin + Math.sign(delta);
  return {
    position,
    threadId: state.threadIds[threadIndex(position, state.threadIds.length)] ?? state.originId,
  };
}
