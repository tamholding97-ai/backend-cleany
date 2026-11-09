import { createDb } from "@cleany/server/db";
import { env } from "@/config/env";

// The database helpers (shared with the other API: packages/server/src/db.ts), with this API's settings
export const { db, queryRows, queryOne, withTransaction } = createDb(() => {
  const { DATABASE_URL, DATABASE_SSL, DB_POOL_MAX } = env();
  return { url: DATABASE_URL, ssl: DATABASE_SSL, max: DB_POOL_MAX };
});
export { isUniqueViolation, type Queryable } from "@cleany/server/db";
