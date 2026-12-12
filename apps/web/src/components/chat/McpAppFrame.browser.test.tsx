import { EnvironmentId, ThreadId, TurnItemId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { injectMcpAppDocumentBootstrap } from "@t3tools/shared/mcpApp";

import "~/index.css";
import { act, fakeTimers, render } from "../../../test/render";

// Asks to close twice when told to, and answers only the first teardown, so
// the second one is left to finish on the host's timeout.
const APP_HTML = injectMcpAppDocumentBootstrap(`<script>
let answered = false;
addEventListener("message", (event) => {
  const message = event.data;
  if (message === "close") {
    parent.postMessage({ jsonrpc: "2.0", method: "ui/notifications/request-teardown" }, "*");
    parent.postMessage({ jsonrpc: "2.0", method: "ui/notifications/request-teardown" }, "*");
  } else if (message?.method === "ui/resource-teardown" && !answered) {
    answered = true;
    parent.postMessage({ jsonrpc: "2.0", id: message.id, result: {} }, "*");
  }
});
parent.postMessage({ jsonrpc: "2.0", method: "ui/notifications/initialized" }, "*");
</script>`);

const sizeChanged = (height: number) =>
  `parent.postMessage({ jsonrpc: "2.0", method: "ui/notifications/size-changed", params: { height: ${height} } }, "*");`;
// What the app's frame shows after the app follows a link: another page in the same window.
// Its nested frame keeps `load`, which stops the app, from firing before its message arrives.
const REPLACEMENT_URL = `data:text/html,${encodeURIComponent(`<script>${sizeChanged(777)}</script><iframe srcdoc="x"></iframe>`)}`;
// Served as the server serves an app: the document bootstrap is its first script.
const NAVIGATING_APP_HTML = injectMcpAppDocumentBootstrap(`<script>
addEventListener("message", (event) => {
  if (event.data === "leave") location.href = ${JSON.stringify(REPLACEMENT_URL)};
  else if (event.data?.id === "init") ${sizeChanged(321)}
});
parent.postMessage({ jsonrpc: "2.0", id: "init", method: "ui/initialize", params: {} }, "*");
</script>`);

// What an app asks its host for: a resource, a tool call and a model-context update.
const HOST_REQUESTS = `
const ask = (id, method, params) => parent.postMessage({ jsonrpc: "2.0", id, method, params }, "*");
ask("init", "ui/initialize", {});
ask(1, "resources/read", { uri: "ui://demo/other" });
ask(2, "tools/call", { name: "list", arguments: {} });
ask(3, "ui/update-model-context", { content: [{ type: "text", text: "note" }] });
${sizeChanged(777)}`;
const REQUESTING_URL = `data:text/html,${encodeURIComponent(`<script>${HOST_REQUESTS}</script><iframe srcdoc="x"></iframe>`)}`;

// Asks for full screen on a click inside its own frame, as a mock-up viewer does.
const FULLSCREEN_APP_HTML = injectMcpAppDocumentBootstrap(`<script>
parent.postMessage({ jsonrpc: "2.0", id: "init", method: "ui/initialize", params: {} }, "*");
addEventListener("click", () => {
  parent.postMessage({ jsonrpc: "2.0", id: "full", method: "ui/request-display-mode", params: { mode: "fullscreen" } }, "*");
});
document.body.style.minHeight = "100vh";
</script>`);

const asset = vi.hoisted(() => ({ html: "" }));
const commands = vi.hoisted(() => ({
  labels: [] as Array<string>,
  readOnly: true,
  item: undefined as { type: string; input: unknown } | undefined,
  confirmations: [] as string[],
}));
const setup = (html: string) => {
  asset.html = html;
  commands.labels = [];
  commands.readOnly = true;
  commands.item = undefined;
  commands.confirmations = [];
};

vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: ((command: { readonly label: string }) => async () => {
    commands.labels.push(command.label);
    return {
      _tag: "Success",
      value: { callable: true, readOnly: commands.readOnly, content: [], contents: [] },
    };
  }) as never,
}));

vi.mock(import("~/state/queries"), async (original) => ({
  ...(await original()),
  useTurnItemDetail: () => ({ data: { item: commands.item } }),
}));

vi.mock(import("~/confirmDialog"), async (original) => ({
  ...(await original()),
  requestConfirmDialog: async (message: string) => {
    commands.confirmations.push(message);
    return true;
  },
}));

