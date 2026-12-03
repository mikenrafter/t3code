import { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { vi } from "vite-plus/test";

import { pruneSeenQuestionRequests } from "../features/threads/threadQuestionIndicators";
import { MobileDatabase, type StoredPreferencesJson } from "./mobile-database";
import { MobilePreferencesStore, layer } from "./mobile-preferences";
import { MobileSecureStorage } from "./mobile-secure-storage";

vi.mock("expo-secure-store", () => ({}));

it.effect("reloads seen questions after a restart and prunes just the refreshed host", () =>
  Effect.gen(function* () {
    // # catches: forgetting the persisted request IDs, retaining closed IDs, or pruning a disconnected host
    // # reaches: the real preferences store loads preexisting JSON, writes after an authoritative host refresh, and loads in a new layer
    let stored: StoredPreferencesJson = {
      payload:
        '{"baseFontSize":18,"seenQuestionRequests":{"local":["closed","open"],"remote":["known"]}}',
      updatedAt: 1,
    };
    const storage = Layer.merge(
      Layer.succeed(
        MobileDatabase,
        MobileDatabase.of({
          loadCache: () => Effect.succeedNone,
          listCache: () => Effect.succeed([]),
          saveCache: () => Effect.void,
          removeCache: () => Effect.void,
          clearCacheKind: () => Effect.void,
          clearEnvironmentCache: () => Effect.void,
          clearAllCaches: Effect.void,
          inspectCaches: Effect.succeed([]),
          loadPreferencesJson: Effect.sync(() => Option.some(stored)),
          savePreferencesJson: (payload, updatedAt) =>
            Effect.sync(() => {
              stored = { payload, updatedAt };
            }),
        }),
      ),
      Layer.succeed(MobileSecureStorage, {
        getItem: () => Effect.succeed(null),
        setItem: () => Effect.void,
        removeItem: () => Effect.void,
      }),
    );
    const environmentId = EnvironmentId.make("local");
    const openQuestions = [
      {
        environmentId,
        threadId: ThreadId.make("build"),
        requestId: RuntimeRequestId.make("open"),
      },
    ];
    const firstLoad = yield* Effect.gen(function* () {
      const preferences = yield* MobilePreferencesStore;
      const firstLoad = yield* preferences.load;
      yield* preferences.update((current) => ({
        seenQuestionRequests: pruneSeenQuestionRequests(
          current.seenQuestionRequests ?? {},
          environmentId,
          openQuestions,
        ),
      }));
      return firstLoad;
    }).pipe(Effect.provide(layer.pipe(Layer.provide(storage))));

    const reloaded = yield* MobilePreferencesStore.use((preferences) => preferences.load).pipe(
      Effect.provide(layer.pipe(Layer.provide(storage))),
    );
    const pruned = {
      baseFontSize: 18,
      seenQuestionRequests: { local: ["open"], remote: ["known"] },
    };
    expect([firstLoad, JSON.parse(stored.payload), reloaded]).toEqual([
      { baseFontSize: 18, seenQuestionRequests: { local: ["closed", "open"], remote: ["known"] } },
      pruned,
      pruned,
    ]);
  }),
);
