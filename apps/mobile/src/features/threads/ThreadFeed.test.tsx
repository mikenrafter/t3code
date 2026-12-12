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
import {
  act,
  isValidElement,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from "react";
import { createRoot } from "react-dom/client";
import type { LayoutChangeEvent } from "react-native";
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
  readonly contentInset?: { readonly top?: number };
  readonly scrollIndicatorInsets?: { readonly top?: number };
  readonly extraData?: Record<string, unknown>;
}

const nativeList = vi.hoisted(() => ({
  current: null as NativeListProps | null,
  element: null as HTMLDivElement | null,
  scrollToIndex: vi.fn<(options: { index: number }) => Promise<void>>(),
}));
const platform = vi.hoisted(() => ({
  OS: "android" as "android" | "ios",
  layoutHandlers: new WeakMap<HTMLElement, (event: LayoutChangeEvent) => void>(),
  trackLayout(
    element: HTMLElement | null,
    onLayout: ((event: LayoutChangeEvent) => void) | undefined,
  ) {
    if (!element) return;
    if (onLayout) platform.layoutHandlers.set(element, onLayout);
    else platform.layoutHandlers.delete(element);
  },
  View: ({
    children,
    className,
    style,
    onLayout,
  }: {
    children?: ReactNode;
    className?: string;
    style?: CSSProperties;
    onLayout?: (event: LayoutChangeEvent) => void;
  }) => (
    <div
      ref={(element) => platform.trackLayout(element, onLayout)}
      className={className}
      style={Object.assign({}, ...[style].flat())}
    >
      {children}
    </div>
  ),
  Text: ({ children, className }: { children?: ReactNode; className?: string }) => (
    <span className={className}>{children}</span>
  ),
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
        <div
          ref={(element) => {
            nativeList.element = element;
          }}
          data-list
        >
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
    onLayout,
    className,
    style,
    accessibilityLabel,
    accessibilityState,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    onLayout?: (event: LayoutChangeEvent) => void;
    className?: string;
    style?: CSSProperties;
    accessibilityLabel?: string;
    accessibilityState?: { expanded?: boolean };
  }) => (
    <button
      ref={(element) => platform.trackLayout(element, onLayout)}
      type="button"
      className={className}
      style={Object.assign({}, ...[style].flat())}
      onClick={onPress}
      aria-label={accessibilityLabel}
      aria-expanded={accessibilityState?.expanded}
    >
      {children}
    </button>
  ),
  Platform: {
    get OS() {
      return platform.OS;
    },
    select: (values: { android?: unknown; ios?: unknown; default?: unknown }) =>
      values[platform.OS] ?? values.default,
  },
  StyleSheet: {
    absoluteFill: { position: "absolute" },
    absoluteFillObject: { position: "absolute" },
    create: (styles: unknown) => styles,
    flatten: (style: CSSProperties) => Object.assign({}, ...[style].flat()),
  },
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
vi.mock("./useMessageTimeFormatter", () => {
  const formatMessageTime = () => "";
  return { useMessageTimeFormatter: () => formatMessageTime };
});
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
const newerRunId = RunId.make("newer-run");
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

function turnItem(id: string, ordinal: number, itemRunId = runId) {
  return {
    id: TurnItemId.make(id),
    threadId,
    runId: itemRunId,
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
  projection(
    {
      ...turnItem("newer-user", 0, newerRunId),
      type: "user_message",
      messageId: MessageId.make("newer-start"),
      createdBy: "user",
      creationSource: "mobile",
      inputIntent: "turn_start",
      text: "Check the latest build",
      attachments: [],
    },
    5,
  ),
  projection(
    {
      ...turnItem("newer-progress", 1, newerRunId),
      type: "assistant_message",
      messageId: MessageId.make("newer-progress"),
      text: "Opened build logs",
      streaming: false,
    },
    6,
  ),
  projection(
    {
      ...turnItem("newer-answer", 2, newerRunId),
      type: "assistant_message",
      messageId: MessageId.make("newer-answer"),
      text: "The build passed",
      streaming: false,
    },
    7,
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

const secondRequestId = RuntimeRequestId.make("second-question");
const canOpenQuestion = (id: RuntimeRequestId) => id === requestId || id === secondRequestId;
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
  platform.OS = "android";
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
const secondActive = { id: "verify", text: "Verify build", status: "doing" } as const;
const open = {
  id: "review",
  text: "Confirm scope",
  status: "waiting_on_owner",
  requestId,
} as const;
const secondOpen = {
  id: "confirm",
  text: "Confirm timing",
  status: "waiting_on_owner",
  requestId: secondRequestId,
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

function ancestors(element: HTMLElement | null) {
  const chain: HTMLElement[] = [];
  for (
    let parent = element?.parentElement;
    parent && parent !== host;
    parent = parent.parentElement
  ) {
    chain.push(parent);
  }
  return chain;
}

function reportLayout(elements: readonly HTMLElement[], height: number) {
  act(() => {
    for (const element of elements) {
      platform.layoutHandlers.get(element)?.({
        nativeEvent: { layout: { x: 0, y: 0, width: 400, height } },
      } as LayoutChangeEvent);
    }
  });
}

function elementShape(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(elementShape);
  if (!isValidElement<{ children?: ReactNode }>(value)) return value;
  return {
    type: value.type,
    key: value.key,
    props: { ...value.props, children: elementShape(value.props.children) },
  };
}

function nonFunctionProps(props: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(props)
      .filter(([, value]) => typeof value !== "function")
      .map(([name, value]) => [name, elementShape(value)]),
  );
}

function listLayout(allowTopInsetChange = false) {
  const { contentInset, scrollIndicatorInsets, extraData, ...listProps } = list();
  const withoutTop = (inset: { readonly top?: number } | undefined) => {
    const { top: _top, ...otherEdges } = inset ?? {};
    return otherEdges;
  };
  return {
    props: nonFunctionProps({
      ...listProps,
      extraData: extraData && nonFunctionProps(extraData),
      contentInset: allowTopInsetChange ? withoutTop(contentInset) : contentInset,
      scrollIndicatorInsets: allowTopInsetChange
        ? withoutTop(scrollIndicatorInsets)
        : scrollIndicatorInsets,
    }),
    ancestors: ancestors(nativeList.element).map((element) => ({
      element,
      className: element.className,
      style: element.getAttribute("style"),
    })),
    header: host.querySelector("[data-list-header]")?.innerHTML,
  };
}

function outsideListFlow(element: HTMLElement | null) {
  return (
    [...(element ? [element] : []), ...ancestors(element)].some(
      (node) =>
        !node.contains(nativeList.element) &&
        (node.getAttribute("role") === "dialog" ||
          node.style.position === "absolute" ||
          node.classList.contains("absolute")),
    ) && !nativeList.element?.contains(element)
  );
}

function buttonWithText(text: string) {
  return Array.from(host.querySelectorAll("button")).find((button) =>
    button.textContent?.includes(text),
  );
}

function reportQueueLayout(element: HTMLElement | null, height: number) {
  if (!element) return;
  reportLayout(
    [element, ...ancestors(element)].filter((parent) => !parent.contains(nativeList.element)),
    height,
  );
}

it("keeps native list geometry stable through queue edits and expansion", () => {
  // why: native list position depends on both its input props and the geometry of its containers.
  // catches: an in-flow queue, height-based padding after edits, or opening details inside the list.
  // reaches: the history header responds to its own props and queue rows visibly add, edit and disappear.
  props = { ...props, historyControls: { ...history, hasMoreHistory: true } };
  const initial = [preparing, active, open, closed, queued];
  renderQueue(initial);
  ready();
  reportLayout(ancestors(nativeList.element), 660);
  reportQueueLayout(banner(), 36);
  expect(listLayout().props.estimatedListSize).toEqual({ height: 660, width: 400 });
  expect(listHeader()).toContain("Load earlier activity");
  const beforeHistoryChange = listLayout();

  props = { ...props, historyControls: { ...history, hasMoreHistory: true, loading: true } };
  renderQueue(initial);
  const collapsed = listLayout();
  expect(listHeader()).toContain("Loading earlier activity");
  expect(collapsed.props.ListHeaderComponent).not.toEqual(
    beforeHistoryChange.props.ListHeaderComponent,
  );
  renderQueue(initial);
  expect(listLayout()).toEqual(collapsed);
  expect(list().data.map(({ id }) => id)).toContain("answer");
  expect(listHeader()).not.toContain("Deploy staging");
  expect(banner()?.textContent ?? "").toMatch(/^2\/5\s*·\s*Deploy staging\s*1 needs you$/);
  expect(outsideListFlow(banner())).toBe(true);
  expect(banner()?.getAttribute("aria-expanded")).toBe("false");
  expect(host.textContent).not.toContain("Publish notes");

  act(() => banner()?.click());
  expect(banner()?.getAttribute("aria-expanded")).toBe("true");
  expect(host.textContent).toContain("Prepare files");
  expect(host.textContent).toContain("Confirm limits");
  expect(host.textContent).toContain("Publish notes");
  expect(Array.from(host.querySelectorAll(".line-through"), (row) => row.textContent)).toEqual([
    "Prepare files",
    "Confirm limits",
  ]);
  const questionRow = buttonWithText("Confirm scope") ?? null;
  expect(outsideListFlow(questionRow)).toBe(true);
  reportQueueLayout(questionRow, 220);
  expect(listLayout()).toEqual(collapsed);

  renderQueue([...initial, secondOpen]);
  expect(host.textContent).toContain("Confirm timing");
  expect(listLayout()).toEqual(collapsed);

  renderQueue([preparing, active, open, closed, secondOpen]);
  expect(host.textContent).not.toContain("Publish notes");
  expect(listLayout()).toEqual(collapsed);

  renderQueue([preparing, { ...active, status: "done" }, open, closed, secondOpen]);
  expect(banner()?.textContent).toContain("Waiting on you");
  expect(listLayout()).toEqual(collapsed);

  const replacement = "Verify the staging deployment, collect the logs, and send the results";
  renderQueue([
    preparing,
    { ...active, status: "done", text: replacement },
    open,
    closed,
    secondOpen,
  ]);
  reportQueueLayout(buttonWithText("Confirm scope") ?? null, 244);
  expect(host.textContent).toContain(replacement);
  expect(host.textContent).not.toContain("Deploy staging");
  expect(listLayout()).toEqual(collapsed);

  const close = Array.from(host.querySelectorAll("button")).find((button) =>
    /^Close\b/.test(button.getAttribute("aria-label") || button.textContent || ""),
  );
  expect(close).toBeDefined();
  act(() => close?.click());
  expect(banner()?.getAttribute("aria-expanded")).toBe("false");
  expect(host.textContent).not.toContain("Confirm limits");
  expect(listLayout()).toEqual(collapsed);

  act(() => banner()?.click());
  expect(host.textContent).toContain("Confirm limits");
  renderQueue([]);
  expect(banner()).toBeNull();
  expect(host.textContent).not.toContain("Confirm limits");
  renderQueue(initial);
  expect(banner()?.getAttribute("aria-expanded")).toBe("false");
  act(() => banner()?.click());
  expect(host.textContent).toContain("Confirm limits");
  props = { ...props, threadId: ThreadId.make("next-thread") };
  renderQueue(initial);
  ready();
  expect(banner()?.getAttribute("aria-expanded")).toBe("false");
  expect(host.textContent).not.toContain("Confirm limits");
  act(() => banner()?.click());
  act(() => buttonWithText("Confirm scope")?.click());
  expect(onOpenQuestion).toHaveBeenCalledExactlyOnceWith(requestId);
});

it("allows only a fixed top inset change when the queue appears or disappears", () => {
  // why: the iOS native inset is a separate entry point from the Android header spacer.
  // catches: queue presence or text changes list padding, estimated size, header, or its wrappers.
  // reaches: the ready list sees an empty queue, a visible banner, longer text, and an empty queue again.
  platform.OS = "ios";
  props = { ...props, usesAutomaticContentInsets: true };
  renderQueue([]);
  ready();
  const empty = listLayout();
  const emptyExceptTopInset = listLayout(true);
  expect(banner()).toBeNull();
  expect(list().contentInset?.top).toBe(52);

  renderQueue([active]);
  reportQueueLayout(banner(), 36);
  expect(listLayout(true)).toEqual(emptyExceptTopInset);
  expect(banner()?.textContent).toContain(active.text);
  const withQueue = listLayout();

  const longText = "Deploy staging and verify the complete production rollback procedure in detail";
  renderQueue([{ ...active, text: longText }]);
  expect(banner()?.textContent).toContain(longText);
  reportQueueLayout(banner(), 60);
  expect(listLayout()).toEqual(withQueue);

  renderQueue([]);
  expect(banner()).toBeNull();
  expect(listLayout()).toEqual(empty);
  renderQueue([{ ...active, text: longText }]);
  expect(banner()?.textContent).toContain(longText);
  reportQueueLayout(banner(), 60);
  expect(listLayout()).toEqual(withQueue);
});

it("summarizes the first active item and only counts openable questions", () => {
  // why: a closed waiting item is done, and two actionable items need plural copy.
  // catches: the latest doing item wins, closed references inflate the chip, or guests lose the banner.
  // reaches: the same queue banner shows two open questions, one, then zero, with and without handlers.
  renderQueue([secondActive, active, open, secondOpen, closed, preparing]);
  ready();
  expect(banner()?.textContent ?? "").toMatch(/^2\/6\s*·\s*Verify build\s*2 need you$/);

  renderQueue([open, closed]);
  expect(banner()?.textContent ?? "").toMatch(/^1\/2\s*·\s*Waiting on you\s*1 needs you$/);

  renderQueue([closed, queued]);
  expect(banner()?.textContent ?? "").toMatch(/^1\/2\s*·\s*Queued$/);

  renderQueue([active, open]);
  expect(banner()?.textContent).toContain("1 needs you");
  props = { ...props, canOpenQuestion: undefined, onOpenQuestion: undefined };
  renderQueue([active, open]);
  expect(banner()?.textContent).toContain(active.text);
  expect(banner()?.textContent).not.toContain("needs you");
});

it("unfolds the question's run and lands on the question before finishing", async () => {
  // why: raw history can contain a question that the presented feed still hides.
  // catches: unfolding only the newest run or every run, or using the folded list index.
  // reaches: both runs start folded and the jump reveals the older run’s question while the newer run stays folded.
  const onLanded = vi.fn();
  await act(() => root.render(<JumpFeed {...props} onLanded={onLanded} />));
  ready();
  const foldedRows = list().data;
  const olderFold = `run-fold:${runId}`;
  const newerFold = `run-fold:${newerRunId}`;
  expect(foldedRows.map(({ id }) => id)).toEqual(expect.arrayContaining([olderFold, newerFold]));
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
  // The fold row stays as the collapse header; only the older run's fold opens.
  expect(list().data.find(({ id }) => id === olderFold)).toMatchObject({ expanded: true });
  expect(list().data.find(({ id }) => id === newerFold)).toMatchObject({ expanded: false });
  expect(pendingThreadJump(threadKey)).toBe(target);
  expect(onLanded).not.toHaveBeenCalled();
  await act(async () => finishScroll());
  expect(onLanded).toHaveBeenCalledTimes(1);
  expect(pendingThreadJump(threadKey)).toBeNull();
});

it("jumps to the already visible turn item when a decoy shares its request id", async () => {
  // why: the planner for folded jumps must preserve the visible question path and match the exact item.
  // catches: matching the first request id alone or assuming that every target needs a run unfolded.
  // reaches: both the decoy and target are visible in distinct native rows before the request.
  const visibleQuestionId = TurnItemId.make("question-visible");
  const visibleTarget = { ...target, turnItemId: visibleQuestionId };
  const onLanded = vi.fn();
  const visibleFeed = [
    ...feed,
    ...buildThreadFeed([
      projection(
        {
          ...turnItem(visibleQuestionId, 0, RunId.make("live-run")),
          type: "user_input_request",
          status: "waiting",
          requestId,
          questions: [],
        },
        8,
      ),
    ]),
  ];
  await act(() => root.render(<JumpFeed {...props} feed={visibleFeed} onLanded={onLanded} />));
  ready();
  const questionIndex = (id: TurnItemId) =>
    list().data.findIndex(
      (row) =>
        row.type === "activity-group" &&
        row.activities.some(({ projectedItem }) => projectedItem.item.id === id),
    );
  const decoyIndex = questionIndex(decoyId);
  const visibleIndex = questionIndex(visibleQuestionId);
  expect(decoyIndex).toBeGreaterThanOrEqual(0);
  expect(visibleIndex).toBeGreaterThan(decoyIndex);

  await act(async () => requestThreadQuestionJump(threadKey, visibleTarget));
  expect(nativeList.scrollToIndex).toHaveBeenCalledExactlyOnceWith({
    index: visibleIndex,
    viewPosition: 0.2,
    animated: false,
  });
  expect(onLanded).toHaveBeenCalledTimes(1);
  expect(pendingThreadJump(threadKey)).toBeNull();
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

// why: the shipped feed must actually include the persisted boundaries, and leave messages in order.
it("renders a context divider in the native feed", () => {
  act(() =>
    root.render(
      <ThreadFeed
        {...props}
        contextDividers={[
          { id: "context:threshold", tokens: 100_000, createdAt: "2026-12-11T00:00:00.000Z" },
        ]}
      />,
    ),
  );
  expect(list().data.map((entry) => entry.type)).toContain("context-divider");
  expect(list().data.at(-1)).toMatchObject({ type: "context-divider", tokens: 100_000 });
});
