// @vitest-environment jsdom
import { EnvironmentId, ProjectId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

const { refresh, submit, dismiss, dismissedTarget, NoteInput, pickedAnswers } = vi.hoisted(() => ({
  pickedAnswers: { current: { platform: "Android" } as Record<string, string> },
  refresh: vi.fn(),
  submit: vi.fn(),
  dismiss: vi.fn(),
  dismissedTarget: vi.fn(),
  NoteInput: ({
    onChangeText,
    placeholder,
    value,
  }: {
    onChangeText?: (value: string) => void;
    placeholder?: string;
    value?: string;
  }) => (
    <input
      placeholder={placeholder}
      value={value}
      onInput={(event) => onChangeText?.(event.currentTarget.value)}
    />
  ),
}));

vi.mock("react-native", () => {
  const Container = ({
    children,
    className,
    accessibilityState,
  }: {
    children?: ReactNode;
    className?: string;
    accessibilityState?: { disabled?: boolean };
  }) => (
    <div data-class={className} aria-disabled={accessibilityState?.disabled}>
      {children}
    </div>
  );
  return {
    KeyboardAvoidingView: Container,
    Modal: Container,
    ScrollView: Container,
    TextInput: NoteInput,
    Pressable: ({
      accessibilityLabel,
      accessibilityRole,
      disabled,
      onPress,
      children,
    }: {
      accessibilityLabel?: string;
      accessibilityRole?: string;
      disabled?: boolean;
      onPress?: () => void;
      children?: ReactNode;
    }) => (
      <div
        aria-label={accessibilityLabel}
        role={accessibilityRole}
        // The innermost pressable takes the touch, as in React Native.
        onClick={(event) => {
          event.stopPropagation();
          if (!disabled) onPress?.();
        }}
      >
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
  AppTextInput: NoteInput,
  AppText: ({ children, className }: { children?: ReactNode; className?: string }) => (
    <span data-class={className}>{children}</span>
  ),
}));
vi.mock("../../components/ui/Dialog", () => ({ alert: vi.fn() }));
vi.mock("../../components/ui/Button", () => ({
  Button: ({ label, onPress, tone }: { label: string; onPress?: () => void; tone?: string }) => (
    <button type="button" data-tone={tone} onClick={onPress}>
      {label}
    </button>
  ),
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
    activePendingUserInputAnswers: pickedAnswers.current,
    onSubmitUserInput: submit,
    onDismissUserInput: () => {
      dismissedTarget(thread.environmentId, thread.id, pendingQuestion?.requestId);
      return dismiss();
    },
  }),
}));
vi.mock("../threads/PendingUserInputCard", () => ({
  PendingUserInputCard: (props: {
    onSubmit: () => void;
    onDismiss: () => void;
    beforeActions?: ReactNode;
    omitFirstHeader?: boolean;
    pendingUserInput: { dismissible?: boolean };
  }) => (
    <>
      <div data-options data-omit-first-header={String(props.omitFirstHeader === true)} />
      {props.beforeActions}
      <button type="button" id="submit" onClick={props.onSubmit}>
        Submit
      </button>
      {props.pendingUserInput.dismissible ? (
        <button type="button" id="dismiss" onClick={props.onDismiss}>
          Dismiss
        </button>
      ) : null}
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

// # catches: rendering separate series rows, following input order, using a closed member's
// urgency, or offering Next in series without opening the next question.
// # reaches: the first member is submitted, the series still has an open member and Next selects it.
it("groups a mobile question series and advances from the answer sheet", async () => {
  submit.mockReset().mockResolvedValue({ _tag: "Success" });
  const series = { id: "release", title: "Release checks" };
  const makeQuestion = (
    id: string,
    text: string,
    position: number,
    questionNumber: string,
    urgency: "blocking" | "waiting",
  ) => ({
    ...entry,
    question: {
      ...entry.question,
      requestId: RuntimeRequestId.make(id),
      createdAt: DateTime.makeUnsafe(position === 1 ? 1000 : 0),
      series: { ...series, position },
      questionNumber,
      urgency,
      questions: [{ id: "platform", header: text, question: text, options: [] }],
    },
  });
  const first = makeQuestion("series-platform", "Pick the platform", 1, "Q-02", "blocking");
  const next = makeQuestion("series-channel", "Pick the channel", 2, "Q-01", "waiting");
  const host = document.createElement("div");
  const root = createRoot(host);
  const action = (text: RegExp) => {
    const target = [...host.querySelectorAll<HTMLElement>('button, [role="button"]')].find(
      (element) =>
        text.test(element.getAttribute("aria-label") ?? "") || text.test(element.textContent ?? ""),
    );
    expect(target, String(text)).toBeDefined();
    return target!;
  };

  try {
    act(() =>
      root.render(
        <QuestionInboxShelf
          entries={[next, first, entry]}
          projectByKey={new Map()}
          now="1970-01-01T00:01:00.000Z"
          environmentLabel={() => "Development"}
          onOpenThread={vi.fn()}
        />,
      ),
    );
    const grouped = action(/Release checks/);
    expect(grouped.textContent).toContain("0 of 2 answered");
    expect(grouped.textContent).toContain("Blocking");
    expect(action(/Which platform\?/).textContent).toContain("Waiting");
    // The series card opens expanded (v3.1), so its members are listed without a tap.

    const ordered = [...host.querySelectorAll<HTMLElement>('button, [role="button"]')]
      .map((element) => element.textContent)
      .filter((label) => label?.includes("Pick the"));
    expect(ordered).toEqual([
      expect.stringContaining("Pick the platform"),
      expect.stringContaining("Pick the channel"),
    ]);
    await act(async () => action(/Pick the platform/).click());
    await act(async () => host.querySelector<HTMLButtonElement>("#submit")!.click());
    expect(submit).toHaveBeenNthCalledWith(1, {
      environmentId,
      input: { threadId, requestId: first.question.requestId, answers: { platform: "Android" } },
    });
    expect(action(/Release checks/).textContent).toContain("1 of 2 answered");
    expect(action(/Release checks/).textContent).toContain("Waiting");
    await act(async () => action(/Next(?::| in series)/).click());
    await act(async () => host.querySelector<HTMLButtonElement>("#submit")!.click());
    expect(submit).toHaveBeenNthCalledWith(2, {
      environmentId,
      input: { threadId, requestId: next.question.requestId, answers: { platform: "Android" } },
    });
  } finally {
    act(() => root.unmount());
    submit.mockReset();
  }
});

// # catches: treating supersession as a stale submission, dropping the draft on remount,
// or submitting the note to the original request.
// # reaches: the owner types in the old sheet, then a shell update replaces its pending request.
it("switches an open mobile answer sheet to its replacement and keeps the draft note", async () => {
  submit.mockReset().mockResolvedValue({ _tag: "Success" });
  const original = { ...entry, question: { ...entry.question, questionNumber: "Q-10" } };
  const replacement = {
    ...entry,
    question: {
      ...entry.question,
      requestId: RuntimeRequestId.make("series-replacement"),
      questionNumber: "Q-11",
      supersedes: [original.question.requestId],
      // The server nests the replaced question inside its replacement, as it does here.
      replaces: [
        {
          requestId: original.question.requestId,
          questions: original.question.questions,
          kind: "async" as const,
          createdAt: original.question.createdAt,
          questionNumber: original.question.questionNumber!,
          supersededBy: RuntimeRequestId.make("series-replacement"),
        },
      ],
      questions: [
        {
          id: "platform",
          header: "Release platform",
          question: "Which platform for the release?",
          options: [],
        },
      ],
    },
  };
  const host = document.createElement("div");
  const root = createRoot(host);
  const render = (entries: ComponentProps<typeof QuestionInboxShelf>["entries"]) =>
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
  const draft = () => {
    const input = host.querySelector<HTMLInputElement>("input[placeholder*='Note']");
    expect(input).not.toBeNull();
    return input!;
  };

  try {
    render([original]);
    const row = host.querySelector<HTMLElement>('[role="button"]');
    expect(row?.textContent).toContain("Which platform?");
    await act(async () => row!.click());
    const note = "Use the existing beta build.";
    const input = draft();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, note);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(draft().value).toBe(note);

    render([replacement]);
    expect(host.textContent).toContain("Q-10 was replaced by Q-11 while you were answering.");
    expect(draft().value).toBe(note);
    await act(async () => host.querySelector<HTMLButtonElement>("#submit")!.click());
    expect(submit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        environmentId,
        input: expect.objectContaining({ threadId, requestId: replacement.question.requestId }),
      }),
    );
  } finally {
    act(() => root.unmount());
    submit.mockReset();
  }
});

const seriesFixture = (
  id: string,
  number: string,
  text: string,
  extra: Record<string, unknown> = {},
) => ({
  ...entry,
  question: {
    ...entry.question,
    requestId: RuntimeRequestId.make(id),
    createdAt: DateTime.makeUnsafe(Number(number.slice(2))),
    questionNumber: number,
    series: { id: "release", title: "Release checks" },
    questions: [
      {
        id: "platform",
        header: text,
        question: text,
        options: [
          { label: "Android", description: "Android" },
          { label: "Web", description: "Web" },
        ],
      },
    ],
    ...extra,
  },
});
const progress = (answered: number, total: number, position: number, rows: string[] = []) => ({
  seriesProgress: {
    answered,
    total,
    position,
    answeredMembers: rows.map((number) => ({
      requestId: RuntimeRequestId.make(`done-${number}`),
      questionNumber: number,
      header: `Done ${number}`,
    })),
  },
});

const mountShelf = (entries: ComponentProps<typeof QuestionInboxShelf>["entries"]) => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const render = (next: ComponentProps<typeof QuestionInboxShelf>["entries"]) =>
    act(() =>
      root.render(
        <QuestionInboxShelf
          entries={next}
          projectByKey={new Map()}
          now="1970-01-01T00:01:00.000Z"
          environmentLabel={() => "Development"}
          onOpenThread={vi.fn()}
        />,
      ),
    );
  render(entries);
  const press = async (text: RegExp) => {
    const target = [...host.querySelectorAll<HTMLElement>('button, [role="button"]')].find(
      (element) =>
        text.test(element.getAttribute("aria-label") ?? "") || text.test(element.textContent ?? ""),
    );
    expect(target, String(text)).toBeDefined();
    await act(async () => target!.click());
  };
  return { host, render, press, unmount: () => act(() => root.unmount()) };
};
const spansWith = (host: HTMLElement, className: string) =>
  [...host.querySelectorAll<HTMLElement>("span")]
    .filter((span) => span.dataset.class?.includes(className))
    .map((span) => span.textContent);

