import * as Haptics from "expo-haptics";
import { createContext, use } from "react";
import { StyleSheet } from "react-native";
import {
  GestureDetector,
  GestureStateManager,
  useManualGesture,
} from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  measure,
  ReduceMotion,
  runOnJS,
  useAnimatedRef,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  type AnimatedRef,
  type SharedValue,
} from "react-native-reanimated";
import type { View } from "react-native";

import {
  COMPOSER_HOLD_MS,
  initialComposerGestureSession,
  updateComposerGesture,
} from "./session.logic";

const gestureContext = { enabled: true, focused: false } as const;
type GestureInput = Parameters<typeof updateComposerGesture>[1];

export interface ComposerPointer {
  readonly originX: number;
  readonly originY: number;
  readonly x: number;
  readonly y: number;
  readonly armed: boolean;
}

interface ComposerGestureControls {
  readonly viewport: AnimatedRef<View>;
  readonly pointer: SharedValue<ComposerPointer | null>;
  readonly cue: SharedValue<number>;
  readonly session: SharedValue<typeof initialComposerGestureSession>;
  readonly settling: SharedValue<boolean>;
  readonly onFocus: () => void;
  readonly beginScrub: (gestureId: number, composerTop: number) => void;
  readonly moveScrub: (gestureId: number, distance: number) => void;
  readonly endScrub: () => void;
  readonly beginSwitch: (at: number) => void;
  readonly moveSwitch: (x: number) => void;
  readonly endSwitch: (at: number, plainDragUntil: number | null) => void;
  readonly cancel: () => void;
}

export const ComposerGestureContext = createContext<ComposerGestureControls | null>(null);

export function useComposerGestureControls() {
  return use(ComposerGestureContext);
}

export function ComposerGestureTarget({
  controls,
  onFocus,
}: {
  readonly controls: ComposerGestureControls;
  readonly onFocus: () => void;
}) {
  const {
    viewport,
    pointer,
    cue,
    session,
    settling,
    beginScrub,
    moveScrub,
    endScrub,
    beginSwitch,
    moveSwitch,
    endSwitch,
    cancel,
  } = controls;
  const target = useAnimatedRef<View>();
  const press = useSharedValue<{
    x: number;
    y: number;
    composerTop: number;
    startY: number;
    id: number;
  } | null>(null);
  const scrubStartY = useSharedValue(0);
  const hold = useSharedValue(0);

  const dispatch = (input: GestureInput, handlerTag: number) => {
    "worklet";
    const update = updateComposerGesture(session.get(), input, gestureContext);
    session.set(update.session);
    const origin = press.get();
    for (const effect of update.effects) {
      if (effect === "medium") {
        GestureStateManager.activate(handlerTag);
        const current = pointer.get();
        if (current) pointer.set({ ...current, armed: true });
        runOnJS(armHaptic)();
      } else if (effect === "focus") {
        cue.set(0);
        runOnJS(onFocus)();
      } else if (effect === "start-scrub" && origin && input.type === "move") {
        scrubStartY.set(input.translationY);
        beginScrub(origin.id, origin.composerTop);
      } else if (typeof effect === "object") {
        beginSwitch(effect.at);
      } else if (effect === "end-scrub") {
        endScrub();
      } else if (effect === "end-switch") {
        endSwitch(input.at, update.session.plainDragUntil);
      }
    }

    if (input.type === "move" && origin) {
      const phase = update.session.press.phase;
      if (phase === "scrub") moveScrub(origin.id, scrubStartY.get() - input.translationY);
      if (phase === "switch") moveSwitch(input.translationX);
    }
    return update.handling;
  };

  const clearPress = () => {
    "worklet";
    cancelAnimation(hold);
    press.set(null);
    pointer.set(null);
  };

  const gesture = useManualGesture({
    shouldCancelWhenOutside: false,
    onTouchesDown: ({ allTouches, handlerTag }) => {
      const finger = allTouches[0];
      const screen = measure(viewport);
      const box = measure(target);
      if (!finger || allTouches.length !== 1 || settling.get() || !screen || !box) {
        GestureStateManager.fail(handlerTag);
        return;
      }
      const at = Date.now();
      const x = box.pageX - screen.pageX + finger.x;
      const y = box.pageY - screen.pageY + finger.y;
      const composerTop = box.pageY - screen.pageY;
      press.set({ x: finger.absoluteX, y: finger.absoluteY, composerTop, startY: y, id: at });
      pointer.set({ x, y, originX: x, originY: composerTop + box.height / 2, armed: false });
      dispatch({ type: "down", at }, handlerTag);
      const pending = session.get().press;
      if (pending.phase !== "pending" || pending.quick) return;
      hold.set(0);
      hold.set(
        withDelay(
          COMPOSER_HOLD_MS,
          withTiming(1, { duration: 0, reduceMotion: ReduceMotion.Never }, (finished) => {
            if (finished && press.get()?.id === at) {
              dispatch(
                { type: "hold", at: Math.max(Date.now(), at + COMPOSER_HOLD_MS) },
                handlerTag,
              );
            }
          }),
          ReduceMotion.Never,
        ),
      );
    },
    onTouchesMove: ({ allTouches, handlerTag }) => {
      const origin = press.get();
      const finger = allTouches[0];
      const current = pointer.get();
      if (!origin || !finger || !current) return;
      const translationX = finger.absoluteX - origin.x;
      const translationY = finger.absoluteY - origin.y;
      pointer.set({
        ...current,
        x: current.originX + translationX,
        y: origin.startY + translationY,
      });
      const at = Date.now();
      if (at - origin.id >= COMPOSER_HOLD_MS && session.get().press.phase === "pending") {
        dispatch({ type: "hold", at }, handlerTag);
      }
      if (dispatch({ type: "move", at, translationX, translationY }, handlerTag) === "native") {
        clearPress();
        GestureStateManager.fail(handlerTag);
      }
    },
    onTouchesUp: ({ handlerTag }) => {
      const origin = press.get();
      if (!origin) return;
      const at = Date.now();
      if (at - origin.id >= COMPOSER_HOLD_MS && session.get().press.phase === "pending") {
        dispatch({ type: "hold", at }, handlerTag);
      }
      const phase = session.get().press.phase;
      dispatch({ type: "up", at }, handlerTag);
      const expiry = session.get().plainDragUntil;
      if ((phase === "scrub" || phase === "switch") && expiry !== null) {
        cue.set(1);
        cue.set(
          withDelay(
            expiry - at,
            withTiming(0, { duration: 0, reduceMotion: ReduceMotion.Never }),
            ReduceMotion.Never,
          ),
        );
      }
      clearPress();
      if (phase === "pending") GestureStateManager.activate(handlerTag);
      GestureStateManager.deactivate(handlerTag);
    },
    onFinalize: () => {
      if (press.get() === null) return;
      dispatch({ type: "cancel", at: Date.now() }, 0);
      clearPress();
      cancel();
    },
  });

  const glow = useAnimatedStyle(() => ({ opacity: cue.get() }));
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        ref={target}
        collapsable={false}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={StyleSheet.absoluteFill}
      >
        <Animated.View pointerEvents="none" style={[styles.glow, glow]} />
      </Animated.View>
    </GestureDetector>
  );
}

function armHaptic() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
}

const styles = StyleSheet.create({
  glow: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(108, 150, 243, 0.14)",
    borderColor: "rgba(126, 167, 255, 0.28)",
    borderRadius: 14,
    borderWidth: 1,
  },
});
