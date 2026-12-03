import {
  waitingPanelIdleSince,
  type OrchestrationV2WorkQueue,
  type RuntimeRequestId,
  type ThreadPanel,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { useGT } from "gt-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { Alert, Keyboard, Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { WebView } from "react-native-webview";
import { useResolveClassNames } from "uniwind";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Sheet } from "../../components/ui/Sheet";
import { useSheetContentBottomInset } from "../../components/ui/useBarInset";
import { useAppActive } from "../../lib/appState";
import { questionUrgency, type MobileInboxQuestion } from "../home/questionInbox";
import { orderThreadPanels, threadPanelAge } from "@t3tools/client-runtime/thread-panels";
import { isPanelViewNavigation, THREAD_STATUS_BAR_HEIGHT } from "./panels.logic";
import type { ThreadPanelActions, ThreadPanelTarget } from "./panels.types";
import {
  EstimateGraph,
  formatPanelTime,
  PanelRadar,
  PanelRadarLegend,
  panelColors,
  WaitingGraph,
} from "./ThreadPanelGraphs";
import { resolveQueueItem, summarizeWorkQueue, WorkQueueRows } from "./ThreadQuestionAndWorkQueue";

type Entry = ReturnType<typeof orderThreadPanels<ThreadPanel>>[number];
type FullView = { readonly key: string; readonly uri?: string; readonly failed?: true };

function ageLabel(gt: ReturnType<typeof useGT>, at: number, now: number) {
  const age = threadPanelAge(at, now);
  switch (age.unit) {
    case "just-now":
      return gt("just now");
    case "minutes":
      return gt("{count}m ago", { count: age.count });
    case "hours":
      return gt("{count}h ago", { count: age.count });
    case "days":
      return gt("{count}d ago", { count: age.count });
  }
}