// why: the progress a series card shows must survive the shell dropping an answered member, and
// a series with one member left must stay a series (fix-r1 S4).
// # catches: recounting from the cards on the shelf ("0 of 2" after the update), or ungrouping at
// one open member.
it("keeps the series count when the shell drops an answered member", async () => {
  submit.mockReset().mockResolvedValue({ _tag: "Success" });
  const open = (id: string, number: string, position: number, answered: number, rows: string[]) =>
    seriesFixture(id, number, `Pick ${number}`, progress(answered, 3, position, rows));
  const first = open("s1", "Q-01", 1, 0, []);
  const second = open("s2", "Q-02", 2, 0, []);
  const third = open("s3", "Q-03", 3, 0, []);
  const view = mountShelf([first, second, third]);
  try {
    expect(view.host.textContent).toContain("0 of 3 answered");
    await view.press(/Pick Q-01/);
    await act(async () => view.host.querySelector<HTMLButtonElement>("#submit")!.click());
    expect(view.host.textContent).toContain("1 of 3 answered");
    // The server's shell update: Q-01 is gone and the survivors carry the new counts.
    view.render([
      open("s2", "Q-02", 2, 1, ["Q-01"]),
      open("s3", "Q-03", 3, 1, ["Q-01"]),
    ]);
    expect(view.host.textContent).toContain("1 of 3 answered");
    expect(view.host.textContent).not.toContain("0 of 2");
    expect(spansWith(view.host, "text-foreground-muted")).toContain("Done Q-01");
    expect(view.host.textContent?.match(/Done Q-01/g)).toHaveLength(1);
    // Another device answers Q-02: one member left, and it stays grouped under its series title.
    view.render([open("s3", "Q-03", 3, 2, ["Q-01", "Q-02"])]);
    expect(view.host.textContent).toContain("2 of 3 answered");
    expect(view.host.textContent).toContain("Release checks");
  } finally {
    view.unmount();
    submit.mockReset();
  }
});

