import {
  indexRecoveryChatRows,
  recoveryChatsEnabled,
  recoveryChatThreadKey,
  type RecoveryChatStatus,
} from "@t3tools/client-runtime/state/recovery-chats";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentServerConfig } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import type { SidebarSection } from "../Sidebar.logic";

const recoveryStatusBySection = {
  active: "normal",
  pinned: "normal",
  working: "working",
  snoozed: "snoozed",
  settled: "settled",
} satisfies Record<SidebarSection, RecoveryChatStatus>;

export function useSidebarRecoveryChats(input: {
  readonly canonicalThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly visibleThreadsByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly serverConfigs: ReadonlyMap<EnvironmentId, EnvironmentServerConfig>;
  readonly sectionByThreadKey: ReadonlyMap<string, SidebarSection>;
  readonly routeThreadKey: string | null;
  readonly threadKey: (thread: EnvironmentThreadShell) => string;
}) {
  const [expansion, setExpansion] = useState<
    ReadonlyMap<string, { expanded: boolean; routeVisit: number }>
  >(() => new Map());
  const [lastRoute, setLastRoute] = useState({ key: input.routeThreadKey, visit: 0 });
  const routeChanged = lastRoute.key !== input.routeThreadKey;
  const routeVisit = lastRoute.visit + Number(routeChanged);
  if (routeChanged) setLastRoute({ key: input.routeThreadKey, visit: routeVisit });
  const enabledEnvironmentIds = new Set<EnvironmentId>();
  for (const [id, config] of input.serverConfigs) {
    if (recoveryChatsEnabled(config)) enabledEnvironmentIds.add(id);
  }
  const members: EnvironmentThreadShell[] = [];
  const statusByThreadKey = new Map<string, RecoveryChatStatus>();
  if (enabledEnvironmentIds.size > 0) {
    for (const thread of input.canonicalThreads) {
      if (!thread.source.recoveryGroup || !enabledEnvironmentIds.has(thread.environmentId))
        continue;
      const section = input.sectionByThreadKey.get(input.threadKey(thread));
      if (section === undefined) continue;
      members.push(thread);
      statusByThreadKey.set(recoveryChatThreadKey(thread), recoveryStatusBySection[section]);
    }
  }
  const rows = indexRecoveryChatRows(members, enabledEnvironmentIds, statusByThreadKey);
  const foldedCount = { working: 0, snoozed: 0 };
  for (const key of rows.relatedThreadKeys) {
    const status = statusByThreadKey.get(key);
    if (status === "working" || status === "snoozed") foldedCount[status] += 1;
  }
  const expandedGroups = new Set<string>();
  for (const { key, group } of rows.primaryByThreadKey.values()) {
    const choice = expansion.get(key);
    if (
      choice?.expanded ||
      (choice?.routeVisit !== routeVisit &&
        group.related.some((thread) => input.threadKey(thread) === input.routeThreadKey))
    )
      expandedGroups.add(key);
  }
  const renderedThreadsByKey =
    rows.relatedThreadKeys.size === 0 ? null : new Map<string, EnvironmentThreadShell>();
  if (renderedThreadsByKey) {
    for (const [key, thread] of input.visibleThreadsByKey) {
      const memberKey = recoveryChatThreadKey(thread);
      if (rows.relatedThreadKeys.has(memberKey)) continue;
      renderedThreadsByKey.set(key, thread);
      const primary = rows.primaryByThreadKey.get(memberKey);
      if (primary && expandedGroups.has(primary.key)) {
        for (const related of primary.group.related) {
          renderedThreadsByKey.set(input.threadKey(related), related);
        }
      }
    }
  }
  return {
    ...rows,
    enabledEnvironmentIds,
    expandedGroups,
    renderedThreadsByKey,
    foldedCount,
    setExpanded: (key: string, expanded: boolean) =>
      setExpansion((current) => new Map(current).set(key, { expanded, routeVisit })),
  };
}

export function SidebarRecoveryDisclosure(props: {
  readonly expanded: boolean;
  readonly active: boolean;
  readonly threadKey: string;
  readonly onToggle: () => void;
}) {
  const gt = useGT();
  return (
    <button
      type="button"
      data-sidebar-action-for={props.threadKey}
      aria-expanded={props.expanded}
      aria-label={props.expanded ? gt("Hide related chats") : gt("Show related chats")}
      className={cn(
        "flex w-[52px] shrink-0 cursor-pointer items-center justify-center rounded-e-md border-s border-sidebar-border text-sidebar-muted-foreground outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        props.active && "bg-sidebar-row-active text-sidebar-foreground",
      )}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={props.onToggle}
    >
      <ChevronRightIcon aria-hidden className={cn("size-4", props.expanded && "rotate-90")} />
    </button>
  );
}
