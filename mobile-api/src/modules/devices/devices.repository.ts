import { db, queryOne, queryRows, type Queryable } from "@/lib/db";
import type { DeviceRow } from "./devices.types";

const COLUMNS = `id, member_id, device_id, platform, locale, app_version, (fcm_token IS NOT NULL) AS has_fcm_token,
                 last_seen_at, created_at`;

/**
 * Saves the device and its FCM token for this member (one row per member + device: re-registering
 * updates it). An FCM token belongs to one app install, so any other active row holding it (another
 * member who used this phone, or an old install) is marked inactive first; so is another member's
 * row for this same device id. Nothing is deleted.
 */
export async function upsertDevice(
  input: {
    memberId: string;
    deviceId: string;
    platform: "android" | "ios";
    locale: "en" | "ar" | null;
    appVersion: string | null;
    fcmToken: string;
  },
  q: Queryable,
) {
  // Registrations of the same token run one at a time
  await q.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [input.fcmToken]);
  await q.query(
    `UPDATE member_devices
     SET is_active = false, inactive_reason = 'token_moved', inactive_at = now()
     WHERE is_active
       AND NOT (member_id = $1 AND device_id = $2)
       AND (fcm_token = $3 OR (device_id = $2 AND member_id <> $1))`,
    [input.memberId, input.deviceId, input.fcmToken],
  );
  return (await queryOne<DeviceRow>(
    `INSERT INTO member_devices (member_id, device_id, platform, locale, app_version, fcm_token, fcm_token_updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (member_id, device_id) DO UPDATE SET
       platform = EXCLUDED.platform,
       locale = COALESCE(EXCLUDED.locale, member_devices.locale),
       app_version = COALESCE(EXCLUDED.app_version, member_devices.app_version),
       fcm_token_updated_at = CASE WHEN member_devices.fcm_token IS DISTINCT FROM EXCLUDED.fcm_token
                                   THEN now() ELSE member_devices.fcm_token_updated_at END,
       fcm_token = EXCLUDED.fcm_token,
       is_active = true, inactive_reason = NULL, inactive_at = NULL,
       last_seen_at = now()
     RETURNING ${COLUMNS}, (xmax = 0) AS inserted`,
    [input.memberId, input.deviceId, input.platform, input.locale, input.appVersion, input.fcmToken],
    q,
  ))!;
}

/** The member's active devices, most recently seen first. */
export function listActiveDevices(memberId: string) {
  return queryRows<DeviceRow>(
    `SELECT ${COLUMNS} FROM member_devices WHERE member_id = $1 AND is_active ORDER BY last_seen_at DESC`,
    [memberId],
  );
}

/**
 * On a signed-in request with X-Device-Id: records that the device was seen and keeps its app
 * version and language current. Writes only when one changed or the last write is 5+ minutes old.
 */
export async function touchDevice(memberId: string, device: { deviceId: string; appVersion: string | null; locale: "en" | "ar" | null }) {
  await db.query(
    `UPDATE member_devices
     SET last_seen_at = now(),
         app_version = COALESCE($3, app_version),
         locale = COALESCE($4, locale)
     WHERE member_id = $1 AND device_id = $2 AND is_active
       AND (last_seen_at < now() - interval '5 minutes'
            OR app_version IS DISTINCT FROM COALESCE($3, app_version)
            OR locale IS DISTINCT FROM COALESCE($4, locale))`,
    [memberId, device.deviceId, device.appVersion, device.locale],
  );
}

/** Stop sending to the member's devices (sign-out), optionally except one. */
export async function deactivateMemberDevices(
  memberId: string,
  reason: "logout" | "signed_out" | "account_closed",
  q: Queryable,
  only: { deviceId?: string | null; exceptDeviceId?: string | null } = {},
) {
  await q.query(
    `UPDATE member_devices SET is_active = false, inactive_reason = $2, inactive_at = now()
     WHERE member_id = $1 AND is_active
       AND ($3::text IS NULL OR device_id = $3)
       AND ($4::text IS NULL OR device_id <> $4)`,
    [memberId, reason, only.deviceId ?? null, only.exceptDeviceId ?? null],
  );
}