// why: v3.1 opens the series expanded, with answered members as greyed rows, and Q-nn as a pill
// (fidelity 1.1-1.3, 1.7). catches: collapsed default, dropped answered rows, plain-text numbers,
// a foreground-coloured bar.
it("opens a series expanded with answered rows, number pills and the accent bar", async () => {
  const view = mountShelf([
    seriesFixture("s9", "Q-09", "Question numbers", progress(3, 5, 4, ["Q-06", "Q-07", "Q-08"])),
    seriesFixture("s10", "Q-10", "Three measures", progress(3, 5, 5, ["Q-06", "Q-07", "Q-08"])),
  ]);
  try {
    expect(view.host.textContent).toContain("3 of 5 answered");
    expect(spansWith(view.host, "text-foreground-muted")).toEqual(
      expect.arrayContaining(["Q-06", "Done Q-06", "Q-07", "Q-08", "✓"]),
    );
    expect(spansWith(view.host, "text-update-foreground")).toEqual(["Q-09", "Q-10"]);
    expect(view.host.querySelector('[data-class*="bg-update-foreground"]')).not.toBeNull();
    await view.press(/Release checks/);
    expect(view.host.textContent).not.toContain("Question numbers");
    await view.press(/Release checks/);
    expect(view.host.textContent).toContain("Question numbers");
  } finally {
    view.unmount();
  }
});

