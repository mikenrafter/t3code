import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import type { Preferences } from "../../persistence/mobile-preferences";
import { mobilePreferencesAtom } from "../../state/preferences";
import { environmentPresentations } from "../../state/presentation";
import { environmentShell } from "../../state/shell";
import type { MobileInboxQuestion } from "../home/questionInbox";
import { useTrackThreadQuestions } from "./useThreadQuestionBackBadge";

const mocks = vi.hoisted(() => ({
  save: vi.fn<(update: { transform: (current: Preferences) => Partial<Preferences> }) => void>(),
}));

vi.mock("../../state/preferences", async () => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  return {
    mobilePreferencesAtom: Atom.make(AsyncResult.success<Preferences>({})),
    saveMobilePreferences: {},
  };
});
vi.mock("../../state/use-atom-command", () => ({ useAtomCommand: () => mocks.save }));
vi.mock("../../state/server", async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    environmentServerConfigsAtom: Atom.make(
      new Map([["host", { settings: { questionInboxEnabled: true } }]]),
    ),
  };
});
vi.mock("../../state/presentation", async () => {
  const { Atom } = await import("effect/reactivity");
  const connection = Atom.make("disconnected");
  return { environmentPresentations: { connectionPhaseAtom: () => connection } };
});
vi.mock("../../state/shell", async () => {
  const { Atom } = await import("effect/reactivity");
  const state = Atom.make(null);
  return { environmentShell: { stateValueAtom: () => state } };
});
vi.mock("../../state/threads", async () => {
  const { Atom } = await import("effect/reactivity");
  return { visibleQuestionInboxThreadsAtom: Atom.make([]) };
});

const host = EnvironmentId.make("host");
const thread = { environmentId: host, threadId: ThreadId.make("open") };
const cachedQuestions: readonly MobileInboxQuestion[] = [
  {
    ...thread,
    threadTitle: "Open",
    requestId: RuntimeRequestId.make("cached"),
    kind: "blocking",
    createdAt: DateTime.makeUnsafe(0),
    questions: [{ id: "cached", header: "Cached", question: "Continue?", options: [] }],
  },
];

function Probe({ focused }: { focused: boolean }) {
  useTrackThreadQuestions(true, focused, thread, cachedQuestions);
  return null;
}

it("tracks questions through cached entry, live updates, blur and refocus", () => {
  // why: A question shown in an already open thread must not count as new after leaving.
  // # catches: tracking entry only, pruning from a disconnected shell, or marking while blurred
  const registry = AtomRegistry.make();
  using _registry = { [Symbol.dispose]: () => registry.dispose() };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
  const preference = mobilePreferencesAtom as Atom.Writable<
    AsyncResult.AsyncResult<Preferences>,
    AsyncResult.AsyncResult<Preferences>
  >;
  let persisted: Preferences = { seenQuestionRequests: { host: ["closed"], offline: ["keep"] } };
  registry.set(preference, AsyncResult.success(persisted));
  mocks.save.mockImplementation(({ transform }) => {
    persisted = { ...persisted, ...transform(persisted) };
    registry.set(preference, AsyncResult.success(persisted));
  });
  using _save = { [Symbol.dispose]: () => mocks.save.mockReset() };

  const liveSnapshot = (requestIds: readonly string[]) => ({
    status: "live",
    snapshot: Option.some({
      threads: [
        { id: thread.threadId, pendingQuestions: requestIds.map((requestId) => ({ requestId })) },
        { id: ThreadId.make("other"), pendingQuestions: [{ requestId: "other-thread" }] },
      ],
    }),
  });
  const shell = environmentShell.stateValueAtom(host) as unknown as Atom.Writable<
    ReturnType<typeof liveSnapshot>
  >;
  const connection = environmentPresentations.connectionPhaseAtom(host) as Atom.Writable<
    "connected" | "disconnected"
  >;
  const root = createRoot(document.createElement("div"));
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
  const render = (focused: boolean) =>
    act(() =>
      root.render(
        <RegistryContext value={registry}>
          <Probe focused={focused} />
        </RegistryContext>,
      ),
    );

  act(() => registry.set(shell, liveSnapshot(["live-entry"])));
  render(true);
  expect(persisted.seenQuestionRequests).toEqual({ host: ["closed", "cached"], offline: ["keep"] });

  act(() => registry.set(connection, "connected"));
  expect(persisted.seenQuestionRequests).toEqual({ host: ["live-entry"], offline: ["keep"] });

  act(() => registry.set(shell, liveSnapshot(["live-entry", "while-open"])));
  render(false);
  act(() => registry.set(shell, liveSnapshot(["while-open", "while-away"])));
  expect(persisted.seenQuestionRequests).toEqual({
    host: ["live-entry", "while-open"],
    offline: ["keep"],
  });

  render(true);
  expect(persisted.seenQuestionRequests).toEqual({
    host: ["while-open", "while-away"],
    offline: ["keep"],
  });
});
