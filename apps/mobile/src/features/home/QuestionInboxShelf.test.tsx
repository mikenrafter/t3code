// @vitest-environment jsdom
import { EnvironmentId, ProjectId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

const { refresh, submit, dismiss, dismissedTarget } = vi.hoisted(() => ({
  refresh: vi.fn(),
  submit: vi.fn(),
  dismiss: vi.fn(),
  dismissedTarget: vi.fn(),
}));

vi.mock("react-native", () => {
  const Container = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    KeyboardAvoidingView: Container,
    Modal: Container,
    ScrollView: Container,
    Pressable: ({
      accessibilityLabel,
      accessibilityRole,
      onPress,
      children,
    }: {
      accessibilityLabel?: string;
      accessibilityRole?: string;
      onPress?: () => void;
      children?: ReactNode;
    }) => (
      <div aria-label={accessibilityLabel} role={accessibilityRole} onClick={onPress}>
        {children}
      </div>
    ),
    View: Container,
    Platform: { OS: "android" },
    useWindowDimensions: () => ({ height: 800, width: 400, fontScale: 1 }),
  };
});
vi.mock("react-native-keyboard-controller", () => ({
  KeyboardAvoidingView: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("react-native-reanimated", () => ({
  default: { View: ({ children }: { children?: ReactNode }) => <div>{children}</div> },
  cancelAnimation: () => {},
  Extrapolation: { CLAMP: "clamp" },
  interpolate: () => 0,
  runOnJS: <T,>(callback: T) => callback,
  useAnimatedReaction: () => {},
  useAnimatedStyle: () => ({}),
  useDerivedValue: (derive: () => number) => ({ value: derive() }),
  useSharedValue: <T,>(value: T) => ({ value }),
}));
vi.mock("react-native-gesture-handler/ReanimatedSwipeable", async () => {
  const { useState } = await import("react");
  const methods = { close: () => {}, reset: () => {} };
  return {
    default: ({
      children,
      onSwipeableRelease,
      renderRightActions,
    }: {
      children: ReactNode;
      onSwipeableRelease?: (translation: { value: number }, canceled: boolean) => boolean;
      renderRightActions: (
        progress: { value: number },
        translation: { value: number },
        swipeable: typeof methods,
      ) => ReactNode;
    }) => {
      const [distance, setDistance] = useState(0);
      const release = (distance: number) => {
        if (!onSwipeableRelease?.({ value: -distance }, false)) setDistance(distance);
      };
      return (
        <section>
          {children}
          <button
            type="button"
            aria-label="Release at 120 points"
            onClick={() => release(120)}
          />
          <button
            type="button"
            aria-label="Release at 300 points"
            onClick={() => release(300)}
          />
          {distance > 0 ? renderRightActions({ value: 1 }, { value: -distance }, methods) : null}
        </section>
      );
    },
  };
});
vi.mock("expo-haptics", () => ({}));
vi.mock("../../components/ui/Menu", () => ({ Menu: () => null }));
vi.mock("../settings/appearance/useScaledTextRole", () => ({
  useScaledTextRole: () => ({ fontSize: 11, lineHeight: 14 }),
}));
vi.mock("../../components/ui/useBarInset", () => ({ useSheetContentBottomInset: () => 48 }));
vi.mock("../../components/ProjectFavicon", () => ({ ProjectFavicon: () => null }));
vi.mock("../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../components/ui/AppText", () => ({
  AppText: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
vi.mock("../../components/ui/Dialog", () => ({ alert: vi.fn() }));
vi.mock("../../components/ui/Button", () => ({
  Button: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));
vi.mock("../../state/session", () => ({
  readEnvironmentScope: () => true,
  useEnvironmentScope: () => true,
  useEnvironmentsWithScope: (entries: ReadonlyArray<{ environmentId: EnvironmentId }>) =>
    new Set(entries.map(({ environmentId }) => environmentId)),
}));
vi.mock("../../lib/useUniwindTheme", () => ({
  useUniwindTheme: () => ({ "--color-card": "#181c23" }),
}));
vi.mock("../../state/threads", () => ({ threadEnvironment: { dismissUserInput: "dismiss" } }));
vi.mock("../../state/use-atom-command", () => ({
  useAtomCommand:
    (command: string) =>
    ({
      environmentId,
      input,
    }: {
      environmentId: EnvironmentId;
      input: { threadId: ThreadId; requestId: RuntimeRequestId };
    }) => {
      if (command !== "dismiss") throw new Error(`Unexpected command: ${command}`);
      dismissedTarget(environmentId, input.threadId, input.requestId);
      return dismiss();
    },
}));
vi.mock("../../state/atom-registry", () => ({ appAtomRegistry: { refresh } }));
vi.mock("../../state/shell", () => ({ environmentShell: { stateAtom: (id: string) => id } }));
vi.mock("../../state/use-thread-detail", () => ({ useThreadVisibleTurnItems: () => [] }));
vi.mock("../../state/use-selected-thread-requests", () => ({
  useThreadRequests: (
    thread: ComponentProps<typeof AnswerSheet>["entry"]["thread"],
    _approval: unknown,
    pendingQuestion: { requestId: RuntimeRequestId } | null,
  ) => ({
    activePendingUserInputAnswers: { platform: "Android" },
    onSubmitUserInput: submit,
    onDismissUserInput: () => {
      dismissedTarget(thread.environmentId, thread.id, pendingQuestion?.requestId);
      return dismiss();
    },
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

// why: only a message-delivery question with all defaults can settle without a reply.
// # catches: treating urgency or a single defaulted field as permission to settle a question.
// # reaches: short release reveals actions and dispatches only once the accept action is pressed.
it("accepts defaults without replying and leaves an incomplete sibling open", async () => {
  submit.mockClear();
  dismissedTarget.mockClear();
  dismiss.mockReset().mockResolvedValue({ _tag: "Success" });
  const field = { id: "platform", header: "Platform", question: "Which platform?", options: [] };
  const makeQuestion = (id: string, target: string, deviceDefault: boolean) => ({
    ...entry,
    question: {
      ...entry.question,
      requestId: RuntimeRequestId.make(id),
      urgency: "default" as const,
      questions: [
        { ...field, question: target, default: "Android" },
        {
          id: "device",
          header: "Device",
          question: "Which device?",
          options: [],
          ...(deviceDefault ? { default: "Pixel" } : {}),
        },
      ],
    },
  });
  const sibling = makeQuestion("needs-device", "Pick a release platform", false);
  const shortSwipe = makeQuestion("short-default", "Pick a beta platform", true);
  const fullSwipe = makeQuestion("full-default", "Pick a test platform", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const onOpenThread = vi.fn();
  const rowFor = (question: typeof sibling) =>
    [...host.querySelectorAll("section")].find((row) =>
      row.textContent?.includes(question.question.questions[0]!.question),
    );
  const press = async (row: HTMLElement, label: string) => {
    const action = row.querySelector<HTMLElement>(`[aria-label="${label}"]`);
    expect(action).not.toBeNull();
    await act(async () => action!.click());
  };

  try {
    act(() =>
      root.render(
        <QuestionInboxShelf
          entries={[sibling, shortSwipe, fullSwipe]}
          projectByKey={new Map()}
          now="1970-01-01T00:01:00.000Z"
          environmentLabel={() => "Development"}
          onOpenThread={onOpenThread}
        />,
      ),
    );
    expect(host.textContent).toContain("Pick a beta platform");
    expect(rowFor(shortSwipe)).toBeDefined();
    await press(rowFor(shortSwipe)!, "Release at 120 points");
    expect(dismiss).not.toHaveBeenCalled();
    expect(rowFor(shortSwipe)!.querySelector('[aria-label="Jump to thread"]')).not.toBeNull();
    await press(rowFor(shortSwipe)!, "Accept default");
    expect(dismissedTarget).toHaveBeenCalledExactlyOnceWith(
      environmentId,
      threadId,
      "short-default",
    );
    expect(rowFor(shortSwipe)).toBeUndefined();

    await press(rowFor(fullSwipe)!, "Release at 300 points");
    expect(dismissedTarget).toHaveBeenNthCalledWith(
      2,
      environmentId,
      threadId,
      "full-default",
    );
    expect(rowFor(fullSwipe)).toBeUndefined();

    await press(rowFor(sibling)!, "Release at 300 points");
    expect(rowFor(sibling)!.querySelector('[aria-label="Accept default"]')).toBeNull();
    expect(rowFor(sibling)!.querySelector('[aria-label="Jump to thread"]')).not.toBeNull();
    expect(dismiss).toHaveBeenCalledTimes(2);
    expect(submit).not.toHaveBeenCalled();
    expect(onOpenThread).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    dismiss.mockReset();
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
