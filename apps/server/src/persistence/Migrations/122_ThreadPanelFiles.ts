import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE orchestration_v2_panel_files (
      thread_id TEXT NOT NULL,
      panel_key TEXT NOT NULL,
      realpath TEXT NOT NULL,
      dev TEXT NOT NULL,
      ino TEXT NOT NULL,
      PRIMARY KEY (thread_id, panel_key)
    )
  `;
});
