import {
  OrchestrationV2RecoveryIncident,
  ThreadId,
  type OrchestrationV2RecoveryGroup,
  type OrchestrationV2RecoveryMembership,
} from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";

export interface RecoveryMembershipEntry {
  readonly threadId: ThreadId;
  readonly membership: OrchestrationV2RecoveryMembership;
  readonly deleted: boolean;
}

type Role = OrchestrationV2RecoveryMembership["role"];
type RecoveryMembershipRow = {
  readonly thread_id: string;
  readonly original_thread_id: string;
  readonly role: Role;
  readonly incident_json: string | null;
  readonly deleted: number;
};

const encodeThreadIds = Schema.encodeSync(Schema.fromJsonString(Schema.Array(ThreadId)));
const incidentJson = Schema.fromJsonString(OrchestrationV2RecoveryIncident);
const encodeIncident = Schema.encodeEffect(incidentJson);
const decodeIncident = Schema.decodeUnknownEffect(incidentJson);

export const selectRecoveryMemberships = (
  sql: SqlClient.SqlClient,
  threadIds: ReadonlyArray<ThreadId>,
) =>
  threadIds.length === 0
    ? Effect.succeed([] as ReadonlyArray<RecoveryMembershipRow>)
    : sql<RecoveryMembershipRow>`
      WITH RECURSIVE connected(original_thread_id) AS (
        SELECT original_thread_id
        FROM orchestration_v2_projection_recovery_memberships
        WHERE thread_id IN (SELECT value FROM json_each(${encodeThreadIds(threadIds)}))
        UNION
        SELECT child.thread_id
        FROM connected
        JOIN orchestration_v2_projection_recovery_memberships child
          ON child.original_thread_id = connected.original_thread_id AND child.role = 'continuation'
        UNION
        SELECT parent.original_thread_id
        FROM connected
        JOIN orchestration_v2_projection_recovery_memberships parent
          ON parent.thread_id = connected.original_thread_id AND parent.role = 'continuation'
      )
      SELECT member.thread_id, member.original_thread_id, member.role, member.incident_json,
        (thread.thread_id IS NULL OR thread.deleted_at IS NOT NULL) AS deleted
      FROM connected
      JOIN orchestration_v2_projection_recovery_memberships member USING (original_thread_id)
      LEFT JOIN orchestration_v2_projection_threads thread ON thread.thread_id = member.thread_id
    `.pipe(NodeSqliteClient.readOnly);

export const decodeRecoveryMemberships = (rows: ReadonlyArray<RecoveryMembershipRow>) =>
  Effect.forEach(
    rows,
    Effect.fnUntraced(function* (
      row: RecoveryMembershipRow,
    ): Effect.fn.Return<RecoveryMembershipEntry, Schema.SchemaError> {
      const originalThreadId = ThreadId.make(row.original_thread_id);
      const membership =
        row.role === "original"
          ? {
              originalThreadId,
              role: row.role,
              ...(row.incident_json === null
                ? {}
                : { incident: yield* decodeIncident(row.incident_json) }),
            }
          : { originalThreadId, role: row.role };
      return { threadId: ThreadId.make(row.thread_id), deleted: row.deleted !== 0, membership };
    }),
  );

export const writeRecoveryMembership = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  threadId: ThreadId,
  membership: OrchestrationV2RecoveryMembership,
) {
  const incident =
    membership.role === "original" && membership.incident !== undefined
      ? yield* encodeIncident(membership.incident)
      : null;
  yield* sql`
    INSERT INTO orchestration_v2_projection_recovery_memberships (
      original_thread_id, role, thread_id, incident_json
    ) VALUES (${membership.originalThreadId}, ${membership.role}, ${threadId}, ${incident})
    ON CONFLICT (original_thread_id, role) DO UPDATE SET incident_json = excluded.incident_json
  `;
});

export function recoveryEpisodes(memberships: ReadonlyArray<RecoveryMembershipEntry>) {
  const episodes = new Map<ThreadId, Map<Role, RecoveryMembershipEntry>>();
  for (const entry of memberships) {
    const { originalThreadId, role } = entry.membership;
    let episode = episodes.get(originalThreadId);
    if (episode === undefined) {
      episode = new Map();
      episodes.set(originalThreadId, episode);
    }
    episode.set(role, entry);
  }
  return episodes;
}

export function recoveryGroups(memberships: ReadonlyArray<RecoveryMembershipEntry>) {
  const episodes = recoveryEpisodes(memberships);
  const continuationIds = new Set(
    memberships.flatMap(({ threadId, membership }) =>
      membership.role === "continuation" ? [threadId] : [],
    ),
  );
  const groups = new Map<ThreadId, OrchestrationV2RecoveryGroup>();
  for (const [rootThreadId, firstEpisode] of episodes) {
    if (continuationIds.has(rootThreadId)) continue;

    const chain = [firstEpisode];
    let latestContinuationThreadId = firstEpisode.get("continuation")?.threadId;
    while (latestContinuationThreadId !== undefined) {
      const nextEpisode = episodes.get(latestContinuationThreadId);
      if (nextEpisode === undefined) break;
      chain.push(nextEpisode);
      const nextContinuation = nextEpisode.get("continuation");
      if (nextContinuation === undefined) break;
      latestContinuationThreadId = nextContinuation.threadId;
    }

    for (const [depth, episode] of chain.entries()) {
      for (const { threadId, membership, deleted } of episode.values()) {
        if (deleted || (membership.role === "original" && depth > 0)) continue;
        const followUp =
          membership.role === "continuation" ? episodes.get(threadId)?.get("original") : undefined;
        const common = {
          originalThreadId: membership.originalThreadId,
          ...(chain.length === 1
            ? {}
            : {
                chain: {
                  rootThreadId,
                  episodeDepth: followUp === undefined ? depth : depth + 1,
                  ...(latestContinuationThreadId === undefined ? {} : { latestContinuationThreadId }),
                },
              }),
        };
        if (membership.role === "cyber") {
          groups.set(threadId, { ...common, role: "cyber" });
        } else {
          const source = followUp?.membership ?? membership;
          const incident = source.role === "original" ? source.incident : undefined;
          groups.set(threadId, {
            ...common,
            role: membership.role,
            ...(incident === undefined ? {} : { incident }),
          });
        }
      }
    }
  }
  return groups;
}
