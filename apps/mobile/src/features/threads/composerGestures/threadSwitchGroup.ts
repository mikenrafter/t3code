import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { useMemo } from "react";

import { buildHomeProjectScopes, resolveHomeProjectFilterScope } from "../../home/homeThreadList";
import { useHomeListOptions } from "../../home/home-list-options";
import { useProjects } from "../../../state/entities";
import { scopedThreadKey } from "../../../lib/scopedEntities";
import { threadListEnvironmentsAtom } from "../../../state/presentation";
import { usePendingThreadOrder } from "../../../state/thread-order";
import { steadyNavigationThreadShellsAtom } from "../../../state/threads";
import { useQueuedThreadKeys } from "../../../state/use-thread-outbox";
import { buildThreadListV2Items } from "../threadListV2";
import { useThreadListInboxReturns } from "../useThreadListV2";
import { useThreadListNow } from "../use-thread-list-now";

function useThreadSwitchShells(openKey: string | null, workingShelfEnabled: boolean) {
  const threads = useAtomValue(steadyNavigationThreadShellsAtom);
  const { settlementEnvironmentIds, snoozeEnvironmentIds } = useAtomValue(
    threadListEnvironmentsAtom,
  );
  const projects = useProjects();
  const { options } = useHomeListOptions(new Set(threads.map((thread) => thread.environmentId)));
  const scopes = buildHomeProjectScopes({
    projects,
    environmentId: options.selectedEnvironmentId,
    projectGroupingMode: options.projectGroupingMode,
  });
  const scope = resolveHomeProjectFilterScope(scopes, projects, options);
  const queuedThreadKeys = useQueuedThreadKeys();
  const pendingOrder = usePendingThreadOrder();
  const now = useThreadListNow(threads);
  const inbox = useThreadListInboxReturns(openKey !== null && workingShelfEnabled ? threads : null);
  if (openKey === null) return [];

  const { items, workingShelfHeaderIndex, snoozedShelfHeaderIndex, settledShelfHeaderIndex } =
    buildThreadListV2Items({
      threads,
      environmentId: options.selectedEnvironmentId,
      projectRefs: scope?.projectRefs ?? null,
      searchQuery: "",
      now,
      pendingOrder,
      queuedThreadKeys,
      settlementEnvironmentIds,
      snoozeEnvironmentIds,
      workingShelfEnabled,
      workingShelfExpanded: true,
      snoozedShelfExpanded: true,
      settledShelfExpanded: true,
      selectedThreadKey: openKey,
      isWorking: inbox.isWorking,
      inboxReturnAt: inbox.returnedAt,
    });

  const keyOf = (thread: EnvironmentThreadShell) =>
    scopedThreadKey(thread.environmentId, thread.id);
  const open = items.findIndex(({ thread }) => keyOf(thread) === openKey);
  const settled = settledShelfHeaderIndex ?? items.length;
  const snoozed = snoozedShelfHeaderIndex ?? settled;
  const working = workingShelfHeaderIndex ?? snoozed;
  const pinnedEnd = items.findIndex((item) => !item.pinned);
  const pinned = pinnedEnd < 0 ? items.length : pinnedEnd;
  const boundaries = [0, pinned, working, snoozed, settled, items.length];
  const end = boundaries.findIndex((boundary) => boundary > open);
  const group = open < 0 ? [] : items.slice(boundaries[end - 1], boundaries[end]);
  return group.map(({ thread }) => [keyOf(thread), thread] as const);
}

export function useThreadSwitchGroup(openKey: string | null, workingShelfEnabled: boolean) {
  const shells = useThreadSwitchShells(openKey, workingShelfEnabled);
  const threadIdsKey = JSON.stringify(shells.map(([key]) => key));
  const threadIds = useMemo(() => JSON.parse(threadIdsKey) as string[], [threadIdsKey]);
  return { threadIds, group: new Map(shells) };
}
