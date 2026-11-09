import { z } from "zod";
import { SUPPORT_EMAIL, APP_NAME } from "@/config/brand";
import { SUPER_ADMIN_ROLE } from "@/config/constants";
import { audit, diff } from "@/lib/audit";
import { queryOne } from "@/lib/db";
import { Errors } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { email } from "@/utils/validation";

// Settings (one row): the organization's name and support email, the dashboard's default language,
// how long an admin stays signed in, and whether every admin must use two-step verification (only
// the super admin changes that). Maintenance mode lives in the same row (modules/maintenance).

interface Row {
  organization_name: string;
  support_email: string;
  default_locale: "en" | "ar";
  session_timeout_minutes: number;
  require_admin_two_factor: boolean;
  updated_at: Date;
  updated_by_name: string | null;
}

const present = (r: Row | null) => ({
  organizationName: r?.organization_name ?? APP_NAME.en,
  supportEmail: r?.support_email ?? SUPPORT_EMAIL,
  defaultLocale: r?.default_locale ?? "en",
  sessionTimeoutMinutes: r?.session_timeout_minutes ?? 480,
  /** Every admin must turn on two-step verification (asked at their next sign-in) */
  requireAdminTwoFactor: r?.require_admin_two_factor ?? false,
  updatedAt: r?.updated_at.toISOString() ?? null,
  updatedBy: r?.updated_by_name ?? null,
});

const find = () =>
  queryOne<Row>(
    `SELECT s.organization_name, s.support_email, s.default_locale, s.session_timeout_minutes, s.require_admin_two_factor, s.updated_at, u.name AS updated_by_name
     FROM settings s LEFT JOIN users u ON u.id = s.updated_by WHERE s.id = 1`,
  );

export async function getSettings() {
  return present(await find());
}

const body = z.object({
  organizationName: z.string().trim().min(2, "Organization name is required").max(120),
  supportEmail: email,
  defaultLocale: z.enum(["en", "ar"]),
  sessionTimeoutMinutes: z.coerce.number().int().min(15).max(1440),
  requireAdminTwoFactor: z.boolean().optional(),
});

// GET /api/v1/settings
export const get = route(async () => ok(await getSettings()), { permission: "settings.view" });

// PUT /api/v1/settings  { organizationName, supportEmail, defaultLocale, sessionTimeoutMinutes, requireAdminTwoFactor? }
// requireAdminTwoFactor: super admin only (others leave it as it is)
export const update = route(
  async ({ req, user }) => {
    const input = await parseBody(req, body);
    const before = await getSettings();
    if (input.requireAdminTwoFactor !== undefined && input.requireAdminTwoFactor !== before.requireAdminTwoFactor && user.role_key !== SUPER_ADMIN_ROLE) {
      throw Errors.permissionDenied();
    }
    const requireTwoFactor = input.requireAdminTwoFactor ?? before.requireAdminTwoFactor;
    await queryOne(
      `INSERT INTO settings (id, organization_name, support_email, default_locale, session_timeout_minutes, require_admin_two_factor, updated_by)
       VALUES (1, $1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET organization_name = EXCLUDED.organization_name, support_email = EXCLUDED.support_email,
         default_locale = EXCLUDED.default_locale, session_timeout_minutes = EXCLUDED.session_timeout_minutes,
         require_admin_two_factor = EXCLUDED.require_admin_two_factor, updated_by = EXCLUDED.updated_by`,
      [input.organizationName, input.supportEmail, input.defaultLocale, input.sessionTimeoutMinutes, requireTwoFactor, user.id],
    );
    const after = { ...input, requireAdminTwoFactor: requireTwoFactor };
    await audit(req, user.id, {
      action: "settings.update",
      entityType: "settings",
      changes: diff(before, after, ["organizationName", "supportEmail", "defaultLocale", "sessionTimeoutMinutes", "requireAdminTwoFactor"]),
    });
    return ok(await getSettings());
  },
  { permission: "settings.manage" },
);
