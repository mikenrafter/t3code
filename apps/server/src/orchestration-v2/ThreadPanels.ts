// @effect-diagnostics nodeBuiltinImport:off - File identity and O_NOFOLLOW require native descriptor operations.
import { constants } from "node:fs";
import * as Fs from "node:fs/promises";
import {
  ThreadPanelError,
  ThreadPanelKey,
  ThreadPanelWrite,
  type ProjectId,
  type ThreadPanel,
  type ThreadPanelFileChange,
  type ThreadPanelTarget,
  type ThreadPanelViewUrl,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { isNetworkPath } from "@t3tools/shared/path";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as AssetSigner from "../assets/AssetSigner.ts";
import { isWithinRoot } from "../workspace/KnownWorkspaces.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectStore from "./ProjectStore.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ThreadPanelTokens from "./ThreadPanelTokens.ts";

const MAX_HTML_BYTES = 2 * 1024 * 1024;
const VIEW_TTL_MS = 5 * 60 * 1000;
const FILE_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
export const THREAD_PANEL_ROUTE = "/api/threads/:threadId/panels/:key";

type Registration = NonNullable<ThreadPanelFileChange["registration"]>;
type ReadBody = Effect.Effect<unknown, ThreadPanelError>;
const validKey = Schema.is(ThreadPanelKey);
const decodeWrite = Schema.decodeUnknownEffect(ThreadPanelWrite);

const permitClaims = (target: ThreadPanelTarget, file: Registration, expiresAt: number) =>
  JSON.stringify([
    "thread-panel-view-v1",
    target.threadId,
    target.key,
    file.realpath,
    file.dev,
    file.ino,
    expiresAt,
  ]);

const panelError = (code: ThreadPanelError["code"]) => new ThreadPanelError({ code });
const internal = () => panelError("panel.internal");
const invalidHtml = () => panelError("panel.html-path");
const viewNotFound = () => panelError("panel.view-not-found");

export class ThreadPanels extends Context.Service<
  ThreadPanels,
  {
    readonly write: (
      input: ThreadPanelTarget & {
        readonly authorization: string | undefined;
        readonly readBody?: ReadBody;
      },
    ) => Effect.Effect<ThreadPanel | undefined, ThreadPanelError>;
    readonly remove: (target: ThreadPanelTarget) => Effect.Effect<void, ThreadPanelError>;
    readonly issueViewUrl: (
      target: ThreadPanelTarget,
    ) => Effect.Effect<ThreadPanelViewUrl, ThreadPanelError>;
    readonly readView: (
      input: ThreadPanelTarget & {
        readonly signature: string | null;
        readonly expiresAt: number;
      },
    ) => Effect.Effect<Uint8Array, ThreadPanelError>;
  }
>()("t3/orchestration-v2/ThreadPanels") {}

const make = Effect.gen(function* () {
  const projection = yield* ProjectionStore.ProjectionStoreV2;
  const projects = yield* ProjectStore.ProjectStoreV2;
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const signer = yield* AssetSigner.AssetSigner;
  const tokens = yield* ThreadPanelTokens.ThreadPanelTokens;
  const path = yield* Path.Path;
  const hostEnvironment = yield* HostProcess.Environment;
  const home = yield* HostProcess.HomeDirectory;

  const openFile = (realpath: string, onError: () => ThreadPanelError) =>
    Effect.acquireRelease(
      Effect.tryPromise({ try: () => Fs.open(realpath, FILE_FLAGS), catch: onError }),
      (file) => Effect.promise(() => file.close().catch(() => undefined)),
    );

  const registerHtml = Effect.fn("ThreadPanels.registerHtml")(function* (
    requestedPath: string,
    thread: { readonly projectId: ProjectId; readonly worktreePath: string | null },
  ) {
    if (
      !path.isAbsolute(requestedPath) ||
      isNetworkPath(requestedPath) ||
      !requestedPath.endsWith(".html") ||
      requestedPath.includes("\0") ||
      requestedPath.split(/[\\/]/).some((segment) => segment === "..")
    ) {
      return yield* invalidHtml();
    }
    const project = yield* projects.getShell(thread.projectId).pipe(Effect.mapError(internal));
    const projectRoot = Option.getOrUndefined(project)?.workspaceRoot;
    const workspaceRoot = thread.worktreePath ?? projectRoot;
    const state = hostEnvironment.XDG_STATE_HOME;
    const candidates = [
      ...(workspaceRoot === undefined ? [] : [workspaceRoot]),
      ...(projectRoot === undefined ? [] : [`${path.resolve(projectRoot)}.research`]),
      ...(state === undefined || !path.isAbsolute(state)
        ? []
        : [path.join(state, "agentpace"), path.join(state, "vigil")]),
      path.join(home, ".local/state/agentpace"),
      path.join(home, ".local/state/vigil"),
    ];
    const rootPaths = yield* Effect.promise(() =>
      Promise.all(candidates.map((root) => Fs.realpath(root).catch(() => undefined))),
    );
    const candidate = yield* Effect.tryPromise({
      try: async () => {
        const info = await Fs.lstat(requestedPath, { bigint: true });
        if (!info.isFile()) return undefined;
        return { info, realpath: await Fs.realpath(requestedPath) };
      },
      catch: invalidHtml,
    });
    if (
      candidate === undefined ||
      !candidate.realpath.endsWith(".html") ||
      !rootPaths.some((root) => root !== undefined && isWithinRoot(path, candidate.realpath, root))
    ) {
      return yield* invalidHtml();
    }
    const { realpath } = candidate;
    return yield* Effect.scoped(
      Effect.gen(function* () {
        const file = yield* openFile(realpath, invalidHtml);
        const stat = yield* Effect.tryPromise({
          try: () => file.stat({ bigint: true }),
          catch: invalidHtml,
        });
        if (!stat.isFile() || stat.dev !== candidate.info.dev || stat.ino !== candidate.info.ino) {
          return yield* invalidHtml();
        }
        if (stat.size > MAX_HTML_BYTES) return yield* panelError("panel.too-large");
        return { realpath, dev: String(stat.dev), ino: String(stat.ino) };
      }),
    );
  });

  const findFile = Effect.fn("ThreadPanels.findFile")(function* ({
    threadId,
    key,
  }: ThreadPanelTarget) {
    const file = yield* projection.findPanelFile(threadId, key).pipe(Effect.mapError(internal));
    if (file === undefined) return yield* viewNotFound();
    return file;
  });

  return ThreadPanels.of({
    write: Effect.fn("ThreadPanels.write")(function* (input) {
      const { threadId, key, authorization, readBody } = input;
      const admit = yield* tokens.authorize(authorization, threadId);
      const thread = yield* projection.findThread(threadId).pipe(Effect.mapError(internal));
      if (thread === null || thread.deletedAt !== null)
        return yield* panelError("panel.thread-not-found");
      if (!validKey(key)) return yield* panelError("panel.key-invalid");
      if (readBody === undefined)
        return yield* orchestrator.mutateThreadPanel({ threadId, key }, admit);
      const panel = yield* decodeWrite(yield* readBody).pipe(
        Effect.mapError(() => panelError("panel.invalid")),
      );
      const file = panel.html === undefined ? null : yield* registerHtml(panel.html.path, thread);
      return yield* orchestrator.mutateThreadPanel({ threadId, key, panel, file }, admit);
    }),

    remove: Effect.fn("ThreadPanels.remove")(function (target) {
      return orchestrator.mutateThreadPanel(target).pipe(Effect.asVoid);
    }),

    issueViewUrl: Effect.fn("ThreadPanels.issueViewUrl")(function* (target) {
      const file = yield* findFile(target);
      const expiresAt = (yield* Clock.currentTimeMillis) + VIEW_TTL_MS;
      const signature = yield* signer
        .sign(permitClaims(target, file, expiresAt))
        .pipe(Effect.mapError(internal));
      const relativeUrl = `/api/threads/${encodeURIComponent(target.threadId)}/panels/${target.key}/view?expires=${expiresAt}&panelViewToken=${signature}`;
      return { relativeUrl, expiresAt };
    }),

    readView: Effect.fn("ThreadPanels.readView")(function* (input) {
      const { signature, expiresAt } = input;
      const now = yield* Clock.currentTimeMillis;
      if (
        signature === null ||
        !/^[\w-]{43}$/.test(signature) ||
        !Number.isSafeInteger(expiresAt) ||
        expiresAt <= now ||
        expiresAt > now + VIEW_TTL_MS
      ) {
        return yield* panelError("panel.unauthorized");
      }
      const registration = yield* findFile(input);
      const verified = yield* signer
        .verify(permitClaims(input, registration, expiresAt), signature)
        .pipe(Effect.mapError(internal));
      if (!verified) return yield* viewNotFound();
      return yield* Effect.scoped(
        Effect.gen(function* () {
          const file = yield* openFile(registration.realpath, viewNotFound);
          const info = yield* Effect.tryPromise({
            try: () => file.stat({ bigint: true }),
            catch: viewNotFound,
          });
          if (
            !info.isFile() ||
            String(info.dev) !== registration.dev ||
            String(info.ino) !== registration.ino
          ) {
            return yield* viewNotFound();
          }
          if (info.size > MAX_HTML_BYTES) return yield* panelError("panel.too-large");
          const bytes = new Uint8Array(MAX_HTML_BYTES + 1);
          const length = yield* Effect.tryPromise({
            try: async () => {
              let length = 0;
              while (length < bytes.length) {
                const { bytesRead } = await file.read(bytes, length, bytes.length - length, length);
                if (bytesRead === 0) break;
                length += bytesRead;
              }
              return length;
            },
            catch: viewNotFound,
          });
          if (length > MAX_HTML_BYTES) return yield* panelError("panel.too-large");
          return bytes.subarray(0, length);
        }),
      );
    }),
  });
});

export const layer = Layer.effect(ThreadPanels, make);
