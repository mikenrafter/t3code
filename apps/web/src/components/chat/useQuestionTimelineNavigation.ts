import type { LegendListRef } from "@legendapp/list/react";
import { useEffect, useRef, useState, type RefObject } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import type { MessagesTimelineHistoryControls } from "./MessagesTimeline";
import type { OffscreenQuestion } from "./PendingQuestionPicker";
import type { TimelineEntry } from "../../session-logic";
import {
  prepareQuestionTimeline,
  questionKey,
  type InboxQuestion,
  type QuestionTarget,
} from "./questionInbox";
import type { TimelineViewport } from "./timelineViewport";
import { measuredEndOffset, settleListScroll } from "./useTimelinePositionRestore";

export function useQuestionTimeline(
  entries: readonly TimelineEntry[],
  questions: readonly InboxQuestion[],
) {
  const [previous, setPrevious] = useState(() => ({
    entries,
    questions,
    timeline: prepareQuestionTimeline(entries, questions),
  }));
  if (previous.entries === entries && previous.questions === questions) return previous.timeline;
  const timeline = prepareQuestionTimeline(entries, questions);
  setPrevious({ entries, questions, timeline });
  return timeline;
}

function timelineQuestionCard(list: LegendListRef, rowId: string) {
  const state = list.getState();
  const index = state.indexByKey(rowId);
  if (index === undefined) return null;
  const element: HTMLElement | null = state.elementAtIndex(index) ?? null;
  const card = element?.querySelector<HTMLElement>("[data-question-card]");
  return card?.closest<HTMLElement>("[data-timeline-row-id]")?.dataset.timelineRowId === rowId
    ? card
    : null;
}

export function useQuestionTimelineNavigation<Jump extends { readonly target: QuestionTarget }>({
  jump,
  rowId,
  listRef,
  viewportRef,
  historyReady,
  listReady,
  pendingQuestion,
  firstEntryId,
  history,
  bottomInset,
  topInset,
  onFinish,
}: {
  readonly jump: Jump | null;
  readonly rowId: string | undefined;
  readonly listRef: RefObject<LegendListRef | null>;
  readonly viewportRef: RefObject<TimelineViewport | null>;
  readonly historyReady: boolean;
  readonly listReady: boolean;
  readonly pendingQuestion: boolean;
  readonly firstEntryId: string | undefined;
  readonly history: MessagesTimelineHistoryControls | undefined;
  readonly bottomInset: number;
  readonly topInset: number;
  readonly onFinish: (jump: Jump) => void;
}) {
  const requestedPage = useRef<{ jump: typeof jump; cursor: string | undefined } | null>(null);
  const finish = useStableCallback(onFinish);
  const historyLoading = history?.loading ?? false;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pages the active thread until the requested transcript item is loaded
  useEffect(() => {
    if (!jump || rowId !== undefined || !historyReady || history?.loading || history?.error) return;
    if (!pendingQuestion || !history?.hasMoreHistory) {
      finish(jump);
      return;
    }
    const cursor = history.cursor ?? firstEntryId;
    if (requestedPage.current?.jump === jump && requestedPage.current.cursor === cursor) return;
    requestedPage.current = { jump, cursor };
    history.onLoadEarlier(jump.target.turnItemId);
  }, [finish, firstEntryId, history, historyReady, jump, pendingQuestion, rowId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves the virtual transcript and its focus after the requested row is committed
  useEffect(() => {
    const list = listRef.current;
    const viewport = viewportRef.current;
    if (!jump || rowId === undefined || !listReady || historyLoading || !list || !viewport) return;

    const index = list.getState().indexByKey(rowId);
    if (index === undefined) return;
    viewport.navigate({ releasesFollow: true });
    const releaseScrollHold = viewport.holdProgrammaticScroll();
    let cancelled = false;
    const cancel = () => {
      cancelled = true;
      releaseScrollHold();
      unsubscribe();
    };
    const unsubscribe = viewport.subscribe(() => {
      cancel();
      finish(jump);
    });
    void list.scrollToIndex({ index, animated: false, viewPosition: 0.5 }).then(async () => {
      if (cancelled) return;
      await settleListScroll(
        list,
        (element) => {
          const card = timelineQuestionCard(list, rowId);
          if (!card) return undefined;
          const viewportBounds = element.getBoundingClientRect();
          const cardBounds = card.getBoundingClientRect();
          const usableHeight = Math.max(1, element.clientHeight - topInset - bottomInset);
          const offset =
            element.scrollTop +
            cardBounds.top -
            viewportBounds.top -
            topInset -
            Math.max(0, (usableHeight - cardBounds.height) / 2);
          return Math.max(0, Math.min(offset, measuredEndOffset(element)));
        },
        () => cancelled,
      );
      if (cancelled) return;
      const card = timelineQuestionCard(list, rowId);
      cancel();
      if (card) {
        card.focus({ preventScroll: true });
        finish(jump);
      }
    });
    return cancel;
  }, [bottomInset, finish, historyLoading, jump, listReady, listRef, rowId, topInset, viewportRef]);
}

export function useOffscreenQuestions({
  threadKey,
  questions,
  entryIdByQuestion,
  listRef,
  topInset,
  bottomInset,
}: {
  readonly threadKey: string;
  readonly questions: readonly InboxQuestion[];
  readonly entryIdByQuestion: ReadonlyMap<InboxQuestion, string>;
  readonly listRef: RefObject<LegendListRef | null>;
  readonly topInset: number;
  readonly bottomInset: number;
}) {
  const [snapshot, setSnapshot] = useState<{
    threadKey: string;
    questions: readonly OffscreenQuestion[];
  } | null>(null);

  const measure = useStableCallback(() => {
    if (questions.length === 0) return;
    const list = listRef.current;
    const viewport = list?.getScrollableNode();
    if (!list || !viewport) return;

    const bounds = viewport.getBoundingClientRect();
    const top = bounds.top + topInset;
    const bottom = bounds.bottom - bottomInset;
    const state = list.getState();
    const outside = questions.flatMap((question): OffscreenQuestion[] => {
      const rowId = entryIdByQuestion.get(question);
      if (rowId === undefined) return [{ question, side: "above" }];
      const card = timelineQuestionCard(list, rowId);
      if (card) {
        const rect = card.getBoundingClientRect();
        if (rect.bottom <= top) return [{ question, side: "above" }];
        if (rect.top >= bottom) return [{ question, side: "below" }];
        return [];
      }
      const index = state.indexByKey(rowId);
      if (index === undefined) return [];
      if (state.startBuffered != null && index < state.startBuffered) {
        return [{ question, side: "above" }];
      }
      if (state.endBuffered != null && state.endBuffered >= 0 && index > state.endBuffered) {
        return [{ question, side: "below" }];
      }
      const position = state.positionAtIndex(index);
      return position === undefined
        ? []
        : [{ question, side: position < state.scroll ? "above" : "below" }];
    });
    setSnapshot((previous) =>
      previous?.threadKey === threadKey &&
      outside.length === previous.questions.length &&
      outside.every(
        ({ question, side }, index) =>
          previous.questions[index]?.question === question &&
          previous.questions[index]?.side === side,
      )
        ? previous
        : { threadKey, questions: outside },
    );
  });

  const activeQuestions = new Map(
    questions.map((question) => [questionKey(question.target), question]),
  );
  const offscreen =
    snapshot?.threadKey === threadKey
      ? snapshot.questions.flatMap(({ question, side }) => {
          const current = activeQuestions.get(questionKey(question.target));
          return current ? [{ question: current, side }] : [];
        })
      : [];
  return { offscreen, measure };
}
