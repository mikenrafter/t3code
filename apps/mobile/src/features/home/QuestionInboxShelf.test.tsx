// @vitest-environment jsdom
import { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

const { refresh, submit, dismiss } = vi.hoisted(() => ({
  refresh: vi.fn(),
  submit: vi.fn(),
  dismiss: vi.fn(),
}));

vi.mock("react-native", () => {
  const Container = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    KeyboardAvoidingView: Container,
    Modal: Container,
    Pressable: Container,
    View: Container,
    Platform: { OS: "android" },
    useWindowDimensions: () => ({ height: 800 }),
  };
});
vi.mock("react-native-reanimated", () => ({
  useDerivedValue: (derive: () => number) => ({ value: derive() }),
  useSharedValue: (value: number) => ({ value }),
}));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/ProjectFavicon", () => ({ ProjectFavicon: () => null }));
vi.mock("../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../components/ui/AppText", () => ({
  AppText: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
vi.mock("../../components/ui/Button", () => ({
  Button: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));
vi.mock("../../state/session", () => ({ useEnvironmentScope: () => true }));
vi.mock("../../state/atom-registry", () => ({ appAtomRegistry: { refresh } }));
vi.mock("../../state/shell", () => ({ environmentShell: { stateAtom: (id: string) => id } }));
vi.mock("../../state/use-thread-detail", () => ({ useThreadVisibleTurnItems: () => [] }));
vi.mock("../../state/use-selected-thread-requests", () => ({
  useThreadRequests: () => ({
    activePendingUserInputAnswers: { platform: "Android" },
    onSubmitUserInput: submit,
    onDismissUserInput: dismiss,
  }),
}));
vi.mock("../threads/PendingUserInputCard", () => ({
  PendingUserInputCard: (props: { onSubmit: () => void; onDismiss: () => void }) => (
    <>
      <button type="button" id="submit" onClick={props.onSubmit}>
        Submit
      </button>
      <button type="button" id="dismiss" onClick={props.onDismiss}>
        Dismiss
      </button>
    </>
  ),
}));

import { AnswerSheet } from "./QuestionInboxShelf";

const environmentId = EnvironmentId.make("question-environment");
const threadId = ThreadId.make("question-thread");
const requestId = RuntimeRequestId.make("platform-question");
const entry: ComponentProps<typeof AnswerSheet>["entry"] = {
  thread: { environmentId, id: threadId } as ComponentProps<typeof AnswerSheet>["entry"]["thread"],
  question: {
    environmentId,
    threadId,
    threadTitle: "Question thread",
    requestId,
    kind: "async",
    createdAt: DateTime.makeUnsafe(0),
    questions: [{ id: "platform", header: "Platform", question: "Which platform?", options: [] }],
  },
};

it.each([
  ["submit", `Runtime request ${requestId} is resolved.`],
  ["submit", `Runtime request ${requestId} is cancelled.`],
  ["submit", `Runtime request ${requestId} is expired.`],
  ["submit", `Runtime request ${requestId} was not found.`],
  ["submit", `Runtime request ${requestId} was already answered.`],
  ["dismiss", "This question has already been answered."],
] as const)("refreshes the stale sheet after %s fails with %s", async (action, failure) => {
  refresh.mockClear();
  const command = action === "submit" ? submit : dismiss;
  command.mockResolvedValueOnce({ _tag: "Failure", cause: Cause.fail(new Error(failure)) });
  const host = document.createElement("div");
  const root = createRoot(host);
  const onStale = vi.fn();
  const onAnswered = vi.fn();
  const onClose = vi.fn();
  try {
    act(() =>
      root.render(
        <AnswerSheet
          entry={entry}
          now="1970-01-01T00:01:00.000Z"
          isOpenRequest
          onClose={onClose}
          onAnswered={onAnswered}
          onStale={onStale}
          onOpenThread={onClose}
        />,
      ),
    );
    await act(async () => host.querySelector<HTMLButtonElement>(`#${action}`)!.click());
    expect(refresh).toHaveBeenCalledExactlyOnceWith(environmentId);
    expect(onStale).toHaveBeenCalledOnce();
    expect(onAnswered).not.toHaveBeenCalled();
    expect(host.textContent).toContain("This question has already been answered or closed.");
    expect(host.textContent).not.toContain("Try again.");
  } finally {
    act(() => root.unmount());
  }
});
