import type {
  EnvironmentId,
  OrchestrationV2PendingQuestion,
  OrchestrationV2ProjectedTurnItem,
  ProviderUserInputAnswers,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts";
import { RuntimeRequestId as makeRuntimeRequestId } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ThreadQuestionTarget } from "../threads/threadMessageJump";
import * as DateTime from "effect/DateTime";

export type MobileInboxQuestion = OrchestrationV2PendingQuestion & {
  readonly secret?: true;
  /** Set on a superseded question opened from under its replacement, to deliver a late answer. */
  readonly supersededBy?: RuntimeRequestId;
  /** What the owner chose in a late answer to this superseded question, once one was sent. */
  readonly lateAnswer?: string;
};

export function inboxQuestionsForThread(thread: EnvironmentThreadShell): MobileInboxQuestion[] {
  const context = {
    environmentId: thread.environmentId,
    threadId: thread.id,
    threadTitle: thread.title,
  };
  return [
    ...(thread.source.pendingQuestions ?? []).map((question) => ({ ...question, ...context })),
    ...(thread.source.pendingSecretQuestions ?? []).map((question) => ({
      ...context,
      turnItemId: question.turnItemId,
      requestId: makeRuntimeRequestId.make(question.turnItemId),
      kind: question.kind,
      createdAt: question.createdAt,
      secret: true as const,
      questions: [{ id: question.turnItemId, header: question.label, question: question.label, options: [] }],
    })),
  ];
}

export function inboxQuestionTarget(question: MobileInboxQuestion): ThreadQuestionTarget {
  return question.secret && question.turnItemId !== undefined
    ? { kind: "secret", turnItemId: question.turnItemId }
    : {
        kind: "question",
        requestId: question.requestId,
        ...(question.turnItemId === undefined ? {} : { turnItemId: question.turnItemId }),
      };
}

interface QuestionResponseTarget {
  readonly environmentId: EnvironmentId;
  readonly input: {
    readonly threadId: ThreadId;
    readonly requestId: RuntimeRequestId;
    readonly answers: ProviderUserInputAnswers;
  };
}

type QuestionResponse = "answered" | "already-answered" | "failed";

export async function answerInboxQuestion(
  entry: OrchestrationV2PendingQuestion,
  answers: ProviderUserInputAnswers,
  respondToUserInput: (target: QuestionResponseTarget) => Promise<QuestionResponse>,
  refreshQuestions: (environmentId: EnvironmentId) => Promise<void>,
): Promise<QuestionResponse> {
  const result = await respondToUserInput({
    environmentId: entry.environmentId,
    input: { threadId: entry.threadId, requestId: entry.requestId, answers },
  });
  if (result === "already-answered") await refreshQuestions(entry.environmentId);
  return result;
}

export function sortInboxEntries<
  Entry extends { readonly question: OrchestrationV2PendingQuestion },
>(entries: ReadonlyArray<Entry>): Entry[] {
  return [...entries].sort(
    (left, right) =>
      Number(right.question.kind === "blocking") - Number(left.question.kind === "blocking") ||
      DateTime.toEpochMillis(left.question.createdAt) -
        DateTime.toEpochMillis(right.question.createdAt),
  );
}

export function questionContextLine(
  items: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
  requestId: RuntimeRequestId,
): string | null {
  const questionIndex = items.findLastIndex(
    ({ item, visibility }) =>
      visibility === "local" && item.type === "user_input_request" && item.requestId === requestId,
  );
  for (let index = questionIndex - 1; index >= 0; index -= 1) {
    const { item, visibility } = items[index]!;
    if (visibility !== "local" || item.type !== "assistant_message") continue;
    const text = item.text.trim();
    if (text !== "") return text.slice(text.lastIndexOf("\n") + 1).trim();
  }
  return null;
}

export type QuestionUrgency = "blocking" | "waiting" | "default";

export function questionUrgency(
  question: Pick<OrchestrationV2PendingQuestion, "kind" | "urgency">,
): QuestionUrgency {
  return question.kind === "blocking" ? "blocking" : (question.urgency ?? "waiting");
}

const URGENCY_RANK: Record<QuestionUrgency, number> = { blocking: 0, waiting: 1, default: 2 };

/** An answered member of a series, shown greyed with a check mark in the expanded series card. */
export interface AnsweredSeriesRow {
  readonly key: string;
  readonly questionNumber: string | undefined;
  readonly header: string;
}

