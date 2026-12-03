import { Persistence } from "@t3tools/client-runtime/platform";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { timelineMinimapHeight } from "@t3tools/shared/timelineMinimapGeometry";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { useGT } from "gt-react-native";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { runtime } from "../../../lib/runtime";
import type { ComposerPointer } from "./ComposerGestureTarget";
import { isOwnCheckIn, type ScrubRow, type VerticalBounds } from "./scrub.logic";
import { THREAD_LOOP_GAP } from "./threadSwitch.logic";

export function ComposerPointerOverlay({
  pointer,
  atStop,
}: {
  readonly pointer: SharedValue<ComposerPointer | null>;
  readonly atStop: SharedValue<boolean>;
}) {
  const originStyle = useAnimatedStyle(() => {
    const point = pointer.get();
    return {
      opacity: point?.armed ? 1 : 0,
      borderColor: atStop.get() ? "#9fdcb4" : "#b4cafa",
      backgroundColor: atStop.get() ? "#9fdcb429" : "#b4cafa24",
      transform: [
        { translateX: (point?.originX ?? 0) - 15 },
        { translateY: (point?.originY ?? 0) - 15 },
      ],
    };
  });
  const tipStyle = useAnimatedStyle(() => {
    const point = pointer.get();
    return {
      opacity: point?.armed ? 1 : 0,
      transform: [{ translateX: (point?.x ?? 0) - 5 }, { translateY: (point?.y ?? 0) - 5 }],
    };
  });
  const tetherStyle = useAnimatedStyle(() => {
    const point = pointer.get();
    if (!point?.armed) return { opacity: 0 };
    const dx = point.x - point.originX;
    const dy = point.y - point.originY;
    return {
      opacity: 1,
      transformOrigin: "left center",
      transform: [
        { translateX: point.originX },
        { translateY: point.originY - 0.75 },
        { rotateZ: Math.atan2(dy, dx) + "rad" },
        { scaleX: Math.hypot(dx, dy) },
      ],
    };
  });
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[styles.tether, tetherStyle]} />
      <Animated.View style={[styles.origin, originStyle]} />
      <Animated.View style={[styles.tip, tipStyle]} />
    </View>
  );
}

export interface ScrubOverlayModel {
  readonly rows: readonly ScrubRow[];
  readonly selectedId: string;
  readonly stopId: string | undefined;
  readonly viewport: VerticalBounds;
  readonly selectedBounds: VerticalBounds | undefined;
  readonly inView: readonly string[];
  readonly preview?: string | undefined;
}