function QuestionRows(props: {
  readonly questions: readonly MobileInboxQuestion[];
  readonly onJump: (question: MobileInboxQuestion) => void;
}) {
  const gt = useGT();
  return (
    <View className="gap-1.5">
      {props.questions.map((question) => {
        const item = question.questions[0];
        const urgency = questionUrgency(question);
        return (
          <Pressable
            key={question.requestId}
            accessibilityRole="button"
            className="flex-row items-start gap-2 rounded-xl bg-grouped-card px-2.5 py-2"
            onPress={() => props.onJump(question)}
          >
            <View
              style={{
                marginTop: 7,
                height: 7,
                width: 7,
                borderRadius: 4,
                backgroundColor: urgency === "blocking" ? "#ef4444" : panelColors["work-queue"],
              }}
            />
            <View className="min-w-0 flex-1">
              <Text className="text-[15px] text-foreground">{item?.question}</Text>
              <Text className="text-[12.5px] text-foreground-muted">
                {urgency === "blocking"
                  ? gt("Needs you now")
                  : item?.default !== undefined
                    ? gt("Default: {answer}", { answer: item.default })
                    : gt("Waiting on you")}
                {gt(" · tap to answer")}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function QueueGraph(props: {
  readonly queue: OrchestrationV2WorkQueue;
  readonly canOpenQuestion: (requestId: RuntimeRequestId) => boolean;
}) {
  const gt = useGT();
  const colors = {
    done: panelColors["work-queue"],
    doing: "#4fd1a573",
    waiting_on_owner: panelColors.estimate,
    todo: "#26262a",
  };
  const counts = { done: 0, doing: 0, waiting_on_owner: 0, todo: 0 };
  const stops = props.queue.items.map((item) => {
    const { status } = resolveQueueItem(item, props.canOpenQuestion);
    counts[status]++;
    return { id: item.id, color: colors[status] };
  });
  return (
    <View className="gap-1">
      <View className="flex-row gap-[3px]">
        {stops.map(({ id, color }) => (
          <View key={id} className="h-2 flex-1 rounded-[3px]" style={{ backgroundColor: color }} />
        ))}
      </View>
      <Text className="text-xs text-foreground-muted">
        {gt("{done} done · {doing} doing · {waiting} needs you · {todo} to do", {
          done: counts.done,
          doing: counts.doing,
          waiting: counts.waiting_on_owner,
          todo: counts.todo,
        })}
      </Text>
    </View>
  );
}

function WrittenContent(props: { readonly panel: ThreadPanel; readonly now: number }) {
  const gt = useGT();
  const { panel, now } = props;
  switch (panel.kind) {
    case "estimate":
      return (
        <>
          <Text className="text-[15px] text-foreground">
            {gt("~{likely}", { likely: formatPanelTime(panel.data.p50At) })}
            <Text className="text-[12.5px] text-foreground-muted">
              {" "}
              {gt("· 80% by {late}", { late: formatPanelTime(panel.data.p80At) })}
              {panel.data.behindS
                ? panel.data.behindS > 0
                  ? ` ${gt("· {count} min behind", { count: Math.ceil(panel.data.behindS / 60) })}`
                  : ` ${gt("· {count} min ahead", { count: Math.ceil(-panel.data.behindS / 60) })}`
                : null}
            </Text>
          </Text>
          <EstimateGraph data={panel.data} now={now} />
        </>
      );
    case "waiting":
      return waitingPanelIdleSince(panel) !== undefined ? (
        <Text className="text-[15px] text-foreground">
          {gt("Nothing running · idle since {time}", {
            time: formatPanelTime(panel.data.startedAt),
          })}
        </Text>
      ) : (
        <>
          <Text className="text-[15px] text-foreground">{panel.data.label}</Text>
          <WaitingGraph data={panel.data} now={now} />
        </>
      );
    case "review": {
      const latest = panel.data.rounds.at(-1);
      const met =
        latest?.scores.filter((score, index) => score >= panel.data.bar[index]!).length ?? 0;
      return (
        <View className="flex-row items-center gap-3">
          <PanelRadar data={panel.data} />
          <View className="min-w-0 flex-1 gap-1">
            <Text className="text-[15px] text-foreground">{latest?.name}</Text>
            <Text className="text-[12.5px] text-foreground-muted">
              {gt("{met}/{total} bars met · {open} open", {
                met,
                total: panel.data.axes.length,
                open: panel.data.open,
              })}
            </Text>
            <PanelRadarLegend data={panel.data} />
          </View>
        </View>
      );
    }
  }
}

function WrittenShort({
  panel,
  idle,
  now,
}: {
  readonly panel: ThreadPanel;
  readonly idle: boolean;
  readonly now: number;
}) {
  const gt = useGT();
  const estimate = panel.kind === "estimate";
  const waiting = panel.kind === "waiting";
  let label = panel.short;
  let icon = estimate ? "⏱" : waiting ? "●" : "";
  if (panel.kind === "estimate") {
    const time = formatPanelTime(panel.data.p50At);
    label = panel.data.nowPhase
      ? gt("{phase} ~{time}", { phase: panel.data.nowPhase, time })
      : gt("~{time}", { time });
    if (idle) label = gt("{estimate} (paused)", { estimate: label });
  } else if (panel.kind === "waiting") {
    if (waitingPanelIdleSince(panel) !== undefined) {
      icon = "◌";
      label = gt("Idle · {age}", {
        age: ageLabel(gt, DateTime.toEpochMillis(panel.data.startedAt), now),
      });
    } else if (panel.data.expectEndAt) {
      const remaining = Math.ceil(
        Math.max(0, DateTime.toEpochMillis(panel.data.expectEndAt) - now) / 60_000,
      );
      label = gt("{label} ~{remaining}m", { label: panel.data.label, remaining });
    }
  }
  return (
    <View
      className="shrink-0 flex-row items-center gap-[5px]"
      style={{ opacity: idle && (estimate || waiting) ? 0.55 : 1 }}
    >
      {panel.kind === "review" ? <PanelRadar data={panel.data} mini /> : null}
      <Text
        numberOfLines={1}
        className="text-[12.5px] font-medium"
        style={{ color: panelColors[panel.kind] }}
      >
        {icon ? `${icon} ` : ""}
        {label}
      </Text>
    </View>
  );
}

export function ThreadStatusPanels(props: {
  readonly thread: Omit<ThreadPanelTarget, "key">;
  readonly written: readonly ThreadPanel[];
  readonly questions: readonly MobileInboxQuestion[];
  readonly queue: OrchestrationV2WorkQueue | undefined;
  readonly idle: boolean;
  readonly canViewWritten: boolean;
  readonly canRemoveWritten: boolean;
  readonly actions?: ThreadPanelActions | undefined;
  readonly canOpenQuestion: (requestId: RuntimeRequestId) => boolean;
  readonly onOpenQuestion: (requestId: RuntimeRequestId) => void;
  readonly onJump: (question: MobileInboxQuestion) => void;
}) {
  const gt = useGT();
  const active = useAppActive();
  const { backgroundColor } = useResolveClassNames("bg-header");
  const bottom = useSheetContentBottomInset();
  const [sheet, setSheet] = useState(false);
  const [fullView, setFullView] = useState<FullView | null>(null);
  const [now, setNow] = useState(Date.now);
  const { questions, queue, idle, actions } = props;
  const entries = orderThreadPanels(props.written, {
    openQuestionCount: questions.length,
    workQueueItemCount: queue?.items.length ?? 0,
  });
  const bar = entries.filter((entry) => entry.bar);
  const queueSummary = queue ? summarizeWorkQueue(queue, props.canOpenQuestion) : null;
  const queueWaiting =
    queue?.items.filter(
      (item) => resolveQueueItem(item, props.canOpenQuestion).status === "waiting_on_owner",
    ).length ?? 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refresh relative ages only while the app is active
  useEffect(() => {
    if (!active || (!sheet && props.written.length === 0)) return;
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [active, sheet, props.written.length]);

  const close = () => {
    setSheet(false);
    setFullView(null);
  };

  const jump = (question: MobileInboxQuestion) => {
    close();
    props.onJump(question);
  };

  const details = (entry: Entry) => {
    switch (entry.kind) {
      case "questions":
        return {
          title: gt("Questions"),
          source: "T3",
          age: questions.reduce(
            (latest, question) => Math.max(latest, DateTime.toEpochMillis(question.createdAt)),
            0,
          ),
        };
      case "work-queue":
        return { title: gt("Work queue"), source: "T3", age: null };
      case "written":
        return {
          title: entry.panel.title,
          source: entry.panel.source,
          age: DateTime.toEpochMillis(entry.panel.updatedAt),
        };
    }
  };

  const launch = async (entry: Entry) => {
    const pending = { key: entry.key };
    setFullView(pending);
    if (entry.kind !== "written") return;
    try {
      const uri = await actions?.viewUrl({ ...props.thread, key: entry.key });
      setFullView((current) =>
        current === pending
          ? uri
            ? { key: entry.key, uri }
            : { key: entry.key, failed: true }
          : current,
      );
    } catch {
      setFullView((current) => (current === pending ? { key: entry.key, failed: true } : current));
    }
  };

  const openEntry = entries.find((entry) => entry.key === fullView?.key);
  if (entries.length === 0) return null;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt("Thread status")}
        accessibilityState={{ expanded: sheet }}
        testID="thread-status-bar"
        onPress={() => {
          Keyboard.dismiss();
          setNow(Date.now());
          setSheet(true);
        }}
        className="flex-row items-center gap-1.5 bg-header"
        style={{
          height: THREAD_STATUS_BAR_HEIGHT,
          paddingLeft: 54,
          paddingRight: 12,
          paddingBottom: 4,
        }}
      >
        <View className="min-w-0 flex-1 overflow-hidden">
          <View
            className="flex-row items-center gap-3.5"
            style={{ height: THREAD_STATUS_BAR_HEIGHT - 4 }}
          >
            {bar.length === 0 ? (
              <Text className="text-[12.5px] text-foreground-muted">
                {gt("{count, plural, one {{count} panel} other {{count} panels}}", {
                  count: entries.length,
                })}
              </Text>
            ) : (
              bar.map((entry) => {
                if (entry.kind === "questions")
                  return (
                    <Text
                      key={entry.key}
                      className="shrink-0 text-[12.5px] font-medium"
                      style={{ color: panelColors.questions }}
                    >
                      <Text style={{ color: "#ef4444" }}>?</Text> {questions.length}
                    </Text>
                  );
                if (entry.kind === "work-queue")
                  return (
                    <Text
                      key={entry.key}
                      className="shrink-0 text-[12.5px] font-medium"
                      style={{ color: panelColors["work-queue"] }}
                    >
                      {`☑ ${queueSummary?.done ?? 0}/${queueSummary?.total ?? 0}`}
                    </Text>
                  );
                return <WrittenShort key={entry.key} panel={entry.panel} idle={idle} now={now} />;
              })
            )}
          </View>
          <View pointerEvents="none" className="absolute bottom-0 right-0 top-0">
            <Svg width={18} height="100%">
              <Defs>
                <LinearGradient id="thread-status-edge" x1={0} x2="100%" y1={0} y2={0}>
                  <Stop offset="0%" stopColor={backgroundColor} stopOpacity={0} />
                  <Stop offset="100%" stopColor={backgroundColor} />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill="url(#thread-status-edge)" />
            </Svg>
          </View>
        </View>
        <SymbolView name="chevron.down" size={11} tintColorClassName="accent-foreground-muted" />
      </Pressable>
      {sheet ? (
        <Sheet title={gt("Thread status")} onClose={close} initialDetent={0.82}>
          <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={{
              gap: 10,
              paddingHorizontal: 12,
              paddingTop: 8,
              paddingBottom: bottom,
            }}
          >
            {entries.map((entry) => {
              const { title, source, age } = details(entry);
              const color = panelColors[entry.kind === "written" ? entry.panel.kind : entry.kind];
              const canView =
                entry.kind !== "written" ||
                (entry.panel.html && props.canViewWritten && actions !== undefined);
              const canRemove =
                entry.kind === "written" && props.canRemoveWritten && actions !== undefined;
              const remove = canRemove
                ? () => {
                    Alert.alert(title, undefined, [
                      { text: gt("Cancel"), style: "cancel" },
                      {
                        text: gt("Remove"),
                        style: "destructive",
                        onPress: () =>
                          void actions
                            .remove({ ...props.thread, key: entry.key })
                            .catch(() => Alert.alert(gt("Could not remove panel"))),
                      },
                    ]);
                  }
                : undefined;
              return (
                <Pressable
                  key={entry.key}
                  testID={`thread-panel-${entry.key}`}
                  onLongPress={remove}
                  accessibilityActions={
                    canRemove ? [{ name: "remove", label: gt("Remove") }] : undefined
                  }
                  onAccessibilityAction={remove}
                  className="gap-2 rounded-2xl border border-border bg-card p-3"
                  style={{ opacity: idle ? 0.6 : 1 }}
                >
                  <View className="flex-row items-center gap-2">
                    <Text
                      numberOfLines={1}
                      className="shrink text-[13px] font-medium"
                      style={{ color }}
                    >
                      {title}
                    </Text>
                    <Text
                      numberOfLines={1}
                      className="shrink text-[13px] text-foreground-muted"
                    >{`· ${source}`}</Text>
                    {age === null ? null : (
                      <Text className="ml-auto shrink-0 text-xs text-foreground-muted">
                        {ageLabel(gt, age, now)}
                      </Text>
                    )}
                  </View>
                  {entry.kind === "questions" ? (
                    <QuestionRows questions={questions} onJump={jump} />
                  ) : null}
                  {entry.kind === "work-queue" && queue && queueSummary ? (
                    <>
                      <Text className="text-[15px] text-foreground">
                        {gt("{done} of {total} done", {
                          done: queueSummary.done,
                          total: queueSummary.total,
                        })}
                        {queueSummary.current
                          ? gt(" · now: {task}", { task: queueSummary.current })
                          : null}
                        {queueWaiting > 0
                          ? gt(" · {count} waiting on you", { count: queueWaiting })
                          : null}
                      </Text>
                      <QueueGraph queue={queue} canOpenQuestion={props.canOpenQuestion} />
                    </>
                  ) : null}
                  {entry.kind === "written" ? (
                    <>
                      {entry.panel.detail ? (
                        <Text className="text-[12.5px] text-foreground-muted">
                          {entry.panel.detail}
                        </Text>
                      ) : null}
                      <WrittenContent panel={entry.panel} now={now} />
                    </>
                  ) : null}
                  {canView ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={gt("Full view: {title}", { title })}
                      onPress={() => void launch(entry)}
                      className="self-end rounded-[9px] px-2.5 py-[5px]"
                      style={{ backgroundColor: "#26262a" }}
                    >
                      <Text className="text-xs text-foreground-muted">{gt("Full view ›")}</Text>
                    </Pressable>
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </Sheet>
      ) : null}
      {openEntry && fullView ? (
        <PanelFullView
          view={fullView}
          details={details(openEntry)}
          now={now}
          builtIn={openEntry.kind !== "written"}
          onClose={() => setFullView(null)}
        >
          {openEntry.kind === "questions" ? (
            <QuestionRows questions={questions} onJump={jump} />
          ) : null}
          {openEntry.kind === "work-queue" && queue ? (
            <WorkQueueRows
              queue={queue}
              canOpenQuestion={props.canOpenQuestion}
              onOpenQuestion={(request) => {
                close();
                props.onOpenQuestion(request);
              }}
            />
          ) : null}
        </PanelFullView>
      ) : null}
    </>
  );
}

function PanelFullView(props: {
  readonly view: FullView;
  readonly details: {
    readonly title: string;
    readonly source: string;
    readonly age: number | null;
  };
  readonly builtIn: boolean;
  readonly now: number;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { backgroundColor } = useResolveClassNames("bg-screen");
  const [loadFailed, setLoadFailed] = useState(false);
  const { title, source, age } = props.details;
  const uri = props.view.uri;
  return (
    <Modal visible animationType="slide" onRequestClose={props.onClose}>
      <View
        className="flex-1 bg-screen"
        style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
      >
        <View className="flex-row items-center gap-2 border-b border-border px-1.5 py-2">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt("Close")}
            onPress={props.onClose}
            className="size-10 items-center justify-center"
          >
            <SymbolView name="arrow.left" size={22} tintColorClassName="accent-foreground" />
          </Pressable>
          <View className="min-w-0 flex-1">
            <Text numberOfLines={1} className="text-lg font-medium text-foreground">
              {title}
            </Text>
            <Text className="text-xs text-foreground-muted">
              {age === null
                ? source
                : gt("{source} · updated {age}", { source, age: ageLabel(gt, age, props.now) })}
            </Text>
          </View>
        </View>
        {props.builtIn ? (
          <ScrollView contentContainerClassName="gap-2 px-4 py-3">{props.children}</ScrollView>
        ) : uri && !loadFailed ? (
          <WebView
            testID="thread-panel-web-view"
            source={{ uri }}
            style={{ backgroundColor }}
            originWhitelist={["*"]}
            onShouldStartLoadWithRequest={(request) => isPanelViewNavigation(uri, request.url)}
            onError={() => setLoadFailed(true)}
            onHttpError={() => setLoadFailed(true)}
            setSupportMultipleWindows={false}
            javaScriptEnabled
            allowFileAccess={false}
            allowFileAccessFromFileURLs={false}
            allowUniversalAccessFromFileURLs={false}
            sharedCookiesEnabled={false}
            thirdPartyCookiesEnabled={false}
            incognito
          />
        ) : (
          <View className="flex-1 justify-center px-4">
            <Text className="text-center text-sm text-foreground-muted">
              {props.view.failed || loadFailed ? gt("Could not open full view") : gt("Loading…")}
            </Text>
          </View>
        )}
        <Text className="border-t border-border px-3.5 pb-2.5 pt-1.5 text-[11.5px] text-foreground-muted">
          {props.builtIn
            ? gt("Built-in view")
            : gt("Read-only offline view · {source}", { source })}
        </Text>
      </View>
    </Modal>
  );
}
