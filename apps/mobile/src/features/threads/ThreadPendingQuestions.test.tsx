import { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import { ComposerPendingQuestions } from "./ComposerPendingQuestions";
import type { OffscreenThreadQuestion } from "./PendingQuestionSheet";

vi.mock("./composerGestures/ComposerGestureTarget", () => ({
  useComposerGestureControls: () => null,
}));
vi.mock("react-native-reanimated", () => ({
  default: { View: ({ children }: { children: ReactNode }) => <div>{children}</div> },
  runOnJS: (callback: unknown) => callback,
  useAnimatedReaction: () => {},
  useAnimatedStyle: (read: () => unknown) => read(),
  useDerivedValue: (read: () => unknown) => ({ get: read }),
  withTiming: (value: number) => value,
}));

vi.mock("react-native", () => ({
  View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ScrollView: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Pressable: ({
    accessibilityLabel,
    children,
    disabled,
    onPress,
  }: {
    accessibilityLabel?: string;
    children: ReactNode;
    disabled?: boolean;
    onPress: () => void;
  }) => (
    <button type="button" aria-label={accessibilityLabel} disabled={disabled} onClick={onPress}>
      {children}
    </button>
  ),
}));
vi.mock("../../components/ui/AppText", () => ({
  AppText: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
vi.mock("../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../components/ui/useBarInset", () => ({ useSheetContentBottomInset: () => 0 }));
vi.mock("../../components/ui/Sheet", () => ({
  Sheet: ({ title, children }: { title: string; children: ReactNode }) => (
    <section role="dialog" aria-label={title}>
      {children}
    </section>
  ),
}));

it("collapses the question card to a count while keeping its jump sheet actionable", () => {
  // # catches: leaving the question text visible with the keyboard up or making the collapsed button inert
  // # reaches: the mounted banner switches from card to square, then a sheet row is pressed
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
  const container = document.createElement("div");
  const root = createRoot(container);
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
  const text = "Include a second build in the rehearsal?";
  const entry: OffscreenThreadQuestion = {
    question: {
      environmentId: EnvironmentId.make("host"),
      threadId: ThreadId.make("rehearsal"),
      threadTitle: "Rehearsal",
      requestId: RuntimeRequestId.make("second-build"),
      questions: [{ id: "second-build", header: "Build", question: text, options: [] }],
      kind: "blocking",
      createdAt: DateTime.makeUnsafe(0),
    },
    side: "above",
  };
  const second: OffscreenThreadQuestion = {
    question: {
      ...entry.question,
      requestId: RuntimeRequestId.make("relay"),
      questions: [{ id: "relay", header: "Relay", question: "Keep the old relay?", options: [] }],
      kind: "async",
    },
    side: "below",
  };
  const onJump = vi.fn();
  const render = (variant: "card" | "square") =>
    act(() =>
      root.render(
        <ComposerPendingQuestions
          questions={[entry, second]}
          keyboardVisible={variant === "square"}
          onJump={onJump}
        />,
      ),
    );

  render("card");
  const cardText = container.querySelector("button")?.textContent;
  render("square");
  const square = container.querySelector<HTMLButtonElement>("button:not(:disabled)");
  const compact = { accessibleName: square?.getAttribute("aria-label"), text: square?.textContent };
  act(() => square?.click());
  const row = container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')[1];
  act(() => row?.click());

  expect({
    lead: cardText?.includes(text),
    compact,
    jumpedTo: onJump.mock.calls,
    sheetAfterJump: container.querySelector('[role="dialog"]'),
  }).toEqual({
    lead: true,
    compact: { accessibleName: "2 unanswered questions", text: "2" },
    jumpedTo: [[second.question]],
    sheetAfterJump: null,
  });
});
