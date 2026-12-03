import { getQuestionAnswerPreview } from "@t3tools/client-runtime/work-log/user-input";
import { isAsyncQuestionRequestId } from "@t3tools/contracts";
import type {
  OrchestrationV2PendingQuestion,
  OrchestrationV2TurnItem,
  OrchestrationV2WorkQueue,
  RuntimeRequestId,
} from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { Button } from "../../components/ui/Button";
import { QuestionUrgencyBadge } from "./QuestionUrgencyBadge";

export function AsyncQuestionCard(props: {
  readonly item: Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;
  readonly inboxQuestion?: OrchestrationV2PendingQuestion | undefined;
  readonly onAnswer?: ((requestId: RuntimeRequestId) => void) | undefined;
}) {
  const gt = useGT();
  const { item } = props;
  const waiting = item.status === "waiting" || item.status === "pending";
  const answer = item.questionAnswer ? getQuestionAnswerPreview(item.questionAnswer) : null;
  if (waiting && props.inboxQuestion && props.onAnswer) {
    return (
      <Pressable
        accessibilityRole="button"
        className="gap-2 rounded-2xl border border-border bg-card px-3 py-3"
        onPress={() => props.onAnswer?.(item.requestId)}
      >
        <View className="flex-row items-center justify-between gap-2">
          <QuestionUrgencyBadge question={props.inboxQuestion} />
          <SymbolView name="chevron.right" size={13} tintColorClassName="accent-foreground" />
        </View>
        {item.questions.map((question) => (
          <View key={question.id} className="gap-1">
            <Text className="font-sans text-sm font-medium text-foreground">
              {question.question}
            </Text>
            {question.default !== undefined ? (
              <Text className="font-sans text-xs text-foreground-muted">
                {gt("Default: {answer}", { answer: question.default })}
              </Text>
            ) : null}
          </View>
        ))}
      </Pressable>
    );
  }
  return (
    <View
      className={
        waiting
          ? "gap-2 rounded-2xl border border-warning-border border-l-4 border-l-warning-foreground bg-warning p-3"
          : "gap-2 rounded-2xl border border-border bg-card p-3"
      }
    >
      <View className="flex-row flex-wrap items-center justify-between gap-1">
        <Text
          className={
            waiting
              ? "text-sm font-t3-bold text-warning-foreground"
              : "text-sm font-t3-bold text-foreground"
          }
        >
          {waiting ? gt("Waiting on you") : item.questionAnswer ? gt("Answered") : gt("Closed")}
        </Text>
        {waiting &&
        (item.responseMode === "message" || isAsyncQuestionRequestId(item.requestId)) ? (
          <Text className="text-xs text-foreground-muted">{gt("Agent continues")}</Text>
        ) : null}
      </View>
      {item.questions.map((question) => (
        <View key={question.id} className="gap-1">
          <Text className="text-sm text-foreground">{question.question}</Text>
          {waiting && question.default !== undefined ? (
            <Text className="text-xs text-foreground-muted">
              {gt("Default: {answer}", { answer: question.default })}
            </Text>
          ) : null}
        </View>
      ))}
      {answer ? <Text className="text-sm text-foreground-muted">{answer}</Text> : null}
      {waiting && props.onAnswer ? (
        <Button label={gt("Answer")} tone="text" onPress={() => props.onAnswer?.(item.requestId)} />
      ) : null}
    </View>
  );
}

const queueIcons = {
  done: "checkmark.circle.fill",
  doing: "circle.fill",
  waiting_on_owner: "questionmark.bubble",
  todo: "circle",
} as const;

type WorkQueueItem = OrchestrationV2WorkQueue["items"][number];
type QuestionOpener = ((requestId: RuntimeRequestId) => boolean) | undefined;

/** A waiting item whose question has closed counts as done; without a resolver, items keep their stored status. */
export function resolveQueueItem(item: WorkQueueItem, canOpenQuestion: QuestionOpener) {
  const canOpen =
    item.requestId !== undefined &&
    canOpenQuestion !== undefined &&
    canOpenQuestion(item.requestId);
  const closedQuestion =
    item.status === "waiting_on_owner" &&
    item.requestId !== undefined &&
    canOpenQuestion !== undefined &&
    !canOpen;
  return {
    canOpen,
    closedQuestion,
    status: closedQuestion ? ("done" as const) : item.status,
  };
}

export interface WorkQueueSummary {
  readonly done: number;
  readonly total: number;
  /** The first item in progress; null when none is. */
  readonly current: string | null;
  /** True when every unfinished item waits on the owner. */
  readonly onlyWaiting: boolean;
  /** Waiting items whose question can still be opened. */
  readonly needsYou: number;
}

