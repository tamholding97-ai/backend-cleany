import type { Locale } from "@/config/constants";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";

// The app's Notifications settings: one switch per type the super admin has on and members may turn
// off (New Deals & Offers, Expiring Savings, Partner News...). Types members can't turn off (account,
// announcements) aren't listed; switched-off types (by the super admin) aren't either.

interface SettingRow {
  key: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  enabled: boolean;
}

function listSettings(memberId: string) {
  return queryRows<SettingRow>(
    `SELECT t.key, t.name_en, t.name_ar, t.description_en, t.description_ar, COALESCE(s.enabled, t.default_on) AS enabled
     FROM notification_types t
     LEFT JOIN member_notification_settings s ON s.type_key = t.key AND s.member_id = $1
     WHERE t.is_active AND t.member_can_turn_off
     ORDER BY t.sort_order, t.key`,
    [memberId],
  );
}

/** GET /notifications/settings: { items: [{ key, title, description, enabled }] } */
export async function getNotificationSettings(memberId: string, locale: Locale) {
  const rows = await listSettings(memberId);
  return {
    items: rows.map((r) => ({
      key: r.key,
      title: locale === "ar" ? r.name_ar || r.name_en : r.name_en,
      description: locale === "ar" ? r.description_ar || r.description_en : r.description_en,
      enabled: r.enabled,
    })),
  };
}

/** PATCH /notifications/settings { key, enabled }: the member's switch for one type; answers the whole list. */
export async function setNotificationSetting(memberId: string, key: string, enabled: boolean, locale: Locale) {
  const type = await queryOne<{ ok: boolean }>(`SELECT is_active AND member_can_turn_off AS ok FROM notification_types WHERE key = $1`, [key]);
  if (!type?.ok) throw new AppError("NOTIFICATION_TYPE_NOT_FOUND", "This notification setting isn't available");
  await queryRows(
    `INSERT INTO member_notification_settings (member_id, type_key, enabled) VALUES ($1, $2, $3)
     ON CONFLICT (member_id, type_key) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now()`,
    [memberId, key, enabled],
  );
  return getNotificationSettings(memberId, locale);
}
