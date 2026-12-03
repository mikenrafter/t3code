import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import type { MobileInboxQuestion } from "../home/questionInbox";
import type { OffscreenThreadQuestion } from "./ThreadPendingQuestions";

type QuestionThread = {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
};

type OpenQuestion = Pick<MobileInboxQuestion, "environmentId" | "threadId" | "requestId">;

export type SeenQuestionRequests = Readonly<Record<string, readonly string[]>>;

export function getQuestionBackBadge(_input: {
  readonly enabled: boolean;
  readonly phone: boolean;
  readonly currentThread: QuestionThread;
  readonly openQuestions: readonly OpenQuestion[];
  readonly seen: SeenQuestionRequests;
}): { readonly count: number; readonly label: string } | null {
  return null;
}

export function markThreadQuestionsSeen(
  seen: SeenQuestionRequests,
  _thread: QuestionThread,
  _openQuestions: readonly OpenQuestion[],
): SeenQuestionRequests {
  return seen;
}

export function pruneSeenQuestionRequests(
  seen: SeenQuestionRequests,
  _environmentId: EnvironmentId,
  _openQuestions: readonly OpenQuestion[],
): SeenQuestionRequests {
  return seen;
}

export type PendingQuestionPresentation =
  | { readonly kind: "none" | "header" }
  | { readonly kind: "card" | "square"; readonly lead: OffscreenThreadQuestion };

export function getPendingQuestionPresentation(input: {
  readonly enabled: boolean;
  readonly phone: boolean;
  readonly keyboardVisible: boolean;
  readonly gestureActive: boolean;
  readonly questions: readonly OffscreenThreadQuestion[];
}): PendingQuestionPresentation {
  return { kind: input.questions.length === 0 ? "none" : "header" };
}
