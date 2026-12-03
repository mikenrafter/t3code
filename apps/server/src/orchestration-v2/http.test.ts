// @effect-diagnostics nodeBuiltinImport:off - Native filesystem fixtures replace file identities and create symlinks.
import * as Clock from "effect/Clock";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as AssetSigner from "../assets/AssetSigner.ts";
import * as PayloadSigner from "../auth/PayloadSigner.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ThreadPanels from "./ThreadPanels.ts";
import * as Option from "effect/Option";
import * as TestClock from "effect/testing/TestClock";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Fs from "node:fs/promises";
import * as Os from "node:os";
import * as Path from "node:path";
import * as ThreadPanelHttp from "./threadPanelHttp.ts";
import * as ThreadPanelTokens from "./ThreadPanelTokens.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as HttpServer from "effect/http/HttpServer";
import * as NetAddress from "effect/net/NetAddress";
import {
  AuthSessionId,
  CommandId,
  type AuthEnvironmentScope,
  EnvironmentAuthenticatedAuth,
  EnvironmentAuthenticatedPrincipal,
  EnvironmentHttpApi,
  EnvironmentId,
  EventId,
  ORCHESTRATION_PROTOCOL_HEADER,
  ORCHESTRATION_PROTOCOL_VERSION_TEXT,
  OrchestrationV2AppThread,
  OrchestrationV2AppThreadJson,
  OrchestrationV2Run,
  OrchestrationV2ThreadDetailSnapshot,
  OrchestrationV2TurnItem,
  OrchestrationV2ThreadTranscript,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  ThreadId,
} from "@t3tools/contracts";
import { expect, it } from "@effect/vitest";
import { threadTranscriptHeader } from "@t3tools/shared/threadTranscript";
import * as Effect from "effect/Effect";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Statement from "effect/sql/Statement";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpPlatform from "effect/http/HttpPlatform";
import * as Etag from "effect/http/Etag";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerSettings from "../serverSettings.ts";

import * as OrchestrationEventStore from "../persistence/OrchestrationEventStore.ts";
import { ProjectEnrichmentService } from "../project/ProjectEnrichmentService.ts";
import * as OrchestrationHttp from "./http.ts";
import { OrchestratorProjectionError } from "./Orchestrator.ts";
import { EventSinkV2 } from "./EventSink.ts";
import * as ProjectStore from "./ProjectStore.ts";
import * as CommandReceiptStore from "./CommandReceiptStore.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ProviderReplayHarness from "./testkit/ProviderReplayHarness.ts";

class TranscriptTestApi extends HttpApi.make("environment").add(
  EnvironmentHttpApi.groups.orchestration,
) {}
const decodeTranscript = Schema.decodeUnknownEffect(
  Schema.toCodecJson(OrchestrationV2ThreadTranscript),
);

const now = DateTime.makeUnsafe("2026-09-29T00:00:00.000Z");
const environmentId = EnvironmentId.make("source-بيئة");
const output = "Full tool output. ".repeat(4_000);
const thread = Schema.decodeSync(OrchestrationV2AppThread)({
  id: "source-thread",
  projectId: "source-project",
  title: "Source 界\nconversation",
  providerInstanceId: "codex",
  modelSelection: { instanceId: "codex", model: "gpt-5.4" },
  runtimeMode: "full-access",
  interactionMode: "default",
  branch: null,
  worktreePath: null,
  activeProviderThreadId: null,
  lineage: { rootThreadId: "source-thread", parentThreadId: null, relationshipToParent: null },
  forkedFrom: null,
  createdBy: "user",
  creationSource: "web",
  createdAt: now,
  updatedAt: now,
  archivedAt: null,
  settledOverride: null,
  settledAt: null,
  lastVisitedAt: null,
  deletedAt: null,
});
const items = Schema.decodeUnknownSync(Schema.Array(OrchestrationV2TurnItem))(
  Array.from({ length: 200 }, (_, position) => ({
    id: `item-${position}`,
    threadId: "source-thread",
    runId: null,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: position,
    type: "command_execution",
    status: "completed",
    title: "Read notes",
    input: "cat notes.md",
    output: position === 0 ? output : "Done",
    startedAt: now,
    completedAt: now,
    updatedAt: now,
  })),
);

const rolledBackRun = Schema.decodeSync(OrchestrationV2Run)({
  id: "run:rolled-back",
  threadId: "source-thread",
  ordinal: 1,
  providerInstanceId: "codex",
  modelSelection: { instanceId: "codex", model: "gpt-5.4" },
  providerThreadId: null,
  userMessageId: "message:rolled-back",
  rootNodeId: null,
  activeAttemptId: null,
  status: "rolled_back",
  requestedAt: now,
  startedAt: now,
  completedAt: now,
  checkpointId: null,
  contextHandoffId: null,
});

