import type {
  EnvironmentId,
  OrchestrationV2PendingQuestion,
  OrchestrationV2ProjectedTurnItem,
  ProviderUserInputAnswers,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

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
