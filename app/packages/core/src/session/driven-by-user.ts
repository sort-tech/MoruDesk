export * as DrivenByUser from "./driven-by-user.js"

import { and, eq, gt, inArray, sql } from "drizzle-orm"
import { Effect } from "effect"
import type { Database } from "../database/database.js"
import type { SessionSchema } from "./schema.js"
import { SessionMessageTable } from "./sql.js"

/**
 * MoruDesk: whether only the user asked for what a subagent does since it last went idle. A result of background work
 * the user asked for counts as the user's too. The copy of what the user told a subagent below, and the notice that the
 * server restarted, ask for nothing.
 */
export const read = Effect.fn("DrivenByUser.read")(function* (
  db: Database.Interface["db"],
  sessionID: SessionSchema.ID,
) {
  const rows = yield* db
    .select({
      direct: sql<number | null>`json_extract(${SessionMessageTable.data}, '$.metadata.direct')`,
      source: sql<string | null>`json_extract(${SessionMessageTable.data}, '$.metadata.source')`,
      notice: sql<string | null>`json_extract(${SessionMessageTable.data}, '$.metadata.notice')`,
    })
    .from(SessionMessageTable)
    .where(
      and(
        eq(SessionMessageTable.session_id, sessionID),
        inArray(SessionMessageTable.type, ["user", "synthetic"]),
        gt(
          SessionMessageTable.seq,
          sql`coalesce((select max(seq) from session_message where session_id = ${sessionID} and type = 'idle'), -1)`,
        ),
      ),
    )
    .all()
    .pipe(Effect.orDie)
  const asked = rows.filter((row) => row.source !== "subagent-user" && row.notice !== "restart")
  return asked.length > 0 && asked.every((row) => row.direct === 1)
})
