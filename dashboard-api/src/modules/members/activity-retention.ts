import { env } from "@/config/env";
import { db } from "@/lib/db";

// Keeps the activity tables from growing for ever: what members opened in the app (member_usage_events)
// and their app sessions (member_app_sessions) older than ACTIVITY_RETENTION_DAYS are deleted, a batch
// per run of the hourly job. Off (0) by default. Totals that were already counted stay (a member's time
// in the app); sign-ins, QR scans, redemptions and searches are records and are never deleted here.
// Reports only reach back as far as what's kept.

const BATCH = 20_000;

export async function trimOldActivity() {
  const days = env().ACTIVITY_RETENTION_DAYS;
  if (!days) return { usageEvents: 0, sessions: 0 };
  const usage = await db.query(
    `DELETE FROM member_usage_events WHERE id IN (
       SELECT id FROM member_usage_events WHERE occurred_at < now() - make_interval(days => $1) LIMIT ${BATCH})`,
    [days],
  );
  const sessions = await db.query(
    `DELETE FROM member_app_sessions WHERE id IN (
       SELECT id FROM member_app_sessions WHERE last_reported_at < now() - make_interval(days => $1) LIMIT ${BATCH})`,
    [days],
  );
  return { usageEvents: usage.rowCount ?? 0, sessions: sessions.rowCount ?? 0 };
}