// Serves the orchestration HTTP routes over real stores; `allowed` gates the read scope.
const serveOrchestrationHttp = (
  allowed: () => boolean,
  getThreadSnapshot?: ThreadManagementService.ThreadManagementServiceShape["getThreadSnapshot"],
  options?: { workspace?: string; projectRoot?: string; peer?: () => string },
) =>
  Effect.gen(function* () {
    const runtime = ProviderReplayHarness.layerWithRegistry(
      { name: "thread-transcript" },
      ProviderAdapterRegistry.layerFromAdapters([]),
      { runEffectWorker: false },
    );
    const panelTokensLayer = ThreadPanelTokens.layer.pipe(
      Layer.provide(NodeCrypto.layer),
      Layer.provide(
        Layer.mock(HttpServer.HttpServer)({
          address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 43123),
        }),
      ),
    );
    const services = yield* Layer.build(
      Layer.mergeAll(
        runtime,
        ThreadManagementService.layer.pipe(
          Layer.provide(
            Layer.mergeAll(runtime, CommandReceiptStore.layer, ServerSettings.layerTest({})),
          ),
        ),
        OrchestrationEventStore.layer,
        ProjectStore.layer,
        ProjectionStore.layer,
        Layer.effect(AssetSigner.AssetSigner, PayloadSigner.fromSecret(new Uint8Array(32))).pipe(
          Layer.provide(NodeCrypto.layer),
        ),
      ).pipe(
        Layer.provideMerge(panelTokensLayer),
        Layer.provideMerge(SqlitePersistence.layerMemory),
        Layer.provide(NodeCrypto.layer),
      ),
    );
    if (options?.projectRoot !== undefined) {
      yield* Context.get(services, ProjectStore.ProjectStoreV2).apply({
        sequence: 1,
        eventId: EventId.make("create-panel-project"),
        aggregateKind: "project",
        aggregateId: thread.projectId,
        occurredAt: panelTime,
        commandId: null,
        causationEventId: null,
        correlationId: null,
        metadata: {},
        type: "project.created",
        payload: {
          projectId: thread.projectId,
          title: "Panel workspace project",
          workspaceRoot: options.projectRoot,
          defaultModelSelection: thread.modelSelection,
          scripts: [],
          createdAt: panelTime,
          updatedAt: panelTime,
        },
      });
    }
    const eventSink = Context.get(services, EventSinkV2);
    yield* eventSink.write({
      events: [
        {
          id: EventId.make("create-source"),
          type: "thread.created",
          threadId: thread.id,
          occurredAt: now,
          payload: { ...thread, worktreePath: options?.workspace ?? null },
        },
      ],
    });
    const routes = Layer.merge(
      HttpApiBuilder.layer(TranscriptTestApi).pipe(Layer.provide(OrchestrationHttp.layer)),
      ThreadPanelHttp.layer.pipe(Layer.provide(ThreadPanels.layer)),
    ).pipe(
      Layer.provide(
        Layer.succeed(ServerEnvironment.ServerEnvironmentIdentity, {
          getEnvironmentId: Effect.succeed(environmentId),
        }),
      ),
      Layer.provide(
        Layer.succeed(EnvironmentAuthenticatedAuth, (effect) =>
          Effect.suspend(() =>
            effect.pipe(
              Effect.provideService(EnvironmentAuthenticatedPrincipal, {
                sessionId: AuthSessionId.make("test-session"),
                subject: "test",
                method: "bearer-access-token",
                scopes: new Set<AuthEnvironmentScope>(allowed() ? ["orchestration:read"] : []),
              }),
            ),
          ),
        ),
      ),
      Layer.provide(
        Layer.succeedContext(
          getThreadSnapshot === undefined
            ? services
            : Context.add(services, ThreadManagementService.ThreadManagementService, {
                ...Context.get(services, ThreadManagementService.ThreadManagementService),
                getThreadSnapshot,
              }),
        ),
      ),
      Layer.provide(Layer.mock(ProjectEnrichmentService)({})),
      Layer.provide(HttpPlatform.layer),
      Layer.provide(Etag.layerWeak),
      Layer.provide(NodeServices.layer),
    );
    const clock = yield* Clock.Clock;
    const { handler, dispose } = HttpRouter.toWebHandler(routes, {
      disableLogger: true,
      middleware: (effect) =>
        Effect.flatMap(HttpServerRequest.HttpServerRequest, (request) =>
          effect.pipe(
            Effect.provideService(Clock.Clock, clock),
            Effect.provideService(
              HttpServerRequest.HttpServerRequest,
              request.modify({ remoteAddress: Option.some(options?.peer?.() ?? "127.0.0.1") }),
            ),
          ),
        ),
    });
    yield* Effect.addFinalizer(() => Effect.promise(dispose));
    return { services, eventSink, handler };
  });

