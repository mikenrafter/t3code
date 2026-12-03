import type { LegendListRef } from "@legendapp/list/react-native";
import { compactAnswerBody, parseAnswerMessage } from "@t3tools/shared/questionAnswerMessage";
import { resolveUserMessagePresentation } from "@t3tools/client-runtime/user-message";
import * as Haptics from "expo-haptics";
import { useIsFocused } from "@react-navigation/native";
import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type ComponentRef,
  type RefObject,
} from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  ReduceMotion,
  runOnJS,
  runOnUI,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { useBarInset } from "../../../components/ui/useBarInset";
import { useSelectWorkspaceDetail } from "../../layout/workspace/useSelectWorkspaceDetail";
import type { ThreadFeedHistoryControls } from "../ThreadFeed";
import type { ThreadFeedEntry } from "../../../lib/threadActivity";
import { useAppActive } from "../../../lib/appState";
import { ComposerGestureContext, type ComposerPointer } from "./ComposerGestureTarget";
import {
  ComposerPointerOverlay,
  ComposerScrubOverlay,
  ThreadSwitchLoopGap,
  ThreadSwitchPreview,
  type ScrubOverlayModel,
} from "./ComposerGestureOverlays";
import {
  findScrubRange,
  isOwnCheckIn,
  moveScrub,
  rebaseScrub,
  scrubScrollDelta,
  startScrub,
  type ScrubRow,
  type ScrubState,
  type VerticalBounds,
} from "./scrub.logic";
import { initialComposerGestureSession } from "./session.logic";
import {
  moveThreadSwitch,
  rebaseThreadSwitch,
  releaseThreadSwitch,
  startThreadSwitch,
  threadIndex,
  threadSwitchOffset,
  type ThreadSwitchTrack,
} from "./threadSwitch.logic";
import { useThreadSwitchGroup } from "./threadSwitchGroup";

const SWITCH_SPRING = {
  stiffness: 900,
  damping: 60,
  mass: 1,
  velocity: 0,
  reduceMotion: ReduceMotion.System,
};

let arrivingSession: { readonly threadKey: string; readonly expiresAt: number } | null = null;

function gestureHaptic(haptic: "selection" | "rigid" | "heavy" | "light") {
  if (haptic === "selection") {
    void Haptics.selectionAsync();
    return;
  }
  const style =
    haptic === "rigid"
      ? Haptics.ImpactFeedbackStyle.Rigid
      : haptic === "heavy"
        ? Haptics.ImpactFeedbackStyle.Heavy
        : Haptics.ImpactFeedbackStyle.Light;
  void Haptics.impactAsync(style);
}

function scrubRow(entry: ThreadFeedEntry): ScrubRow & { readonly preview?: string } {
  if (entry.type === "sent-message") return { id: entry.id, kind: "user", preview: entry.text };
  if (entry.type !== "message") return { id: entry.id, kind: "tool" };
  if (entry.message.role === "assistant") return { id: entry.id, kind: "agent" };
  const answer = entry.message.id.startsWith("async-answer:")
    ? parseAnswerMessage(entry.message.text)
    : null;
  if (answer) return { id: entry.id, kind: "answer", preview: compactAnswerBody(answer) };
  const { attribution, text } = resolveUserMessagePresentation(entry.message);
  return attribution === null
    ? { id: entry.id, kind: "user", preview: text }
    : { id: entry.id, kind: "tool" };
}

function readFeed(list: LegendListRef) {
  const state = list.getState();
  const anchor = list.anchorVisibleContent({ hold: false });
  const anchorPosition = anchor === undefined ? undefined : state.positionByKey(anchor.key);
  if (anchor === undefined || anchorPosition === undefined) return null;
  const start = anchorPosition + anchor.offset;
  const bounds = (index: number): VerticalBounds | undefined => {
    const top = state.positionAtIndex(index);
    const size = state.sizeAtIndex(index) ?? state.positionAtIndex(index + 1) - top;
    if (!Number.isFinite(top) || !Number.isFinite(size) || size <= 0) return undefined;
    return { top: top - start, bottom: top - start + size };
  };
  return { state, bounds };
}

type ScrubFeed = {
  readonly gestureId: number;
  readonly listTop: number;
  readonly bounds: VerticalBounds;
  readonly source: readonly ThreadFeedEntry[];
  readonly rows: readonly ReturnType<typeof scrubRow>[];
};

