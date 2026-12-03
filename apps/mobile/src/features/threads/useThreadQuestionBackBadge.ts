import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, OrchestrationV2ThreadShell, ThreadId } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { useEffect, useEffectEvent, useRef } from "react";

import { scopedThreadKey } from "../../lib/scopedEntities";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { environmentPresentations } from "../../state/presentation";
import { environmentServerConfigsAtom } from "../../state/server";
import { environmentShell } from "../../state/shell";
import { visibleQuestionInboxThreadsAtom } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { inboxQuestionsForThread, type MobileInboxQuestion } from "../home/questionInbox";
import {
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
  const entry = useRef<{ readonly key: string; readonly markedLive: boolean } | null>(null);
  const reconcile = useEffectEvent(
    (
      active: boolean,
      hydrated: boolean,
      liveShells: Atom.Type<typeof liveShellsAtom> | null,
      environmentId: EnvironmentId,
      threadId: ThreadId,
      cachedQuestions: readonly MobileInboxQuestion[] | undefined,
    ) => {
      if (!active) {
        entry.current = null;
        return;
      }
      if (!hydrated || liveShells === null) return;

      const thread = { environmentId, threadId };
      const key = scopedThreadKey(environmentId, threadId);
      const liveHost = liveShells.find((shell) => shell.environmentId === environmentId);
      const hostIsLive = liveHost !== undefined;
      const previous = entry.current;
      const markEntry = previous?.key !== key || (!previous.markedLive && hostIsLive);
      if (markEntry) entry.current = { key, markedLive: hostIsLive };

      const liveThread = liveHost?.threads.find((row) => row.id === threadId);
      const openQuestions = liveThread
        ? shellQuestionRefs(environmentId, liveThread)
        : (cachedQuestions ?? []);
      const prune = liveShells.flatMap(({ environmentId, threads }) =>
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
        return markEntry ? markThreadQuestionsSeen(next, thread, openQuestions) : next;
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
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records focused route entries and reconciles persisted ids against live host snapshots
  useEffect(() => {
    reconcile(active, hydrated, liveShells, thread.environmentId, thread.threadId, cachedQuestions);
  }, [active, hydrated, liveShells, thread.environmentId, thread.threadId, cachedQuestions]);
}

export function useThreadQuestionBackBadge(enabled: boolean, thread: ThreadRef | undefined) {
  const preferences = useAtomValue(enabled ? mobilePreferencesAtom : disabledAtom);
  const openQuestions = useAtomValue(enabled ? inboxQuestionsAtom : disabledAtom);
  const hydrated = preferences !== null && AsyncResult.isSuccess(preferences);
  const seen = hydrated ? (preferences.value.seenQuestionRequests ?? emptySeen) : emptySeen;
  return thread && hydrated && openQuestions !== null
    ? getQuestionBackBadge({ enabled, phone: enabled, currentThread: thread, seen, openQuestions })
    : null;
}
