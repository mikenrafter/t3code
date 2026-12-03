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

export const COMPOSER_HOLD_MS = 200;
const PLAIN_DRAG_MS = 4000;

export function updateComposerGesture(
  session: ComposerGestureSession,
  input: ComposerGestureInput,
  context: ComposerGestureContext,
): {
  readonly session: ComposerGestureSession;
  readonly handling: "native" | "gesture";
  readonly effects: readonly ComposerGestureEffect[];
} {
  "worklet";
  const native = {
    session: initialComposerGestureSession,
    handling: "native",
    effects: [],
  } as const;
  if (!context.enabled || context.focused) return native;

  const { press, plainDragUntil } = session;
  const effects: ComposerGestureEffect[] = [];
  let next = session;
  if (input.type === "down") {
    const quick = plainDragUntil !== null && input.at < plainDragUntil;
    next = {
      press: { phase: "pending", downAt: input.at, quick },
      plainDragUntil: quick ? plainDragUntil : null,
    };
  } else if (input.type === "cancel") {
    return { ...native, session: { ...session, press: { phase: "idle" } } };
  } else if (input.type === "up") {
    if (press.phase === "idle") return { ...native, session };
    if (press.phase === "scrub" || press.phase === "switch") {
      effects.push(press.phase === "scrub" ? "end-scrub" : "end-switch");
      next = { press: { phase: "idle" }, plainDragUntil: input.at + PLAIN_DRAG_MS };
    } else {
      effects.push("focus");
      next = initialComposerGestureSession;
    }
  } else if (
    input.type === "hold" &&
    press.phase === "pending" &&
    !press.quick &&
    input.at - press.downAt >= COMPOSER_HOLD_MS
  ) {
    next = { ...session, press: { phase: "armed" } };
    effects.push("medium");
  } else if (input.type === "move") {
    const distance = Math.hypot(input.translationX, input.translationY);
    if (press.phase === "pending" && distance > 8) {
      if (!press.quick) return { ...native, session: { ...session, press: { phase: "idle" } } };
      next = { ...session, press: { phase: "armed" } };
      effects.push("medium");
    }
    if (next.press.phase === "armed" && distance > 12) {
      if (Math.abs(input.translationX) >= Math.abs(input.translationY)) {
        next = { ...session, press: { phase: "switch" } };
        effects.push({ type: "start-switch", at: input.at });
      } else if (input.translationY < 0) {
        next = { ...session, press: { phase: "scrub" } };
        effects.push("start-scrub");
      }
    }
  }
  return {
    session: next,
    handling: press.phase === "idle" && next.press.phase === "idle" ? "native" : "gesture",
    effects,
  };
}
