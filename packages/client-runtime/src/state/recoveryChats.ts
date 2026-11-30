import {
  isListedThreadLineage,
  type EnvironmentId,
  type OrchestrationV2RecoveryGroup,
  type ServerConfig,
  type ThreadId,
} from "@t3tools/contracts";
import { msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";

import { threadKey } from "./entities.ts";
import { threadRuntimeIsActive, type EnvironmentThreadShell } from "./models.ts";

export interface RecoveryChatGroup {
  readonly primary: EnvironmentThreadShell;
  readonly related: ReadonlyArray<EnvironmentThreadShell>;
}

export type RecoveryChatStatus = "working" | "normal" | "snoozed" | "settled";

export function deriveRecoveryChatGroups(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  enabledEnvironmentIds: ReadonlySet<EnvironmentId>,
  statusByThreadKey?: ReadonlyMap<string, RecoveryChatStatus>,
): ReadonlyMap<string, RecoveryChatGroup> {
  const memberships = new Map<string, EnvironmentThreadShell[]>();
  for (const thread of threads) {
    const membership = thread.source.recoveryGroup;
    if (
      !membership ||
      !enabledEnvironmentIds.has(thread.environmentId) ||
      !isListedThreadLineage(thread.lineage) ||
      statusByThreadKey?.get(recoveryChatThreadKey(thread)) === "settled"
    )
      continue;
    const key = threadKey({
      environmentId: thread.environmentId,
      threadId: membership.chain?.rootThreadId ?? membership.originalThreadId,
    });
    const members = memberships.get(key);
    if (members) members.push(thread);
    else memberships.set(key, [thread]);
  }

  const groups = new Map<string, RecoveryChatGroup>();
  for (const [key, members] of memberships) {
    const primary = choosePrimary(members, statusByThreadKey);
    const episodeSources = new Set(
      members.flatMap((member) => member.source.recoveryGroup?.originalThreadId ?? []),
    );
    const related = members
      .filter((member) => member !== primary)
      .sort(
        (left, right) =>
          episodeDepth(right) - episodeDepth(left) ||
          relatedRoleRank(left, episodeSources) - relatedRoleRank(right, episodeSources),
      );
    groups.set(key, { primary, related });
  }
  return groups;
}

const roleOrderByRole = {
  original: 0,
  cyber: 1,
  continuation: 2,
} satisfies Record<OrchestrationV2RecoveryGroup["role"], number>;

function episodeDepth(thread: EnvironmentThreadShell): number {
  return thread.source.recoveryGroup?.chain?.episodeDepth ?? 0;
}

function relatedRoleRank(
  thread: EnvironmentThreadShell,
  episodeSources: ReadonlySet<ThreadId>,
): number {
  const role = thread.source.recoveryGroup?.role ?? "original";
  return role === "continuation" && episodeSources.has(thread.id)
    ? roleOrderByRole.original
    : roleOrderByRole[role];
}

function compareContinuationRecency(
  left: EnvironmentThreadShell,
  right: EnvironmentThreadShell,
): number {
  const isChainHead = (thread: EnvironmentThreadShell) =>
    Number(thread.source.recoveryGroup?.chain?.latestContinuationThreadId === thread.id);
  return (
    episodeDepth(left) - episodeDepth(right) ||
    isChainHead(left) - isChainHead(right) ||
    left.createdAt.localeCompare(right.createdAt) ||
    left.id.localeCompare(right.id)
  );
}

function choosePrimary(
  members: ReadonlyArray<EnvironmentThreadShell>,
  statusByThreadKey: ReadonlyMap<string, RecoveryChatStatus> | undefined,
): EnvironmentThreadShell {
  let candidates = members;
  if (statusByThreadKey || members.some((member) => member.source.recoveryGroup?.chain)) {
    let newestContinuation: EnvironmentThreadShell | undefined;
    for (const member of members) {
      if (member.source.recoveryGroup?.role !== "continuation") continue;
      if (!newestContinuation || compareContinuationRecency(member, newestContinuation) > 0) {
        newestContinuation = member;
      }
    }
    const leaders = members.filter(
      (member) => member === newestContinuation || member.source.recoveryGroup?.role === "original",
    );
    if (leaders.length > 0) candidates = leaders;
  }
  return candidates.reduce((best, member) => {
    const priority =
      primaryStatusRank(member, statusByThreadKey) - primaryStatusRank(best, statusByThreadKey) ||
      primaryRoleRank(member) - primaryRoleRank(best);
    return priority > 0 ? member : best;
  });
}

const statusPriority = {
  settled: 0,
  snoozed: 1,
  normal: 2,
  working: 3,
} satisfies Record<RecoveryChatStatus, number>;

function primaryStatusRank(
  thread: EnvironmentThreadShell,
  statusByThreadKey: ReadonlyMap<string, RecoveryChatStatus> | undefined,
): number {
  return statusByThreadKey
    ? statusPriority[statusByThreadKey.get(recoveryChatThreadKey(thread)) ?? "normal"]
    : Number(threadRuntimeIsActive(thread.runtime));
}

function primaryRoleRank(thread: EnvironmentThreadShell): number {
  const role = thread.source.recoveryGroup?.role;
  return role === "continuation" ? 2 : role === "original" ? 1 : 0;
}

export function recoveryChatsEnabled(
  config: Pick<ServerConfig, "environment" | "settings"> | undefined,
): boolean {
  return (
    config?.environment.capabilities.recoveryChats === true &&
    config.settings.recoveryChatsEnabled === true
  );
}

export function indexRecoveryChatRows(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  enabledEnvironmentIds: ReadonlySet<EnvironmentId>,
  statusByThreadKey?: ReadonlyMap<string, RecoveryChatStatus>,
) {
  const primaryByThreadKey = new Map<string, { key: string; group: RecoveryChatGroup }>();
  const relatedThreadKeys = new Set<string>();
  if (enabledEnvironmentIds.size === 0) return { primaryByThreadKey, relatedThreadKeys };

  for (const [key, group] of deriveRecoveryChatGroups(
    threads,
    enabledEnvironmentIds,
    statusByThreadKey,
  )) {
    if (group.related.length === 0) continue;
    primaryByThreadKey.set(recoveryChatThreadKey(group.primary), { key, group });
    for (const member of group.related) {
      relatedThreadKeys.add(recoveryChatThreadKey(member));
    }
  }
  return { primaryByThreadKey, relatedThreadKeys };
}

export function recoveryChatThreadKey(thread: EnvironmentThreadShell): string {
  return threadKey({ environmentId: thread.environmentId, threadId: thread.id });
}

export function recoveryChatRelatedRows(related: ReadonlyArray<EnvironmentThreadShell>) {
  return related.map((thread, index) => {
    const previous = related[index - 1];
    return {
      thread,
      startsEarlierEpisode:
        previous !== undefined && episodeDepth(previous) !== episodeDepth(thread),
    };
  });
}

export interface RecoveryChatIncidentDetails {
  readonly reason: string | undefined;
  readonly modelChange: string | undefined;
}

export interface RecoveryChatRowDetails extends RecoveryChatIncidentDetails {
  readonly role: string;
  readonly metadata: string;
}

const roleLabels = {
  original: msg("Original", { $context: "original chat in a Recovery Chats group" }),
  cyber: msg("Recovery router"),
  continuation: msg("Work continuation"),
} satisfies Record<OrchestrationV2RecoveryGroup["role"], string>;

export function recoveryChatIncidentDetails(
  thread: EnvironmentThreadShell,
  resolve: MFunctionType,
): RecoveryChatIncidentDetails | undefined {
  const membership = thread.source.recoveryGroup;
  if (membership === undefined || membership.role === "cyber" || membership.incident === undefined)
    return undefined;
  const { reason, modelBefore, modelAfter } = membership.incident;
  const before = modelBefore?.model;
  const after = modelAfter?.model;
  const modelChange =
    before !== undefined && after !== undefined
      ? resolve(msg("Model changed from {before} to {after}", { before, after }))
      : before !== undefined
        ? resolve(msg("Model before the incident was {model}", { model: before }))
        : after !== undefined
          ? resolve(msg("Model after the incident was {model}", { model: after }))
          : undefined;
  return reason === undefined && modelChange === undefined ? undefined : { reason, modelChange };
}

export function recoveryChatRowDetails(
  thread: EnvironmentThreadShell,
  providerLabel: string | undefined,
  projectLabel: string | undefined,
  resolve: MFunctionType,
): RecoveryChatRowDetails | undefined {
  const membership = thread.source.recoveryGroup;
  if (membership === undefined) return undefined;
  const newestContinuationId = membership.chain?.latestContinuationThreadId;
  const earlierContinuation =
    membership.role === "continuation" &&
    newestContinuationId !== undefined &&
    newestContinuationId !== thread.id;
  const incident = recoveryChatIncidentDetails(thread, resolve);
  return {
    role: resolve(earlierContinuation ? msg("Earlier continuation") : roleLabels[membership.role]),
    metadata: [
      providerLabel ?? thread.modelSelection.instanceId,
      thread.modelSelection.model,
      projectLabel,
    ]
      .filter(Boolean)
      .join(" · "),
    reason: incident?.reason,
    modelChange: incident?.modelChange,
  };
}
