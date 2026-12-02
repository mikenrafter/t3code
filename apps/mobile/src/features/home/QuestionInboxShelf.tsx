import {
  AuthOrchestrationOperateScope,
  type OrchestrationV2PendingQuestion,
  type ProviderUserInputAnswers,
  type RuntimeRequestId,
} from "@t3tools/contracts";
import {
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import * as DateTime from "effect/DateTime";
import { useGT } from "gt-react-native";
import { useMemo, useRef, useState } from "react";
import {
  KeyboardAvoidingView as NativeKeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useDerivedValue, useSharedValue } from "react-native-reanimated";
import { useSheetContentBottomInset } from "../../components/ui/useBarInset";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";

import { ProjectFavicon } from "../../components/ProjectFavicon";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text, AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { cn } from "../../lib/cn";
import { scopedProjectKey } from "../../lib/scopedEntities";
import { relativeTime } from "../../lib/time";
import { useStableCallback } from "../../lib/useStableCallback";
import { useUniwindTheme } from "../../lib/useUniwindTheme";
import {
  readEnvironmentScope,
  useEnvironmentScope,
  useEnvironmentsWithScope,
} from "../../state/session";
import { appAtomRegistry } from "../../state/atom-registry";
import { environmentShell } from "../../state/shell";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useThreadRequests } from "../../state/use-selected-thread-requests";
import { PendingUserInputCard } from "../threads/PendingUserInputCard";
import { QuestionNumberPill } from "../threads/QuestionNumberPill";
import { useThreadVisibleTurnItems } from "../../state/use-thread-detail";
import {
  answerInboxQuestion,
  answersWithNote,
  groupInboxSeries,
  questionContextLine,
  seriesKey,
  type MobileInboxQuestion,
  type SeriesGroup,
} from "./questionInbox";
import { QuestionUrgencyBadge } from "../threads/QuestionUrgencyBadge";
import { ThreadSwipeable } from "./thread-swipe-actions";

interface ShelfEntry {
  readonly thread: EnvironmentThreadShell;
  readonly question: MobileInboxQuestion;
  readonly openInThread?: boolean;
}

const androidAnswerSheet = Platform.OS === "android";
// The keyboard controller disables native resize for Android modals.
const AnswerSheetKeyboardView = androidAnswerSheet
  ? KeyboardAvoidingView
  : NativeKeyboardAvoidingView;
const AnswerSheetContent = androidAnswerSheet ? ScrollView : View;

/** Superseded questions ride inside their replacement and stay answerable from there. */
function replacedEntries(entry: ShelfEntry): ShelfEntry[] {
  return (entry.question.replaces ?? []).map((replaced) => ({
    thread: entry.thread,
    question: {
      ...replaced,
      environmentId: entry.question.environmentId,
      threadId: entry.question.threadId,
      threadTitle: entry.question.threadTitle,
    },
  }));
}

function questionKey({ question }: ShelfEntry): string {
  return JSON.stringify([question.environmentId, question.threadId, question.requestId]);
}

function hasStatedDefaults(question: OrchestrationV2PendingQuestion): boolean {
  return (
    question.kind === "async" &&
    question.questions.length > 0 &&
    question.questions.every((field) => Boolean(field.default?.trim()))
  );
}

function responseOutcome(
  requestId: RuntimeRequestId,
  result: AtomCommandResult<unknown, unknown> | undefined,
) {
  if (result?._tag === "Success") return "answered";
  if (result?._tag === "Failure") {
    const error = squashAtomCommandFailure(result);
    const request = `Runtime request ${requestId}`;
    if (
      error instanceof Error &&
      [
        `${request} was already answered.`,
        `${request} is resolved.`,
        `${request} is cancelled.`,
        `${request} is expired.`,
        `${request} was not found.`,
        "This question has already been answered.",
      ].some((message) => error.message.endsWith(message))
    ) {
      return "already-answered";
    }
  }
  return "failed";
}

