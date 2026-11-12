import { queryOne, queryRows } from "@/lib/db";
import type { NotificationRow } from "./notifications.types";

const COLUMNS = `id, kind, title_en, title_ar, body_en, body_ar, data, read_at, created_at`;

/** The bell's filters by kind: the shop's, support requests', Cleany's messages, and everything else (bookings) */
const GROUP_SQL = {
  shop: "kind LIKE 'shop\\_%'",
  support: "kind LIKE 'support%'",
  messages: "kind = 'admin_message'",
  bookings: "NOT (kind LIKE 'shop\\_%' OR kind LIKE 'support%' OR kind = 'admin_message')",
} as const;

export async function listInbox(memberId: string, page: number, pageSize: number, unreadOnly: boolean, group?: keyof typeof GROUP_SQL) {
  const filter = `${unreadOnly ? "AND read_at IS NULL" : ""} ${group ? `AND ${GROUP_SQL[group]}` : ""}`;
  const counts = await queryOne<{ total: number; unread: number }>(
    `SELECT count(*) FILTER (WHERE true ${filter})::int AS total, count(*) FILTER (WHERE read_at IS NULL)::int AS unread
     FROM notifications WHERE member_id = $1`,
    [memberId],
  );
  const rows = await queryRows<NotificationRow>(
    `SELECT ${COLUMNS} FROM notifications WHERE member_id = $1 ${filter}
     ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    [memberId, pageSize, (page - 1) * pageSize],
  );
  return { rows, total: counts?.total ?? 0, unread: counts?.unread ?? 0 };
}

/** Marks the member's own notification read (keeps the first read time). Null if it isn't theirs. */
export function markRead(memberId: string, id: string) {
  return queryOne<NotificationRow>(
    `UPDATE notifications SET read_at = COALESCE(read_at, now())
     WHERE id = $1 AND member_id = $2
     RETURNING ${COLUMNS}`,
    [id, memberId],
  );
}

export async function markAllRead(memberId: string) {
  const rows = await queryRows<{ id: string }>(
    `UPDATE notifications SET read_at = now() WHERE member_id = $1 AND read_at IS NULL RETURNING id`,
    [memberId],
  );
  return rows.length;
}
