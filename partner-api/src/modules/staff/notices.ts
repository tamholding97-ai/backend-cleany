import { z } from "zod";
import { db, queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, staffRoute } from "@/middleware/route";

// The Team app's bell for a team member (their own notices: a job given to them or taken off them, moved or
// cancelled, a site visit, the customer's answer to their quotation; `data.bookingId` opens the job), and their
// installs for push (Firebase: the same notices, once it's connected).

const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30), before: z.string().datetime().optional() });

// GET /api/v1/staff/notices?limit&before -> { notices, unread, more }
export const listRoute = staffRoute(
  async ({ req, staff, locale }) => {
    const { limit, before } = parseQuery(req, listQuery);
    const rows = await queryRows<{ id: string; kind: string; title_en: string; title_ar: string; body_en: string; body_ar: string; data: unknown; read_at: Date | null; created_at: Date }>(
      `SELECT id, kind, title_en, title_ar, body_en, body_ar, data, read_at, created_at FROM staff_notices
        WHERE staff_id = $1 AND ($2::timestamptz IS NULL OR created_at < $2::timestamptz)
        ORDER BY created_at DESC LIMIT $3`,
      [staff.id, before ?? null, limit],
    );
    const unread = await queryOne<{ n: string }>(`SELECT count(*) AS n FROM staff_notices WHERE staff_id = $1 AND read_at IS NULL`, [staff.id]);
    return ok({
      notices: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        title: locale === "ar" ? r.title_ar : r.title_en,
        body: locale === "ar" ? r.body_ar : r.body_en,
        data: r.data,
        read: Boolean(r.read_at),
        createdAt: r.created_at.toISOString(),
      })),
      unread: Number(unread?.n ?? 0),
      more: rows.length === limit,
    });
  },
  { empty: { notices: [], unread: 0, more: false } },
);

// POST /api/v1/staff/notices/:id/read -> { id, unread } (one notice, e.g. the push the member tapped) · NOTICE_NOT_FOUND
export const readOneRoute = staffRoute<{ id: string }>(async ({ params, staff }) => {
  const r = /^[0-9a-f-]{36}$/i.test(params.id)
    ? await db.query(`UPDATE staff_notices SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND staff_id = $2`, [params.id, staff.id])
    : null;
  if (!r?.rowCount) throw new AppError("NOTICE_NOT_FOUND", "This notice doesn't exist");
  const unread = await queryOne<{ n: string }>(`SELECT count(*) AS n FROM staff_notices WHERE staff_id = $1 AND read_at IS NULL`, [staff.id]);
  return ok({ id: params.id, unread: Number(unread?.n ?? 0) });
});

// POST /api/v1/staff/notices/read-all -> { unread: 0 }
export const readAllRoute = staffRoute(async ({ staff }) => {
  await db.query(`UPDATE staff_notices SET read_at = now() WHERE staff_id = $1 AND read_at IS NULL`, [staff.id]);
  return ok({ unread: 0 });
});

const registerBody = z.object({ fcmToken: z.string().trim().min(20).max(4096).nullable().optional() });

// POST /api/v1/staff/devices/register { fcmToken } (X-Device-Id, X-Platform) -> { ok }
export const registerDeviceRoute = staffRoute(async ({ req, staff, client }) => {
  const body = await parseBody(req, registerBody);
  if (!client.deviceId || !client.platform) throw new AppError("INVALID_DEVICE_HEADERS", "Send X-Device-Id and X-Platform (android or ios)");
  const token = body.fcmToken ?? null;
  // A push token belongs to one install: the same token on another sign-in stops there
  if (token) await db.query(`UPDATE staff_devices SET is_active = false WHERE fcm_token = $1 AND NOT (staff_id = $2 AND device_id = $3)`, [token, staff.id, client.deviceId]);
  await db.query(
    `INSERT INTO staff_devices (staff_id, device_id, platform, app_version, locale, fcm_token, fcm_token_updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $6::text IS NULL THEN NULL ELSE now() END)
     ON CONFLICT (staff_id, device_id) DO UPDATE
       SET platform = EXCLUDED.platform, app_version = EXCLUDED.app_version, locale = EXCLUDED.locale,
           fcm_token = EXCLUDED.fcm_token, fcm_token_updated_at = EXCLUDED.fcm_token_updated_at,
           is_active = true, last_seen_at = now()`,
    [staff.id, client.deviceId, client.platform, client.appVersion, client.locale, token],
  );
  return ok({ ok: true });
});
