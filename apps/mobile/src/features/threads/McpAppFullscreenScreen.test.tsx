import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  Children: ({ children }: { children?: ReactNode }) => <>{children}</>,
  goBack: vi.fn(),
  shell: { hasPendingApprovals: false, hasPendingUserInput: false, hasBlockingUserInput: false },
  appBar: [] as Array<{ readonly backBadge?: { readonly label: string } }>,
}));

vi.mock("react-native", () => ({ View: mocks.Children }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ goBack: mocks.goBack, isFocused: () => true, addListener: vi.fn() }),
  useIsFocused: () => true,
}));
vi.mock("gt-react-native", () => ({
  useGT: () => (text: string) => text,
  T: mocks.Children,
}));
vi.mock("../../components/ui/AppText", () => ({ AppText: mocks.Children }));
vi.mock("../../components/ui/AppBar", () => ({
  AppBar: (props: { readonly backBadge?: { readonly label: string } }) => {
    mocks.appBar.push(props);
    return null;
  },
}));
vi.mock("../../state/orchestration", () => ({
  orchestrationEnvironment: { turnItem: () => ({}) },
}));
vi.mock("../../state/entities", () => ({
  useThreadShell: () => mocks.shell,
  useThreadShells: () => [],
}));
vi.mock("../../state/query", () => ({ useEnvironmentQuery: () => ({ data: undefined }) }));
vi.mock("../../native/native-layout-metrics", () => ({ useDeviceType: () => "phone" }));
vi.mock("../layout/AdaptiveWorkspaceLayout", () => ({
  useAdaptiveWorkspaceLayout: () => ({ layout: { variant: "compact" } }),
}));
vi.mock("./McpAppWebView", () => ({ ThreadMcpApp: () => null }));
vi.mock("./useThreadQuestionBackBadge", () => ({
  useAppBackBadge: (_origin: unknown, originAwaiting: boolean) =>
    originAwaiting ? { count: 1, label: "1" } : null,
}));

import { McpAppFullscreenScreen } from "./McpAppFullscreenScreen";

it("stays open when the thread that opened it waits on the user, and badges its close button", () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.createElement("div"));
  const show = () =>
    act(() =>
      root.render(
        <McpAppFullscreenScreen
          route={{ params: { environmentId: "host", threadId: "thread", itemId: "item" } } as never}
        />,
      ),
    );

  try {
    show();
    expect(mocks.appBar.at(-1)?.backBadge).toBeUndefined();

    // A secret request, blocking question or approval arrives in the thread.
    mocks.shell = {
      hasPendingApprovals: true,
      hasPendingUserInput: true,
      hasBlockingUserInput: true,
    };
    show();

    expect(mocks.goBack).not.toHaveBeenCalled();
    expect(mocks.appBar.at(-1)?.backBadge?.label).toBe("1");
  } finally {
    act(() => root.unmount());
  }
});