export function AnswerSheet(props: {
  readonly entry: ShelfEntry;
  readonly now: string;
  readonly isOpenRequest: boolean;
  readonly onClose: () => void;
  readonly onAnswered: () => void;
  /** The question was dismissed without an answer. */
  readonly onDismissed: () => void;
  readonly onStale: () => void;
  readonly onOpenThread: () => void;
  /** The note being typed. The shelf owns it so a replacement question keeps the draft. */
  readonly note?: string;
  readonly onNoteChange?: (note: string) => void;
  /** Says the question this sheet was opened for was replaced while the owner answered. */
  readonly banner?: string | null;
  /** `Series title · question 2 of 5` */
  readonly seriesLabel?: string | null;
  /**
   * Set for a member of a series. The sheet then stays open after Submit, showing the answered
   * question, how many members are left and the next one.
   */
  readonly afterAnswer?: {
    readonly left: number;
    readonly next: ShelfEntry | null;
    readonly onNext: () => void;
  } | null;
}) {
  const gt = useGT();
  const { question, thread } = props.entry;
  const [localNote, setLocalNote] = useState("");
  const note = props.note ?? localNote;
  const changeNote = props.onNoteChange ?? setLocalNote;
  const [status, setStatus] = useState<"failed" | "dismiss-failed" | "already-answered" | null>(
    null,
  );
  /** What this sheet sent, kept so the answered question stays on screen after Submit. */
  const [sent, setSent] = useState<ProviderUserInputAnswers | null>(null);
  const pendingQuestion = {
    requestId: question.requestId,
    createdAt: DateTime.formatIso(question.createdAt),
    questions: question.questions.map((field) => ({
      ...field,
      multiSelect: field.multiSelect ?? false,
    })),
    responseCapability: question.kind === "blocking" ? ("live" as const) : ("message" as const),
    // A superseded question is cancelled on the server, which refuses a dismiss.
    dismissible: question.kind === "async" && question.supersededBy === undefined,
  };
  const actions = useThreadRequests(thread, null, pendingQuestion);
  const visibleTurnItems = useThreadVisibleTurnItems({
    environmentId: question.environmentId,
    threadId: question.threadId,
  });
  const contextLine = questionContextLine(visibleTurnItems, question.requestId);
  const canOperateThread = useEnvironmentScope(
    question.environmentId,
    AuthOrchestrationOperateScope,
  );
  const { height } = useWindowDimensions();
  const sheetBottomInset = useSheetContentBottomInset();
  const maxHeight = useDerivedValue(() => height * 0.62);
  const cardProgress = useSharedValue(1);
  const cardCoverage = useSharedValue(0);
  const resolved = status === "already-answered" || !props.isOpenRequest;
  const refreshQuestions = async (environmentId: typeof question.environmentId) => {
    appAtomRegistry.refresh(environmentShell.stateAtom(environmentId));
    props.onStale();
  };
  const submit = async () => {
    const answers = actions.activePendingUserInputAnswers;
    if (answers === null) return;
    const outcome = await answerInboxQuestion(
      question,
      question.kind === "async"
        ? answersWithNote(answers, question.questions[0]?.id, note)
        : answers,
      async (target) =>
        responseOutcome(question.requestId, await actions.onSubmitUserInput(target)),
      refreshQuestions,
    );
    if (outcome === "answered") {
      setSent(answers);
      props.onAnswered();
    } else setStatus(outcome);
  };
  const dismiss = async () => {
    const outcome = responseOutcome(question.requestId, await actions.onDismissUserInput());
    if (outcome === "answered") {
      // A dismissed question leaves no answered view to show, so the sheet closes.
      props.onDismissed();
    } else if (outcome === "already-answered") {
      await refreshQuestions(question.environmentId);
      setStatus(outcome);
    } else {
      setStatus("dismiss-failed");
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={props.onClose}>
      <AnswerSheetKeyboardView
        {...(androidAnswerSheet ? { automaticOffset: true } : {})}
        className="flex-1 justify-end"
        behavior="padding"
      >
        <Pressable
          className="absolute inset-0 bg-black/50"
          accessibilityLabel={gt("Close")}
          onPress={props.onClose}
        />
        <AnswerSheetContent
          {...(androidAnswerSheet
            ? {
                className: "shrink grow-0",
                keyboardShouldPersistTaps: "handled",
                nestedScrollEnabled: true,
              }
            : {})}
        >
          <View
            className="gap-3 rounded-t-3xl bg-card px-4 pt-4"
            style={{ paddingBottom: sheetBottomInset + 20 }}
          >
            <View className="h-1 w-8 self-center rounded-full bg-border" />
            <View className="flex-row items-center justify-between gap-2">
              {question.questionNumber ? (
                <View className="min-w-0 flex-1 flex-row items-center gap-2">
                  <QuestionNumberPill number={question.questionNumber} />
                  <Text
                    className="min-w-0 flex-1 font-sans text-base font-bold text-foreground"
                    numberOfLines={2}
                  >
                    {question.questions[0]?.header}
                  </Text>
                </View>
              ) : (
                <Text
                  className="min-w-0 flex-1 font-sans text-base font-bold text-foreground"
                  numberOfLines={1}
                >
                  {question.threadTitle}
                </Text>
              )}
              <Text numberOfLines={1} className="shrink-0 font-sans text-xs text-foreground-muted">
                {relativeTime(DateTime.formatIso(question.createdAt), Date.parse(props.now))}
              </Text>
            </View>
            {(!resolved || sent !== null) && (props.seriesLabel || question.questionNumber) ? (
              <Text className="font-sans text-xs text-foreground-muted">
                {props.seriesLabel ?? question.threadTitle}
              </Text>
            ) : null}
            {!resolved && props.banner ? (
              <Text
                accessibilityLiveRegion="polite"
                className="rounded-xl border border-warning-border bg-warning px-3 py-2 font-sans text-xs text-warning-foreground"
              >
                {props.banner}
              </Text>
            ) : null}
            {!resolved && (question.replaces?.length ?? 0) > 0 ? (
              <View className="flex-row flex-wrap items-center gap-1">
                <Text className="font-sans text-xs text-foreground-muted">{gt("Replaces")}</Text>
                {question.replaces?.map((old) => (
                  <View key={old.requestId} className="flex-row items-center gap-1">
                    {old.questionNumber ? (
                      <QuestionNumberPill number={old.questionNumber} muted />
                    ) : null}
                    <Text className="font-sans text-xs text-foreground-muted line-through">
                      {old.questions[0]?.header}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
            {!resolved && question.supersededBy !== undefined ? (
              <Text className="font-sans text-xs text-foreground-muted">
                {gt("Replaced by a newer question. Your answer is still delivered to the agent.")}
              </Text>
            ) : null}
            {!resolved && sent === null && contextLine ? (
              <Text numberOfLines={2} className="font-sans text-xs italic text-foreground-muted">
                {contextLine}
              </Text>
            ) : null}
            {sent !== null ? (
              <SentAnswer question={question} answers={sent} />
            ) : resolved ? (
              <Text accessibilityLiveRegion="polite" className="font-sans text-sm text-foreground">
                {gt("This question has already been answered or closed.")}
              </Text>
            ) : (
              <PendingUserInputCard
                environmentId={question.environmentId}
                threadId={question.threadId}
                workspaceRoot={thread.worktreePath}
                canOperateThread={canOperateThread}
                pendingUserInput={pendingQuestion}
                maxHeight={maxHeight}
                collapsed={false}
                onToggleCollapsed={props.onClose}
                onOpenThread={props.onOpenThread}
                cardProgress={cardProgress}
                cardCoverage={cardCoverage}
                drafts={actions.activePendingUserInputDrafts}
                answers={actions.activePendingUserInputAnswers}
                respondingUserInputId={actions.respondingUserInputId}
                onSelectOption={actions.onSelectUserInputOption}
                onChangeCustomAnswer={actions.onChangeUserInputCustomAnswer}
                onSubmit={submit}
                onDismiss={dismiss}
                omitFirstHeader={question.questionNumber !== undefined}
                beforeActions={
                  question.kind === "async" ? (
                    <AppTextInput
                      value={note}
                      onChangeText={changeNote}
                      placeholder={gt("Note (optional)")}
                      accessibilityLabel={gt("Note (optional)")}
                      multiline
                      className="min-h-10 rounded-xl border border-border px-3 py-2 font-sans text-sm text-foreground"
                    />
                  ) : null
                }
              />
            )}
            {sent === null && !resolved && (status === "failed" || status === "dismiss-failed") ? (
              <Text
                accessibilityLiveRegion="polite"
                className="font-sans text-sm text-danger-foreground"
              >
                {status === "failed"
                  ? gt("Could not submit the answer. Try again.")
                  : gt("Try again.")}
              </Text>
            ) : null}
            {sent !== null && props.afterAnswer ? (
              <>
                <Text
                  accessibilityLiveRegion="polite"
                  className="font-sans text-xs text-foreground-muted"
                >
                  {gt("✓ Answer sent · {count} left in this series", {
                    count: String(props.afterAnswer.left),
                  })}
                </Text>
                <View className="flex-row gap-2">
                  {/* The border bounds Done on the dark theme, where its fill equals the sheet. */}
                  <View className="flex-1 rounded-full border border-foreground-muted/40">
                    <Button label={gt("Done")} tone="secondary" fullWidth onPress={props.onClose} />
                  </View>
                  {props.afterAnswer.next ? (
                    <View className="flex-1 rounded-full border border-transparent">
                      <Button
                        label={gt("Next: {number} →", {
                          number:
                            props.afterAnswer.next.question.questionNumber ??
                            props.afterAnswer.next.question.questions[0]?.header ??
                            "",
                        })}
                        tone="primary"
                        fullWidth
                        onPress={props.afterAnswer.onNext}
                      />
                    </View>
                  ) : null}
                </View>
              </>
            ) : null}
            {resolved && sent === null ? (
              <Button label={gt("Open thread")} tone="secondary" onPress={props.onOpenThread} />
            ) : null}
          </View>
        </AnswerSheetContent>
      </AnswerSheetKeyboardView>
    </Modal>
  );
}

/** The question as it was answered: options locked, the chosen one selected. */
function SentAnswer(props: {
  readonly question: MobileInboxQuestion;
  readonly answers: ProviderUserInputAnswers;
}) {
  const field = props.question.questions[0];
  if (field === undefined) return null;
  const given = props.answers[field.id];
  const chosen = new Set<string>(
    typeof given === "string" ? [given] : Array.isArray(given) ? (given as ReadonlyArray<string>) : [],
  );
  const optionValues = new Set(field.options.map((option) => option.value ?? option.label.trim()));
  // A free-text or custom "Other" answer matches no option and gets a selected row of its own.
  const custom = [...chosen].filter((value) => value.trim() !== "" && !optionValues.has(value));
  const rows = [
    ...field.options.map((option) => ({
      key: option.value ?? option.label,
      label: option.label,
      picked: chosen.has(option.value ?? option.label.trim()),
    })),
    ...custom.map((value) => ({ key: `custom:${value}`, label: value, picked: true })),
  ];
  return (
    <View className="gap-1.5">
      {rows.map((row) => (
        <View
          key={row.key}
          accessibilityState={{ selected: row.picked, disabled: true }}
          className={cn(
            "rounded-xl border px-3 py-2",
            row.picked ? "border-primary bg-primary/10" : "border-border opacity-45",
          )}
        >
          <Text className="font-sans text-sm text-foreground">
            {row.picked ? "● " : "○ "}
            {row.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function QuestionInboxShelf(props: {
  readonly entries: ReadonlyArray<ShelfEntry>;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly now: string;
  readonly onSwipeableWillOpen?: ((methods: SwipeableMethods) => void) | undefined;
  readonly onSwipeableClose?: ((methods: SwipeableMethods) => void) | undefined;
  readonly environmentLabel: (thread: EnvironmentThreadShell) => string;
  readonly onOpenThread: (
    thread: EnvironmentThreadShell,
    question: MobileInboxQuestion,
  ) => void;
}) {
  const gt = useGT();
  const [selected, setSelected] = useState<ShelfEntry | null>(null);
  const [note, setNote] = useState("");
  const [banner, setBanner] = useState<string | null>(null);
  const [collapsedSeries, setCollapsedSeries] = useState<ReadonlySet<string>>(() => new Set());
  const [answeredKeys, setAnsweredKeys] = useState<ReadonlySet<string>>(() => new Set());
  // Dismissed questions leave the shelf without counting as answered.
  const [dismissedKeys, setDismissedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const acceptingKeys = useRef(new Set<string>());
  const { width } = useWindowDimensions();
  const [shelfWidth, setShelfWidth] = useState<number>();
  const cardColor = useUniwindTheme()["--color-card"];
  const environments = useMemo(() => props.entries.map(({ question }) => question), [props.entries]);
  const permittedEnvironments = useEnvironmentsWithScope(
    environments,
    AuthOrchestrationOperateScope,
  );
  const dismissQuestion = useAtomCommand(threadEnvironment.dismissUserInput, {
    reportFailure: false,
  });
  const shelfEntries = props.entries.filter((entry) => !dismissedKeys.has(questionKey(entry)));
  const entries = shelfEntries.filter((entry) => !answeredKeys.has(questionKey(entry)));
  const items = groupInboxSeries(shelfEntries, (entry) => answeredKeys.has(questionKey(entry)));
  // A sheet opened for a superseded question (a late answer) may find it under a replacement. An
  // open question's sheet looks only at the top level, so a replacement that carries the question
  // in `replaces` takes the sheet over instead of leaving it on the old one.
  const lateAnswerSheet = selected?.question.supersededBy !== undefined;
  const currentEntry = selected
    ? (lateAnswerSheet
        ? props.entries.flatMap((entry) => [entry, ...replacedEntries(entry)])
        : props.entries
      ).find((entry) => questionKey(entry) === questionKey(selected))
    : undefined;
  // A superseded question's replacement takes over the open sheet and keeps the typed note.
  const replacement =
    selected && !currentEntry && !lateAnswerSheet
      ? props.entries.find(
          (entry) =>
            entry.question.environmentId === selected.question.environmentId &&
            entry.question.threadId === selected.question.threadId &&
            (entry.question.supersedes?.includes(selected.question.requestId) === true ||
              entry.question.replaces?.some(
                (replaced) => replaced.requestId === selected.question.requestId,
              ) === true),
        )
      : undefined;
  if (selected && replacement) {
    setBanner(
      gt("{from} was replaced by {to} while you were answering. Your note is kept below.", {
        from: selected.question.questionNumber ?? selected.question.questions[0]?.header ?? "",
        to: replacement.question.questionNumber ?? replacement.question.questions[0]?.header ?? "",
      }),
    );
    setSelected(replacement);
  }
  const close = () => {
    setSelected(null);
    setNote("");
    setBanner(null);
  };
  const open = (entry: ShelfEntry) => {
    setNote("");
    setBanner(null);
    setSelected(entry);
  };
  const hide = (entry: ShelfEntry) =>
    setAnsweredKeys((previous) => new Set([...previous, questionKey(entry)]));
  const hideDismissed = (entry: ShelfEntry) =>
    setDismissedKeys((previous) => new Set([...previous, questionKey(entry)]));
  const acceptDefault = useStableCallback(async (key: string) => {
    const entry = entries.find((candidate) => questionKey(candidate) === key);
    if (!entry || acceptingKeys.current.has(key) || selected) return;
    const { question } = entry;
    if (
      entry.openInThread ||
      !hasStatedDefaults(question) ||
      !readEnvironmentScope(question.environmentId, AuthOrchestrationOperateScope)
    ) {
      return;
    }

    acceptingKeys.current.add(key);
    const { environmentId, threadId, requestId } = question;
    let settled = false;
    try {
      const outcome = responseOutcome(
        requestId,
        await dismissQuestion({ environmentId, input: { threadId, requestId } }),
      );
      if (outcome === "failed") {
        Dialog.alert(gt("Could not accept the default."), gt("Try again."));
        return;
      }
      settled = true;
      hide(entry);
      if (outcome === "already-answered") {
        appAtomRegistry.refresh(environmentShell.stateAtom(environmentId));
      }
    } finally {
      if (!settled) acceptingKeys.current.delete(key);
    }
  });
  const openThread = useStableCallback((key: string) => {
    const entry = entries.find((candidate) => questionKey(candidate) === key);
    if (entry && !acceptingKeys.current.has(key)) props.onOpenThread(entry.thread, entry.question);
  });
  const openAnswerSheet = useStableCallback((key: string) => {
    const entry = entries.find((candidate) => questionKey(candidate) === key);
    if (!entry || acceptingKeys.current.has(key)) return;
    if (entry.openInThread) props.onOpenThread(entry.thread, entry.question);
    else open(entry);
  });
  const toggleSeries = (key: string) =>
    setCollapsedSeries((previous) => {
      const next = new Set(previous);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  // A series member's sheet stays open after Submit with Done and Next. A late answer to a replaced
  // question does not: its series moved on.
  const selectedGroup =
    selected === null
      ? undefined
      : items.find(
          (item): item is Extract<typeof item, { type: "series" }> =>
            item.type === "series" && item.group.key === seriesKey(selected),
        )?.group;
  const afterAnswer =
    selected !== null &&
    selected.question.supersededBy === undefined &&
    selected.question.series !== undefined &&
    (selectedGroup !== undefined ||
      (selected.question.seriesProgress?.total ?? 0) >= 2 ||
      answeredKeys.has(questionKey(selected)))
      ? {
          left: selectedGroup?.open.length ?? 0,
          next: selectedGroup?.open[0] ?? null,
          onNext: () => {
            const next = selectedGroup?.open[0];
            if (next) open(next);
          },
        }
      : null;
  const acceptLabel = gt("Accept default");
  const jumpLabel = gt("Jump to thread");
  const releaseLabel = gt("Release to accept default");

  return (
    <>
      {entries.length > 0 ? (
        <View
          className="gap-1 px-2 pb-3"
          onLayout={({ nativeEvent: { layout } }) => setShelfWidth(layout.width)}
        >
          <Text className="px-3 pt-1 font-sans text-sm font-bold text-foreground">
            {gt("Needs you ({count})", { count: String(entries.length) })}
          </Text>
          {items.map((item) => {
            if (item.type === "series") {
              return (
                <SeriesCard
                  key={item.group.key}
                  group={item.group}
                  expanded={!collapsedSeries.has(item.group.key)}
                  environmentLabel={props.environmentLabel}
                  onToggle={() => toggleSeries(item.group.key)}
                  onOpen={(entry) => openAnswerSheet(questionKey(entry))}
                  onOpenReplaced={(replaced) => open(replaced)}
                />
              );
            }
            const entry = item.entry;
            const { question, thread } = entry;
            const project = props.projectByKey.get(
              scopedProjectKey(thread.environmentId, thread.projectId),
            );
            const more = question.questions.length - 1;
            const key = questionKey(entry);
            const canAccept =
              !entry.openInThread &&
              hasStatedDefaults(question) &&
              permittedEnvironments.has(question.environmentId);
            const jumpAction = {
              accessibilityLabel: jumpLabel,
              icon: "arrow.up.right",
              label: jumpLabel,
              labelLines: 2,
              onPress: () => openThread(key),
            } as const;
            return (
              <ThreadSwipeable
                key={key}
                threadKey={key}
                threadTitle={question.threadTitle}
                backgroundColor={cardColor}
                containerStyle={{ borderRadius: 20, overflow: "hidden" }}
                fullSwipeWidth={(shelfWidth ?? width) - 16}
                fullSwipeAction={canAccept ? "primary" : "none"}
                primaryAction={
                  canAccept
                    ? {
                        accessibilityLabel: acceptLabel,
                        icon: "checkmark",
                        label: acceptLabel,
                        labelLines: 2,
                        fullSwipeLabel: releaseLabel,
                        onPress: () => void acceptDefault(key),
                      }
                    : jumpAction
                }
                secondaryAction={canAccept ? jumpAction : null}
                {...(props.onSwipeableWillOpen
                  ? { onSwipeableWillOpen: props.onSwipeableWillOpen }
                  : {})}
                {...(props.onSwipeableClose ? { onSwipeableClose: props.onSwipeableClose } : {})}
              >
                {() => (
                  <Pressable
                    accessibilityRole="button"
                    className="flex-row items-start gap-2 rounded-[20px] bg-card px-3 py-2.5"
                    onPress={() => openAnswerSheet(key)}
                    onLongPress={() => openThread(key)}
                  >
                    {entry.openInThread ? (
                      <SymbolView
                        name={{ ios: "lock", android: "lock" }}
                        size={20}
                        tintColorClassName="accent-foreground"
                        type="monochrome"
                      />
                    ) : project ? (
                      <ProjectFavicon
                        environmentId={thread.environmentId}
                        faviconPath={project.faviconPath}
                        projectIcon={project.projectIcon}
                        size={20}
                        projectTitle={project.title}
                        workspaceRoot={project.workspaceRoot}
                      />
                    ) : null}
                    <View className="min-w-0 flex-1 gap-1">
                      {entry.openInThread ? (
                        <Text className="font-sans text-xs text-foreground-muted">
                          {gt("Authorization request")}
                        </Text>
                      ) : null}
                      <View className="flex-row items-start gap-1.5">
                        {question.questionNumber ? (
                          <QuestionNumberPill number={question.questionNumber} className="mt-0.5" />
                        ) : null}
                        <Text
                          numberOfLines={2}
                          className="min-w-0 flex-1 font-sans text-base font-medium text-foreground"
                        >
                          {question.questions[0]?.question}
                        </Text>
                      </View>
                      {more > 0 ? (
                        <Text className="font-sans text-xs text-foreground-muted">
                          {gt("+{count} more", { count: String(more) })}
                        </Text>
                      ) : null}
                      <Text numberOfLines={1} className="font-sans text-xs text-foreground-muted">
                        {question.threadTitle} · {props.environmentLabel(thread)}
                      </Text>
                      <ReplacedLines entry={entry} onOpen={open} />
                    </View>
                    <View className="items-end gap-1">
                      <QuestionUrgencyBadge question={question} />
                      <Text className="font-sans text-xs text-foreground-muted">
                        {relativeTime(DateTime.formatIso(question.createdAt), Date.parse(props.now))}
                      </Text>
                    </View>
                  </Pressable>
                )}
              </ThreadSwipeable>
            );
          })}
        </View>
      ) : null}
      {selected ? (
        <AnswerSheet
          key={questionKey(selected)}
          entry={currentEntry ?? selected}
          now={props.now}
          // Once a late answer is recorded, from any device, the sheet shows the already-answered state.
          isOpenRequest={currentEntry !== undefined && currentEntry.question.lateAnswer === undefined}
          onClose={close}
          note={note}
          onNoteChange={setNote}
          banner={banner}
          seriesLabel={seriesLabelFor(currentEntry ?? selected, items)}
          afterAnswer={afterAnswer}
          onAnswered={() => {
            hide(selected);
            if (afterAnswer === null) close();
          }}
          onDismissed={() => {
            hideDismissed(selected);
            close();
          }}
          onStale={() => hide(selected)}
          onOpenThread={() => {
            close();
            const entry = currentEntry ?? selected;
            props.onOpenThread(entry.thread, entry.question);
          }}
        />
      ) : null}
    </>
  );
}

/** `Series title · question 2 of 5`, from the question's own series position. */
function seriesLabelFor(
  selected: ShelfEntry,
  items: ReturnType<typeof groupInboxSeries<ShelfEntry>>,
) {
  const { question } = selected;
  const group = items.find(
    (item): item is Extract<typeof item, { type: "series" }> =>
      item.type === "series" && item.group.key === seriesKey(selected),
  )?.group;
  const total = group?.total ?? question.seriesProgress?.total ?? 0;
  if (question.series === undefined || total < 2) return null;
  const openIndex = group?.open.findIndex((member) => questionKey(member) === questionKey(selected));
  const position =
    question.seriesProgress?.position ||
    (group === undefined || openIndex === undefined ? 1 : group.answered + openIndex + 1);
  const title = group?.title ?? question.series.title ?? question.series.id;
  return `${title} · question ${position} of ${total}`;
}

/** `replaces Q-10 ~~Header~~` under the question that took its place. Tap to send a late answer. */
function ReplacedLines(props: {
  readonly entry: ShelfEntry;
  readonly onOpen: (replaced: ShelfEntry) => void;
}) {
  const gt = useGT();
  const replaced = replacedEntries(props.entry);
  if (replaced.length === 0) return null;
  return (
    <View className="gap-0.5">
      {replaced.map((old) => {
        const { questionNumber, lateAnswer } = old.question;
        const header = old.question.questions[0]?.header;
        return (
          <View key={old.question.requestId} className="gap-0.5">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt("Answer replaced question {number}", {
                number: questionNumber ?? header ?? "",
              })}
              className="flex-row flex-wrap items-center gap-1"
              disabled={lateAnswer !== undefined}
              onPress={() => props.onOpen(old)}
            >
              <Text className="font-sans text-xs text-foreground-muted">{gt("replaces")}</Text>
              {questionNumber ? <QuestionNumberPill number={questionNumber} muted /> : null}
              <Text numberOfLines={1} className="font-sans text-xs text-foreground-muted line-through">
                {header}
              </Text>
            </Pressable>
            {lateAnswer !== undefined ? (
              <Text className="font-sans text-xs text-warning-foreground">
                {gt("↩ Late answer to {number} sent to agent: {answer}", {
                  number: questionNumber ?? header ?? "",
                  answer: lateAnswer,
                })}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/**
 * One shelf row for a whole series: title, how many are answered, and the most urgent badge. It
 * opens to the progress bar and every member: answered ones greyed with a check, open ones tappable.
 */
function SeriesCard(props: {
  readonly group: SeriesGroup<ShelfEntry>;
  readonly expanded: boolean;
  readonly environmentLabel: (thread: EnvironmentThreadShell) => string;
  readonly onToggle: () => void;
  readonly onOpen: (entry: ShelfEntry) => void;
  readonly onOpenReplaced: (replaced: ShelfEntry) => void;
}) {
  const gt = useGT();
  const { group } = props;
  const first = group.open[0]!;
  const fraction = group.total === 0 ? 0 : (group.answered / group.total) * 100;
  return (
    <View className="overflow-hidden rounded-[20px] bg-card">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: props.expanded }}
        className="gap-1 px-3 py-2.5"
        onPress={props.onToggle}
      >
        <View className="flex-row items-start gap-2">
          <Text
            numberOfLines={2}
            className="min-w-0 flex-1 font-sans text-base font-medium text-foreground"
          >
            {props.expanded ? "▾ " : "▸ "}
            {group.title}
          </Text>
          <QuestionUrgencyBadge question={{ kind: "async", urgency: group.urgency }} />
        </View>
        <Text numberOfLines={1} className="font-sans text-xs text-foreground-muted">
          {gt("{answered} of {total} answered", {
            answered: String(group.answered),
            total: String(group.total),
          })}{" "}
          · {first.question.threadTitle} · {props.environmentLabel(first.thread)}
        </Text>
      </Pressable>
      {props.expanded ? (
        <View className="gap-1 px-3 pb-3">
          <View className="h-1 overflow-hidden rounded-full bg-border">
            <View
              className="h-1 bg-update-foreground"
              style={{ width: `${Math.round(fraction)}%` }}
            />
          </View>
          {group.answeredRows.map((row) => (
            <View
              key={row.key}
              accessibilityState={{ disabled: true }}
              className="flex-row items-center justify-between gap-2 py-1.5"
            >
              <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
                {row.questionNumber ? (
                  <QuestionNumberPill number={row.questionNumber} muted />
                ) : null}
                <Text numberOfLines={1} className="min-w-0 flex-1 font-sans text-sm text-foreground-muted">
                  {row.header}
                </Text>
              </View>
              <Text className="font-sans text-sm text-foreground-muted">✓</Text>
            </View>
          ))}
          {group.open.map((member) => (
            <View key={questionKey(member)} className="flex-row items-start gap-1.5">
              {member.question.questionNumber ? (
                <Pressable
                  accessibilityRole="button"
                  hitSlop={{ right: 6 }}
                  className="py-1.5"
                  onPress={() => props.onOpen(member)}
                >
                  <QuestionNumberPill number={member.question.questionNumber} />
                </Pressable>
              ) : null}
              {/* The title column holds the replaced lines, so they sit under the title past the pill. */}
              <View className="min-w-0 flex-1 gap-0.5 pb-1.5">
                <Pressable
                  accessibilityRole="button"
                  hitSlop={{ bottom: 6 }}
                  className="flex-row items-center justify-between gap-2 pt-1.5"
                  onPress={() => props.onOpen(member)}
                >
                  <Text numberOfLines={1} className="min-w-0 flex-1 font-sans text-sm text-foreground">
                    {member.question.questions[0]?.question}
                  </Text>
                  <QuestionUrgencyBadge question={member.question} iconOnly />
                </Pressable>
                <ReplacedLines entry={member} onOpen={props.onOpenReplaced} />
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
