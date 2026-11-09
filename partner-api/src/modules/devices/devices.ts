import { z } from "zod";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";

// The Team app's installs, for push notifications (FCM). The app sends X-Device-Id and X-Platform with
// every request and registers its push token after sign-in and whenever it changes.

const registerBody = z.object({ fcmToken: z.string().trim().min(20).max(4096).nullable().optional() });

// POST /api/v1/devices/register { fcmToken } -> { ok }
export const registerDeviceRoute = route(async ({ req, user, client }) => {
  const body = await parseBody(req, registerBody);
  if (!client.deviceId || !client.platform) throw new AppError("INVALID_DEVICE_HEADERS", "Send X-Device-Id and X-Platform (android or ios)");
  const token = body.fcmToken ?? null;
  // A push token belongs to one install: the same token on another login stops there
  if (token) await db.query(`UPDATE company_user_devices SET is_active = false WHERE fcm_token = $1 AND NOT (company_user_id = $2 AND device_id = $3)`, [token, user.id, client.deviceId]);
  await db.query(
    `INSERT INTO company_user_devices (company_user_id, device_id, platform, app_version, locale, fcm_token, fcm_token_updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $6::text IS NULL THEN NULL ELSE now() END)
     ON CONFLICT (company_user_id, device_id) DO UPDATE
       SET platform = EXCLUDED.platform, app_version = EXCLUDED.app_version, locale = EXCLUDED.locale,
           fcm_token = EXCLUDED.fcm_token, fcm_token_updated_at = EXCLUDED.fcm_token_updated_at,
           is_active = true, last_seen_at = now()`,
    [user.id, client.deviceId, client.platform, client.appVersion, client.locale, token],
  );
  return ok({ ok: true });
});
