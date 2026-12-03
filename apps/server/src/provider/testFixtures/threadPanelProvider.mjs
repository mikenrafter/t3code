import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const [provider, ...args] = process.argv.slice(2);
if (args.includes("--version")) {
  process.stdout.write(provider === "claude" ? "2.1.219 (Claude Code)\n" : "codex-cli 0.140.0\n");
  process.exit(0);
}

const reportPath = process.env.T3_PANEL_TEST_REPORT;
const send = (message) => process.stdout.write(JSON.stringify(message) + "\n");
const shellKeys = ["T3_PANEL_URL", "T3_THREAD_ID", "T3_PANEL_TOKEN"];
const put = async (env) => {
  const { T3_PANEL_URL, T3_THREAD_ID, T3_PANEL_TOKEN } = env;
  if (!T3_PANEL_URL || !T3_THREAD_ID || !T3_PANEL_TOKEN) return { code: "missing-environment" };
  const response = await fetch(`${T3_PANEL_URL}/api/threads/${T3_THREAD_ID}/panels/provider-test`, {
    method: "PUT",
    headers: { authorization: `Bearer ${T3_PANEL_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({
      kind: "waiting",
      source: "test",
      title: "Provider test",
      short: "Running",
      placement: { bar: true, inbox: false, order: 30 },
      data: { label: "Running", startedAt: "2026-12-03T12:00:00Z" },
    }),
  });
  const body = await response.json();
  return { status: response.status, code: body.code };
};

if (provider === "shell") {
  send(await put(process.env));
  process.exit(0);
}

const report = (value) => appendFileSync(reportPath, JSON.stringify(value) + "\n");
const lines = createInterface({ input: process.stdin });

if (provider === "claude") {
  const sessionId = args[args.indexOf("--session-id") + 1];
  for await (const line of lines) {
    const message = JSON.parse(line);
    if (message.type === "control_request") {
      const initialized = {
        commands: [],
        models: [],
        account: { apiKeySource: "user" },
        agents: [],
        output_style: "default",
        available_output_styles: ["default"],
      };
      send({
        type: "control_response",
        response: {
          subtype: "success",
          request_id: message.request_id,
          response:
            message.request.subtype === "mcp_set_servers"
              ? { added: [], removed: [], errors: {} }
              : initialized,
        },
      });
    }
    if (message.type === "user") {
      report({ kind: "claude", ...(await put(process.env)) });
      send({
        type: "system",
        subtype: "init",
        cwd: process.cwd(),
        session_id: sessionId,
        uuid: "00000000-0000-4000-8000-000000000101",
      });
      send({
        type: "assistant",
        message: {
          id: "panel-test-reply",
          type: "message",
          role: "assistant",
          model: "claude-sonnet-4-6",
          content: [{ type: "text", text: "Done" }],
          stop_reason: "end_turn",
          usage: { input_tokens: 1, output_tokens: 1 },
        },
        parent_tool_use_id: null,
        session_id: sessionId,
        uuid: "00000000-0000-4000-8000-000000000102",
      });
      send({
        type: "result",
        subtype: "success",
        is_error: false,
        result: "Done",
        terminal_reason: "completed",
        num_turns: 1,
        duration_ms: 1,
        duration_api_ms: 1,
        total_cost_usd: 0,
        usage: { input_tokens: 1, output_tokens: 1 },
        modelUsage: {},
        permission_denials: [],
        session_id: sessionId,
        uuid: "00000000-0000-4000-8000-000000000100",
      });
    }
  }
  process.exit(0);
}

const { responses } = JSON.parse(
  readFileSync(new URL("./codexMultiAgentWire.json", import.meta.url), "utf8"),
);
let retainedShellEnvironment;
let turnCount = 0;
for await (const line of lines) {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined || method === undefined) continue;
  const reply = (result) => send({ id, result });
  switch (method) {
    case "initialize":
      reply({ userAgent: "test", codexHome: "/tmp", platformFamily: "unix", platformOs: "linux" });
      break;
    case "account/read":
      reply({ account: { type: "apiKey" }, requiresOpenaiAuth: false });
      break;
    case "model/list":
    case "skills/list":
      reply({ data: [] });
      break;
    case "config/read":
      reply({ config: {}, origins: {} });
      break;
    case "thread/start":
    case "thread/resume":
      // A warm resume leaves the loaded thread's config in place.
      retainedShellEnvironment ??= Object.fromEntries(
        shellKeys.flatMap((key) => {
          const value = params.config?.[`shell_environment_policy.set.${key}`];
          return typeof value === "string" ? [[key, value]] : [];
        }),
      );
      reply(responses.threadStart);
      break;
    case "thread/unsubscribe":
      // Another subscriber keeps the native thread loaded and prevents thread/closed.
      report({ kind: "unsubscribe" });
      reply({ status: "unsubscribed" });
      break;
    case "turn/start": {
      const turn = { ...responses.turnStart.turn, id: `panel-turn-${++turnCount}` };
      const threadId = params.threadId;
      const shell = spawnSync(process.execPath, [import.meta.filename, "shell"], {
        env: retainedShellEnvironment,
        encoding: "utf8",
      });
      if (shell.status !== 0) throw new Error("Panel test shell failed");
      report({ kind: "codex", ...JSON.parse(shell.stdout) });
      reply({ turn });
      send({ method: "turn/started", params: { threadId, turn } });
      send({
        method: "turn/completed",
        params: { threadId, turn: { ...turn, status: "completed" } },
      });
      break;
    }
    default:
      reply({});
  }
}
