import { z } from "zod";
import { SUPER_ADMIN_ROLE } from "@/config/constants";
import { audit } from "@/lib/audit";
import { queryOne } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";

// Maintenance mode (Super Admin -> Maintenance): while on, the Mobile API answers every request with
// MAINTENANCE and the team's message (the app shows a "back soon" screen); the version check, legal
// pages and error reports still work. The dashboard keeps working. Optional end time: it turns off by
// itself then. The Mobile API reads it every 15 seconds.

interface Row {
  maintenance_enabled: boolean;
  maintenance_message_en: string | null;
  maintenance_message_ar: string | null;
  maintenance_until: Date | null;
  maintenance_changed_at: Date | null;
  changed_by_name: string | null;
}

async function current() {
  const r = await queryOne<Row>(
    `SELECT s.maintenance_enabled, s.maintenance_message_en, s.maintenance_message_ar, s.maintenance_until, s.maintenance_changed_at, u.name AS changed_by_name
     FROM settings s LEFT JOIN users u ON u.id = s.maintenance_changed_by WHERE s.id = 1`,
  );
  const ended = Boolean(r?.maintenance_until && r.maintenance_until <= new Date());
  return {
    /** On now (switched on, and its end time, if any, hasn't passed) */
    active: Boolean(r?.maintenance_enabled) && !ended,
    enabled: Boolean(r?.maintenance_enabled),
    messageEn: r?.maintenance_message_en ?? null,
    messageAr: r?.maintenance_message_ar ?? null,
    until: r?.maintenance_until?.toISOString() ?? null,
    changedAt: r?.maintenance_changed_at?.toISOString() ?? null,
    changedBy: r?.changed_by_name ?? null,
  };
}

const superAdminOnly = (role: string | null) => {
  if (role !== SUPER_ADMIN_ROLE) throw Errors.permissionDenied();
};

const body = z.object({
  enabled: z.boolean(),
  messageEn: z.string().trim().max(300).nullable().optional(),
  messageAr: z.string().trim().max(300).nullable().optional(),
  /** ISO date-time; null: until switched off */
  until: z.string().datetime({ offset: true }).nullable().optional(),
});

// GET /api/v1/maintenance -> { active, enabled, messageEn, messageAr, until, changedAt, changedBy }
export const getRoute = route(async ({ user }) => {
  superAdminOnly(user.role_key);
  return ok(await current());
});

// PUT /api/v1/maintenance { enabled, messageEn?, messageAr?, until? } -> the same as GET
export const setRoute = route(async ({ req, user }) => {
  superAdminOnly(user.role_key);
  const b = await parseBody(req, body);
  if (b.enabled && b.until && new Date(b.until) <= new Date()) throw new AppError("VALIDATION_ERROR", "The end time must be in the future");
  await queryOne(
    `UPDATE settings SET maintenance_enabled = $1, maintenance_message_en = $2, maintenance_message_ar = $3, maintenance_until = $4,
            maintenance_changed_by = $5, maintenance_changed_at = now() WHERE id = 1`,
    [b.enabled, b.messageEn || null, b.messageAr || null, b.enabled ? (b.until ?? null) : null, user.id],
  );
  await audit(req, user.id, { action: b.enabled ? "maintenance.on" : "maintenance.off", entityType: "settings", summary: b.enabled ? (b.messageEn ?? null) : null });
  return ok(await current());
});
