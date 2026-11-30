import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE orchestration_v2_projection_recovery_memberships (
      original_thread_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('original', 'cyber', 'continuation')),
      thread_id TEXT NOT NULL,
      incident_json TEXT,
      PRIMARY KEY (original_thread_id, role),
      UNIQUE (thread_id, role),
      CHECK ((role = 'original') = (original_thread_id = thread_id)),
      CHECK (role = 'original' OR incident_json IS NULL)
    )
  `;
});
