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