it.effect("exports full history with size, scope, and missing-thread checks", () =>
  Effect.gen(function* () {
    let allowed = true;
    const { services, eventSink, handler } = yield* serveOrchestrationHttp(() => allowed);
    const read = (threadId: ThreadId) =>
      Effect.promise(() =>
        handler(
          new Request(`http://localhost/api/orchestration/threads/${threadId}/transcript`, {
            headers: { [ORCHESTRATION_PROTOCOL_HEADER]: ORCHESTRATION_PROTOCOL_VERSION_TEXT },
          }),
        ),
      );

    const readTranscriptError = Context.get(
      services,
      ThreadManagementService.ThreadManagementService,
    )
      .getThreadTranscript(thread.id)
      .pipe(
        Effect.provideService(ServerEnvironment.ServerEnvironmentIdentity, {
          getEnvironmentId: Effect.succeed(environmentId),
        }),
        Effect.flip,
      );

    const emptyResponse = yield* read(thread.id);
    expect(emptyResponse.status).toBe(200);
    expect(
      (yield* decodeTranscript(yield* Effect.promise(() => emptyResponse.json()))).items,
    ).toEqual([]);
    yield* eventSink.write({
      events: items.map((item) => ({
        id: EventId.make(`create-${item.id}`),
        type: "turn-item.updated" as const,
        threadId: thread.id,
        occurredAt: now,
        payload: item,
      })),
    });

    const response = yield* read(thread.id);
    expect(response.status).toBe(200);
    const transcript = yield* decodeTranscript(yield* Effect.promise(() => response.json()));
    expect(transcript.items).toHaveLength(200);
    expect(transcript.items[0]?.item).toMatchObject({ output });
    expect(transcript.items[0]?.visibility).toBe("local");
    expect(transcript.items[199]?.position).toBe(199);

    const emptyOutputRows = transcript.items.map((row, position) =>
      position === 0 ? { ...row, item: { ...row.item, output: "" } } : row,
    );
    const header = threadTranscriptHeader(environmentId, transcript);
    const baseSize =
      Buffer.byteLength(header, "utf8") +
      emptyOutputRows.reduce(
        (size, row) => size + Buffer.byteLength(`${JSON.stringify(row)}\n`, "utf8"),
        0,
      );
    const boundaryOutput = "界" + "x".repeat(PROVIDER_SEND_TURN_MAX_FILE_BYTES - baseSize - 3);
    for (const [suffix, expectedStatus] of [
      ["", 200],
      ["x", 400],
    ] as const) {
      yield* eventSink.write({
        events: [
          {
            id: EventId.make(`boundary-${expectedStatus}`),
            type: "turn-item.updated",
            threadId: thread.id,
            occurredAt: now,
            payload: {
              ...items.find((item) => item.type === "command_execution")!,
              output: boundaryOutput + suffix,
            },
          },
        ],
      });
      const response = yield* read(thread.id);
      expect(response.status).toBe(expectedStatus);
      if (expectedStatus === 200) continue;
      expect(yield* readTranscriptError).toBeInstanceOf(
        ThreadManagementService.ThreadTranscriptTooLargeError,
      );
      expect(yield* Effect.promise(() => response.json())).toMatchObject({
        _tag: "EnvironmentRequestInvalidError",
        reason: "thread_transcript_too_large",
      });
    }

    const sql = Context.get(services, SqlClient.SqlClient);
    const commandItemId = items.find((item) => item.type === "command_execution")!.id;
    const setCommandPayload = (payload: Statement.Fragment) => sql`
      UPDATE orchestration_v2_projection_turn_items SET payload_json = ${payload}
      WHERE turn_item_id = ${commandItemId}
    `;
    const fill = (bytes: number) => sql`printf('%.*c', ${bytes}, 'x')`;
    // Stored bytes the export drops do not count, and neither does a row SQLite cannot parse:
    // only what the export keeps can reject it.
    yield* setCommandPayload(sql`json_set(
      payload_json, '$.output', 'x',
      '$.droppedLegacyField', ${fill(PROVIDER_SEND_TURN_MAX_FILE_BYTES + 1)}
    )`);
    expect((yield* read(thread.id)).status).toBe(200);
    const deepField = sql`'"droppedDeepField":' || printf('%.*c', 1001, '[') || printf('%.*c', 1001, ']') || ','`;
    yield* setCommandPayload(
      sql`replace(payload_json, '"droppedLegacyField":', ${deepField} || '"droppedLegacyField":')`,
    );
    expect((yield* read(thread.id)).status).toBe(200);
    // Tool output over the limit rejects the export, here as the content array a dynamic tool
    // stores. Its only read is the size.
    yield* sql`
      UPDATE orchestration_v2_projection_turn_items SET type = 'dynamic_tool'
      WHERE turn_item_id = ${commandItemId}
    `;
    yield* setCommandPayload(sql`json_set(
      replace(payload_json, ${deepField}, ''), '$.type', 'dynamic_tool', '$.toolName', NULL,
      '$.output',
      json_array(json_object('type', 'text', 'text', ${fill(PROVIDER_SEND_TURN_MAX_FILE_BYTES + 1)}))
    )`);
    const reads: Array<string> = [];
    expect(
      yield* readTranscriptError.pipe(
        Effect.provideService(Statement.CurrentTransformer, (statement) => {
          reads.push(statement.compile()[0]);
          return Effect.succeed(statement);
        }),
      ),
    ).toBeInstanceOf(ThreadManagementService.ThreadTranscriptTooLargeError);
    expect(reads).toEqual([expect.stringContaining("octet_length(payload_json)")]);
    expect((yield* read(thread.id)).status).toBe(400);
    // The export leaves a rolled back run out, so its output cannot reject it.
    yield* eventSink.write({
      events: [
        {
          id: EventId.make("create-rolled-back-run"),
          type: "run.created",
          threadId: thread.id,
          occurredAt: now,
          payload: rolledBackRun,
        },
      ],
    });
    yield* sql`
      UPDATE orchestration_v2_projection_turn_items SET run_id = ${rolledBackRun.id}
      WHERE turn_item_id = ${commandItemId}
    `;
    yield* setCommandPayload(sql`json_set(payload_json, '$.runId', ${rolledBackRun.id})`);
    const withoutRolledBackRun = yield* read(thread.id);
    expect(withoutRolledBackRun.status).toBe(200);
    expect(
      (yield* decodeTranscript(yield* Effect.promise(() => withoutRolledBackRun.json()))).items,
    ).toHaveLength(199);

    expect((yield* read(ThreadId.make("missing"))).status).toBe(404);
    allowed = false;
    expect((yield* read(thread.id)).status).toBe(403);
  }),
);

