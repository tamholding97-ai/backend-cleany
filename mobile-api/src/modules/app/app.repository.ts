import { db, type Queryable } from "@/lib/db";

/** Records one event (screen opened, or a project event); the same one within 10 seconds is skipped. */
export async function insertUsageEvent(e: {
  memberId: string;
  kind: string;
  screen: string | null;
  targetId: string | null;
  detail: string | null;
  platform: string | null;
  appVersion: string | null;
}) {
  const { rowCount } = await db.query(
    `INSERT INTO member_usage_events (member_id, kind, screen, target_id, detail, platform, app_version)
     SELECT $1, $2, $3, $4, $5, $6, $7
     WHERE NOT EXISTS (
       SELECT 1 FROM member_usage_events
       WHERE member_id = $1 AND kind = $2 AND screen IS NOT DISTINCT FROM $3 AND target_id IS NOT DISTINCT FROM $4::uuid
         AND occurred_at > now() - interval '10 seconds')`,
    [e.memberId, e.kind, e.screen, e.targetId, e.detail, e.platform, e.appVersion],
  );
  return (rowCount ?? 0) > 0;
}

// Reports are a few seconds late or early (network, when the app sends them)
const SLACK_SECONDS = 300;

/**
 * Adds or raises a usage session and keeps the member's total in step, with the server's clock only:
 * the first report sets started_at = now() - duration; later reports are capped at the real time
 * since then (+ slack). Returns the session's counted duration and the member's new total.
 */
export async function saveUsageSession(
  q: Queryable,
  row: {
    memberId: string;
    sessionId: string;
    durationSeconds: number;
    deviceId: string | null;
    platform: string | null;
    appVersion: string | null;
  },
) {
  const { rows } = await q.query<{ duration_seconds: number; max_seconds: number }>(
    `SELECT duration_seconds, LEAST(86400, EXTRACT(EPOCH FROM now() - started_at)::int + $3) AS max_seconds
     FROM member_app_sessions WHERE member_id = $1 AND client_session_id = $2 FOR UPDATE`,
    [row.memberId, row.sessionId, SLACK_SECONDS],
  );
  const before = rows[0]?.duration_seconds ?? null;
  let counted = row.durationSeconds;
  if (before === null) {
    await q.query(
      `INSERT INTO member_app_sessions (member_id, client_session_id, device_id, platform, app_version, started_at, duration_seconds)
       VALUES ($1, $2, $3, $4, $5, now() - make_interval(secs => $6), $6)
       ON CONFLICT (member_id, client_session_id) DO NOTHING`,
      [row.memberId, row.sessionId, row.deviceId, row.platform, row.appVersion, row.durationSeconds],
    );
  } else {
    // Can't have been in the app longer than the time that really passed since the session started
    counted = Math.min(row.durationSeconds, rows[0].max_seconds);
    if (counted > before) {
      await q.query(
        `UPDATE member_app_sessions SET duration_seconds = $3, last_reported_at = now(), app_version = COALESCE($4, app_version)
         WHERE member_id = $1 AND client_session_id = $2`,
        [row.memberId, row.sessionId, counted, row.appVersion],
      );
    }
    counted = Math.max(counted, before);
  }
  // Only the growth counts towards the total (reports can repeat or arrive out of order)
  const added = Math.max(0, counted - (before ?? 0));
  const { rows: totals } = await q.query<{ app_time_seconds: string }>(
    `UPDATE members SET app_time_seconds = app_time_seconds + $2, last_active_at = now() WHERE id = $1 RETURNING app_time_seconds`,
    [row.memberId, added],
  );
  return { durationSeconds: counted, totalSeconds: Number(totals[0]?.app_time_seconds ?? 0) };
}