vi.mock(import("~/assets/longLivedAssetUrls"), () => ({
  useLongLivedAssetUrl: () => ({
    _tag: "Success",
    url: `data:text/html,${encodeURIComponent(asset.html)}`,
    expiresAt: Date.now() + 60 * 60_000,
  }),
}));

import { McpAppFrame } from "./McpAppFrame";

const nextInitializedFrom = () =>
  new Promise<MessageEventSource>((resolve) => {
    const listen = (event: MessageEvent) => {
      if (event.source === null || event.data?.method !== "ui/notifications/initialized") return;
      window.removeEventListener("message", listen);
      resolve(event.source);
    };
    window.addEventListener("message", listen);
  });

describe("McpAppFrame", () => {
  it("keeps eight review autosaves silent and confirms only the Done message", async () => {
    // why: the shared host's autosave exemption must reach the real web approval handler.
    // catches: ignoring the host-verified background flag in McpAppFrame.callTool.
    const path = "/home/reviewer/Documents/repos/demo.research/form.html";
    const args = { path, version: "v2", state: { path, version: "v2" } };
    setup(
      injectMcpAppDocumentBootstrap(`<script>
      let next = 1;
      addEventListener("message", event => {
        if (event.data === "tap") parent.postMessage({ jsonrpc: "2.0", id: next++, method: "tools/call",
          params: { name: "save_mockup_state", arguments: ${JSON.stringify(args)} } }, "*");
        if (event.data === "done") parent.postMessage({ jsonrpc: "2.0", id: next++, method: "ui/message",
          params: { role: "user", content: [{ type: "text", text: "Review complete" }] } }, "*");
      });
      parent.postMessage({ jsonrpc: "2.0", id: "init", method: "ui/initialize", params: {} }, "*");
      parent.postMessage({ jsonrpc: "2.0", method: "ui/notifications/initialized" }, "*");
    </script>`),
    );
    commands.readOnly = false;
    commands.item = { type: "dynamic_tool", input: { path, version: "v2" } };
    const initialized = nextInitializedFrom();
    const send = vi.fn(async () => undefined);
    await using screen = await render(
      <McpAppFrame
        environmentId={EnvironmentId.make("environment")}
        threadId={ThreadId.make("thread")}
        conversationThreadId={ThreadId.make("thread")}
        itemId={TurnItemId.make("item")}
        revision="1"
        app={{
          attachmentId: "attachment",
          server: "mockup-host",
          tool: "open_mockup",
          resourceUri: "ui://mockup-host/shell",
        }}
        onSendMessage={send}
      />,
    );
    await expect.element(screen.getByTitle("mockup-host app")).toBeInTheDocument();
    const frame = (await initialized) as Window;
    for (let tap = 0; tap < 8; tap++) {
      frame.postMessage("tap", "*");
      await vi.waitFor(() =>
        expect(commands.labels.filter((label) => label.endsWith(":call-tool"))).toHaveLength(
          tap + 1,
        ),
      );
    }
    expect(commands.confirmations).toEqual([]);
    expect(send).not.toHaveBeenCalled();
    frame.postMessage("done", "*");
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith("Review complete"));
    expect(commands.confirmations).toHaveLength(1);
  });

  // First: input on the host page within the last few seconds refuses full screen.
  it("stays full screen when a request for the user arrives, and offers a way to it", async () => {
    setup(FULLSCREEN_APP_HTML);
    const element = (awaitingUser: boolean) => (
      <McpAppFrame
        environmentId={EnvironmentId.make("environment")}
        threadId={ThreadId.make("thread")}
        conversationThreadId={ThreadId.make("thread")}
        itemId={TurnItemId.make("item")}
        revision="1"
        app={{
          attachmentId: "attachment",
          server: "Demo",
          tool: "show",
          resourceUri: "ui://demo/app",
        }}
        onSendMessage={undefined}
        awaitingUser={awaitingUser}
      />
    );
    await using screen = await render(element(false));
    await userEvent.click(screen.getByTitle("Demo app"));
    await expect.element(screen.getByRole("button", { name: "Exit full screen" })).toBeVisible();

    // A secret request, ask_async question or approval arrives for this thread.
    await screen.rerender(element(true));
    await expect.element(screen.getByRole("button", { name: "Exit full screen" })).toBeVisible();
    const showRequest = screen.getByRole("button", { name: "Agent needs you" });
    await expect.element(showRequest).toBeVisible();

    await userEvent.click(showRequest);
    expect(screen.getByRole("button", { name: "Exit full screen" }).query()).toBeNull();
    expect(document.querySelector("[data-mcp-app-fullscreen]")).toBeNull();
  });

  it("keeps a reopened app when the old document's second teardown finishes late", async () => {
    setup(APP_HTML);
    const firstInitialized = nextInitializedFrom();
    await using screen = await render(
      <McpAppFrame
        environmentId={EnvironmentId.make("environment")}
        threadId={ThreadId.make("thread")}
        conversationThreadId={ThreadId.make("thread")}
        itemId={TurnItemId.make("item")}
        revision="1"
        app={{
          attachmentId: "attachment",
          server: "Demo",
          tool: "show",
          resourceUri: "ui://demo/app",
        }}
        onSendMessage={undefined}
      />,
    );
    const firstApp = await firstInitialized;
    using _timers = fakeTimers();

    (firstApp as Window).postMessage("close", "*");
    await userEvent.click(screen.getByRole("button", { name: "Show app" }));
    await expect.element(screen.getByTitle("Demo app")).toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(screen.getByRole("button", { name: "Show app" }).query()).toBeNull();
    await expect.element(screen.getByTitle("Demo app")).toBeInTheDocument();
  });

  it("ignores a page the app's frame navigated to", async () => {
    setup(NAVIGATING_APP_HTML);
    const element = () => (
      <McpAppFrame
        environmentId={EnvironmentId.make("environment")}
        threadId={ThreadId.make("thread")}
        conversationThreadId={ThreadId.make("thread")}
        itemId={TurnItemId.make("item")}
        revision="1"
        app={{
          attachmentId: "attachment",
          server: "Demo",
          tool: "show",
          resourceUri: "ui://demo/app",
        }}
        onSendMessage={undefined}
      />
    );
    await using screen = await render(element());
    const frame = screen.getByTitle("Demo app").element() as HTMLIFrameElement;
    const row = frame.parentElement!.parentElement!;
    // The app resizes only after the host's answer reached it, so the bridge works both ways.
    await expect.element(row).toHaveStyle({ height: "321px" });

    // A tool update hands the row an equal app in a new object, which re-attaches the host.
    await screen.rerender(element());
    frame.contentWindow!.postMessage("leave", "*");
    await expect
      .element(screen.getByText("The Demo app left its page and was stopped"))
      .toBeInTheDocument();
    expect(row.style.height).toBe("321px");
  });

  // A server that predates the document bootstrap serves the app without it.
  it.each([
    ["the app's own page", `<script>${HOST_REQUESTS}</script>`],
    [
      "a page the app navigated to",
      `<script>location.href = ${JSON.stringify(REQUESTING_URL)};</script>`,
    ],
  ])("gives no bridge to %s when the document bootstrap is missing", async (_page, html) => {
    setup(html);
    await using screen = await render(
      <McpAppFrame
        environmentId={EnvironmentId.make("environment")}
        threadId={ThreadId.make("thread")}
        conversationThreadId={ThreadId.make("thread")}
        itemId={TurnItemId.make("item")}
        revision="1"
        app={{
          attachmentId: "attachment",
          server: "Demo",
          tool: "show",
          resourceUri: "ui://demo/app",
        }}
        onSendMessage={undefined}
      />,
    );

    await expect
      .element(
        screen.getByText(
          "The Demo app needs a newer T3 Code server on this environment. Update the server to use it.",
        ),
      )
      .toBeInTheDocument();
    expect(screen.getByTitle("Demo app").query()).toBeNull();
    expect(commands.labels).toEqual([]);
  });

  it("answers an app whose document carries the bootstrap", async () => {
    setup(injectMcpAppDocumentBootstrap(`<script>${HOST_REQUESTS}</script>`));
    await using screen = await render(
      <McpAppFrame
        environmentId={EnvironmentId.make("environment")}
        threadId={ThreadId.make("thread")}
        conversationThreadId={ThreadId.make("thread")}
        itemId={TurnItemId.make("item")}
        revision="1"
        app={{
          attachmentId: "attachment",
          server: "Demo",
          tool: "show",
          resourceUri: "ui://demo/app",
        }}
        onSendMessage={undefined}
      />,
    );
    const frame = screen.getByTitle("Demo app").element() as HTMLIFrameElement;
    await expect.element(frame.parentElement!.parentElement!).toHaveStyle({ height: "777px" });
    await vi.waitFor(() =>
      expect(commands.labels.toSorted()).toEqual([
        "environment-command:mcp-apps:call-tool",
        "environment-command:mcp-apps:read-resource",
        "environment-command:mcp-apps:tool-info",
        "environment-command:mcp-apps:update-model-context",
      ]),
    );
  });
});