const decodeThreadSnapshot = Schema.decodeUnknownSync(
  Schema.toCodecJson(OrchestrationV2ThreadDetailSnapshot),
);

it.effect("streams the full snapshot with the endpoint's errors", () =>
  Effect.gen(function* () {
    const { services, eventSink, handler } = yield* serveOrchestrationHttp(() => true);
    yield* eventSink.write({
      events: items.map((item) => ({
        id: EventId.make(`create-${item.id}`),
        type: "turn-item.updated" as const,
        threadId: thread.id,
        occurredAt: now,
        payload: item,
      })),
    });
    const read = (serve: typeof handler, threadId: ThreadId) =>
      Effect.promise(() =>
        serve(
          new Request(`http://localhost/api/orchestration/threads/${threadId}`, {
            headers: { [ORCHESTRATION_PROTOCOL_HEADER]: ORCHESTRATION_PROTOCOL_VERSION_TEXT },
          }),
        ),
      );
    const snapshot = yield* Context.get(
      services,
      ThreadManagementService.ThreadManagementService,
    ).getThreadSnapshot(thread.id);

    const response = yield* read(handler, thread.id);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json");
    const body = decodeThreadSnapshot(yield* Effect.promise(() => response.json()));
    expect(body.snapshotSequence).toBe(snapshot.snapshotSequence);
    expect(body.projection.turnItems).toHaveLength(snapshot.projection.turnItems.length);

    const missing = yield* read(handler, ThreadId.make("missing"));
    expect(missing.status).toBe(404);
    expect(yield* Effect.promise(() => missing.json())).toMatchObject({
      _tag: "EnvironmentResourceNotFoundError",
      reason: "thread_not_found",
    });
    const failing = yield* serveOrchestrationHttp(
      () => true,
      (threadId) =>
        Effect.fail(new OrchestratorProjectionError({ threadId, cause: new Error("disk I/O") })),
    );
    const failed = yield* read(failing.handler, thread.id);
    expect(failed.status).toBe(500);
    expect(yield* Effect.promise(() => failed.json())).toMatchObject({
      _tag: "EnvironmentInternalError",
      reason: "orchestration_thread_snapshot_failed",
    });
    // A projection its schema rejects is an empty 500, as a failed response encoding is.
    const [first, ...rest] = snapshot.projection.turnItems;
    const unencodable = yield* serveOrchestrationHttp(
      () => true,
      () =>
        Effect.succeed({
          ...snapshot,
          projection: {
            ...snapshot.projection,
            turnItems: [
              { ...first!, status: "unknown" } as unknown as OrchestrationV2TurnItem,
              ...rest,
            ],
          },
        }),
    );
    const rejected = yield* read(unencodable.handler, thread.id);
    expect(rejected.status).toBe(500);
    expect(yield* Effect.promise(() => rejected.text())).toBe("");
  }),
);

