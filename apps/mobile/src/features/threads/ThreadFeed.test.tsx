// @vitest-environment jsdom
import type { LegendListRef } from "@legendapp/list/react-native";
import {
  EnvironmentId,
  MessageId,
  RunId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
  type OrchestrationV2ProjectedTurnItem,
  type OrchestrationV2TurnItem,
  type OrchestrationV2WorkQueue,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { act, useSyncExternalStore, type ReactNode, type Ref } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { scopedThreadKey } from "../../lib/scopedEntities";
import { buildThreadFeed } from "../../lib/threadActivity";
import { ThreadFeed, type ThreadFeedProps } from "./ThreadFeed";
import type { GroupedThreadFeedRow } from "./pending-thread-feed";
import {
  finishThreadJump,
  pendingThreadJump,
  requestThreadMessageJump,
  requestThreadQuestionJump,
  subscribeThreadMessageJump,
} from "./threadMessageJump";

interface NativeListProps {
  readonly ref: Ref<LegendListRef>;
  readonly data: readonly GroupedThreadFeedRow[];
  readonly ListHeaderComponent?: ReactNode;
  readonly maintainScrollAtEnd: unknown;
  readonly onReady: () => void;
}

const nativeList = vi.hoisted(() => ({
  current: null as NativeListProps | null,
  scrollToIndex: vi.fn<(options: { index: number }) => Promise<void>>(),
}));
const platform = vi.hoisted(() => ({
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  noAction: () => {},
  noComponent: () => null,
}));

vi.mock("@legendapp/list/keyboard", async () => {
  const { useImperativeHandle } = await import("react");
  const state = {
    listen: () => platform.noAction,
    distanceFromEnd: 0,
    isAtEnd: true,
    isFollowingEnd: true,
  };
  return {
    // Native reports readiness after measuring. The test drives that boundary explicitly.
    KeyboardAwareLegendList: (props: NativeListProps) => {
      nativeList.current = props;
      useImperativeHandle(
        props.ref,
        () =>
          ({
            getState: () => state,
            scrollToIndex: nativeList.scrollToIndex,
          }) as unknown as LegendListRef,
        [],
      );
      return (
        <div data-list>
          <div data-list-header>{props.ListHeaderComponent}</div>
        </div>
      );
    },
  };
});
vi.mock("@legendapp/list/react-native", () => ({ useViewabilityAmount: platform.noAction }));

vi.mock("react-native", () => ({
  View: platform.View,
  ScrollView: platform.View,
  ActivityIndicator: platform.noComponent,
  Image: platform.noComponent,
  Pressable: ({
    children,
    onPress,
    accessibilityLabel,
    accessibilityState,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    accessibilityLabel?: string;
    accessibilityState?: { expanded?: boolean };
  }) => (
    <button
      type="button"
      onClick={onPress}
      aria-label={accessibilityLabel}
      aria-expanded={accessibilityState?.expanded}
    >
      {children}
    </button>
  ),
  Platform: {
    OS: "android",
    select: (values: { android?: unknown; default?: unknown }) => values.android ?? values.default,
  },
  StyleSheet: { absoluteFill: {}, create: (styles: unknown) => styles },
  useWindowDimensions: () => ({ width: 400, fontScale: 1 }),
}));
vi.mock("react-native-gesture-handler", () => ({ GestureDetector: platform.View }));
vi.mock("react-native-reanimated", () => ({ default: { View: platform.View } }));
vi.mock("expo-image", () => ({ Image: platform.noComponent }));
vi.mock("expo-haptics", () => ({}));
vi.mock("react-native-svg", () => ({ default: platform.View, Circle: platform.noComponent }));
vi.mock("uniwind", () => ({ useResolveClassNames: () => ({}) }));
vi.mock("@react-navigation/native", () => ({
  useFocusEffect: platform.noAction,
  useIsFocused: () => true,
  useNavigation: () => ({}),
}));
vi.mock("../../components/ui/AppText", () => ({ AppText: platform.Text }));
vi.mock("../../components/ui/AppSymbol", () => ({ SymbolView: platform.noComponent }));
vi.mock("../../components/ui/Button", () => ({
  Button: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("../../components/ui/Sheet", () => ({
  Sheet: ({ children, onClose }: { children?: ReactNode; onClose: () => void }) => (
    <div role="dialog">
      <button type="button" onClick={onClose}>
        Close
      </button>
      {children}
    </div>
  ),
}));
vi.mock("../../components/ui/Dialog", () => ({}));
vi.mock("../../components/ui/NativePresentation", () => ({ PresentationSource: platform.View }));
vi.mock("../../components/ui/FilePreviewModal", () => ({ FilePreviewModal: platform.noComponent }));
vi.mock("../../components/ui/VideoPreviewModal", () => ({
  VideoPreviewModal: platform.noComponent,
}));
vi.mock("../../components/ui/useBarInset", () => ({
  useBarInset: () => 52,
  useContentTopInset: () => 52,
  useSheetContentBottomInset: () => 0,
}));
vi.mock("../../components/ui/useAndroidControlSizing", () => ({
  useAndroidControlSizing: () => ({ buttonSize: 28, smallIconSize: 13 }),
}));
vi.mock("../../native/NativeWorkspaceColumns", () => ({
  useNativeWorkspaceColumnsSupported: () => false,
}));
vi.mock("../../native/native-layout-metrics", () => ({ useDeviceType: () => "phone" }));
vi.mock("../../native/useOpenPullRequest", () => ({ useOpenPullRequest: () => platform.noAction }));
vi.mock("../../native/useMarkdownImageSource", () => ({
  useMarkdownImageSource: () => platform.noAction,
}));
vi.mock("../../lib/appState", () => ({ useReduceMotionEnabled: () => false }));
vi.mock("../../lib/useUniwindTheme", () => ({
  useUniwindTheme: () => new Proxy({}, { get: () => "#111111" }),
}));
vi.mock("../layout/workspace-content-width", () => ({
  useWorkspaceSettledContentWidth: () => null,
}));
vi.mock("../settings/appearance/AppearancePreferencesProvider", () => ({
  useAppearancePreferences: () => ({
    appearance: { baseFontSize: 15 },
    themeAppearance: "light",
    fontFamilies: { regular: "sans", bold: "sans" },
    monoFontFamily: "monospace",
  }),
}));
vi.mock("../review/ReviewCommentCard", () => ({ useReviewCommentColors: () => ({}) }));
vi.mock("../browser/useOpenLocalPreview", () => ({ useOpenLocalPreview: () => platform.noAction }));
vi.mock("../../state/entities", () => ({ useEnvironmentPreviewTunnelOff: () => false }));
vi.mock("./ThreadGuestShareBar", () => ({ useThreadGuestShare: () => null }));
vi.mock("./thread-workflow-opening", () => ({ useWorkflowOpening: () => null }));
vi.mock("./useOpenThreadLink", () => ({ useOpenThreadLink: () => platform.noAction }));
vi.mock("./useFileChipShare", () => ({ useFileChipShare: () => platform.noAction }));
vi.mock("./useMessageTimeFormatter", () => ({ useMessageTimeFormatter: () => () => "" }));
// The list stand-in does not mount transcript rows. Skip native media and
// navigation modules whose platform code loads before the first row renders.
vi.mock("./thread-work-log", () => ({}));
vi.mock("./HtmlRenderWebView", () => ({}));
vi.mock("./McpAppWebView", () => ({}));
vi.mock("./ThreadMarkdownImage", () => ({}));
vi.mock("./ThreadMarkdownVideo", () => ({}));
vi.mock("./ThreadInlineFilePreview", () => ({}));
vi.mock("./ZoomableImagePressable", () => ({}));
vi.mock("./LinkRequestCard", () => ({}));
vi.mock("./FeedbackRequestCard", () => ({}));
vi.mock("./SecretRequestCard", () => ({}));
vi.mock("./CopyTextButton", () => ({}));
vi.mock("./worktree-setup-card", () => ({}));
vi.mock("../../components/ComposerContextSheet", () => ({}));
vi.mock("../../components/ui/FilePreviewGallery", () => ({}));
vi.mock("../../components/ui/Menu", () => ({}));
vi.mock("../../native/NativeScrollViewMarker", () => ({}));
vi.mock("../../native/SelectableMarkdownText", () => ({}));
vi.mock("../../lib/attachmentDownload", () => ({}));
vi.mock("../../lib/composerContextClipboard", () => ({}));
vi.mock("../../lib/copyTextWithHaptic", () => ({}));
vi.mock("../../lib/composerImages", () => ({ isFileBackedComposerAttachment: () => false }));
vi.mock("../../lib/localAttachmentPreview", () => ({}));
vi.mock("../../lib/uuid", () => ({}));
vi.mock("../../state/assets", () => ({}));
vi.mock("../../state/use-atom-query-runner", () => ({}));
vi.mock("../../state/session", () => ({}));
vi.mock("../../state/projects", () => ({}));
vi.mock("../../state/presentation", () => ({}));
vi.mock("../../state/use-thread-selection", () => ({}));
vi.mock("../../state/query", () => ({}));
vi.mock("../../state/peerLinks", () => ({}));
vi.mock("../../state/server", () => ({}));
vi.mock("../../state/model-mentions", () => ({}));
vi.mock("../../state/threads", () => ({}));
vi.mock("../../state/use-atom-command", () => ({}));
vi.mock("../../state/v2-item-support", () => ({}));
vi.mock("./useOpenLinkedThread", () => ({}));
vi.mock("../settings/settings-navigation", () => ({}));
vi.mock("../prompt-links/prompt-link-actions", () => ({}));
vi.mock("../layout/workspace/useSelectWorkspaceDetail", () => ({}));
vi.mock("./threadForkNavigation", () => ({}));
vi.mock("./thread-handoff-row", () => ({}));
vi.mock("../development/perf-probe-hooks", () => ({ perfProbe: null }));

const environmentId = EnvironmentId.make("test-environment");
const threadId = ThreadId.make("test-thread");
const threadKey = scopedThreadKey(environmentId, threadId);
const runId = RunId.make("test-run");
const questionId = TurnItemId.make("question-folded");
const decoyId = TurnItemId.make("question-other-run");
const requestId = RuntimeRequestId.make("provider-question");
const target = { kind: "question", requestId, turnItemId: questionId } as const;
const timestamp = DateTime.makeUnsafe("2026-06-20T00:00:01.000Z");

function projection(
  item: OrchestrationV2TurnItem,
  position: number,
): OrchestrationV2ProjectedTurnItem {
  return { position, item, visibility: "local", sourceThreadId: threadId, sourceItemId: item.id };
}

function turnItem(id: string, ordinal: number) {
  return {
    id: TurnItemId.make(id),
    threadId,
    runId,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal,
    status: "completed" as const,
    title: null,
    startedAt: timestamp,
    completedAt: timestamp,
    updatedAt: timestamp,
  };
}

const feed = buildThreadFeed([
  projection(
    {
      ...turnItem(decoyId, 0),
      runId: RunId.make("other-run"),
      type: "user_input_request",
      status: "waiting",
      requestId,
      questions: [],
    },
    0,
  ),
  projection(
    {
      ...turnItem("user", 0),
      type: "user_message",
      messageId: MessageId.make("start"),
      createdBy: "user",
      creationSource: "mobile",
      inputIntent: "turn_start",
      text: "Run the checks",
      attachments: [],
    },
    1,
  ),
  projection(
    {
      ...turnItem(questionId, 2),
      type: "user_input_request",
      requestId,
      questions: [],
    },
    2,
  ),
  projection(
    {
      ...turnItem("progress", 3),
      type: "assistant_message",
      messageId: MessageId.make("progress"),
      text: "Found the cause",
      streaming: false,
    },
    3,
  ),
  projection(
    {
      ...turnItem("answer", 4),
      type: "assistant_message",
      messageId: MessageId.make("answer"),
      text: "Checks complete",
      streaming: false,
    },
    4,
  ),
]);

// The feed controls native list positioning. This callback models the owner's
// subscription and completion at the screen boundary.
function JumpFeed({ onLanded, ...props }: ThreadFeedProps & { onLanded: () => void }) {
  const jump = useSyncExternalStore(subscribeThreadMessageJump, () => pendingThreadJump(threadKey));
  return (
    <ThreadFeed
      {...props}
      jumpToQuestion={jump?.kind === "message" ? null : jump}
      jumpToMessageId={jump?.kind === "message" ? jump.messageId : null}
      onJumpedToMessage={() => {
        onLanded();
        if (jump) finishThreadJump(threadKey, jump);
      }}
    />
  );
}

const canOpenQuestion = (id: RuntimeRequestId) => id === requestId;
const onOpenQuestion = vi.fn();
const history = { loading: false, error: null, onLoadEarlier: vi.fn(), onLoadThrough: vi.fn() };

function list() {
  if (!nativeList.current) throw new Error("Expected the native feed list");
  return nativeList.current;
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let props: ThreadFeedProps;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  root = createRoot(host);
  nativeList.current = null;
  nativeList.scrollToIndex.mockReset().mockResolvedValue(undefined);
  onOpenQuestion.mockClear();
  props = {
    environmentId,
    threadId,
    detailRef: null,
    threadTitle: "Test thread",
    feed,
    queuedMessages: [],
    dispatchingMessageId: null,
    onEditPendingMessage: null,
    contentPresentation: { kind: "ready" },
    latestRun: null,
    activeWorkStartedAt: null,
    listRef: { current: null },
    anchorMessageId: null,
    freeze: { get: () => false } as ThreadFeedProps["freeze"],
    contentInsetEndAdjustment: { get: () => 0 } as ThreadFeedProps["contentInsetEndAdjustment"],
    keyboardOffset: 0,
    canOpenQuestion,
    onOpenQuestion,
  };
});

afterEach(() => {
  act(() => root.unmount());
  const jump = pendingThreadJump(threadKey);
  if (jump) finishThreadJump(threadKey, jump);
  vi.unstubAllGlobals();
});

type QueueItem = OrchestrationV2WorkQueue["items"][number];
const preparing = { id: "prepare", text: "Prepare files", status: "done" } as const;
const active = { id: "deploy", text: "Deploy staging", status: "doing" } as const;
const open = {
  id: "review",
  text: "Confirm scope",
  status: "waiting_on_owner",
  requestId,
} as const;
const closed = {
  id: "limits",
  text: "Confirm limits",
  status: "waiting_on_owner",
  requestId: RuntimeRequestId.make("closed-question"),
} as const;
const queued = { id: "notes", text: "Publish notes", status: "todo" } as const;

function renderQueue(items: readonly QueueItem[]) {
  act(() => root.render(<ThreadFeed {...props} workQueue={{ version: 1, items }} />));
}

function ready() {
  act(() => list().onReady());
}

function banner() {
  return host.querySelector<HTMLButtonElement>("button[aria-expanded]");
}

function listHeader() {
  return host.querySelector("[data-list-header]")?.textContent;
}

it("keeps queue edits out of the native list layout", () => {
  // why: even a removal near the end can clamp the reader when the queue changes list height.
  // catches: queue text remains in the list header or a queue-only edit replaces the list's header or rows.
  // reaches: an active item is visible and add, remove and status edits each reach the mounted feed.
  props = { ...props, historyControls: { ...history, hasMoreHistory: true } };
  renderQueue([]);
  ready();
  const original = list();
  const originalHeader = listHeader();
  expect(originalHeader).toContain("Load earlier activity");
  expect(original.data.map(({ id }) => id)).toContain("answer");

  for (const items of [
    [active, open],
    [active, open, queued],
    [active, queued],
    [
      { ...active, status: "done" as const },
      { ...queued, status: "doing" as const },
    ],
  ]) {
    renderQueue(items);
    const current = items.find(({ status }) => status === "doing");
    expect(host.textContent).toContain(current!.text);
    expect(listHeader()).toBe(originalHeader);
    expect(list().ListHeaderComponent).toEqual(original.ListHeaderComponent);
    expect(list().data).toEqual(original.data);
  }
});

it("opens and closes the complete queue outside the list", () => {
  // why: opening queue details must leave the reader's native list geometry alone.
  // catches: a queue rendered fully by default, a chip counting closed questions, or expansion inside the list.
  // reaches: the visible summary opens the rows, can dismiss the overlay and routes the live question.
  renderQueue([preparing, active, open, closed, queued]);
  ready();
  const original = list();
  const originalHeader = listHeader();

  const toggle = banner();
  expect(toggle?.textContent ?? "").toMatch(/^1\/5\s*·\s*Deploy staging\s*1 needs you$/);
  expect(toggle?.getAttribute("aria-expanded")).toBe("false");
  expect(host.textContent).not.toContain("Publish notes");
  act(() => toggle?.click());

  expect(banner()?.getAttribute("aria-expanded")).toBe("true");
  expect(host.textContent).toContain("Prepare files");
  expect(host.textContent).toContain("Confirm scope");
  expect(host.textContent).toContain("Confirm limits");
  expect(host.textContent).toContain("Publish notes");
  expect(listHeader()).toBe(originalHeader);
  expect(list().ListHeaderComponent).toEqual(original.ListHeaderComponent);
  expect(list().data).toEqual(original.data);

  const close = Array.from(host.querySelectorAll("button")).find((button) =>
    /^Close\b/.test(button.getAttribute("aria-label") || button.textContent || ""),
  );
  act(() => (close ?? banner())?.click());
  expect(banner()?.getAttribute("aria-expanded")).toBe("false");
  expect(host.textContent).not.toContain("Publish notes");
  expect(listHeader()).toBe(originalHeader);

  act(() => banner()?.click());
  const questionRow = Array.from(host.querySelectorAll("button")).find((button) =>
    button.textContent?.includes("Confirm scope"),
  );
  act(() => questionRow?.click());
  expect(onOpenQuestion).toHaveBeenCalledExactlyOnceWith(requestId);
});

it("switches the collapsed summary when work waits, queues or disappears", () => {
  // why: a closed reference must not masquerade as an actionable question.
  // catches: the fallback always says Queued, stale references inflate the chip, or an empty queue leaves a banner.
  // reaches: updating a mounted queue changes from an open owner wait to queued work to no work.
  renderQueue([open, closed]);
  ready();
  expect(banner()?.textContent ?? "").toMatch(/^0\/2\s*·\s*Waiting on you\s*1 needs you$/);

  renderQueue([closed, queued]);
  expect(banner()?.textContent ?? "").toMatch(/^0\/2\s*·\s*Queued$/);

  renderQueue([]);
  expect(banner()).toBeNull();
});

it("unfolds the question's run and lands on the question before finishing", async () => {
  // why: raw history can contain a question that the presented feed still hides.
  // catches: only message jumps unfold runs, or a scroll targets the same numeric index in the folded list.
  // reaches: the raw question is absent from a visible fold until the jump unfolds its row.
  const onLanded = vi.fn();
  await act(() => root.render(<JumpFeed {...props} onLanded={onLanded} />));
  ready();
  const foldedRows = list().data;
  expect(foldedRows.some(({ type }) => type === "run-fold")).toBe(true);
  const visibleQuestionItems = foldedRows.flatMap((row) =>
    row.type === "activity-group"
      ? row.activities.map(({ projectedItem }) => projectedItem.item.id)
      : [],
  );
  expect(visibleQuestionItems).toContain(decoyId);
  expect(visibleQuestionItems).not.toContain(questionId);

  let finishScroll!: () => void;
  nativeList.scrollToIndex.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finishScroll = resolve;
      }),
  );
  await act(async () => requestThreadQuestionJump(threadKey, target));
  const index = nativeList.scrollToIndex.mock.calls[0]?.[0].index ?? -1;
  expect(list().data[index]).toMatchObject({
    type: "activity-group",
    activities: expect.arrayContaining([
      expect.objectContaining({
        projectedItem: expect.objectContaining({
          item: expect.objectContaining({ id: questionId }),
        }),
      }),
    ]),
  });
  expect(nativeList.scrollToIndex).toHaveBeenCalledExactlyOnceWith({
    index,
    viewPosition: 0.2,
    animated: false,
  });
  expect(pendingThreadJump(threadKey)).toBe(target);
  expect(onLanded).not.toHaveBeenCalled();
  await act(async () => finishScroll());
  expect(onLanded).toHaveBeenCalledTimes(1);
  expect(pendingThreadJump(threadKey)).toBeNull();
});

