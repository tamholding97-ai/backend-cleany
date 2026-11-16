import { NOTICE_TYPE_SQL } from "@cleany/rules/notices";
import { db, queryOne, queryRows, type Queryable } from "@/lib/db";
import type { BroadcastRow, NotificationContent, NotificationKind, NotificationTypeKey, NotificationTypeRow } from "./notifications.types";
import type { AudienceQuery, SendBroadcastBody } from "./notifications.validation";
import { SEGMENT_SQL } from "@/modules/members/member-segments";

// Suspended and deactivated members don't receive notifications
const CAN_RECEIVE = `m.status NOT IN ('suspended', 'deactivated', 'deleted')`;

/** Member m wants this type: the super admin has it on, and the member didn't turn it off (or can't) */
const WANTS = (typeParam: string) => `EXISTS (
  SELECT 1 FROM notification_types t WHERE t.key = ${typeParam} AND t.is_active
    AND (NOT t.member_can_turn_off
         OR COALESCE((SELECT s.enabled FROM member_notification_settings s WHERE s.member_id = m.id AND s.type_key = t.key), t.default_on)))`;

export async function memberWants(memberId: string, type: NotificationTypeKey) {
  const row = await queryOne<{ wants: boolean }>(`SELECT ${WANTS("$2")} AS wants FROM members m WHERE m.id = $1`, [memberId, type]);
  return Boolean(row?.wants);
}

const TYPE_SELECT = `
  SELECT t.key, t.name_en, t.name_ar, t.description_en, t.description_ar, t.is_active, t.member_can_turn_off, t.default_on,
         t.sort_order, t.updated_at, u.name AS updated_by_name,
         (SELECT count(*)::int FROM member_notification_settings s WHERE s.type_key = t.key AND NOT s.enabled) AS turned_off
  FROM notification_types t LEFT JOIN users u ON u.id = t.updated_by`;

export function listTypes() {
  return queryRows<NotificationTypeRow>(`${TYPE_SELECT} ORDER BY t.sort_order, t.key`);
}

export function findType(key: string) {
  return queryOne<NotificationTypeRow>(`${TYPE_SELECT} WHERE t.key = $1`, [key]);
}

const TYPE_COLUMNS: Record<string, string> = {
  isActive: "is_active",
  defaultOn: "default_on",
  nameEn: "name_en",
  nameAr: "name_ar",
  descriptionEn: "description_en",
  descriptionAr: "description_ar",
};

export async function updateType(key: string, changes: Record<string, unknown>, userId: string) {
  const sets: string[] = [];
  const values: unknown[] = [key, userId];
  for (const [field, value] of Object.entries(changes)) {
    if (value === undefined || !TYPE_COLUMNS[field]) continue;
    values.push(value);
    sets.push(`${TYPE_COLUMNS[field]} = $${values.length}`);
  }
  if (sets.length) await db.query(`UPDATE notification_types SET ${sets.join(", ")}, updated_by = $2, updated_at = now() WHERE key = $1`, values);
}

function audienceWhere(a: Pick<AudienceQuery, "audience" | "memberId" | "segment">, values: unknown[]) {
  const where = [CAN_RECEIVE];
  if (a.audience === "segment") where.push(`(${SEGMENT_SQL[a.segment!]})`);
  if (a.audience === "member") {
    values.push(a.memberId);
    where.push(`m.id = $${values.length}`);
  }
  return where.join(" AND ");
}

/** The audience, and how many of them want this type (the others are skipped). */
export async function countAudience(a: AudienceQuery) {
  const values: unknown[] = [a.type];
  const row = await queryOne<{ n: number; wanting: number }>(
    `SELECT count(*)::int AS n, count(*) FILTER (WHERE ${WANTS("$1")})::int AS wanting FROM members m WHERE ${audienceWhere(a, values)}`,
    values,
  );
  return { all: row?.n ?? 0, wanting: row?.wanting ?? 0 };
}

export function findMemberForAudience(id: string) {
  return queryOne<{ id: string; status: string }>(`SELECT id, status FROM members WHERE id = $1`, [id]);
}