export interface SeriesGroup<Entry> {
  readonly key: string;
  readonly title: string;
  /** Members still open, in series order. */
  readonly open: ReadonlyArray<Entry>;
  readonly total: number;
  readonly answered: number;
  /** Answered members: the server's list plus the ones this device answered since the last shell. */
  readonly answeredRows: ReadonlyArray<AnsweredSeriesRow>;
  readonly urgency: QuestionUrgency;
}

export type ShelfItem<Entry> =
  | { readonly type: "entry"; readonly entry: Entry }
  | { readonly type: "series"; readonly group: SeriesGroup<Entry> };

type SeriesEntry = {
  readonly question: Pick<
    OrchestrationV2PendingQuestion,
    | "environmentId"
    | "threadId"
    | "requestId"
    | "kind"
    | "urgency"
    | "series"
    | "seriesProgress"
    | "questionNumber"
    | "questions"
    | "createdAt"
  >;
};

export function seriesKey({ question }: SeriesEntry): string | null {
  return question.series === undefined
    ? null
    : JSON.stringify([question.environmentId, question.threadId, question.series.id]);
}

/** Position first, members without one last, then creation time. */
export function compareSeriesMembers(left: SeriesEntry, right: SeriesEntry): number {
  return (
    (left.question.series?.position ?? Number.POSITIVE_INFINITY) -
      (right.question.series?.position ?? Number.POSITIVE_INFINITY) ||
    DateTime.toEpochMillis(left.question.createdAt) -
      DateTime.toEpochMillis(right.question.createdAt)
  );
}

/**
 * Questions of one series become one shelf item, placed where the series' first listed member sits.
 * The counts come from the server (`seriesProgress`), so a device that missed an answer still shows
 * the real progress. `isAnswered` marks members this device has answered but the shell has not yet
 * dropped; they add to the server's counts until it does. A series stays grouped while its total is
 * two or more, even with one member left open. Without server counts (an older server) the group is
 * the members on the shelf.
 */
export function groupInboxSeries<Entry extends SeriesEntry>(
  entries: ReadonlyArray<Entry>,
  isAnswered: (entry: Entry) => boolean,
): ShelfItem<Entry>[] {
  const members = new Map<string, Entry[]>();
  for (const entry of entries) {
    const key = seriesKey(entry);
    if (key !== null) members.set(key, [...(members.get(key) ?? []), entry]);
  }
  const placed = new Set<string>();
  const items: ShelfItem<Entry>[] = [];
  for (const entry of entries) {
    if (isAnswered(entry)) continue;
    const key = seriesKey(entry);
    const all = key === null ? undefined : members.get(key);
    const progress = all?.find((member) => member.question.seriesProgress !== undefined)?.question
      .seriesProgress;
    const total = progress?.total ?? all?.length ?? 0;
    if (key === null || all === undefined || total < 2) {
      items.push({ type: "entry", entry });
      continue;
    }
    if (placed.has(key)) continue;
    placed.add(key);
    const open = [...all.filter((member) => !isAnswered(member))].sort(compareSeriesMembers);
    const answeredHere = [...all.filter(isAnswered)].sort(compareSeriesMembers);
    const serverAnswered = progress?.answeredMembers ?? [];
    items.push({
      type: "series",
      group: {
        key,
        title:
          entry.question.series?.title ??
          all.find((member) => member.question.series?.title !== undefined)?.question.series
            ?.title ??
          entry.question.series?.id ??
          "",
        open,
        total,
        answered: (progress?.answered ?? 0) + answeredHere.length,
        answeredRows: [
          ...serverAnswered.map((member) => ({
            key: member.requestId,
            questionNumber: member.questionNumber,
            header: member.header,
          })),
          ...answeredHere.map((member) => ({
            key: member.question.requestId,
            questionNumber: member.question.questionNumber,
            header: member.question.questions[0]?.header ?? "",
          })),
        ],
        urgency: open
          .map((member) => questionUrgency(member.question))
          .reduce((best, urgency) => (URGENCY_RANK[urgency] < URGENCY_RANK[best] ? urgency : best)),
      },
    });
  }
  return items;
}

/** The note rides in the structured answer of the first question: `{ answers, note }`. */
export function answersWithNote(
  answers: ProviderUserInputAnswers,
  questionId: string | undefined,
  note: string,
): ProviderUserInputAnswers {
  const text = note.trim();
  if (text === "" || questionId === undefined || !(questionId in answers)) return answers;
  const chosen = answers[questionId];
  return {
    ...answers,
    [questionId]: {
      answers: Array.isArray(chosen) ? chosen : [String(chosen ?? "")],
      note: text,
    },
  };
}
