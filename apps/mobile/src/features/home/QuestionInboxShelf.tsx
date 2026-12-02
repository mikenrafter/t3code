import {
  AuthOrchestrationOperateScope,
  type OrchestrationV2PendingQuestion,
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
import { useThreadVisibleTurnItems } from "../../state/use-thread-detail";
import {
  answerInboxQuestion,
  answersWithNote,
  groupInboxSeries,
  questionContextLine,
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
  readonly onStale: () => void;
  readonly onOpenThread: () => void;
  /** The note being typed. The shelf owns it so a replacement question keeps the draft. */
  readonly note?: string;
  readonly onNoteChange?: (note: string) => void;
  /** Says the question this sheet was opened for was replaced while the owner answered. */
  readonly banner?: string | null;
  /** `Series title · question 2 of 5` */
  readonly seriesLabel?: string | null;
}) {
  const gt = useGT();
  const { question, thread } = props.entry;
  const [localNote, setLocalNote] = useState("");
  const note = props.note ?? localNote;
  const changeNote = props.onNoteChange ?? setLocalNote;
  const [status, setStatus] = useState<"failed" | "dismiss-failed" | "already-answered" | null>(
    null,
  );
  const pendingQuestion = {
    requestId: question.requestId,
    createdAt: DateTime.formatIso(question.createdAt),
    questions: question.questions.map((field) => ({
      ...field,
      multiSelect: field.multiSelect ?? false,
    })),
    responseCapability: question.kind === "blocking" ? ("live" as const) : ("message" as const),
    dismissible: question.kind === "async",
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
    if (outcome === "answered") props.onAnswered();
    else setStatus(outcome);
  };
  const dismiss = async () => {
    const outcome = responseOutcome(question.requestId, await actions.onDismissUserInput());
    if (outcome === "answered") {
      props.onAnswered();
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
              <Text
                className="min-w-0 flex-1 font-sans text-base font-bold text-foreground"
                numberOfLines={1}
              >
                {question.threadTitle}
              </Text>
              <Text numberOfLines={1} className="shrink-0 font-sans text-xs text-foreground-muted">
                {relativeTime(DateTime.formatIso(question.createdAt), Date.parse(props.now))}
              </Text>
            </View>
            {!resolved && props.seriesLabel ? (
              <Text className="font-sans text-xs text-foreground-muted">
                {question.questionNumber ? `${question.questionNumber} · ` : ""}
                {props.seriesLabel}
              </Text>
            ) : null}
            {!resolved && props.banner ? (
              <Text
                accessibilityLiveRegion="polite"
                className="rounded-xl bg-warning-surface px-3 py-2 font-sans text-xs text-warning-foreground"
              >
                {props.banner}
              </Text>
            ) : null}
            {!resolved && question.supersededBy !== undefined ? (
              <Text className="font-sans text-xs text-foreground-muted">
                {gt("Replaced by a newer question. Your answer is still delivered to the agent.")}
              </Text>
            ) : null}
            {!resolved && contextLine ? (
              <Text numberOfLines={2} className="font-sans text-xs italic text-foreground-muted">
                {contextLine}
              </Text>
            ) : null}
            {!resolved && question.kind === "async" ? (
              <AppTextInput
                value={note}
                onChangeText={changeNote}
                placeholder={gt("Note (optional)")}
                accessibilityLabel={gt("Note (optional)")}
                multiline
                className="min-h-10 rounded-xl border border-border px-3 py-2 font-sans text-sm text-foreground"
              />
            ) : null}
            {resolved ? (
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
              />
            )}
            {!resolved && (status === "failed" || status === "dismiss-failed") ? (
              <Text
                accessibilityLiveRegion="polite"
                className="font-sans text-sm text-danger-foreground"
              >
                {status === "failed"
                  ? gt("Could not submit the answer. Try again.")
                  : gt("Try again.")}
              </Text>
            ) : null}
            {resolved ? (
              <Button label={gt("Open thread")} tone="secondary" onPress={props.onOpenThread} />
            ) : null}
          </View>
        </AnswerSheetContent>
      </AnswerSheetKeyboardView>
    </Modal>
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
  const [expandedSeries, setExpandedSeries] = useState<ReadonlySet<string>>(() => new Set());
  const [afterAnswer, setAfterAnswer] = useState<{
    readonly group: SeriesGroup<ShelfEntry>;
    readonly next: ShelfEntry;
  } | null>(null);
  const [answeredKeys, setAnsweredKeys] = useState<ReadonlySet<string>>(() => new Set());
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
  const entries = props.entries.filter((entry) => !answeredKeys.has(questionKey(entry)));
  const items = groupInboxSeries(props.entries, (entry) => answeredKeys.has(questionKey(entry)));
  const currentEntry = selected
    ? props.entries
        .flatMap((entry) => [entry, ...replacedEntries(entry)])
        .find((entry) => questionKey(entry) === questionKey(selected))
    : undefined;
  // A superseded question's replacement takes over the open sheet and keeps the typed note.
  const replacement =
    selected && !currentEntry
      ? props.entries.find(
          (entry) =>
            entry.question.supersedes?.includes(selected.question.requestId) === true ||
            entry.question.replaces?.some(
              (replaced) => replaced.requestId === selected.question.requestId,
            ) === true,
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
    setExpandedSeries((previous) => {
      const next = new Set(previous);
      if (!next.delete(key)) next.add(key);
      return next;
    });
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
                  expanded={expandedSeries.has(item.group.key)}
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
                      <Text
                        numberOfLines={2}
                        className="font-sans text-base font-medium text-foreground"
                      >
                        {question.questionNumber ? `${question.questionNumber} · ` : ""}
                        {question.questions[0]?.question}
                      </Text>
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
          isOpenRequest={currentEntry !== undefined}
          onClose={close}
          note={note}
          onNoteChange={setNote}
          banner={banner}
          seriesLabel={seriesLabelFor(selected, items)}
          onAnswered={() => {
            const answered = selected;
            hide(answered);
            const group = items.find(
              (item): item is Extract<typeof item, { type: "series" }> =>
                item.type === "series" &&
                item.group.open.some((member) => questionKey(member) === questionKey(answered)),
            )?.group;
            const next = group?.open.find((member) => questionKey(member) !== questionKey(answered));
            close();
            if (group && next) setAfterAnswer({ group, next });
          }}
          onStale={() => hide(selected)}
          onOpenThread={() => {
            close();
            const entry = currentEntry ?? selected;
            props.onOpenThread(entry.thread, entry.question);
          }}
        />
      ) : null}
      {afterAnswer ? (
        <SeriesAnsweredSheet
          title={afterAnswer.group.title}
          left={afterAnswer.group.open.length - 1}
          next={afterAnswer.next}
          onDone={() => setAfterAnswer(null)}
          onNext={() => {
            const { next } = afterAnswer;
            setAfterAnswer(null);
            open(next);
          }}
        />
      ) : null}
    </>
  );
}

