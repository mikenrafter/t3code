import {
  AuthOrchestrationOperateScope,
  type OrchestrationV2PendingQuestion,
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
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  useWindowDimensions,
  View,
} from "react-native";
import { useDerivedValue, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ProjectFavicon } from "../../components/ProjectFavicon";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";
import { scopedProjectKey } from "../../lib/scopedEntities";
import { relativeTime } from "../../lib/time";
import { useEnvironmentScope } from "../../state/session";
import { appAtomRegistry } from "../../state/atom-registry";
import { environmentShell } from "../../state/shell";
import { useThreadRequests } from "../../state/use-selected-thread-requests";
import { PendingUserInputCard } from "../threads/PendingUserInputCard";
import { useThreadVisibleTurnItems } from "../../state/use-thread-detail";
import { answerInboxQuestion, questionContextLine } from "./questionInbox";

interface ShelfEntry {
  readonly thread: EnvironmentThreadShell;
  readonly question: OrchestrationV2PendingQuestion;
}

function questionKey({ question }: ShelfEntry): string {
  return JSON.stringify([question.environmentId, question.threadId, question.requestId]);
}

export function AnswerSheet(props: {
  readonly entry: ShelfEntry;
  readonly now: string;
  readonly isOpenRequest: boolean;
  readonly onClose: () => void;
  readonly onAnswered: () => void;
  readonly onStale: () => void;
  readonly onOpenThread: () => void;
}) {
  const gt = useGT();
  const { question, thread } = props.entry;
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
  const insets = useSafeAreaInsets();
  const maxHeight = useDerivedValue(() => height * 0.62);
  const cardProgress = useSharedValue(1);
  const cardCoverage = useSharedValue(0);
  const resolved = status === "already-answered" || !props.isOpenRequest;
  const responseOutcome = (result: AtomCommandResult<unknown, unknown> | undefined) => {
    if (result?._tag === "Success") return "answered";
    if (result?._tag === "Failure") {
      const error = squashAtomCommandFailure(result);
      const request = `Runtime request ${question.requestId}`;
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
  };
  const refreshQuestions = async (environmentId: typeof question.environmentId) => {
    appAtomRegistry.refresh(environmentShell.stateAtom(environmentId));
    props.onStale();
  };
  const submit = async () => {
    const answers = actions.activePendingUserInputAnswers;
    if (answers === null) return;
    const outcome = await answerInboxQuestion(
      question,
      answers,
      async (target) => responseOutcome(await actions.onSubmitUserInput(target)),
      refreshQuestions,
    );
    if (outcome === "answered") props.onAnswered();
    else setStatus(outcome);
  };
  const dismiss = async () => {
    const outcome = responseOutcome(await actions.onDismissUserInput());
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
      <KeyboardAvoidingView
        className="flex-1 justify-end"
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Pressable
          className="absolute inset-0 bg-black/50"
          accessibilityLabel={gt("Close")}
          onPress={props.onClose}
        />
        <View
          className="gap-3 rounded-t-3xl bg-card px-4 pt-4"
          style={{ paddingBottom: insets.bottom + 12 }}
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
          {!resolved && contextLine ? (
            <Text numberOfLines={2} className="font-sans text-xs italic text-foreground-muted">
              {contextLine}
            </Text>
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
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function QuestionInboxShelf(props: {
  readonly entries: ReadonlyArray<ShelfEntry>;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly now: string;
  readonly environmentLabel: (thread: EnvironmentThreadShell) => string;
  readonly onOpenThread: (thread: EnvironmentThreadShell) => void;
}) {
  const gt = useGT();
  const [selected, setSelected] = useState<ShelfEntry | null>(null);
  const [answeredKeys, setAnsweredKeys] = useState<ReadonlySet<string>>(() => new Set());
  const entries = props.entries.filter((entry) => !answeredKeys.has(questionKey(entry)));
  const currentEntry = selected
    ? props.entries.find((entry) => questionKey(entry) === questionKey(selected))
    : undefined;
  const close = () => setSelected(null);
  const hide = (entry: ShelfEntry) =>
    setAnsweredKeys((previous) => new Set([...previous, questionKey(entry)]));

  return (
    <>
      {entries.length > 0 ? (
        <View className="gap-1 px-2 pb-3">
          <Text className="px-3 pt-1 font-sans text-sm font-bold text-foreground">
            {gt("Needs you ({count})", { count: String(entries.length) })}
          </Text>
          {entries.map((entry) => {
            const { question, thread } = entry;
            const project = props.projectByKey.get(
              scopedProjectKey(thread.environmentId, thread.projectId),
            );
            const urgency =
              question.kind === "blocking" ? "blocking" : (question.urgency ?? "waiting");
            const badge = (
              {
                blocking: {
                  icon: "exclamationmark.circle",
                  tint: "accent-danger-foreground",
                  tone: "text-danger-foreground",
                  label: gt("Blocking"),
                },
                waiting: {
                  icon: "clock",
                  tint: "accent-warning-foreground",
                  tone: "text-warning-foreground",
                  label: gt("Waiting"),
                },
                default: {
                  icon: "arrow.right.circle",
                  tint: "accent-adaptive-emerald-700-300",
                  tone: "text-adaptive-emerald-700-300",
                  label: gt("Default", {
                    $context: "question urgency, work can proceed with a fallback",
                  }),
                },
              } as const
            )[urgency];
            const more = question.questions.length - 1;
            return (
              <Pressable
                key={questionKey(entry)}
                accessibilityRole="button"
                className="flex-row items-start gap-2 rounded-[20px] bg-card px-3 py-2.5"
                onPress={() => setSelected(entry)}
                onLongPress={() => props.onOpenThread(thread)}
              >
                {project ? (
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
                  <Text
                    numberOfLines={2}
                    className="font-sans text-base font-medium text-foreground"
                  >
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
                </View>
                <View className="items-end gap-1">
                  <View className="flex-row items-center gap-1">
                    <SymbolView
                      name={badge.icon}
                      size={13}
                      tintColorClassName={badge.tint}
                      type="monochrome"
                    />
                    <Text className={cn("text-xs font-t3-bold", badge.tone)}>{badge.label}</Text>
                  </View>
                  <Text className="font-sans text-xs text-foreground-muted">
                    {relativeTime(DateTime.formatIso(question.createdAt), Date.parse(props.now))}
                  </Text>
                </View>
              </Pressable>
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
          onAnswered={() => {
            hide(selected);
            setSelected((current) =>
              current && questionKey(current) === questionKey(selected) ? null : current,
            );
          }}
          onStale={() => hide(selected)}
          onOpenThread={() => {
            close();
            props.onOpenThread(selected.thread);
          }}
        />
      ) : null}
    </>
  );
}