export function ComposerScrubOverlay({
  model,
  onPreviewHeight,
}: {
  readonly model: ScrubOverlayModel;
  readonly onPreviewHeight: (height: number) => void;
}) {
  const gt = useGT();
  const height = timelineMinimapHeight(
    model.rows.length,
    model.viewport.bottom - model.viewport.top,
  );
  const active = model.rows.findIndex((row) => row.id === model.selectedId);
  const atStop = model.selectedId === model.stopId;
  const selected = model.rows[active];
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {model.selectedBounds ? (
        <View
          className="absolute left-5 right-2 rounded-xl border border-accent bg-accent/5"
          style={{
            top: model.selectedBounds.top,
            height: Math.max(0, model.selectedBounds.bottom - model.selectedBounds.top),
          }}
        />
      ) : null}
      <View
        style={[
          styles.rail,
          { top: (model.viewport.top + model.viewport.bottom - height) / 2, height },
        ]}
      >
        {model.rows.map((row, index) => {
          const distance = Math.abs(index - active);
          return (
            <View
              className={isOwnCheckIn(row) ? "bg-accent-foreground" : "bg-foreground-secondary"}
              key={row.id}
              style={{
                position: "absolute",
                left: 0,
                top: (height * index) / Math.max(1, model.rows.length - 1),
                width: 24,
                height: distance === 0 ? 3 : 2,
                borderRadius: 2,
                transformOrigin: "left center",
                transform: [{ scaleX: [1, 0.667, 0.417][distance] ?? 0.333 }],
                opacity: distance === 0 ? 1 : model.inView.includes(row.id) ? 0.85 : 0.45,
              }}
            />
          );
        })}
      </View>
      {model.preview !== undefined && isOwnCheckIn(selected) ? (
        <View
          className={
            atStop
              ? "absolute left-10 gap-1 rounded-xl border border-accent bg-card px-3 py-2"
              : "absolute left-10 gap-1 rounded-xl border border-border bg-card px-3 py-2"
          }
          style={{ top: model.viewport.top + 12, width: "70%", maxWidth: 250 }}
          onLayout={(event) => onPreviewHeight(event.nativeEvent.layout.height)}
        >
          <Text className="text-xs font-t3-bold text-foreground">
            {selected?.kind === "answer" ? gt("Your answer") : gt("You")}
          </Text>
          <Text numberOfLines={3} className="text-sm text-foreground">
            {model.preview}
          </Text>
          {atStop ? (
            <Text className="text-xs text-foreground-muted">
              {gt(
                "Oldest group on screen. Drag down to go back, or let go and hold again to go further.",
              )}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export interface SwitchPreview {
  readonly thread: EnvironmentThreadShell;
  readonly offset: number;
  readonly width: number;
  readonly loopAfter: boolean;
}

const loadThreadPreview = Effect.fn("loadThreadPreview")(function* (
  environmentId: EnvironmentId,
  threadId: ThreadId,
) {
  const cache = yield* Persistence.EnvironmentCacheStore;
  const snapshot = yield* cache.loadThread(environmentId, threadId);
  return (
    Option.getOrUndefined(snapshot)
      ?.projection.messages.filter(
        (message) => message.role !== "system" && message.text.length > 0,
      )
      .slice(-5)
      .map(({ id, role, text }) => ({ id, role, text: text.slice(0, 650) })) ?? []
  );
});

export function ThreadSwitchPreview({
  preview,
  camera,
  headerHeight,
}: {
  readonly preview: SwitchPreview;
  readonly camera: SharedValue<number>;
  readonly headerHeight: number;
}) {
  const gt = useGT();
  const { thread, offset, width, loopAfter } = preview;
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: offset - camera.get() }] }));
  const [messages, setMessages] = useState<readonly { id: string; role: string; text: string }[]>(
    [],
  );
  const { id, environmentId } = thread;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- neighbor previews read the device cache without opening a thread subscription
  useEffect(() => {
    const controller = new AbortController();
    void runtime
      .runPromise(loadThreadPreview(environmentId, id), { signal: controller.signal })
      .then(
        (cached) => {
          if (!controller.signal.aborted) setMessages(cached);
        },
        () => {},
      );
    return () => controller.abort();
  }, [environmentId, id]);
  return (
    <Animated.View
      style={[styles.slide, { width: width + (loopAfter ? THREAD_LOOP_GAP : 0) }, style]}
    >
      <View className="bg-thread-canvas" style={{ width }}>
        <View
          className="justify-end border-b border-border bg-screen px-4 pb-3"
          style={{ minHeight: Math.max(48, headerHeight) }}
        >
          <Text className="font-t3-bold text-foreground" numberOfLines={1}>
            {thread.title || gt("Untitled thread")}
          </Text>
        </View>
        <View className="flex-1 justify-end gap-3 overflow-hidden px-4 py-3">
          {messages.map((message) => (
            <View
              key={message.id}
              className={
                message.role === "user"
                  ? "self-end rounded-2xl bg-card px-3 py-2"
                  : "self-start px-1 py-2"
              }
            >
              <Text className="text-sm text-foreground" numberOfLines={5}>
                {message.text}
              </Text>
            </View>
          ))}
        </View>
        <View className="mx-4 mb-5 rounded-3xl border border-border bg-card px-4 py-3">
          <Text className="text-foreground-muted">{gt("Ask anything")}</Text>
        </View>
      </View>
      {loopAfter ? <ThreadSwitchLoopGap /> : null}
    </Animated.View>
  );
}

export function ThreadSwitchLoopGap() {
  const gt = useGT();
  return (
    <View
      className="flex-row items-center justify-center gap-1 bg-screen px-1"
      style={{ width: THREAD_LOOP_GAP }}
    >
      <Text className="shrink text-xs text-foreground-muted" numberOfLines={1} adjustsFontSizeToFit>
        {gt("End")}
      </Text>
      <SymbolView name="arrow.clockwise" size={17} tintColorClassName="accent-foreground" />
      <Text className="shrink text-xs text-foreground-muted" numberOfLines={1} adjustsFontSizeToFit>
        {gt("Start")}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  origin: {
    position: "absolute",
    top: 0,
    left: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
  },
  tip: {
    position: "absolute",
    top: 0,
    left: 0,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#b4cafa8c",
  },
  tether: {
    position: "absolute",
    top: 0,
    left: 0,
    height: 1.5,
    width: 1,
    backgroundColor: "#b4cafa73",
  },
  rail: { position: "absolute", left: 6, width: 24 },
  slide: { position: "absolute", top: 0, bottom: 0, left: 0, flexDirection: "row" },
});