it.effect("leaves older settled threads out of the HTTP shell only when asked", () =>
  Effect.gen(function* () {
    const { eventSink, handler } = yield* serveOrchestrationHttp(() => true);
    yield* eventSink.write({
      events: Array.from({ length: 26 }, (_, index) => {
        const id = ThreadId.make(`settled-${index}`);
        return {
          id: EventId.make(`create-${id}`),
          type: "thread.created" as const,
          threadId: id,
          occurredAt: now,
          payload: {
            ...thread,
            id,
            lineage: { ...thread.lineage, rootThreadId: id },
            settledOverride: "settled" as const,
            settledAt: DateTime.makeUnsafe(Date.UTC(2026, 8, 1 + index)),
          },
        };
      }),
    });
    const shell = (query: string) =>
      Effect.promise(async () => {
        const response = await handler(
          new Request(`http://localhost/api/orchestration/shell${query}`, {
            headers: { [ORCHESTRATION_PROTOCOL_HEADER]: ORCHESTRATION_PROTOCOL_VERSION_TEXT },
          }),
        );
        return (await response.json()) as {
          readonly snapshotSequence: number;
          readonly projectIdentities?: string;
          readonly threads: ReadonlyArray<{ readonly id: string }>;
          readonly olderSettled?: { readonly counts: ReadonlyArray<unknown> };
        };
      });

    const full = yield* shell("");
    expect(full.threads).toHaveLength(27);
    expect(full.olderSettled).toBeUndefined();
    const cut = yield* shell("?omitOlderSettled=1");
    expect(cut.threads.map((row) => row.id).toSorted()).toEqual(
      [thread.id, ...Array.from({ length: 25 }, (_, index) => `settled-${index + 1}`)].toSorted(),
    );
    expect(cut.olderSettled?.counts).toEqual([{ projectId: thread.projectId, count: 1 }]);

    // A client that holds rows the socket can replay from keeps them; any other cursor reloads.
    expect(full.projectIdentities).toBeTypeOf("string");
    expect(yield* shell(`?resumeFrom=${full.snapshotSequence}`)).toEqual({ resumable: true });
    expect(yield* shell(`?resumeFrom=${full.snapshotSequence - 1}`)).toEqual({ resumable: true });
    for (const cursor of [full.snapshotSequence + 1, "x"]) {
      expect((yield* shell(`?omitOlderSettled=1&resumeFrom=${cursor}`)).threads).toHaveLength(26);
    }
  }),
);

const panelTime = "2026-10-10T16:20:00.000Z";
const waitingPanel = (order = 30) => ({
  kind: "waiting",
  source: "vigil",
  title: "Running now",
  short: "Tests running",
  placement: { bar: true, inbox: false, order },
  data: { label: "Tests", startedAt: panelTime },
});

const panelRequests = (options?: {
  workspace?: string;
  projectRoot?: string;
  peer?: () => string;
}) =>
  Effect.gen(function* () {
    const { services, handler } = yield* serveOrchestrationHttp(() => true, undefined, options);
    const tokens = Context.get(services, ThreadPanelTokens.ThreadPanelTokens);
    const issue = tokens.issue(thread.id);
    const env = (yield* issue)!;
    const request = (
      method: string,
      path: string,
      body?: unknown,
      token = env.T3_PANEL_TOKEN,
      threadId = thread.id,
    ) =>
      Effect.promise(() =>
        handler(
          new Request(`${env.T3_PANEL_URL}/api/threads/${threadId}/panels/${path}`, {
            method,
            headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          }),
        ),
      );
    const view = (relativeUrl: string) =>
      Effect.promise(() => handler(new Request(new URL(relativeUrl, env.T3_PANEL_URL))));
    const panelService = yield* ThreadPanels.ThreadPanels.pipe(
      Effect.provide(
        ThreadPanels.layer.pipe(
          Layer.provide(Layer.succeedContext(services)),
          Layer.provide(NodeServices.layer),
        ),
      ),
    );
    return { issue, request, view, panelService, tokens, services };
  });

