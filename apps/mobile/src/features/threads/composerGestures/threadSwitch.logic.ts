interface ThreadSwitchTrack {
  readonly threadCount: number;
  readonly width: number;
}

interface ThreadSwitchState extends ThreadSwitchTrack {
  readonly origin: number;
  readonly committed: number;
  readonly anchorDeltaX: number;
}

export function startThreadSwitch(track: ThreadSwitchTrack, origin: number): ThreadSwitchState {
  return { ...track, origin, committed: origin, anchorDeltaX: 0 };
}

export function moveThreadSwitch(
  state: ThreadSwitchState,
  _translationX: number,
): {
  readonly state: ThreadSwitchState;
  readonly destination: number;
  readonly motion: "follow" | "spring";
  readonly haptic?: "selection" | "heavy";
} {
  return { state, destination: state.origin, motion: "follow" };
}

export function threadSwitchOffset(_track: ThreadSwitchTrack, _position: number): number {
  return 0;
}

export function releaseThreadSwitch(
  state: ThreadSwitchState,
  _dragDurationMs: number,
): { readonly position: number; readonly threadIndex: number } {
  return { position: state.committed, threadIndex: state.origin };
}