/** One member's notification. With a dedupe key it is created once; returns null if it already existed. */
export async function insertNotification(
  input: { memberId: string; kind: NotificationKind; content: NotificationContent; dedupeKey?: string | null },
  q: Queryable = db,
) {
  const c = input.content;
  const row = await queryOne<{ id: string }>(
    `INSERT INTO notifications (member_id, kind, title_en, title_ar, body_en, body_ar, data, dedupe_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (member_id, dedupe_key) DO NOTHING
     RETURNING id`,
    [input.memberId, input.kind, c.titleEn, c.titleAr, c.bodyEn, c.bodyAr, JSON.stringify(c.data ?? {}), input.dedupeKey ?? null],
    q,
  );
  return row?.id ?? null;
}

export async function insertBroadcast(input: SendBroadcastBody, sentBy: string, q: Queryable) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO notification_broadcasts (title_en, title_ar, body_en, body_ar, audience, audience_member_id, sent_by, type_key, audience_segment)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [
      input.titleEn,
      input.titleAr,
      input.bodyEn,
      input.bodyAr,
      input.audience,
      input.audience === "member" ? input.memberId : null,
      sentBy,
      input.type,
      input.audience === "segment" ? input.segment : null,
    ],
    q,
  );
  return row!.id;
}

/** The kind of notification an admin message becomes (its type is the one chosen when sending) */
const BROADCAST_KIND: NotificationKind = "admin_message";

/**
 * Creates the broadcast's notification for every member in its audience who wants its type (the
 * others are counted as skipped); returns their ids.
 */
export async function insertBroadcastNotifications(broadcastId: string, input: SendBroadcastBody, q: Queryable) {
  const values: unknown[] = [broadcastId, input.titleEn, input.titleAr, input.bodyEn, input.bodyAr, input.type, BROADCAST_KIND];
  const where = audienceWhere(input, values);
  const rows = await queryRows<{ id: string }>(
    `INSERT INTO notifications (member_id, kind, title_en, title_ar, body_en, body_ar, data, broadcast_id)
     SELECT m.id, $7, $2, $3, $4, $5, jsonb_build_object('screen', 'notifications'), $1
     FROM members m WHERE ${where} AND ${WANTS("$6")}
     RETURNING id`,
    values,
    q,
  );
  const countValues: unknown[] = [];
  const audience = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM members m WHERE ${audienceWhere(input, countValues)}`, countValues, q);
  await q.query(`UPDATE notification_broadcasts SET recipients = $2, skipped = $3 WHERE id = $1`, [broadcastId, rows.length, (audience?.n ?? 0) - rows.length]);
  return rows.map((r) => r.id);
}

export interface DeliveryTarget {
  notification_id: string;
  device_row_id: string | null;
  fcm_token: string | null;
  locale: "en" | "ar" | null;
  kind: string;
  title_en: string;
  title_ar: string;
  body_en: string;
  body_ar: string;
  data: Record<string, string>;
  /** The member's unread notifications (the iPhone badge) */
  unread: number;
  /** The member's push switch for the notification's type (the app's Notifications settings) */
  push_on: boolean;
}

/** Each notification with each active device of its member (one row with nulls when there is none). */
export function findDeliveryTargets(notificationIds: string[]) {
  return queryRows<DeliveryTarget>(
    `SELECT n.id AS notification_id, d.id AS device_row_id, d.fcm_token, d.locale,
            n.kind, n.title_en, n.title_ar, n.body_en, n.body_ar, n.data,
            (SELECT count(*)::int FROM notifications u WHERE u.member_id = n.member_id AND u.read_at IS NULL) AS unread,
            COALESCE((SELECT s.push FROM member_notification_settings s WHERE s.member_id = n.member_id AND s.type_key = ${NOTICE_TYPE_SQL("n")}), true) AS push_on
     FROM notifications n
     JOIN members m ON m.id = n.member_id
     LEFT JOIN member_devices d ON d.member_id = n.member_id AND d.is_active AND d.fcm_token IS NOT NULL
       AND ${CAN_RECEIVE}
     WHERE n.id = ANY($1::uuid[])`,
    [notificationIds],
  );
}

export async function setPushResult(id: string, result: { status: string; sent: number; failed: number }) {
  await db.query(`UPDATE notifications SET push_status = $2, push_sent = $3, push_failed = $4, push_attempts = push_attempts + 1 WHERE id = $1`, [
    id,
    result.status,
    result.sent,
    result.failed,
  ]);
}

/** Firebase said the token is dead (app uninstalled): stop sending to that device. */
export async function markDeviceTokenInvalid(deviceRowId: string) {
  await db.query(
    `UPDATE member_devices SET is_active = false, inactive_reason = 'token_invalid', inactive_at = now() WHERE id = $1 AND is_active`,
    [deviceRowId],
  );
}

export async function finishBroadcast(id: string, s: { pushed: number; failed: number; noDevice: number }) {
  await db.query(
    `UPDATE notification_broadcasts SET status = 'done', pushed = $2, push_failed = $3, no_device = $4, finished_at = now() WHERE id = $1`,
    [id, s.pushed, s.failed, s.noDevice],
  );
}

const BROADCAST_SELECT = `
  SELECT b.*, nt.name_en AS type_name_en, nt.name_ar AS type_name_ar,
         m.name AS member_name, m.email AS member_email, u.name AS sent_by_name
  FROM notification_broadcasts b
  JOIN notification_types nt ON nt.key = b.type_key
  LEFT JOIN members m ON m.id = b.audience_member_id
  LEFT JOIN users u ON u.id = b.sent_by`;

export async function listBroadcasts(page: number, pageSize: number) {
  const total = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM notification_broadcasts`);
  const rows = await queryRows<BroadcastRow>(`${BROADCAST_SELECT} ORDER BY b.created_at DESC, b.id LIMIT $1 OFFSET $2`, [
    pageSize,
    (page - 1) * pageSize,
  ]);
  return { rows, total: total?.n ?? 0 };
}