// why: a numbered question that is not in a series shows its number as the pill too (fidelity 1.3).
it("shows a single numbered question with the number pill, not in its text", () => {
  const view = mountShelf([
    { ...entry, question: { ...entry.question, questionNumber: "Q-04" } },
  ]);
  try {
    expect(spansWith(view.host, "text-update-foreground")).toEqual(["Q-04"]);
    expect(view.host.textContent).not.toContain("Q-04 ·");
  } finally {
    view.unmount();
  }
});

// why: the agent may join a series by id and leave the title to its siblings (fix-r1 S5).
// catches: falling back to the raw series id when the first listed member has no title.
it("titles a series by a sibling when the first listed member has none", () => {
  const untitled = seriesFixture("u1", "Q-01", "Untitled joiner", {
    ...progress(0, 2, 1),
    series: { id: "release" },
  });
  const titled = seriesFixture("u2", "Q-02", "Titled sibling", progress(0, 2, 2));
  const view = mountShelf([untitled, titled]);
  try {
    expect(view.host.textContent).toContain("▾ Release checks");
    expect(view.host.textContent).not.toContain("▾ release");
  } finally {
    view.unmount();
  }
});

// why: after Submit the sheet keeps the answered question and offers Done and Next in the filled
// tone, with the series label using the series position (fidelity 2.1-2.3, fix-r1 S4 label).
// catches: replacing the sheet by a short panel, an unfilled Next, a label shifted by answering
// order.
it("keeps the answered question in the sheet after Submit with Done and a filled Next", async () => {
  submit.mockReset().mockResolvedValue({ _tag: "Success" });
  const view = mountShelf([
    seriesFixture("a1", "Q-04", "Pick the platform", progress(1, 3, 3, ["Q-01"])),
    seriesFixture("a2", "Q-05", "Pick the channel", progress(1, 3, 2, ["Q-01"])),
  ]);
  try {
    await view.press(/Pick the platform/);
    expect(view.host.textContent).toContain("Release checks · question 3 of 3");
    expect(spansWith(view.host, "text-update-foreground")).toContain("Q-04");
    await act(async () => view.host.querySelector<HTMLButtonElement>("#submit")!.click());
    const text = view.host.textContent ?? "";
    expect(text).toContain("Pick the platform");
    expect(text).toContain("Release checks · question 3 of 3");
    expect(text).toContain("✓ Answer sent · 1 left in this series");
    const locked = [...view.host.querySelectorAll<HTMLElement>("[aria-disabled]")].filter((node) =>
      /^[●○] /.test(node.textContent ?? ""),
    );
    expect(locked.map((node) => node.textContent)).toEqual(["● Android", "○ Web"]);
    const done = [...view.host.querySelectorAll<HTMLElement>("button[data-tone]")].find(
      (node) => node.textContent === "Done",
    );
    const next = [...view.host.querySelectorAll<HTMLElement>("button[data-tone]")].find((node) =>
      node.textContent?.startsWith("Next:"),
    );
    expect(done?.dataset.tone).toBe("secondary");
    expect(next?.dataset.tone).toBe("primary");
    expect(next?.textContent).toBe("Next: Q-05 →");
    expect(next?.parentElement?.parentElement).toBe(done?.parentElement?.parentElement);
  } finally {
    view.unmount();
    submit.mockReset();
  }
});