export function summarizeWorkQueue(
  queue: OrchestrationV2WorkQueue,
  canOpenQuestion: QuestionOpener,
): WorkQueueSummary {
  let done = 0;
  let needsYou = 0;
  let unfinished = 0;
  let waiting = 0;
  let current: string | null = null;
  for (const item of queue.items) {
    const { canOpen, status } = resolveQueueItem(item, canOpenQuestion);
    if (status === "done") {
      done += 1;
      continue;
    }
    unfinished += 1;
    if (status === "waiting_on_owner") waiting += 1;
    if (canOpen) needsYou += 1;
    if (status === "doing" && current === null) current = item.text;
  }
  return {
    done,
    total: queue.items.length,
    current,
    onlyWaiting: unfinished > 0 && waiting === unfinished,
    needsYou,
  };
}

export function WorkQueueRows(props: {
  readonly queue: OrchestrationV2WorkQueue;
  readonly canOpenQuestion?: QuestionOpener;
  readonly onOpenQuestion?: ((requestId: RuntimeRequestId) => void) | undefined;
}) {
  const gt = useGT();
  const labels = {
    done: gt("Done"),
    doing: gt("In progress"),
    waiting_on_owner: gt("Waiting on you"),
    todo: gt("To do"),
  };
  const { onOpenQuestion } = props;
  return (
    <>
      {props.queue.items.map((item) => {
        const { id, text, requestId } = item;
        const {
          canOpen: canOpenRow,
          closedQuestion,
          status,
        } = resolveQueueItem(item, props.canOpenQuestion);
        const canOpen = canOpenRow && onOpenQuestion !== undefined;
        const content = (
          <>
            <SymbolView
              name={queueIcons[status]}
              size={15}
              tintColorClassName={
                status === "waiting_on_owner"
                  ? "accent-warning-foreground"
                  : status === "doing"
                    ? "accent-primary"
                    : "accent-foreground-muted"
              }
            />
            <Text
              className={
                status === "done"
                  ? "min-w-0 flex-1 text-sm text-foreground-muted line-through"
                  : "min-w-0 flex-1 text-sm text-foreground"
              }
            >
              {text}
            </Text>
            {closedQuestion || status === "todo" ? null : (
              <Text
                className={
                  status === "waiting_on_owner"
                    ? "text-xs text-warning-foreground"
                    : "text-xs text-foreground-muted"
                }
              >
                {labels[status]}
              </Text>
            )}
          </>
        );
        return canOpen && requestId !== undefined ? (
          <Pressable
            key={id}
            className="flex-row items-center gap-2 py-1"
            accessibilityRole="button"
            onPress={() => onOpenQuestion(requestId)}
          >
            {content}
          </Pressable>
        ) : (
          <View key={id} className="flex-row items-center gap-2 py-1">
            {content}
          </View>
        );
      })}
    </>
  );
}

export function ThreadWorkQueue(props: {
  readonly queue: OrchestrationV2WorkQueue;
  readonly canOpenQuestion: (requestId: RuntimeRequestId) => boolean;
  readonly onOpenQuestion: (requestId: RuntimeRequestId) => void;
}) {
  const gt = useGT();
  const done = props.queue.items.filter(({ status }) => status === "done").length;
  return (
    <View className="mb-3 gap-2 rounded-2xl border border-border bg-card p-3">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-sm font-t3-bold text-foreground">{gt("Work queue")}</Text>
        <Text className="text-xs text-foreground-muted">
          {gt("{done} of {total}", { done: String(done), total: String(props.queue.items.length) })}
        </Text>
      </View>
      <WorkQueueRows
        queue={props.queue}
        canOpenQuestion={props.canOpenQuestion}
        onOpenQuestion={props.onOpenQuestion}
      />
    </View>
  );
}

export function WorkQueueProgress(props: { readonly done: number; readonly total: number }) {
  const gt = useGT();
  if (props.total === 0) return null;
  return (
    <View className="mt-1 gap-1">
      <Text className="text-xs text-foreground-muted">
        {gt("{done} of {total} tasks done", {
          done: String(props.done),
          total: String(props.total),
        })}
      </Text>
      <View className="h-1 overflow-hidden rounded-full bg-subtle-strong">
        <View
          className="h-1 rounded-full bg-primary"
          style={{ width: `${(props.done / props.total) * 100}%` }}
        />
      </View>
    </View>
  );
}