export function findBroadcast(id: string) {
  return queryOne<BroadcastRow>(`${BROADCAST_SELECT} WHERE b.id = $1`, [id]);
}

/**
 * Pushes to try again: failed ones (all devices failed, e.g. a network error) and stuck ones (still
 * pending 10 minutes on: the server restarted while sending), created in the last 6 hours, fewer than
 * 3 attempts so far.
 */
/** The customer notices written by the other APIs (bookings, the Shop…), not pushed yet: sent within a minute */
export async function findNewPushes() {
  const rows = await queryRows<{ id: string }>(
    `SELECT id FROM notifications
     WHERE push_status = 'pending' AND push_attempts = 0 AND created_at > now() - interval '6 hours' AND created_at < now() - interval '20 seconds'
     ORDER BY created_at LIMIT 500`,
  );
  return rows.map((r) => r.id);
}

export async function findPushRetries() {
  const rows = await queryRows<{ id: string }>(
    `SELECT id FROM notifications
     WHERE created_at > now() - interval '6 hours' AND push_attempts < 3
       AND (push_status = 'failed' OR (push_status = 'pending' AND created_at < now() - interval '10 minutes'))
     ORDER BY created_at LIMIT 500`,
  );
  return rows.map((r) => r.id);
}

/** A member's devices that can get pushes (for a test push). */
export function findMemberPushDevices(memberId: string) {
  return queryRows<{ id: string; platform: string; os_version: string | null; app_version: string | null; fcm_token: string; last_seen_at: Date; locale: string | null }>(
    `SELECT d.id, d.platform, d.os_version, d.app_version, d.fcm_token, d.last_seen_at, d.locale
     FROM member_devices d JOIN members m ON m.id = d.member_id
     WHERE d.member_id = $1 AND d.is_active AND d.fcm_token IS NOT NULL AND ${CAN_RECEIVE}
     ORDER BY d.last_seen_at DESC`,
    [memberId],
  );
}

/** Who an email copy goes to: the member (signed-in states only), the support address, and whether members may turn this type off. */
export function findEmailTarget(notificationId: string, typeKey: NotificationTypeKey) {
  return queryOne<{ email: string | null; name: string | null; status: string; support_email: string | null; can_turn_off: boolean; email_on: boolean }>(
    `SELECT m.email, m.name, m.status, (SELECT email FROM support_contact WHERE id = 1) AS support_email,
            COALESCE((SELECT t.member_can_turn_off FROM notification_types t WHERE t.key = $2), false) AS can_turn_off,
            COALESCE((SELECT s.email FROM member_notification_settings s WHERE s.member_id = n.member_id AND s.type_key = $2), true) AS email_on
     FROM notifications n JOIN members m ON m.id = n.member_id WHERE n.id = $1`,
    [notificationId, typeKey],
  );
}

export async function setEmailResult(notificationId: string, status: "sent" | "failed" | "no_email" | "not_configured" | "skipped" | "off") {
  await db.query(`UPDATE notifications SET email_status = $2, emailed_at = CASE WHEN $2 = 'sent' THEN now() END WHERE id = $1`, [notificationId, status]);
}