// why: the sheet title is the pill and the question's title, the "Replaces" line shows after a
// swap, and the note sits below the options and above the buttons (fidelity 5.3-5.5).
// catches: a thread-title heading, a missing replaces line, the note above the question.
it("titles the sheet with the pill, lists what it replaces and puts the note under the options", async () => {
  const replacement = {
    ...entry,
    question: {
      ...entry.question,
      requestId: RuntimeRequestId.make("r11"),
      questionNumber: "Q-11",
      questions: [{ id: "platform", header: "One dialect", question: "One dialect", options: [] }],
      replaces: [
      {
        requestId: RuntimeRequestId.make("r10"),
        questions: [{ id: "platform", header: "Three measures", question: "Q", options: [] }],
        kind: "async" as const,
        createdAt: DateTime.makeUnsafe(0),
        questionNumber: "Q-10",
        supersededBy: RuntimeRequestId.make("r11"),
      },
    ],
    },
  };
  const view = mountShelf([replacement]);
  try {
    await view.press(/One dialect/);
    const sheetTexts = spansWith(view.host, "font-bold");
    expect(sheetTexts).toEqual(expect.arrayContaining(["Q-11", "One dialect"]));
    expect(view.host.textContent).toContain("Replaces");
    expect(spansWith(view.host, "line-through")).toContain("Three measures");
    const order = [...view.host.querySelectorAll<HTMLElement>("[data-options], input, #submit")];
    expect(order.map((node) => node.tagName + (node.id || ""))).toEqual([
      "DIV",
      "INPUT",
      "BUTTONsubmit",
    ]);
  } finally {
    view.unmount();
  }
});

// why: dismissing a series member has no answer to show, so its sheet closes instead of staying
// open on the "already answered" panel.
// catches: keeping a series member's sheet open after a successful dismiss.
it("closes the sheet when a series member is dismissed", async () => {
  dismiss.mockReset().mockResolvedValue({ _tag: "Success" });
  const view = mountShelf([
    seriesFixture("d1", "Q-01", "Pick one", progress(0, 2, 1)),
    seriesFixture("d2", "Q-02", "Pick two", progress(0, 2, 2)),
  ]);
  try {
    await view.press(/Pick one/);
    expect(view.host.querySelector("#dismiss")).not.toBeNull();
    await act(async () => view.host.querySelector<HTMLButtonElement>("#dismiss")!.click());
    expect(view.host.querySelector("#dismiss")).toBeNull();
    expect(view.host.textContent).not.toContain("already been answered");
  } finally {
    view.unmount();
    dismiss.mockReset();
  }
});

const replacedCard = (extra: Record<string, unknown> = {}) => ({
  requestId: RuntimeRequestId.make("r10"),
  questions: [{ id: "platform", header: "Three measures", question: "Q", options: [] }],
  kind: "async" as const,
  createdAt: DateTime.makeUnsafe(0),
  questionNumber: "Q-10",
  supersededBy: RuntimeRequestId.make("r11"),
  ...extra,
});
const replacementEntry = (replaces: ReadonlyArray<ReturnType<typeof replacedCard>>) => ({
  ...entry,
  question: {
    ...entry.question,
    requestId: RuntimeRequestId.make("r11"),
    questionNumber: "Q-11",
    questions: [{ id: "platform", header: "One dialect", question: "One dialect", options: [] }],
    replaces: [...replaces],
  },
});