it("finishes a missing question after the loaded history is exhausted", async () => {
  // why: finishing before history settles drops a valid jump, while never finishing disables end following.
  // catches: absent question jumps finish while history is pending or leave end maintenance disabled after exhaustion.
  // reaches: the ready list initially holds an absent target while history remains, then history is exhausted.
  const missing = { ...target, turnItemId: TurnItemId.make("missing-question") };
  const onLanded = vi.fn();
  requestThreadQuestionJump(threadKey, missing);
  const render = (hasMoreHistory: boolean, loading: boolean) =>
    act(() =>
      root.render(
        <JumpFeed
          {...props}
          historyControls={{ ...history, hasMoreHistory, loading }}
          onLanded={onLanded}
        />,
      ),
    );

  await render(true, true);
  ready();
  expect(list().data.map(({ id }) => id)).toContain("answer");
  expect(pendingThreadJump(threadKey)).toBe(missing);
  expect(list().maintainScrollAtEnd).toBe(false);
  await render(false, false);

  expect(onLanded).toHaveBeenCalledTimes(1);
  expect(pendingThreadJump(threadKey)).toBeNull();
  expect(list().maintainScrollAtEnd).toMatchObject({ on: { dataChange: true, itemLayout: true } });
  expect(nativeList.scrollToIndex).not.toHaveBeenCalled();
});

it("still lands and finishes a folded ordinary message jump", async () => {
  // why: message jumps already reveal folded assistant progress and share the same completion path.
  // catches: adding a question jump path breaks ordinary message positioning or completion.
  // reaches: an assistant progress message starts hidden by the run fold and becomes the native scroll target.
  const onLanded = vi.fn();
  await act(() => root.render(<JumpFeed {...props} onLanded={onLanded} />));
  ready();
  expect(list().data.map(({ id }) => id)).not.toContain("progress");

  await act(async () => requestThreadMessageJump(threadKey, MessageId.make("progress")));
  const index = nativeList.scrollToIndex.mock.calls[0]?.[0].index ?? -1;
  expect(list().data[index]?.id).toBe("progress");
  expect(onLanded).toHaveBeenCalledTimes(1);
  expect(pendingThreadJump(threadKey)).toBeNull();
});
