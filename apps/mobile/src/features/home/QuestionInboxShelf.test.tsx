// @vitest-environment jsdom
import { EnvironmentId, ProjectId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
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
    Pressable: ({
      accessibilityRole,
      children,
    }: {
      accessibilityRole?: string;
      children?: ReactNode;
    }) => <div role={accessibilityRole}>{children}</div>,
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

import { AnswerSheet, QuestionInboxShelf } from "./QuestionInboxShelf";

const environmentId = EnvironmentId.make("question-environment");
const threadId = ThreadId.make("question-thread");
const requestId = RuntimeRequestId.make("platform-question");
const entry: ComponentProps<typeof AnswerSheet>["entry"] = {
  thread: {
    environmentId,
    id: threadId,
    projectId: ProjectId.make("question-project"),
  } as ComponentProps<typeof AnswerSheet>["entry"]["thread"],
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

// why: shelf badges distinguish urgency from the delivery kind and keep old questions readable.
// catches: choosing the badge by kind alone or defaulting omitted async urgency to "Default".
it("renders urgency badges on the corresponding question rows", () => {
  const cases = [
    { id: "async-blocking", kind: "async", urgency: "blocking" },
    { id: "async-default", kind: "async", urgency: "default" },
    { id: "async-waiting", kind: "async", urgency: "waiting" },
    { id: "legacy-async", kind: "async" },
    { id: "provider-live", kind: "blocking" },
  ] as const;
  const entries = cases.map(({ id, ...metadata }) => ({
    ...entry,
    question: {
      ...entry.question,
      ...metadata,
      requestId: RuntimeRequestId.make(id),
      questions: [{ id, header: "Platform", question: id, options: [] }],
    },
  }));
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    act(() =>
      root.render(
        <QuestionInboxShelf
          entries={entries}
          projectByKey={new Map()}
          now="1970-01-01T00:01:00.000Z"
          environmentLabel={() => "Development"}
          onOpenThread={vi.fn()}
        />,
      ),
    );
    const rows = Array.from(host.querySelectorAll('[role="button"]'), (row) =>
      Array.from(row.querySelectorAll("span"), (text) => text.textContent),
    );
    expect(rows).toEqual([
      ["async-blocking", "Question thread · Development", "Blocking", expect.any(String)],
      ["async-default", "Question thread · Development", "Default", expect.any(String)],
      ["async-waiting", "Question thread · Development", "Waiting", expect.any(String)],
      ["legacy-async", "Question thread · Development", "Waiting", expect.any(String)],
      ["provider-live", "Question thread · Development", "Blocking", expect.any(String)],
    ]);
  } finally {
    act(() => root.unmount());
  }
});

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