export function ComposerGestureViewport({
  threadKey,
  workingShelfEnabled,
  listRef,
  history,
  children,
}: {
  readonly threadKey: string | null;
  readonly workingShelfEnabled: boolean;
  readonly listRef: RefObject<LegendListRef | null>;
  readonly history: ThreadFeedHistoryControls | undefined;
  readonly children: ReactNode;
}) {
  const headerHeight = useBarInset();
  const { group, threadIds: currentIds } = useThreadSwitchGroup(threadKey, workingShelfEnabled);
  const selectDetail = useSelectWorkspaceDetail();
  const screenFocused = useIsFocused();
  const appActive = useAppActive();
  const screenActive = threadKey !== null && screenFocused && appActive;
  const activeThreadKey = screenActive ? threadKey : null;
  const activeThread = useRef({ key: activeThreadKey, group, selectDetail });
  const viewport = useAnimatedRef<View>();
  const session = useSharedValue(initialComposerGestureSession);
  const pointer = useSharedValue<ComposerPointer | null>(null);
  const cue = useSharedValue(0);
  const settling = useSharedValue(false);
  const width = useSharedValue(0);
  const camera = useSharedValue(0);
  const springing = useSharedValue(false);
  const threadIds = useSharedValue<readonly string[]>([]);
  const switching = useSharedValue<ReturnType<typeof startThreadSwitch> | null>(null);
  const [slides, setSlides] = useState<{ origin: number; near: number; width: number } | null>(
    null,
  );
  const scrub = useSharedValue<ScrubState | null>(null);
  const scrubGesture = useSharedValue<{ id: number; distance: number } | null>(null);
  const scrubFeed = useRef<ScrubFeed | null>(null);
  const scrubRequest = useRef<number | null>(null);
  const previewHeight = useRef(0);
  const [overlay, setOverlay] = useState<ScrubOverlayModel | null>(null);
  const lastSelection = useRef<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- updates navigation with the latest shell group
  useLayoutEffect(() => {
    activeThread.current = { key: activeThreadKey, group, selectDetail };
  }, [activeThreadKey, group, selectDetail]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- updates the UI-thread copy of the group's ordered ids
  useLayoutEffect(() => {
    threadIds.set(currentIds);
  }, [currentIds, threadIds]);

  const clearScrub = () => {
    scrubRequest.current = null;
    previewHeight.current = 0;
    lastSelection.current = null;
    scrubFeed.current = null;
    setOverlay(null);
  };

  const syncScrubRows = (gestureId: number, rows: readonly ScrubRow[]) => {
    "worklet";
    const current = scrub.get();
    if (current && scrubGesture.get()?.id === gestureId) scrub.set(rebaseScrub(current, rows));
  };

  const showSelection = (gestureId: number, selectedId: string) => {
    const list = listRef.current;
    const current = scrubFeed.current;
    if (!list || current?.gestureId !== gestureId) return;
    const feed = readFeed(list);
    if (!feed) return;

    const index = feed.state.indexByKey(selectedId);
    if (index === undefined) return;
    const source: readonly ThreadFeedEntry[] = feed.state.data;
    if (source !== current.source) {
      const rows = source.map(scrubRow);
      scrubFeed.current = { ...current, source, rows };
      runOnUI(syncScrubRows)(
        gestureId,
        rows.map(({ id, kind }) => ({ id, kind })),
      );
    }
    const row = scrubFeed.current?.rows[index];
    if (!row) return;
    const selected = feed.bounds(index);
    const hasCard = isOwnCheckIn(row);
    if (lastSelection.current !== selectedId) {
      previewHeight.current = 0;
      lastSelection.current = selectedId;
    }
    const previewBottom =
      hasCard && previewHeight.current > 0
        ? current.bounds.top + 12 + previewHeight.current
        : undefined;
    const delta =
      selected === undefined ? 0 : scrubScrollDelta(current.bounds, selected, previewBottom);
    if (selected === undefined) {
      const inset = (current.bounds.bottom - current.bounds.top) * 0.15;
      void list.scrollIndexIntoView({
        index,
        animated: false,
        viewportMargin: {
          start: Math.max(current.bounds.top + inset, (previewBottom ?? -8) + 8),
          end: feed.state.scrollLength - current.bounds.bottom + inset,
        },
      });
    } else if (delta !== 0) {
      void list.scrollToOffset({ offset: feed.state.scroll + delta, animated: false });
    }
    const inView: string[] = [];
    for (
      let rowIndex = Math.max(0, feed.state.startBuffered);
      rowIndex <= feed.state.endBuffered;
      rowIndex += 1
    ) {
      const measured = feed.bounds(rowIndex);
      const entry = source[rowIndex];
      if (
        entry &&
        measured &&
        measured.bottom - delta > current.bounds.top &&
        measured.top - delta < current.bounds.bottom
      ) {
        inView.push(entry.id);
      }
    }
    setOverlay((previous) =>
      previous === null
        ? null
        : {
            ...previous,
            selectedId,
            preview: hasCard ? (row.preview ?? "") : undefined,
            selectedBounds:
              selected === undefined
                ? undefined
                : {
                    top: Math.max(current.bounds.top, selected.top - delta) + current.listTop,
                    bottom:
                      Math.min(current.bounds.bottom, selected.bottom - delta) + current.listTop,
                  },
            inView,
          },
    );
  };

  const applyScrubDistance = (gestureId: number, distance: number) => {
    "worklet";
    const previous = scrubGesture.get();
    if (previous?.id !== gestureId) return;
    const current = scrub.get();
    if (!current) {
      scrubGesture.set({ id: gestureId, distance });
      return;
    }
    const next = moveScrub(current, distance - previous.distance);
    scrubGesture.set({ id: gestureId, distance });
    scrub.set(next.state);
    for (const step of next.steps) runOnJS(gestureHaptic)(step.haptic);
    if (next.steps.length > 0 && next.state.selectedId) {
      runOnJS(showSelection)(gestureId, next.state.selectedId);
    }
  };

  const activateScrub = (gestureId: number, state: ScrubState) => {
    "worklet";
    const pending = scrubGesture.get();
    if (pending?.id !== gestureId) return;
    scrubGesture.set({ id: gestureId, distance: 0 });
    scrub.set(state);
    applyScrubDistance(gestureId, pending.distance);
  };

  const prepareScrub = (gestureId: number, composerTop: number) => {
    const list = listRef.current;
    const screen = viewport.current;
    if (!list || !screen || threadKey !== activeThread.current.key) return;
    scrubRequest.current = gestureId;
    const scrollView: ComponentRef<typeof View> | null = list.getNativeScrollRef();
    screen.measureInWindow((_x, screenY) => {
      scrollView?.measureInWindow((_left, top, _width, height) => {
        if (list !== listRef.current || scrubRequest.current !== gestureId) return;
        const feed = readFeed(list);
        if (!feed) return;
        const listTop = top - screenY;
        const bounds = {
          top: Math.max(0, headerHeight - listTop),
          bottom: Math.min(height, composerTop - listTop),
        };
        if (bounds.top >= bounds.bottom) return;
        const source: readonly ThreadFeedEntry[] = feed.state.data;
        const rows = source.map(scrubRow);
        const measured = [];
        for (
          let index = Math.max(0, feed.state.startBuffered);
          index <= feed.state.endBuffered;
          index += 1
        ) {
          const row = feed.bounds(index);
          if (row) measured.push({ index, ...row });
        }
        const range = findScrubRange(rows, measured, bounds, history?.hasMoreHistory === true);
        if (!range) return;
        const initial = startScrub(
          rows.map(({ id, kind }) => ({ id, kind })),
          range,
          bounds.bottom - bounds.top,
        );
        const selectedId = initial.selectedId;
        if (!selectedId) return;
        scrubFeed.current = { gestureId, listTop, bounds, source, rows };
        setOverlay({
          rows: rows.slice(range.stop, range.end + 1).filter((row) => row.kind !== "tool"),
          selectedId,
          stopId: rows[range.stop]?.id,
          viewport: { top: bounds.top + listTop, bottom: bounds.bottom + listTop },
          selectedBounds: undefined,
          inView: [],
        });
        runOnUI(activateScrub)(gestureId, initial);
        showSelection(gestureId, selectedId);
        if (range.requestOlderHistory && history && !history.loading) history.onLoadEarlier();
      });
    });
  };

  const finishScrub = (selectedId: string | undefined, moved: boolean) => {
    if (threadKey !== activeThread.current.key) return;
    clearScrub();
    if (!selectedId || !moved) return;
    gestureHaptic("light");
    void listRef.current?.scrollToKey({ key: selectedId, viewPosition: 0.2, animated: false });
  };

  const beginScrub = (gestureId: number, composerTop: number) => {
    "worklet";
    scrubGesture.set({ id: gestureId, distance: 0 });
    runOnJS(prepareScrub)(gestureId, composerTop);
  };

  const endScrub = () => {
    "worklet";
    const state = scrub.get();
    const moved = state !== null && state.selectedId !== state.rows[state.range.first]?.id;
    scrubGesture.set(null);
    scrub.set(null);
    runOnJS(finishScrub)(state?.selectedId, moved);
  };

  const resetSwitch = () => {
    "worklet";
    switching.set(null);
    settling.set(false);
    springing.set(false);
    camera.set(0);
  };

  const openThread = (key: string, expiresAt: number | null) => {
    const target = activeThread.current;
    if (threadKey === null || target.key !== threadKey) return;
    const thread = target.group.get(key);
    if (!thread) {
      runOnUI(resetSwitch)();
      return;
    }
    arrivingSession = expiresAt === null ? null : { threadKey: key, expiresAt };
    target.selectDetail({
      name: "Thread",
      params: { environmentId: thread.environmentId, threadId: thread.id },
    });
  };

  const springTo = (offset: number) => {
    "worklet";
    springing.set(true);
    camera.set(
      withSpring(offset, SWITCH_SPRING, (finished) => {
        if (finished) springing.set(false);
      }),
    );
  };

  const onFocus = () => {
    session.set(initialComposerGestureSession);
    cue.set(0);
  };

  const beginSwitch = (at: number) => {
    "worklet";
    const ids = threadIds.get();
    if (threadKey !== null && ids.length > 1 && ids.includes(threadKey)) {
      switching.set(startThreadSwitch({ threadIds: ids, width: width.get() }, threadKey, at));
    }
  };

  const moveSwitch = (x: number) => {
    "worklet";
    const state = switching.get();
    if (!state) return;
    const move = moveThreadSwitch(state, x);
    switching.set(move.state);
    const offset =
      threadSwitchOffset(state, move.destination) - threadSwitchOffset(state, state.origin);
    if (move.haptic) runOnJS(gestureHaptic)(move.haptic);
    if (move.motion === "spring" || springing.get()) springTo(offset);
    else camera.set(offset);
  };

  const endSwitch = (at: number, expiresAt: number | null) => {
    "worklet";
    const state = switching.get();
    if (!state) return;
    const target = releaseThreadSwitch(state, at);
    const offset =
      threadSwitchOffset(state, target.position) - threadSwitchOffset(state, state.origin);
    settling.set(true);
    switching.set({
      ...state,
      committed: target.position,
      committedId: target.threadId,
    });
    cancelAnimation(camera);
    camera.set(
      withSpring(offset, SWITCH_SPRING, (finished) => {
        if (!finished) return;
        if (target.threadId !== threadKey) {
          runOnJS(openThread)(target.threadId, expiresAt);
        } else {
          resetSwitch();
        }
      }),
    );
  };

  useAnimatedReaction(
    () => ({ threadIds: threadIds.get(), width: width.get() }),
    (track, previous) => {
      const state = switching.get();
      if (!state || !previous || settling.get()) return;
      const rebased = rebaseThreadSwitch(state, track);
      if (rebased.origin < 0 || track.threadIds.length < 2) {
        switching.set(null);
        camera.set(0);
      } else {
        switching.set(rebased);
        springTo(
          threadSwitchOffset(rebased, rebased.committed) -
            threadSwitchOffset(rebased, rebased.origin),
        );
      }
    },
  );
  useAnimatedReaction(
    () => {
      const state = switching.get();
      return state ? { origin: state.origin, near: state.committed, width: state.width } : null;
    },
    (current, previous) => {
      if (current === null) {
        if (previous !== null) runOnJS(setSlides)(null);
      } else if (
        previous === null ||
        current.origin !== previous.origin ||
        current.near !== previous.near ||
        current.width !== previous.width
      ) {
        runOnJS(setSlides)(current);
      }
    },
  );

  const reset = () => {
    "worklet";
    pointer.set(null);
    scrubGesture.set(null);
    scrub.set(null);
    resetSwitch();
  };

  const cancelGesture = () => {
    "worklet";
    reset();
    runOnJS(clearScrub)();
  };

  const previousThread = useRef({ key: null as string | null, active: false });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- resets UI-thread gestures on route and focus changes
  useLayoutEffect(() => {
    const previous = previousThread.current;
    const threadChanged = previous.key !== threadKey;
    if (!threadChanged && previous.active === screenActive) return;
    previousThread.current = { key: threadKey, active: screenActive };
    if (!threadChanged && screenActive) return;

    clearScrub();
    setSlides(null);
    runOnUI(reset)();
    const arrival =
      threadChanged && screenActive && arrivingSession?.threadKey === threadKey
        ? arrivingSession.expiresAt
        : null;
    if (threadChanged && arrivingSession?.threadKey === threadKey) arrivingSession = null;
    if (arrival !== null && arrival > Date.now()) {
      session.set({ ...initialComposerGestureSession, plainDragUntil: arrival });
      cue.set(1);
      cue.set(
        withDelay(
          Math.max(0, arrival - Date.now()),
          withTiming(0, { duration: 0, reduceMotion: ReduceMotion.Never }),
          ReduceMotion.Never,
        ),
      );
    } else {
      session.set(initialComposerGestureSession);
      cue.set(0);
    }
  }, [clearScrub, cue, reset, screenActive, session, threadKey]);

  const atStop = useDerivedValue(() => scrub.get()?.holdingStop === true);
  const liveStyle = useAnimatedStyle(() => ({ transform: [{ translateX: -camera.get() }] }));
  const viewportStyle = useAnimatedStyle(() => ({
    overflow: switching.get() || settling.get() ? ("hidden" as const) : ("visible" as const),
  }));
  const track: ThreadSwitchTrack = { threadIds: currentIds, width: slides?.width ?? 0 };
  const open = threadKey === null ? -1 : currentIds.indexOf(threadKey);
  const slots =
    slides && open >= 0 && currentIds.length > 1
      ? Array.from({ length: 5 }, (_, index) => slides.near + index - 2)
      : [];

  return (
    <Animated.View
      ref={viewport}
      style={[styles.viewport, viewportStyle]}
      onLayout={(event) => width.set(event.nativeEvent.layout.width)}
    >
      <ComposerGestureContext
        value={
          screenActive
            ? {
                viewport,
                pointer,
                cue,
                session,
                settling,
                onFocus,
                beginScrub,
                moveScrub: applyScrubDistance,
                endScrub,
                beginSwitch,
                moveSwitch,
                endSwitch,
                cancel: cancelGesture,
              }
            : null
        }
      >
        <Animated.View style={[styles.viewport, liveStyle]}>{children}</Animated.View>
      </ComposerGestureContext>
      {screenActive && slides ? (
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          style={[StyleSheet.absoluteFill, styles.previews]}
        >
          {slots.map((ordinal) => {
            const index = threadIndex(ordinal, currentIds.length);
            const key = currentIds[index];
            const thread = key ? group.get(key) : undefined;
            const loopAfter = index === currentIds.length - 1;
            const offset = threadSwitchOffset(track, ordinal) - threadSwitchOffset(track, open);
            if (!thread || ordinal === open)
              return loopAfter && ordinal === open ? (
                <LiveLoopGap key={ordinal} camera={camera} width={track.width} />
              ) : null;
            return (
              <ThreadSwitchPreview
                key={`${ordinal}:${key}`}
                preview={{ thread, loopAfter, width: track.width, offset }}
                camera={camera}
                headerHeight={headerHeight}
              />
            );
          })}
        </View>
      ) : null}
      {screenActive && overlay ? (
        <ComposerScrubOverlay
          model={overlay}
          onPreviewHeight={(height) => {
            if (
              height === previewHeight.current ||
              !scrubFeed.current ||
              lastSelection.current !== overlay.selectedId
            )
              return;
            previewHeight.current = height;
            showSelection(scrubFeed.current.gestureId, overlay.selectedId);
          }}
        />
      ) : null}
      {screenActive ? <ComposerPointerOverlay pointer={pointer} atStop={atStop} /> : null}
    </Animated.View>
  );
}

function LiveLoopGap({
  camera,
  width,
}: {
  readonly camera: ReturnType<typeof useSharedValue<number>>;
  readonly width: number;
}) {
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: width - camera.get() }] }));
  return (
    <Animated.View style={[styles.liveLoop, style]}>
      <ThreadSwitchLoopGap />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  viewport: { flex: 1 },
  previews: { overflow: "hidden" },
  liveLoop: { position: "absolute", top: 0, bottom: 0, left: 0, flexDirection: "row" },
});