// why: the server rejects dismissing a cancelled superseded question, so its late-answer sheet must
// not offer Dismiss (fix-r2 S7). catches: `dismissible` true for every async question.
it("offers no Dismiss on a late-answer sheet but keeps it on the replacement's own sheet", async () => {
  const late = mountShelf([replacementEntry([replacedCard()])]);
  try {
    await late.press(/Answer replaced question Q-10/);
    expect(late.host.querySelector("#submit")).not.toBeNull();
    expect(late.host.querySelector("#dismiss")).toBeNull();
  } finally {
    late.unmount();
  }
  const own = mountShelf([replacementEntry([replacedCard()])]);
  try {
    await own.press(/One dialect/);
    expect(own.host.querySelector("#dismiss")).not.toBeNull();
  } finally {
    own.unmount();
  }
});

// why: another device's late answer must close the open late-answer sheet at once, not at a failed
// Submit (fix-r2 nit 4). catches: keeping a replaced entry answerable after it gained `lateAnswer`.
it("shows the already-answered state when a late answer arrives while its sheet is open", async () => {
  const view = mountShelf([replacementEntry([replacedCard()])]);
  try {
    await view.press(/Answer replaced question Q-10/);
    expect(view.host.querySelector("#submit")).not.toBeNull();
    view.render([replacementEntry([replacedCard({ lateAnswer: "Keep two measures" })])]);
    expect(view.host.querySelector("#submit")).toBeNull();
    expect(view.host.textContent).toContain("This question has already been answered or closed.");
  } finally {
    view.unmount();
  }
});

// why: the position in the sheet label follows the live entry when the agent adds an earlier
// sibling (fix-r2 nit 5). catches: reading the position from the snapshot the sheet opened with.
it("keeps the sheet's series position current while it is open", async () => {
  const view = mountShelf([
    seriesFixture("p1", "Q-01", "Pick one", progress(0, 2, 1)),
    seriesFixture("p2", "Q-02", "Pick two", progress(0, 2, 2)),
  ]);
  try {
    await view.press(/Pick one/);
    expect(view.host.textContent).toContain("Release checks · question 1 of 2");
    view.render([
      seriesFixture("p1", "Q-01", "Pick one", progress(0, 3, 2)),
      seriesFixture("p2", "Q-02", "Pick two", progress(0, 3, 3)),
    ]);
    expect(view.host.textContent).toContain("Release checks · question 2 of 3");
  } finally {
    view.unmount();
  }
});

// why: the locked view after Submit must show a free-text or custom "Other" answer (fix-r2 nit 3).
// catches: rendering only answers that match an option.
it.each([
  ["a custom answer beside the options", undefined, "Use the beta", ["○ Android", "○ Web", "● Use the beta"]],
  ["a free-text answer with no options", [], "Use the beta", ["● Use the beta"]],
])("shows %s in the locked answer", async (_name, options, answer, rows) => {
  submit.mockReset().mockResolvedValue({ _tag: "Success" });
  pickedAnswers.current = { platform: answer };
  const base = seriesFixture("c1", "Q-01", "Pick one", progress(0, 2, 1));
  const view = mountShelf([
    options === undefined
      ? base
      : {
          ...base,
          question: {
            ...base.question,
            questions: [{ ...base.question.questions[0]!, options }],
          },
        },
    seriesFixture("c2", "Q-02", "Pick two", progress(0, 2, 2)),
  ]);
  try {
    await view.press(/Pick one/);
    await act(async () => view.host.querySelector<HTMLButtonElement>("#submit")!.click());
    const locked = [...view.host.querySelectorAll<HTMLElement>("[aria-disabled]")]
      .map((node) => node.textContent ?? "")
      .filter((text) => /^[●○] /.test(text));
    expect(locked).toEqual(rows);
  } finally {
    view.unmount();
    submit.mockReset();
    pickedAnswers.current = { platform: "Android" };
  }
});

