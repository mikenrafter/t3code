import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { RuntimeRequestId, ScopedThreadRef, TurnItemId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { create } from "zustand";

import { isSameSidebarThreadRef } from "../../sidebarPendingFileDropStore";
import type { TimelineEntry } from "../../session-logic";

export type QuestionTarget =
  | {
      readonly type: "question";
      readonly requestId: RuntimeRequestId;
      readonly turnItemId?: TurnItemId | undefined;
    }
  | { readonly type: "secret"; readonly turnItemId: TurnItemId };

export interface InboxQuestion {
  readonly target: QuestionTarget;
  readonly label: string;
  readonly urgency: "blocking" | "waiting" | "default";
  readonly createdAt: DateTime.Utc;
}

export const NO_INBOX_QUESTIONS: readonly InboxQuestion[] = [];

const NO_QUESTIONS_BY_ENTRY: ReadonlyMap<string, InboxQuestion> = new Map();
const NO_ENTRIES_BY_QUESTION: ReadonlyMap<InboxQuestion, string> = new Map();
const questionEventEntries = new WeakMap<TimelineEntry, TimelineEntry>();

export function questionKey(target: QuestionTarget): string {
  return target.type === "secret" ? `secret:${target.turnItemId}` : `question:${target.requestId}`;
}

export function threadInboxQuestions(
  thread: EnvironmentThreadShell | null | undefined,
): readonly InboxQuestion[] {
  if (!thread || thread.archivedAt != null) return NO_INBOX_QUESTIONS;
  const source = thread.source;
  if (!source.pendingQuestions?.length && !source.pendingSecretQuestions?.length) {
    return NO_INBOX_QUESTIONS;
  }
  return [
    ...(source.pendingQuestions ?? []).flatMap((question): InboxQuestion[] => {
      const first = question.questions[0];
      if (!first) return [];
      return [
        {
          target: {
            type: "question",
            requestId: question.requestId,
            turnItemId: question.turnItemId,
          },
          label: first.question || first.header,
          urgency: question.urgency ?? (question.kind === "blocking" ? "blocking" : "waiting"),
          createdAt: question.createdAt,
        },
      ];
    }),
    ...(source.pendingSecretQuestions ?? []).map((question): InboxQuestion => ({
      target: { type: "secret", turnItemId: question.turnItemId },
      label: question.label,
      urgency: question.kind === "blocking" ? "blocking" : "waiting",
      createdAt: question.createdAt,
    })),
  ];
}

const URGENCY_ORDER = { blocking: 0, waiting: 1, default: 2 } as const;

export function compareInboxQuestions(left: InboxQuestion, right: InboxQuestion): number {
  return (
    URGENCY_ORDER[left.urgency] - URGENCY_ORDER[right.urgency] ||
    DateTime.toEpochMillis(left.createdAt) - DateTime.toEpochMillis(right.createdAt)
  );
}

export interface QuestionJump {
  readonly threadRef: ScopedThreadRef;
  readonly target: QuestionTarget;
}

export const useQuestionJump = create<{ pending: QuestionJump | null }>(() => ({ pending: null }));

export function requestQuestionJump(jump: QuestionJump) {
  useQuestionJump.setState({ pending: jump });
}

export function finishQuestionJump(jump: QuestionJump) {
  useQuestionJump.setState((state) => (state.pending === jump ? { pending: null } : state));
}

export function questionJumpForThread(jump: QuestionJump | null, threadRef: ScopedThreadRef) {
  return jump && isSameSidebarThreadRef(jump.threadRef, threadRef) ? jump : null;
}

export function prepareQuestionTimeline(
  entries: readonly TimelineEntry[],
  questions: readonly InboxQuestion[],
) {
  if (questions.length === 0) {
    return {
      entries,
      byEntryId: NO_QUESTIONS_BY_ENTRY,
      entryIdByQuestion: NO_ENTRIES_BY_QUESTION,
    };
  }
  const byItemId = new Map<TurnItemId, InboxQuestion>();
  const byRequestId = new Map<RuntimeRequestId, InboxQuestion>();
  for (const question of questions) {
    const { target } = question;
    if (target.turnItemId !== undefined) byItemId.set(target.turnItemId, question);
    else if (target.type === "question") byRequestId.set(target.requestId, question);
  }

  const entryIdByQuestion = new Map<InboxQuestion, string>();
  for (const entry of entries) {
    const projected =
      entry.kind === "event"
        ? entry.projectedItem
        : entry.kind === "work"
          ? entry.entry.projectedItem
          : undefined;
    if (!projected || projected.visibility !== "local") continue;
    const { item, sourceItemId } = projected;
    const exact = byItemId.get(sourceItemId) ?? byItemId.get(item.id);
    if (
      item.type === "secret_request" &&
      item.secretStatus === "pending" &&
      exact?.target.type === "secret"
    ) {
      entryIdByQuestion.set(exact, entry.id);
    }
    if (
      entry.kind === "work" &&
      item.type === "user_input_request" &&
      item.questionAnswer === undefined
    ) {
      const question =
        exact?.target.type === "question" && exact.target.requestId === item.requestId
          ? exact
          : byRequestId.get(item.requestId);
      // A legacy summary without a turn item id uses the latest local occurrence.
      if (question) entryIdByQuestion.set(question, entry.id);
    }
  }
  const byEntryId = new Map(
    [...entryIdByQuestion].map(([question, id]) => [id, question] as const),
  );

  return {
    entries:
      byEntryId.size === 0
        ? entries
        : entries.map((entry): TimelineEntry => {
            if (entry.kind !== "work" || !byEntryId.has(entry.id) || !entry.entry.projectedItem)
              return entry;
            let event = questionEventEntries.get(entry);
            if (!event) {
              event = {
                id: entry.id,
                kind: "event",
                createdAt: entry.createdAt,
                projectedItem: entry.entry.projectedItem,
                ...(entry.entry.questionReplaces === undefined
                  ? {}
                  : { replaces: entry.entry.questionReplaces }),
                ...(entry.attempt === undefined ? {} : { attempt: entry.attempt }),
              };
              questionEventEntries.set(entry, event);
            }
            return event;
          }),
    byEntryId,
    entryIdByQuestion,
  };
}
