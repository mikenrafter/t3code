interface ComposerGestureContext {
  readonly enabled?: boolean;
  readonly focused: boolean;
}

type ComposerGestureInput =
  | { readonly type: "down" | "hold" | "up" | "cancel"; readonly at: number }
  | {
      readonly type: "move";
      readonly at: number;
      readonly translationX: number;
      readonly translationY: number;
    };

type ComposerGesturePress =
  | { readonly phase: "idle" }
  | { readonly phase: "pending"; readonly downAt: number; readonly quick: boolean }
  | { readonly phase: "armed" }
  | { readonly phase: "scrub" | "switch" };

interface ComposerGestureSession {
  readonly press: ComposerGesturePress;
  readonly plainDragUntil: number | null;
}

type ComposerGestureEffect =
  | "focus"
  | "medium"
  | "start-scrub"
  | { readonly type: "start-switch"; readonly at: number }
  | "end-scrub"
  | "end-switch";

export const initialComposerGestureSession: ComposerGestureSession = {
  press: { phase: "idle" },
  plainDragUntil: null,
};

export function updateComposerGesture(
  session: ComposerGestureSession,
  _input: ComposerGestureInput,
  _context: ComposerGestureContext,
): {
  readonly session: ComposerGestureSession;
  readonly handling: "native" | "gesture";
  readonly effects: readonly ComposerGestureEffect[];
} {
  return { session, handling: "native", effects: [] };
}
