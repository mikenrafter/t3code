import {
  EnvironmentId,
  type OrchestrationV2RecoveryGroup,
  type OrchestrationV2ThreadShell,
  ProviderInstanceId,
  RunId,
  ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { mFallback } from "gt-i18n";
import { expect, it } from "vite-plus/test";

import { threadKey } from "./entities.ts";
import { presentThreadShell } from "./models.ts";
import { v2ThreadShell } from "./orchestrationV2TestFixtures.ts";
import {
  deriveRecoveryChatGroups,
  indexRecoveryChatRows,
  recoveryChatIncidentDetails,
  recoveryChatRelatedRows,
  recoveryChatRowDetails,
  type RecoveryChatStatus,
} from "./recoveryChats.ts";

const local = EnvironmentId.make("local");
const remote = EnvironmentId.make("remote");
const labOff = EnvironmentId.make("lab-off");
const originalThreadId = ThreadId.make("original");
const cyberThreadId = ThreadId.make("cyber");
const continuationThreadId = ThreadId.make("continuation");
const originalKey = (environmentId: EnvironmentId) =>
  threadKey({ environmentId, threadId: originalThreadId });

function present(
  environmentId: EnvironmentId,
  id: ThreadId,
  recoveryGroup?: OrchestrationV2RecoveryGroup,
  status: OrchestrationV2ThreadShell["status"] = "completed",
) {
  const latestRunId = RunId.make(`${id}:run`);
  return presentThreadShell(environmentId, {
    ...v2ThreadShell,
    id,
    title: "Recovery review",
    latestRunId,
    activeRunId: status === "running" ? latestRunId : null,
    status,
    ...(recoveryGroup === undefined ? {} : { recoveryGroup }),
  });
}

// why: CLAIM(recovery-groups-scoped) identical thread ids and titles can occur on unrelated environments.
// catches: M-811 index memberships by the bare original id, colliding across enabled environments.
// reaches: when two enabled environments reuse the same original id, then both independent groups are visible.
it("groups only explicit memberships in each Lab-enabled environment", () => {
  const localOriginal = present(local, originalThreadId, { originalThreadId, role: "original" });
  const localReview = present(local, cyberThreadId, { originalThreadId, role: "cyber" });
  const remoteOriginal = present(remote, originalThreadId, { originalThreadId, role: "original" });
  const remoteContinuation = present(remote, continuationThreadId, {
    originalThreadId,
    role: "continuation",
  });
  const disabledOriginal = present(labOff, originalThreadId, {
    originalThreadId,
    role: "original",
  });
  const disabledReview = present(labOff, cyberThreadId, { originalThreadId, role: "cyber" });
  const unrelated = present(local, ThreadId.make("unregistered-title-match"));

  const groups = deriveRecoveryChatGroups(
    [
      disabledReview,
      localReview,
      remoteContinuation,
      unrelated,
      localOriginal,
      remoteOriginal,
      disabledOriginal,
    ],
    new Set([local, remote]),
  );

  expect(groups.size).toBe(2);
  expect(groups.get(originalKey(local))).toEqual({
    primary: localOriginal,
    related: [localReview],
  });
  expect(groups.get(originalKey(remote))).toEqual({
    primary: remoteContinuation,
    related: [remoteOriginal],
  });
});

// why: CLAIM(recovery-groups-primary) opening a group should follow active work and prefer the continuation on a tie.
// catches: M-812 prefer the continuation's role before checking whether another member is active.
// reaches: when the review is the only running thread, then it becomes the primary target until the continuation starts.
it("puts the active thread first and prefers the continuation on a tie", () => {
  const original = present(local, originalThreadId, { originalThreadId, role: "original" });
  const cyber = { originalThreadId, role: "cyber" } as const;
  const continuation = { originalThreadId, role: "continuation" } as const;
  const activeReview = present(local, cyberThreadId, cyber, "running");
  const idleReview = present(local, cyberThreadId, cyber);
  const activeContinuation = present(local, continuationThreadId, continuation, "running");
  const idleContinuation = present(local, continuationThreadId, continuation);
  const enabled = new Set([local]);
  const key = originalKey(local);

  expect(
    deriveRecoveryChatGroups([idleContinuation, original, activeReview], enabled).get(key),
  ).toEqual({ primary: activeReview, related: [original, idleContinuation] });
  expect(
    deriveRecoveryChatGroups([activeReview, activeContinuation, original], enabled).get(key),
  ).toEqual({ primary: activeContinuation, related: [original, activeReview] });
  expect(
    deriveRecoveryChatGroups([idleReview, original, idleContinuation], enabled).get(key),
  ).toEqual({ primary: idleContinuation, related: [original, idleReview] });
});

// why: CLAIM(recovery-groups-partial) the original can arrive after its continuation during shell sync.
// catches: M-813 omit the group until at least two members have arrived.
// reaches: when only the continuation has loaded, then adding the original enriches the same group with the reason.
it("keeps the group identity as shell rows arrive with incident details", () => {
  const continuation = present(local, continuationThreadId, {
    originalThreadId,
    role: "continuation",
  });
  const reason = "The provider stopped the response after flagging the request.";
  const original = present(local, originalThreadId, {
    originalThreadId,
    role: "original",
    incident: {
      sourceRunId: RunId.make("original:run"),
      scope: "request",
      outcome: "stopped",
      reason,
    },
  });
  const review = present(local, cyberThreadId, { originalThreadId, role: "cyber" });
  const enabled = new Set([local]);
  const key = originalKey(local);

  expect(deriveRecoveryChatGroups([continuation], enabled).get(key)).toEqual({
    primary: continuation,
    related: [],
  });
  const enriched = deriveRecoveryChatGroups([review, continuation, original], enabled).get(key);
  expect(enriched).toEqual({ primary: continuation, related: [original, review] });
  expect(enriched?.related[0]?.source.recoveryGroup).toMatchObject({
    role: "original",
    incident: { scope: "request", outcome: "stopped", reason },
  });
});

// why: a project filter can leave one member visible; its standard row actions must still apply.
// catches: M-814 apply the grouped row treatment to a lone visible thread.
// reaches: filtering out the original leaves its continuation visible as an ordinary row.
it("omits presentation overrides for a lone visible member", () => {
  const continuation = present(local, continuationThreadId, {
    originalThreadId,
    role: "continuation",
  });
  const original = present(local, originalThreadId, { originalThreadId, role: "original" });
  const enabled = new Set([local]);
  const continuationKey = threadKey({ environmentId: local, threadId: continuationThreadId });

  expect(
    indexRecoveryChatRows([continuation], enabled).primaryByThreadKey.has(continuationKey),
  ).toBe(false);
  expect(
    indexRecoveryChatRows([continuation, original], enabled).primaryByThreadKey.get(continuationKey)
      ?.key,
  ).toBe(originalKey(local));
});

// why: a settled or filtered source can keep its incident evidence on an ordinary row.
// catches: M-842 only provide incident copy together with grouped role and model metadata.
// reaches: the only source in the view is settled after a recorded model downgrade.
it("presents recorded incident evidence independently of grouped row treatment", () => {
  const instanceId = ProviderInstanceId.make("claude");
  const original = present(local, originalThreadId, {
    originalThreadId,
    role: "original",
    incident: {
      sourceRunId: RunId.make("original:run"),
      scope: "session",
      outcome: "model-downgraded",
      reason: "The provider changed the assigned model.",
      modelBefore: { instanceId, model: "claude-opus" },
      modelAfter: { instanceId, model: "claude-sonnet" },
    },
  });
  const enabled = new Set([local]);
  const settled = new Map<string, RecoveryChatStatus>([[originalKey(local), "settled"]]);
  const rows = indexRecoveryChatRows([original], enabled, settled);

  expect(rows.primaryByThreadKey.size).toBe(0);
  expect(recoveryChatIncidentDetails(original, mFallback)).toEqual({
    reason: "The provider changed the assigned model.",
    modelChange: "Model changed from claude-opus to claude-sonnet",
  });
});

const localThreadKey = (threadId: ThreadId) => threadKey({ environmentId: local, threadId });
const localStatuses = (...statuses: ReadonlyArray<readonly [ThreadId, RecoveryChatStatus]>) =>
  new Map(statuses.map(([threadId, status]) => [localThreadKey(threadId), status]));

// why: a Working router cannot pull a Snoozed continuation into the Working shelf.
// catches: M-821 rank routers together with original and continuation before choosing the group row.
// reaches: when only a Snoozed continuation and a Working router remain, then the continuation represents the group.
it("places a group on its snoozed continuation while the router is working", () => {
  const original = present(local, originalThreadId, { originalThreadId, role: "original" });
  const review = present(local, cyberThreadId, { originalThreadId, role: "cyber" }, "running");
  const snoozedUntil = "2026-11-30T18:00:00.000Z";
  const continuation = presentThreadShell(local, {
    ...present(local, continuationThreadId, { originalThreadId, role: "continuation" }).source,
    snoozedUntil: DateTime.makeUnsafe(snoozedUntil),
  });
  const index = indexRecoveryChatRows(
    [review, original, continuation],
    new Set([local]),
    localStatuses(
      [originalThreadId, "settled"],
      [cyberThreadId, "working"],
      [continuationThreadId, "snoozed"],
    ),
  );

  const row = index.primaryByThreadKey.get(localThreadKey(continuationThreadId));
  expect(row?.group.primary).toBe(continuation);
  expect(row?.group.primary.snoozedUntil).toBe(snoozedUntil);
  expect(row?.group.related[0]).toBe(review);
  expect(row?.group.related[0]?.runtime?.status).toBe("running");
  expect(index.relatedThreadKeys).toEqual(new Set([localThreadKey(cyberThreadId)]));
});

// why: the original and continuation may move between shelves independently.
// catches: M-822 assign No status lower precedence than Snoozed.
// reaches: when the continuation moves from Snoozed to Working, then the primary changes from the original to the continuation.
it("chooses Working before No status before Snoozed among eligible leaders", () => {
  const original = present(local, originalThreadId, { originalThreadId, role: "original" });
  const continuation = present(local, continuationThreadId, {
    originalThreadId,
    role: "continuation",
  });
  const primary = (originalStatus: RecoveryChatStatus, continuationStatus: RecoveryChatStatus) =>
    deriveRecoveryChatGroups(
      [original, continuation],
      new Set([local]),
      localStatuses([originalThreadId, originalStatus], [continuationThreadId, continuationStatus]),
    ).get(originalKey(local))?.primary;

  expect(primary("normal", "snoozed")).toBe(original);
  expect(primary("normal", "working")).toBe(continuation);
  expect(primary("working", "normal")).toBe(original);
  expect(primary("working", "snoozed")).toBe(original);
  expect(primary("working", "working")).toBe(continuation);
});

// why: settled or lone remaining members still have their standard rows and thread actions.
// catches: M-823 leave settled members in the grouping pool.
// reaches: when two members leave for Settled and a third remains live, then none receive grouped row treatment.
it("keeps settled chats and a lone eligible member in ordinary rows", () => {
  const original = present(local, originalThreadId, { originalThreadId, role: "original" });
  const review = present(local, cyberThreadId, { originalThreadId, role: "cyber" });
  const continuation = present(local, continuationThreadId, {
    originalThreadId,
    role: "continuation",
  });
  const index = (originalStatus: RecoveryChatStatus, continuationStatus: RecoveryChatStatus) =>
    indexRecoveryChatRows(
      [original, review, continuation],
      new Set([local]),
      localStatuses(
        [originalThreadId, originalStatus],
        [cyberThreadId, "settled"],
        [continuationThreadId, continuationStatus],
      ),
    );

  const twoEligible = index("snoozed", "normal");
  expect(twoEligible.primaryByThreadKey.get(localThreadKey(continuationThreadId))?.group).toEqual({
    primary: continuation,
    related: [original],
  });
  expect(twoEligible.relatedThreadKeys).toEqual(new Set([localThreadKey(originalThreadId)]));

  expect(index("settled", "normal")).toEqual({
    primaryByThreadKey: new Map(),
    relatedThreadKeys: new Set(),
  });
  expect(index("settled", "settled")).toEqual({
    primaryByThreadKey: new Map(),
    relatedThreadKeys: new Set(),
  });
});

// why: a continuation that starts the next episode is one ordinary related row with its own incident.
// catches: M-831 group by each episode's original id, or let an earlier Working continuation lead.
// reaches: the latest continuation is Snoozed while an earlier continuation is Working; then the latest and original settle.
it("flattens episodes and compares the original against the newest eligible continuation", () => {
  const earlierId = ThreadId.make("earlier-continuation");
  const followUpRouterId = ThreadId.make("follow-up-router");
  const rootEpisode = {
    rootThreadId: originalThreadId,
    episodeDepth: 0,
    latestContinuationThreadId: continuationThreadId,
  };
  const followUpEpisode = { ...rootEpisode, episodeDepth: 1 };
  const original = present(local, originalThreadId, {
    originalThreadId,
    role: "original",
    chain: rootEpisode,
  });
  const rootRouter = present(local, cyberThreadId, {
    originalThreadId,
    role: "cyber",
    chain: rootEpisode,
  });
  const earlier = present(local, earlierId, {
    originalThreadId,
    role: "continuation",
    chain: followUpEpisode,
    incident: {
      sourceRunId: RunId.make("follow-up-run"),
      scope: "session",
      outcome: "stopped",
      reason: "The provider stopped the follow-up.",
    },
  });
  const followUpRouter = present(local, followUpRouterId, {
    originalThreadId: earlierId,
    role: "cyber",
    chain: followUpEpisode,
  });
  const latest = present(local, continuationThreadId, {
    originalThreadId: earlierId,
    role: "continuation",
    chain: followUpEpisode,
  });
  const threads = [followUpRouter, latest, rootRouter, earlier, original];
  const enabled = new Set([local]);
  const group = (originalStatus: RecoveryChatStatus, latestStatus: RecoveryChatStatus) =>
    deriveRecoveryChatGroups(
      threads,
      enabled,
      localStatuses(
        [originalThreadId, originalStatus],
        [cyberThreadId, "normal"],
        [earlierId, "working"],
        [followUpRouterId, "normal"],
        [continuationThreadId, latestStatus],
      ),
    );

  expect([...group("normal", "snoozed")]).toEqual([
    [
      originalKey(local),
      { primary: original, related: [earlier, followUpRouter, latest, rootRouter] },
    ],
  ]);
  const continuationLeads = group("snoozed", "snoozed").get(originalKey(local));
  expect(continuationLeads).toEqual({
    primary: latest,
    related: [earlier, followUpRouter, original, rootRouter],
  });
  expect(
    recoveryChatRelatedRows(continuationLeads?.related ?? []).map(
      (row) => row.startsEarlierEpisode,
    ),
  ).toEqual([false, false, true, false]);
  expect(group("settled", "settled").get(originalKey(local))).toEqual({
    primary: earlier,
    related: [followUpRouter, rootRouter],
  });
  expect(recoveryChatRowDetails(earlier, "Claude", "Recovery", mFallback)).toMatchObject({
    role: "Earlier continuation",
    reason: "The provider stopped the follow-up.",
  });
});

// why: CLAIM(recovery-explicit-original) a later shell snapshot can contain the original row without its membership yet.
// catches: M-814 attach an original by matching its id alone.
// reaches: when the same original shell arrives with the marker, then it properly joins the earlier review.
it("waits for the original's own membership before adding it to the group", () => {
  const staleOriginal = present(local, originalThreadId);
  const registeredOriginal = present(local, originalThreadId, {
    originalThreadId,
    role: "original",
  });
  const review = present(local, cyberThreadId, { originalThreadId, role: "cyber" });
  const enabled = new Set([local]);
  const key = originalKey(local);

  expect(deriveRecoveryChatGroups([staleOriginal, review], enabled).get(key)).toEqual({
    primary: review,
    related: [],
  });
  expect(deriveRecoveryChatGroups([review, registeredOriginal], enabled).get(key)).toEqual({
    primary: registeredOriginal,
    related: [review],
  });
});

// why: local and remote servers can supply different statuses for rows with identical thread ids.
// catches: M-824 read another environment's status when the member has the same thread id.
// reaches: when only the remote original settles, then the local group stays grouped and remote rows stay ordinary.
it("uses the member's own environment when applying shelf status", () => {
  const localOriginal = present(local, originalThreadId, { originalThreadId, role: "original" });
  const remoteOriginal = present(remote, originalThreadId, { originalThreadId, role: "original" });
  const continuation = { originalThreadId, role: "continuation" } as const;
  const localContinuation = present(local, continuationThreadId, continuation);
  const remoteContinuation = present(remote, continuationThreadId, continuation);
  const statuses = localStatuses([originalThreadId, "working"], [continuationThreadId, "normal"]);
  statuses.set(originalKey(remote), "settled");
  statuses.set(threadKey({ environmentId: remote, threadId: continuationThreadId }), "normal");

  const index = indexRecoveryChatRows(
    [remoteOriginal, localContinuation, remoteContinuation, localOriginal],
    new Set([local, remote]),
    statuses,
  );

  expect(index.primaryByThreadKey).toEqual(
    new Map([
      [
        originalKey(local),
        {
          key: originalKey(local),
          group: { primary: localOriginal, related: [localContinuation] },
        },
      ],
    ]),
  );
  expect(index.relatedThreadKeys).toEqual(new Set([localThreadKey(continuationThreadId)]));
});