// why: readers on older builds must retain known records when a newer writer adds a kind.
// # catches: dropping the whole list on one unknown record or passing unknown records to clients.
it("decodes known panels around an unreadable panel", () => {
  const decode = Schema.decodeUnknownSync(Schema.toCodecJson(OrchestrationV2AppThread));
  const wire = Schema.encodeSync(OrchestrationV2AppThreadJson)(thread);
  const valid = { ...waitingPanel(), key: "vigil", updatedAt: panelTime };
  const panels = [valid, { ...valid, kind: "future" }, { ...valid, key: "other" }];
  expect(decode(wire)).not.toHaveProperty("panels");
  expect(decode({ ...wire, panels })).toMatchObject({
    panels: [
      { key: "vigil", kind: "waiting", updatedAt: DateTime.makeUnsafe(panelTime) },
      { key: "other", kind: "waiting", updatedAt: DateTime.makeUnsafe(panelTime) },
    ],
  });
});

// why: session credentials scope writes to one thread and become useless at scope close.
// # catches: accepting another thread's token or retaining a session's token after its finalizer.
it.effect("rejects foreign and revoked panel bearer tokens", () =>
  Effect.gen(function* () {
    const { issue, request, tokens } = yield* panelRequests();
    const foreign = yield* tokens.issue(ThreadId.make("other-thread"));
    expect((yield* request("PUT", "vigil", waitingPanel(), foreign!.T3_PANEL_TOKEN)).status).toBe(
      403,
    );
    const absent = yield* request(
      "PUT",
      "work-queue",
      {},
      foreign!.T3_PANEL_TOKEN,
      foreign!.T3_THREAD_ID,
    );
    expect(absent.status).toBe(404);
    expect(yield* Effect.promise(() => absent.json())).toEqual({ code: "panel.thread-not-found" });
    const revoked = yield* Effect.scoped(issue);
    expect((yield* request("DELETE", "vigil", undefined, revoked!.T3_PANEL_TOKEN)).status).toBe(
      401,
    );
    expect((yield* request("PUT", "vigil", waitingPanel())).status).toBe(200);
  }),
);

// why: authorization checks reject writes before body processing and revoke tokens on deletion.
// # catches: trusting a non-loopback peer or keeping a deleted thread's still-open credential.
it.effect(
  "checks the panel request peer and revokes credentials as soon as a thread is deleted",
  () =>
    Effect.gen(function* () {
      let peer = "192.0.2.1";
      const { request, services } = yield* panelRequests({ peer: () => peer });
      const direct = yield* request("PUT", "vigil", waitingPanel());
      expect(direct.status).toBe(401);
      peer = "::ffff:127.0.0.1";
      expect((yield* request("PUT", "vigil", waitingPanel())).status).toBe(200);
      const orchestrator = Context.get(services, Orchestrator.OrchestratorV2);
      yield* orchestrator.dispatch({
        type: "thread.delete",
        commandId: CommandId.make("delete-panel-owner"),
        threadId: thread.id,
      });
      expect((yield* request("DELETE", "vigil")).status).toBe(401);
    }),
);

// why: the eighth slot is serialized and replacement at capacity preserves ordering.
// # catches: racing a read-before-dispatch count or rejecting all writes once eight keys exist.
it.effect(
  "keeps ordered panels in the live event and projection through write, replace and delete",
  () =>
    Effect.gen(function* () {
      const { request, services } = yield* panelRequests();
      const orchestrator = Context.get(services, Orchestrator.OrchestratorV2);
      const events = Context.get(services, EventSinkV2);
      for (let index = 0; index < 7; index++) {
        expect((yield* request("PUT", `panel-${index}`, waitingPanel(20 - index))).status).toBe(
          200,
        );
      }
      const final = yield* Effect.all(
        [request("PUT", "panel-a", waitingPanel(30)), request("PUT", "panel-b", waitingPanel(31))],
        { concurrency: 2 },
      );
      expect(final.map((response) => response.status).sort()).toEqual([200, 409]);
      expect((yield* request("PUT", "panel-0", waitingPanel(0))).status).toBe(200);
      expect((yield* request("DELETE", "panel-3")).status).toBe(204);
      const { thread: projection } = yield* orchestrator.getThreadProjection(thread.id);
      const ordered = ["panel-0", "panel-6", "panel-5", "panel-4", "panel-2", "panel-1"];
      expect(projection).toMatchObject({
        panels: [...ordered, final[0]?.status === 200 ? "panel-a" : "panel-b"].map((key) => ({
          key,
        })),
      });
      const sequence = yield* events.latestSequence({ threadId: thread.id });
      const rateLimited = yield* request("PUT", "panel-0", waitingPanel(0));
      expect(rateLimited.status).toBe(429);
      expect(yield* Effect.promise(() => rateLimited.json())).toEqual({ code: "panel.rate" });
      yield* TestClock.adjust("1 second");
      expect((yield* request("PUT", "panel-0", waitingPanel(0))).status).toBe(200);
      expect((yield* request("DELETE", "panel-3")).status).toBe(204);
      expect(yield* events.latestSequence({ threadId: thread.id })).toBe(sequence);
      const shell = yield* orchestrator.getThreadShell(thread.id);
      expect(shell?.panels?.[0]).toEqual({
        key: "panel-0",
        kind: "waiting",
        source: "vigil",
        short: "Tests running",
        placement: { bar: true, inbox: false, order: 0 },
        updatedAt: projection.panels?.[0]?.updatedAt,
      });
    }),
);

