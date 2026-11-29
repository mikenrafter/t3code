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
  _entry: OrchestrationV2PendingQuestion,
  _answers: ProviderUserInputAnswers,
  _respondToUserInput: (target: QuestionResponseTarget) => Promise<QuestionResponse>,
  _refreshQuestions: (environmentId: EnvironmentId) => Promise<void>,
): Promise<QuestionResponse> {
  return "failed";
}
