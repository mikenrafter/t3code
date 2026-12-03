// @effect-diagnostics nodeBuiltinImport:off -- Launches a real provider fixture from its absolute path.
import { fileURLToPath } from "node:url";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { CommandId, MessageId, ProjectId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import * as NetService from "@t3tools/shared/Net";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as TestConsole from "effect/testing/TestConsole";

import * as ServerConfig from "./config.ts";
import * as Orchestrator from "./orchestration-v2/Orchestrator.ts";
import * as ProjectService from "./project/ProjectService.ts";
import { layerServer } from "./server.ts";
import * as ServerRuntimeStartup from "./serverRuntimeStartup.ts";

const fixture = fileURLToPath(
  new URL("./provider/testFixtures/threadPanelProvider.mjs", import.meta.url),
);

const setup = Effect.fn("threadPanelProviderTest.setup")(function* (provider: "claude" | "codex") {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* fs.realPath(
    yield* fs.makeTempDirectoryScoped({ prefix: "t3-panel-provider-" }),
  );
  const workspace = `${root}/workspace`;
  const binaryPath = `${root}/${provider}`;
  const reportPath = `${root}/report.jsonl`;
  const driver = provider === "claude" ? "claudeAgent" : "codex";
  yield* fs.makeDirectory(workspace);
  yield* fs.writeFileString(
    binaryPath,
    `#!/bin/sh\nexport T3_PANEL_TEST_REPORT='${reportPath}'\nexec '${process.execPath}' '${fixture}' '${provider}' "$@"\n`,
    { mode: 0o755 },
  );
  const config = yield* ServerConfig.ServerConfig.pipe(
    Effect.provide(ServerConfig.layerTest(workspace, root)),
  );
  yield* fs.writeFileString(
    config.settingsPath,
    JSON.stringify({
      providerInstances: {
        [driver]: {
          driver,
          enabled: true,
          config: {
            binaryPath,
            homePath: `${root}/${provider}-home`,
          },
        },
      },
    }),
  );
  const threadId = ThreadId.make("panel-provider-thread");
  const projectId = ProjectId.make("panel-provider-project");
  const modelSelection = {
    instanceId: ProviderInstanceId.make(driver),
    model: provider === "codex" ? "gpt-5.4" : "claude-sonnet-4-6",
  };
  const layer = layerServer.pipe(
    Layer.provide(
      ServerConfig.layer({
        ...config,
        host: "127.0.0.1",
        noBrowser: true,
        startupPresentation: "headless",
        shellEnvironmentPrepared: true,
      }),
    ),
    Layer.provide(
      Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, NetService.layer, TestConsole.layer),
    ),
  );
  const createThread = Effect.gen(function* () {
    const startup = yield* ServerRuntimeStartup.ServerRuntimeStartup;
    yield* startup.awaitCommandReady;
    const projects = yield* ProjectService.ProjectService;
    yield* projects.create({
      commandId: CommandId.make("panel-provider-project"),
      projectId,
      title: "Panel project",
      workspaceRoot: workspace,
    });
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    yield* orchestrator.dispatch({
      type: "thread.create",
      createdBy: "user",
      creationSource: "web",
      commandId: CommandId.make("panel-provider-thread"),
      projectId,
      threadId,
      title: "Panel thread",
      modelSelection,
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
    });
  });
  const runTurn = (ordinal: number) =>
    Effect.gen(function* () {
      const orchestrator = yield* Orchestrator.OrchestratorV2;
      const afterSequence = yield* orchestrator.getThreadEventSequence(threadId);
      const messageId = MessageId.make(`panel-provider-turn-${ordinal}`);
      yield* orchestrator.dispatch({
        type: "message.dispatch",
        createdBy: "user",
        creationSource: "web",
        commandId: CommandId.make(`panel-provider-turn-${ordinal}`),
        threadId,
        messageId,
        text: "Write a test panel.",
        attachments: [],
        modelSelection,
        dispatchMode: { type: "start_immediately" },
      });
      const terminal = yield* orchestrator
        .streamStoredEventsFrom({ threadId, afterSequence, eventType: "run.updated" })
        .pipe(
          Stream.filter(
            ({ event }) =>
              event.type === "run.updated" &&
              event.payload.userMessageId === messageId &&
              ["completed", "failed", "cancelled"].includes(event.payload.status),
          ),
          Stream.runHead,
        );
      assert(Option.isSome(terminal) && terminal.value.event.type === "run.updated");
      return terminal.value.event.payload.status;
    });
  const readReport = fs.readFileString(reportPath).pipe(
    Effect.map((report) =>
      report
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
    ),
  );
  return { layer, threadId, createThread, runTurn, readReport };
});

// why: a native Codex thread can retain its shell policy through a plain detach and warm resume.
// # catches: revoking a panel token while Codex still uses the shell policy that holds it.
it.live("authorizes the next Codex shell PUT after settling and reattaching a loaded thread", () =>
  Effect.gen(function* () {
    const test = yield* setup("codex");
    yield* Effect.gen(function* () {
      yield* test.createThread;
      assert.equal(yield* test.runTurn(1), "completed");
      assert.deepEqual(yield* test.readReport, [{ kind: "codex", status: 200 }]);

      const orchestrator = yield* Orchestrator.OrchestratorV2;
      yield* orchestrator.dispatch({
        type: "thread.settle",
        commandId: CommandId.make("panel-provider-settle"),
        threadId: test.threadId,
      });
      assert.equal(
        (yield* orchestrator.getThreadProjection(test.threadId)).thread.settledOverride,
        "settled",
      );
      assert.equal(yield* test.runTurn(2), "completed");
      assert.deepEqual(yield* test.readReport, [
        { kind: "codex", status: 200 },
        { kind: "unsubscribe" },
        { kind: "codex", status: 200 },
      ]);
    }).pipe(Effect.provide(test.layer));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

// why: production must supply the same token service to the process launcher and the PUT route.
// # catches: omitting the token layer from the production server composition.
it.live("authorizes a panel PUT from the Claude process launched by the server", () =>
  Effect.gen(function* () {
    const test = yield* setup("claude");
    yield* Effect.gen(function* () {
      yield* test.createThread;
      const status = yield* test.runTurn(1);
      assert.deepEqual(yield* test.readReport, [{ kind: "claude", status: 200 }]);
      assert.equal(status, "completed");
    }).pipe(Effect.provide(test.layer));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