// why: a dismissed member was not answered, so the series count must not rise until the server
// says so (fix-r2 nit 2). catches: hiding a dismissed member through the answered path.
it("does not count a dismissed series member as answered", async () => {
  dismiss.mockReset().mockResolvedValue({ _tag: "Success" });
  const view = mountShelf([
    seriesFixture("x1", "Q-01", "Pick one", progress(0, 2, 1)),
    seriesFixture("x2", "Q-02", "Pick two", progress(0, 2, 2)),
  ]);
  try {
    await view.press(/Pick one/);
    await act(async () => view.host.querySelector<HTMLButtonElement>("#dismiss")!.click());
    expect(view.host.textContent).toContain("0 of 2 answered");
    expect(view.host.textContent).not.toContain("Pick one");
    expect(view.host.textContent).toContain("Pick two");
    expect(view.host.textContent).toContain("Needs you (1)");
  } finally {
    view.unmount();
    dismiss.mockReset();
  }
});

// why: the fidelity pass found these on the dark theme, where the old tokens equal the sheet colour
// (fix-r2 fidelity 1, 2, 3). catches: a muted pill with no surface of its own, a banner class that
// does not exist, and a Done button with nothing to bound it.
it("gives the muted pill, the supersede banner and the Done button a visible surface", async () => {
  submit.mockReset().mockResolvedValue({ _tag: "Success" });
  const view = mountShelf([
    seriesFixture("v1", "Q-04", "Pick the platform", progress(1, 3, 2, ["Q-01"])),
    seriesFixture("v2", "Q-05", "Pick the channel", progress(1, 3, 3, ["Q-01"])),
  ]);
  try {
    const muted = [...view.host.querySelectorAll<HTMLElement>("span")].find(
      (span) => span.textContent === "Q-01",
    )?.parentElement;
    expect(muted?.dataset.class).toContain("bg-grouped-card");
    await view.press(/Pick the platform/);
    await act(async () => view.host.querySelector<HTMLButtonElement>("#submit")!.click());
    const done = [...view.host.querySelectorAll<HTMLElement>("button[data-tone]")].find(
      (node) => node.textContent === "Done",
    )!;
    const next = [...view.host.querySelectorAll<HTMLElement>("button[data-tone]")].find((node) =>
      node.textContent?.startsWith("Next:"),
    )!;
    expect(done.parentElement?.dataset.class).toContain("border-foreground-muted");
    // Next carries a transparent border of the same width, so both buttons stay the same height.
    expect(next.parentElement?.dataset.class).toContain("border-transparent");
  } finally {
    view.unmount();
    submit.mockReset();
  }
});

it("frames the supersede banner as a warning card", async () => {
  const original = { ...entry, question: { ...entry.question, questionNumber: "Q-10" } };
  const view = mountShelf([original]);
  try {
    await view.press(/Which platform\?/);
    view.render([
      {
        ...entry,
        question: {
          ...entry.question,
          requestId: RuntimeRequestId.make("n"),
          questionNumber: "Q-11",
          supersedes: [original.question.requestId],
        },
      },
    ]);
    const banner = [...view.host.querySelectorAll<HTMLElement>("span")].find((span) =>
      span.textContent?.includes("was replaced by"),
    );
    expect(banner?.dataset.class).toContain("border-warning-border");
    expect(banner?.dataset.class).toMatch(/(^| )bg-warning( |$)/);
    expect(banner?.dataset.class).not.toContain("warning-surface");
  } finally {
    view.unmount();
  }
});

// why: v3.1 shows the urgency icon alone on each open member and the word once in the header
// (fidelity 4). catches: repeating "Waiting" on every row.
it("shows the urgency word once, on the series header, and an icon on open members", () => {
  const view = mountShelf([
    seriesFixture("w1", "Q-01", "Pick one", progress(0, 2, 1)),
    seriesFixture("w2", "Q-02", "Pick two", progress(0, 2, 2)),
  ]);
  try {
    const rows = [...view.host.querySelectorAll<HTMLElement>('[role="button"]')];
    const header = rows.find((row) => row.textContent?.includes("0 of 2 answered"))!;
    const members = rows.filter((row) => /Pick (one|two)/.test(row.textContent ?? ""));
    expect(header.textContent).toContain("Waiting");
    expect(members).toHaveLength(2);
    for (const member of members) expect(member.textContent).not.toContain("Waiting");
    expect(view.host.textContent?.match(/Waiting/g)).toHaveLength(1);
  } finally {
    view.unmount();
  }
});

