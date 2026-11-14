import { EMAILED_TYPES } from "@cleany/rules/notices";
import type { Locale } from "@/config/constants";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";

// The app's Notifications settings: every type the super admin has on (switched-off types aren't listed), each with its
// group and icon. Cleany's own (bookings, shop orders, support) and the account's are always on (`locked`: no switch to
// turn them off); the others (Offers & news...) have one. Per type, the member also chooses the channels: push, and email
// for the types that send an email copy (`email` null: that type isn't emailed). The bell always has them all. SMS isn't
// used for notices.

interface SettingRow {
  key: string;
  grp: string;
  icon: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  locked: boolean;
  enabled: boolean;
  push: boolean;
  email: boolean;
}

function listSettings(memberId: string) {
  return queryRows<SettingRow>(
    `SELECT t.key, t.grp, t.icon, t.name_en, t.name_ar, t.description_en, t.description_ar, NOT t.member_can_turn_off AS locked,
            (NOT t.member_can_turn_off OR COALESCE(s.enabled, t.default_on)) AS enabled,
            COALESCE(s.push, true) AS push, COALESCE(s.email, true) AS email
     FROM notification_types t
     LEFT JOIN member_notification_settings s ON s.type_key = t.key AND s.member_id = $1
     WHERE t.is_active
     ORDER BY t.sort_order, t.key`,
    [memberId],
  );
}

/** GET /notifications/settings: { items: [{ key, group, icon, title, description, enabled, locked, channels: { push, email } }], channels } */
export async function getNotificationSettings(memberId: string, locale: Locale) {
  const rows = await listSettings(memberId);
  return {
    items: rows.map((r) => ({
      key: r.key,
      /** bookings · shop · support · offers · account */
      group: r.grp,
      icon: r.icon,
      title: locale === "ar" ? r.name_ar || r.name_en : r.name_en,
      description: locale === "ar" ? r.description_ar || r.description_en : r.description_en,
      enabled: r.enabled,
      /** Always on (no switch): the member's own bookings, orders, support requests and account */
      locked: r.locked,
      /** How it reaches the member besides the bell; email null: this type isn't emailed */
      channels: { push: r.push, email: (EMAILED_TYPES as readonly string[]).includes(r.key) ? r.email : null },
    })),
    /** The channels there are (SMS isn't used for notices) */
    channels: ["push", "email"],
  };
}

/**
 * PATCH /notifications/settings { key, enabled?, channels?: { push?, email? } }: the member's switches for one type;
 * answers the whole list. An always-on type can't be turned off (its channels can be chosen).
 */
export async function setNotificationSetting(
  memberId: string,
  body: { key: string; enabled?: boolean; channels?: { push?: boolean; email?: boolean } },
  locale: Locale,
) {
  const type = await queryOne<{ is_active: boolean; locked: boolean }>(
    `SELECT is_active, NOT member_can_turn_off AS locked FROM notification_types WHERE key = $1`,
    [body.key],
  );
  if (!type?.is_active) throw new AppError("NOTIFICATION_TYPE_NOT_FOUND", "This notification setting isn't available");
  if (type.locked && body.enabled === false) throw new AppError("NOTIFICATION_TYPE_LOCKED", "These notifications are always on");
  await queryRows(
    `INSERT INTO member_notification_settings (member_id, type_key, enabled, push, email)
     SELECT $1, t.key, COALESCE($3, t.default_on), $4, $5 FROM notification_types t WHERE t.key = $2
     ON CONFLICT (member_id, type_key) DO UPDATE SET
       enabled = COALESCE($3, member_notification_settings.enabled),
       push = COALESCE($4, member_notification_settings.push),
       email = COALESCE($5, member_notification_settings.email),
       updated_at = now()`,
    [memberId, body.key, type.locked ? null : (body.enabled ?? null), body.channels?.push ?? null, body.channels?.email ?? null],
  );
  return getNotificationSettings(memberId, locale);
}