// why: malformed data and oversized UTF-8 writes need distinct machine-readable refusals.
// # catches: measuring UTF-16 length, accepting a kind/data mismatch, or allowing traversal segments.
it.effect("rejects oversized, malformed and traversal writes with typed responses", () =>
  Effect.gen(function* () {
    const { request } = yield* panelRequests();
    for (const [key, body, status, code] of [
      ["vigil", { ...waitingPanel(), ignored: "界".repeat(680) }, 413, "panel.too-large"],
      ["vigil", { ...waitingPanel(), kind: "estimate" }, 422, "panel.invalid"],
      ["%2e%2e%2fother", waitingPanel(), 400, "panel.key-invalid"],
      ["work-queue", waitingPanel(), 400, "panel.key-invalid"],
    ] as const) {
      const response = yield* request("PUT", key, body);
      expect(response.status).toBe(status);
      expect(yield* Effect.promise(() => response.json())).toEqual({ code });
    }
  }),
);

// why: caller payloads must obey the kind's time and numeric constraints as well as text limits.
// # catches: counting code points, accepting shifted timestamps or accepting imbalanced review vectors.
it.effect("checks UTF-16 boundaries, ordered UTC estimates and review vector lengths", () =>
  Effect.gen(function* () {
    const { request } = yield* panelRequests();
    const short = "x".repeat(37) + "⏱😀";
    const estimate = {
      ...waitingPanel(),
      kind: "estimate",
      short,
      data: {
        startedAt: "2026-10-10T16:00:00Z",
        p50At: "2026-10-10T16:20:00Z",
        p80At: "2026-10-10T16:30:00Z",
        behindS: -5,
      },
    };
    const review = {
      ...waitingPanel(),
      kind: "review",
      data: {
        axes: ["Ready", "Fast"],
        bar: [5, 8],
        rounds: [{ name: "R2", scores: [7, 10] }],
        open: 2,
      },
    };
    const accepted = yield* request("PUT", "estimate", estimate);
    expect(accepted.status).toBe(200);
    expect(yield* Effect.promise(() => accepted.json())).toMatchObject({
      key: "estimate",
      short,
      data: { p50At: "2026-10-10T16:20:00.000Z", behindS: -5 },
    });
    expect((yield* request("PUT", "review", review)).status).toBe(200);
    for (const payload of [
      { ...estimate, short: short + "." },
      {
        ...estimate,
        data: { ...estimate.data, p50At: estimate.data.p80At, p80At: estimate.data.p50At },
      },
      { ...estimate, data: { ...estimate.data, p50At: "2026-10-10T16:20:00+00:00" } },
      { ...review, data: { ...review.data, bar: [5] } },
      { ...review, data: { ...review.data, rounds: [{ name: "R2", scores: [7] }] } },
      { ...review, data: { ...review.data, rounds: [{ name: "R2", scores: [7, 11] }] } },
    ]) {
      expect((yield* request("PUT", "candidate", payload)).status).toBe(422);
    }
  }),
);

