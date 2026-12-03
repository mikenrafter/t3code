interface ThreadSwitchTrack {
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
  _track: ThreadSwitchTrack,
): ThreadSwitchState {
  return state;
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
  _releasedAt: number,
): { readonly position: number; readonly threadId: string } {
  return { position: state.committed, threadId: state.committedId };
}