// why: the series card's count line gets the full card width under the header row (fidelity 7).
// catches: leaving it in the title column beside the urgency badge, where it clips.
it("puts the count line under the header row at the card's full width", () => {
  const view = mountShelf([
    seriesFixture("l1", "Q-01", "Pick one", progress(0, 2, 1)),
    seriesFixture("l2", "Q-02", "Pick two", progress(0, 2, 2)),
  ]);
  try {
    const count = [...view.host.querySelectorAll<HTMLElement>("span")].find((span) =>
      span.textContent?.startsWith("0 of 2 answered"),
    )!;
    expect(count.parentElement?.getAttribute("role")).toBe("button");
    expect(count.previousElementSibling?.textContent).toContain("Release checks");
    expect(count.previousElementSibling?.textContent).toContain("Waiting");
  } finally {
    view.unmount();
  }
});

// why: the replaces and late-answer lines read as children of the replacement, indented past the
// pill (fidelity 6). catches: ReplacedLines as a sibling of the pill row, flush with the card edge.
it("indents the replaces and late-answer lines under the replacement's title", () => {
  const view = mountShelf([
    seriesFixture("i1", "Q-01", "Pick one", {
      ...progress(0, 2, 1),
      questionNumber: "Q-11",
      replaces: [replacedCard({ lateAnswer: "Keep two measures" })],
    }),
    seriesFixture("i2", "Q-02", "Pick two", progress(0, 2, 2)),
  ]);
  try {
    const pill = [...view.host.querySelectorAll<HTMLElement>("span")].find(
      (span) => span.textContent === "Q-11",
    )!;
    // The pill sits in its own pressable, beside the column that holds the title and the lines.
    const pillPressable = pill.parentElement!.parentElement!;
    const row = pillPressable.parentElement!;
    const column = [...row.children].find((child) => child !== pillPressable)!;
    expect(column.textContent).toContain("Pick one");
    expect(column.textContent).toContain("replaces");
    expect(column.textContent).toContain("↩ Late answer to Q-10 sent to agent: Keep two measures");
  } finally {
    view.unmount();
  }
});

// why: the sheet title already shows `[Q-nn] header`, so the card must not repeat the header
// (fidelity 5). The card's own side is tested in PendingUserInputCard.test.tsx.
it("asks the card to omit its header when the sheet title shows it", async () => {
  const numbered = { ...entry, question: { ...entry.question, questionNumber: "Q-04" } };
  const view = mountShelf([numbered]);
  try {
    await view.press(/Which platform\?/);
    expect(view.host.querySelector("[data-omit-first-header]")?.getAttribute("data-omit-first-header")).toBe("true");
  } finally {
    view.unmount();
  }
  const plain = mountShelf([entry]);
  try {
    await plain.press(/Which platform\?/);
    expect(plain.host.querySelector("[data-omit-first-header]")?.getAttribute("data-omit-first-header")).toBe("false");
  } finally {
    plain.unmount();
  }
});

// why: the shelf shows the replaced question and its late answer inside the replacement's card, the
// late answer in the warning colour (fidelity 3.3).
// catches: dropping the late-answer line on mobile, the wrong colour, or reopening an answered one.
it("shows a late answer under the replacement and does not reopen it", async () => {
  const lateCard = {
    requestId: RuntimeRequestId.make("old"),
    questions: [{ id: "platform", header: "Three measures", question: "Q", options: [] }],
    kind: "async" as const,
    createdAt: DateTime.makeUnsafe(0),
    questionNumber: "Q-10",
    supersededBy: RuntimeRequestId.make("new"),
    lateAnswer: "Keep two measures",
  };
  const view = mountShelf([
    {
      ...entry,
      question: {
        ...entry.question,
        requestId: RuntimeRequestId.make("new"),
        questionNumber: "Q-11",
        replaces: [lateCard],
      },
    },
  ]);
  try {
    expect(
      spansWith(view.host, "text-warning-foreground").filter((text) => text?.startsWith("↩")),
    ).toEqual(["↩ Late answer to Q-10 sent to agent: Keep two measures"]);
    expect(spansWith(view.host, "line-through")).toEqual(["Three measures"]);
    await view.press(/Answer replaced question Q-10/);
    expect(view.host.querySelector("#submit")).toBeNull();
  } finally {
    view.unmount();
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
          onDismissed={vi.fn()}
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
