import { ThreadPanelError, type ThreadId } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Hex from "effect/encoding/Hex";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Semaphore from "effect/Semaphore";
import * as Layer from "effect/Layer";
import * as NetAddress from "effect/net/NetAddress";
import * as Scope from "effect/Scope";
import * as HttpServer from "effect/http/HttpServer";
import { loopbackUrlHostForAddress } from "../startupAccess.ts";
import type { ThreadPanelEnvironment } from "@t3tools/provider-core/server/ProviderAdapter";

interface Credential {
  readonly threadId: ThreadId;
  readonly writes: number[];
}

export interface ProviderPanelSession {
  readonly environment: (threadId: ThreadId) => Effect.Effect<ThreadPanelEnvironment | undefined>;
  readonly detach: (threadId: ThreadId) => Effect.Effect<void>;
  readonly close: Effect.Effect<void>;
}

export class ThreadPanelTokens extends Context.Service<
  ThreadPanelTokens,
  {
    readonly issue: (
      threadId: ThreadId,
    ) => Effect.Effect<ThreadPanelEnvironment | undefined, never, Scope.Scope>;
    readonly bindSession: (scope: Scope.Scope) => Effect.Effect<ProviderPanelSession>;
    readonly revokeThread: (threadId: ThreadId) => Effect.Effect<void>;
    /** Authenticates now; the returned effect charges the rate limit, which A8 orders after the count check. */
    readonly authorize: (
      authorization: string | undefined,
      threadId: ThreadId,
    ) => Effect.Effect<Effect.Effect<void, ThreadPanelError>, ThreadPanelError>;
  }
>()("t3/orchestration-v2/ThreadPanelTokens") {}

const make = Effect.gen(function* () {
  const { address } = yield* HttpServer.HttpServer;
  const random = yield* SecureRandom.SecureRandom;
  const digest = yield* Digest.Digest;
  const credentials = new Map<string, Credential>();
  const localAddress = NetAddress.isInetAddress(address)
    ? NetAddress.toCanonical(address)
    : undefined;
  const origin =
    localAddress !== undefined &&
    (NetAddress.isUnspecified(localAddress.address) || NetAddress.isLoopback(localAddress.address))
      ? `http://${loopbackUrlHostForAddress(localAddress)}:${localAddress.port}`
      : undefined;
  const hash = (token: string) =>
    digest
      .digest(Digest.sha256, new TextEncoder().encode(token))
      .pipe(Effect.map(Hex.encode), Effect.orDie);

  const issue = Effect.fn("ThreadPanelTokens.issue")(function* (threadId: ThreadId) {
    if (origin === undefined) return undefined;
    const scope = yield* Scope.Scope;
    return yield* Effect.uninterruptible(
      Effect.gen(function* () {
        const token = yield* random
          .randomBytes(32)
          .pipe(Effect.map(Base64Url.encode), Effect.orDie);
        const key = yield* hash(token);
        credentials.set(key, { threadId, writes: [] });
        yield* Scope.addFinalizer(
          scope,
          Effect.sync(() => credentials.delete(key)),
        );
        return { T3_PANEL_URL: origin, T3_THREAD_ID: threadId, T3_PANEL_TOKEN: token };
      }),
    );
  });

  const authorize = Effect.fn("ThreadPanelTokens.authorize")(function* (
    authorization: string | undefined,
    threadId: ThreadId,
  ) {
    const token = /^Bearer ([\w-]{43})$/i.exec(authorization ?? "")?.[1];
    if (token === undefined) return yield* new ThreadPanelError({ code: "panel.unauthorized" });
    const key = yield* hash(token);
    const credential = credentials.get(key);
    if (credential === undefined)
      return yield* new ThreadPanelError({ code: "panel.unauthorized" });
    if (credential.threadId !== threadId)
      return yield* new ThreadPanelError({ code: "panel.forbidden-thread" });
    return Effect.gen(function* () {
      const now = yield* Clock.monotonicTimeNanos;
      const milliseconds = Number(now / 1_000_000n);
      if (!credentials.has(key)) return yield* new ThreadPanelError({ code: "panel.unauthorized" });
      const { writes } = credential;
      while (writes[0] !== undefined && writes[0] <= milliseconds - 1_000) writes.shift();
      if (writes.length >= 10) return yield* new ThreadPanelError({ code: "panel.rate" });
      writes.push(milliseconds);
    });
  });

  return ThreadPanelTokens.of({
    issue,
    authorize,
    bindSession: Effect.fn("ThreadPanelTokens.bindSession")(function* (sessionScope) {
      const lock = yield* Semaphore.make(1);
      const threads = new Map<
        ThreadId,
        {
          readonly scope: Scope.Closeable;
          readonly environment: ThreadPanelEnvironment;
        }
      >();
      let closed = false;
      const close = lock.withPermit(
        Effect.gen(function* () {
          closed = true;
          const scopedThreads = [...threads.values()];
          threads.clear();
          yield* Effect.forEach(scopedThreads, ({ scope }) => Scope.close(scope, Exit.void), {
            discard: true,
          });
        }),
      );
      yield* Scope.addFinalizer(sessionScope, close);
      return {
        close,
        detach: (threadId) =>
          lock.withPermit(
            Effect.gen(function* () {
              const entry = threads.get(threadId);
              if (entry === undefined) return;
              threads.delete(threadId);
              yield* Scope.close(entry.scope, Exit.void);
            }),
          ),
        environment: (threadId) =>
          lock.withPermit(
            Effect.uninterruptible(
              Effect.gen(function* () {
                if (closed) return undefined;
                const entry = threads.get(threadId);
                if (entry !== undefined) return entry.environment;
                const scope = yield* Scope.make();
                const environment = yield* issue(threadId).pipe(
                  Effect.provideService(Scope.Scope, scope),
                );
                if (environment !== undefined) threads.set(threadId, { scope, environment });
                return environment;
              }),
            ),
          ),
      };
    }),

    revokeThread: Effect.fn("ThreadPanelTokens.revokeThread")(function* (threadId) {
      for (const [key, credential] of credentials) {
        if (credential.threadId === threadId) credentials.delete(key);
      }
    }),
  });
});

export const layer = Layer.effect(ThreadPanelTokens, make);