function seriesLabelFor(selected: ShelfEntry, items: ReturnType<typeof groupInboxSeries<ShelfEntry>>) {
  const group = items.find(
    (item): item is Extract<typeof item, { type: "series" }> =>
      item.type === "series" &&
      item.group.open.some((member) => questionKey(member) === questionKey(selected)),
  )?.group;
  if (!group) return null;
  const position =
    group.answered +
    group.open.findIndex((member) => questionKey(member) === questionKey(selected)) +
    1;
  return `${group.title} · question ${position} of ${group.total}`;
}

/** What the owner sees after answering a series question: how many are left, and the next one. */
function SeriesAnsweredSheet(props: {
  readonly title: string;
  readonly left: number;
  readonly next: ShelfEntry;
  readonly onDone: () => void;
  readonly onNext: () => void;
}) {
  const gt = useGT();
  const sheetBottomInset = useSheetContentBottomInset();
  const { question } = props.next;
  return (
    <Modal visible transparent animationType="slide" onRequestClose={props.onDone}>
      <View className="flex-1 justify-end">
        <Pressable
          className="absolute inset-0 bg-black/50"
          accessibilityLabel={gt("Close")}
          onPress={props.onDone}
        />
        <View
          className="gap-3 rounded-t-3xl bg-card px-4 pt-4"
          style={{ paddingBottom: sheetBottomInset + 20 }}
        >
          <View className="h-1 w-8 self-center rounded-full bg-border" />
          <Text accessibilityLiveRegion="polite" className="font-sans text-sm text-foreground">
            {gt("Answer sent · {count} left in {title}", {
              count: String(props.left),
              title: props.title,
            })}
          </Text>
          <View className="flex-row gap-2">
            <View className="flex-1">
              <Button label={gt("Done")} tone="secondary" onPress={props.onDone} />
            </View>
            <View className="flex-1">
              <Button
                label={gt("Next: {number} →", {
                  number: question.questionNumber ?? question.questions[0]?.header ?? "",
                })}
                onPress={props.onNext}
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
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
      {replaced.map((old) => (
        <Pressable
          key={old.question.requestId}
          accessibilityRole="button"
          accessibilityLabel={gt("Answer replaced question {number}", {
            number: old.question.questionNumber ?? old.question.questions[0]?.header ?? "",
          })}
          onPress={() => props.onOpen(old)}
        >
          <Text numberOfLines={1} className="font-sans text-xs text-foreground-muted">
            {gt("replaces")} {old.question.questionNumber ?? ""}{" "}
            <Text className="line-through">{old.question.questions[0]?.header}</Text>
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** One shelf row for a whole series: title, how many are answered, and the most urgent badge. */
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
        className="flex-row items-start gap-2 px-3 py-2.5"
        onPress={props.onToggle}
      >
        <View className="min-w-0 flex-1 gap-1">
          <Text numberOfLines={2} className="font-sans text-base font-medium text-foreground">
            {props.expanded ? "▾ " : "▸ "}
            {group.title}
          </Text>
          <Text numberOfLines={1} className="font-sans text-xs text-foreground-muted">
            {gt("{answered} of {total} answered", {
              answered: String(group.answered),
              total: String(group.total),
            })}{" "}
            · {first.question.threadTitle} · {props.environmentLabel(first.thread)}
          </Text>
        </View>
        <QuestionUrgencyBadge question={{ kind: "async", urgency: group.urgency }} />
      </Pressable>
      {props.expanded ? (
        <View className="gap-1 px-3 pb-3">
          <View className="h-1 overflow-hidden rounded-full bg-border">
            <View className="h-1 bg-foreground" style={{ width: `${Math.round(fraction)}%` }} />
          </View>
          {group.open.map((member) => (
            <View key={questionKey(member)} className="gap-0.5">
              <Pressable
                accessibilityRole="button"
                className="flex-row items-center justify-between gap-2 py-1.5"
                onPress={() => props.onOpen(member)}
              >
                <Text numberOfLines={1} className="min-w-0 flex-1 font-sans text-sm text-foreground">
                  {member.question.questionNumber ? `${member.question.questionNumber} ` : ""}
                  {member.question.questions[0]?.question}
                </Text>
                <QuestionUrgencyBadge question={member.question} />
              </Pressable>
              <ReplacedLines entry={member} onOpen={props.onOpenReplaced} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
