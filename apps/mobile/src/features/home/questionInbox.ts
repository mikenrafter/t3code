import type {
  EnvironmentId,
  OrchestrationV2PendingQuestion,
  ProviderUserInputAnswers,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts";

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
