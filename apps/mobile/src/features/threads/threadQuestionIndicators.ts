import * as DateTime from "effect/DateTime";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { questionUrgency } from "../home/questionInbox";
import type { OffscreenThreadQuestion } from "./PendingQuestionSheet";

type QuestionThread = {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
};

type OpenQuestion = QuestionThread & { readonly requestId: string };

export type SeenQuestionRequests = Readonly<Record<string, readonly string[]>>;

export function getQuestionBackBadge(input: {
  readonly enabled: boolean;
  readonly phone: boolean;
  readonly currentThread: QuestionThread;
  readonly openQuestions: readonly OpenQuestion[];
  readonly seen: SeenQuestionRequests;
}): { readonly count: number; readonly label: string } | null {
  if (!input.enabled || !input.phone) return null;
  const count = input.openQuestions.filter(
    (question) =>
      !isInThread(question, input.currentThread) &&
      !input.seen[question.environmentId]?.includes(question.requestId),
  ).length;
  return count === 0 ? null : { count, label: count > 9 ? "9+" : String(count) };
}

/**
 * A full-screen app stands apart from the thread that opened it, so that thread's requests
 * count too. Approvals are not inbox questions; one waiting there counts once.
 */
export function getAppBackBadge(input: {
  readonly origin: QuestionThread;
  readonly originAwaiting: boolean;
  readonly openQuestions: readonly OpenQuestion[];
  readonly seen: SeenQuestionRequests;
}): { readonly count: number; readonly label: string } | null {
  const unseen = input.openQuestions.filter(
    (question) => !input.seen[question.environmentId]?.includes(question.requestId),
  ).length;
  const originListed = input.openQuestions.some((question) => isInThread(question, input.origin));
  const count = unseen + (input.originAwaiting && !originListed ? 1 : 0);
  return count === 0 ? null : { count, label: count > 9 ? "9+" : String(count) };
}

function isInThread(question: OpenQuestion, thread: QuestionThread): boolean {
  return question.environmentId === thread.environmentId && question.threadId === thread.threadId;
}

export function markThreadQuestionsSeen(
  seen: SeenQuestionRequests,
  thread: QuestionThread,
  openQuestions: readonly OpenQuestion[],
): SeenQuestionRequests {
  const known = seen[thread.environmentId] ?? [];
  const next = new Set(known);
  for (const question of openQuestions) {
    if (isInThread(question, thread)) next.add(question.requestId);
  }
  return next.size === known.length ? seen : { ...seen, [thread.environmentId]: [...next] };
}

export function pruneSeenQuestionRequests(
  seen: SeenQuestionRequests,
  environmentId: EnvironmentId,
  openQuestions: readonly OpenQuestion[],
): SeenQuestionRequests {
  const known = seen[environmentId];
  if (!known?.length) return seen;
  const open = new Set(
    openQuestions
      .filter((question) => question.environmentId === environmentId)
      .map((question) => String(question.requestId)),
  );
  const retained = known.filter((id) => open.has(id));
  if (retained.length === known.length) return seen;
  const next = { ...seen };
  if (retained.length === 0) delete next[environmentId];
  else next[environmentId] = retained;
  return next;
}

export type PendingQuestionPresentation =
  | { readonly kind: "none" | "header" }
  | { readonly kind: "card" | "square"; readonly lead: OffscreenThreadQuestion };

const urgencyRank = { blocking: 0, waiting: 1, default: 2 } as const;

export function comparePendingQuestions(
  left: OffscreenThreadQuestion,
  right: OffscreenThreadQuestion,
) {
  return (
    urgencyRank[questionUrgency(left.question)] - urgencyRank[questionUrgency(right.question)] ||
    DateTime.toEpochMillis(left.question.createdAt) -
      DateTime.toEpochMillis(right.question.createdAt)
  );
}

export function getPendingQuestionPresentation(input: {
  readonly enabled: boolean;
  readonly phone: boolean;
  readonly keyboardVisible: boolean;
  readonly gestureActive: boolean;
  readonly questions: readonly OffscreenThreadQuestion[];
}): PendingQuestionPresentation {
  const [first, ...rest] = input.questions;
  if (first === undefined) return { kind: "none" };
  if (!input.enabled || !input.phone) return { kind: "header" };
  if (input.gestureActive) return { kind: "none" };
  const lead = rest.reduce(
    (best, entry) => (comparePendingQuestions(entry, best) < 0 ? entry : best),
    first,
  );
  return { kind: input.keyboardVisible ? "square" : "card", lead };
}