// why: a registered page must stay within its original path and size, behind client auth.
// # catches: following a changed symlink, ignoring the HTML suffix or cap, or serving an active same-origin page.
it.effect(
  "serves only the registered, bounded HTML behind client auth with an offline sandbox",
  () =>
    Effect.gen(function* () {
      const temporary = yield* Effect.acquireRelease(
        Effect.promise(() => Fs.mkdtemp(Path.join(Os.tmpdir(), "t3-panels-"))),
        (directory) => Effect.promise(() => Fs.rm(directory, { recursive: true, force: true })),
      );
      const directory = yield* Effect.promise(() => Fs.realpath(temporary));
      const workspace = Path.join(directory, "workspace");
      const projectRoot = Path.join(directory, "project");
      const research = `${projectRoot}.research`;
      yield* Effect.promise(() =>
        Promise.all([Fs.mkdir(workspace), Fs.mkdir(projectRoot), Fs.mkdir(research)]),
      );
      const { request, view, panelService } = yield* panelRequests({ workspace, projectRoot });
      const file = Path.join(workspace, "panel.html");
      const outside = Path.join(directory, "outside.html");
      const invalid = Path.join(workspace, "plain.txt");
      const mainCheckout = Path.join(projectRoot, "main.html");
      const researchFile = Path.join(research, "estimate.html");
      const html = "<!doctype html><script>document.title = 'Ready'</script>";
      yield* Effect.promise(() =>
        Promise.all([
          Fs.writeFile(file, html),
          Fs.writeFile(outside, "Different file"),
          Fs.writeFile(invalid, html),
          Fs.writeFile(mainCheckout, html),
          Fs.writeFile(researchFile, html),
        ]),
      );
      const write = (path: string) =>
        request("PUT", "vigil", { ...waitingPanel(), html: { path } });
      const escaped = Path.join(workspace, "escape.html");
      const linkedParent = Path.join(workspace, "redirect");
      const upper = Path.join(workspace, "panel.HTML");
      const trailing = Path.join(workspace, "panel.html.");
      const namedDirectory = Path.join(workspace, "directory.html");
      yield* Effect.promise(() =>
        Promise.all([
          Fs.symlink(file, escaped),
          Fs.symlink(directory, linkedParent, "dir"),
          Fs.writeFile(upper, html),
          Fs.writeFile(trailing, html),
          Fs.mkdir(namedDirectory),
        ]),
      );
      for (const invalidPath of [
        invalid,
        outside,
        mainCheckout,
        escaped,
        Path.join(linkedParent, "outside.html"),
        upper,
        trailing,
        namedDirectory,
        file + "\0",
        Path.join(workspace, "missing") + "/../panel.html",
      ]) {
        const rejected = yield* write(invalidPath);
        expect(rejected.status, invalidPath).toBe(422);
        expect(yield* Effect.promise(() => rejected.json())).toEqual({ code: "panel.html-path" });
      }
      expect((yield* write(researchFile)).status).toBe(200);
      expect((yield* write(file)).status).toBe(200);
      const { relativeUrl } = yield* panelService.issueViewUrl({
        threadId: thread.id,
        key: "vigil",
      });
      const signedView = view(relativeUrl);
      const page = yield* signedView;
      expect(page.status).toBe(200);
      expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(page.headers.get("content-security-policy")).toBe(
        "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
      );
      expect(yield* Effect.promise(() => page.text())).toBe(html);
      expect((yield* request("GET", "vigil/view")).status).toBe(401);
      expect(page.headers.get("referrer-policy")).toBe("no-referrer");
      expect(page.headers.get("cache-control")).toBe("no-store");
      expect(page.headers.get("x-content-type-options")).toBe("nosniff");
      const moved = Path.join(workspace, "moved.html");
      yield* Effect.promise(async () => {
        await Fs.rename(file, moved);
        await Fs.writeFile(file, html);
      });
      expect((yield* signedView).status).toBe(404);
      yield* Effect.promise(async () => {
        await Fs.unlink(file);
        await Fs.rename(moved, file);
        await Fs.truncate(file, 2 * 1024 * 1024 + 1);
      });
      expect((yield* signedView).status).toBe(413);
      yield* Effect.promise(async () => {
        await Fs.unlink(file);
        await Fs.symlink(outside, file);
      });
      expect((yield* signedView).status).toBe(404);
      yield* panelService.remove({ threadId: thread.id, key: "vigil" });
      expect((yield* signedView).status).toBe(404);
      yield* Effect.promise(async () => {
        await Fs.unlink(file);
        await Fs.writeFile(file, html);
      });
      expect((yield* write(file)).status).toBe(200);
      const latest = yield* panelService.issueViewUrl({ threadId: thread.id, key: "vigil" });
      const signedLatest = view(latest.relativeUrl);
      expect((yield* signedLatest).status).toBe(200);
      yield* TestClock.adjust("5 minutes");
      expect((yield* signedLatest).status).toBe(401);
    }),
);
