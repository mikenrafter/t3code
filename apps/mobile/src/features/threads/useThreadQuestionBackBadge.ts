import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, OrchestrationV2ThreadShell, ThreadId } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { useEffect, useEffectEvent } from "react";

import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { environmentPresentations } from "../../state/presentation";
import { environmentServerConfigsAtom } from "../../state/server";
import { environmentShell } from "../../state/shell";
import { visibleQuestionInboxThreadsAtom } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { inboxQuestionsForThread, type MobileInboxQuestion } from "../home/questionInbox";
import {
  getAppBackBadge,
  getQuestionBackBadge,
  markThreadQuestionsSeen,
  pruneSeenQuestionRequests,
  type SeenQuestionRequests,
} from "./threadQuestionIndicators";

const emptySeen: SeenQuestionRequests = {};
const disabledAtom = Atom.make(null);
const inboxQuestionsAtom = Atom.make((get) =>
  get(visibleQuestionInboxThreadsAtom).flatMap(inboxQuestionsForThread),
);
const liveShellsAtom = Atom.make((get) => {
  const configs = get(environmentServerConfigsAtom);
  return [...configs].flatMap(([environmentId, config]) => {
    if (
      !config.settings.questionInboxEnabled ||
      get(environmentPresentations.connectionPhaseAtom(environmentId)) !== "connected"
    )
      return [];
    const shell = get(environmentShell.stateValueAtom(environmentId));
    return shell.status === "live" && shell.snapshot._tag === "Some"
      ? [{ environmentId, threads: shell.snapshot.value.threads }]
      : [];
  });
});

type ThreadRef = { readonly environmentId: EnvironmentId; readonly threadId: ThreadId };

function shellQuestionRefs(environmentId: EnvironmentId, row: OrchestrationV2ThreadShell) {
  return [
    ...(row.pendingQuestions ?? []).map(({ requestId }) => ({
      environmentId,
      threadId: row.id,
      requestId,
    })),
    ...(row.pendingSecretQuestions ?? []).map(({ turnItemId }) => ({
      environmentId,
      threadId: row.id,
      requestId: turnItemId,
    })),
  ];
}

export function useTrackThreadQuestions(
  enabled: boolean,
  focused: boolean,
  thread: ThreadRef,
  cachedQuestions: readonly MobileInboxQuestion[] | undefined,
) {
  const preferences = useAtomValue(enabled ? mobilePreferencesAtom : disabledAtom);
  const save = useAtomCommand(saveMobilePreferences);
  const active = enabled && focused;
  const liveShells = useAtomValue(active ? liveShellsAtom : disabledAtom);
  const hydrated = preferences !== null && AsyncResult.isSuccess(preferences);
  const seen = hydrated ? (preferences.value.seenQuestionRequests ?? emptySeen) : emptySeen;
  const reconcile = useEffectEvent(
    (
      shells: Atom.Type<typeof liveShellsAtom>,
      selectedThread: ThreadRef,
      fallbackQuestions: readonly MobileInboxQuestion[] | undefined,
    ) => {
      const { environmentId, threadId } = selectedThread;
      const liveHost = shells.find((shell) => shell.environmentId === environmentId);
      const liveThread = liveHost?.threads.find((row) => row.id === threadId);
      const openQuestions = liveThread
        ? shellQuestionRefs(environmentId, liveThread)
        : liveHost
          ? []
          : (fallbackQuestions ?? []);
      const prune = shells.flatMap(({ environmentId, threads }) =>
        seen[environmentId]?.length
          ? [
              {
                environmentId,
                questions: threads.flatMap((row) => shellQuestionRefs(environmentId, row)),
              },
            ]
          : [],
      );
      const update = (current: SeenQuestionRequests) => {
        let next = current;
        for (const { environmentId, questions } of prune) {
          next = pruneSeenQuestionRequests(next, environmentId, questions);
        }
        return markThreadQuestionsSeen(next, selectedThread, openQuestions);
      };
      if (update(seen) !== seen) {
        void save({
          transform: (current) => ({
            seenQuestionRequests: update(current.seenQuestionRequests ?? emptySeen),
          }),
        });
      }
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records questions shown in the focused thread and prunes persisted ids against live host snapshots
  useEffect(() => {
    if (hydrated && liveShells !== null) {
      reconcile(
        liveShells,
        { environmentId: thread.environmentId, threadId: thread.threadId },
        cachedQuestions,
      );
    }
  }, [hydrated, liveShells, thread.environmentId, thread.threadId, cachedQuestions]);
}

export function useAppBackBadge(origin: ThreadRef, originAwaiting: boolean, phone: boolean) {
  const preferences = useAtomValue(phone ? mobilePreferencesAtom : disabledAtom);
  const openQuestions = useAtomValue(phone ? inboxQuestionsAtom : disabledAtom);
  if (preferences === null || !AsyncResult.isSuccess(preferences) || openQuestions === null) {
    return null;
  }
  const seen = preferences.value.seenQuestionRequests ?? emptySeen;
  return getAppBackBadge({ origin, originAwaiting, openQuestions, seen });
}

export function useThreadQuestionBackBadge(thread: ThreadRef | undefined, phone: boolean) {
  const enabled = thread !== undefined;
  const preferences = useAtomValue(enabled && phone ? mobilePreferencesAtom : disabledAtom);
  const openQuestions = useAtomValue(enabled && phone ? inboxQuestionsAtom : disabledAtom);
  const hydrated = preferences !== null && AsyncResult.isSuccess(preferences);
  const seen = hydrated ? (preferences.value.seenQuestionRequests ?? emptySeen) : emptySeen;
  return thread && hydrated && openQuestions !== null
    ? getQuestionBackBadge({ enabled, phone, currentThread: thread, seen, openQuestions })
    : null;
}
