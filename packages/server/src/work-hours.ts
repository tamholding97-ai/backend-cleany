import { z } from "zod";
import { DAY_KEYS, readBooking, type DayKey } from "@cleany/rules/settings";
import { isDay, profileHours, workHoursValid, type WorkHours } from "@cleany/rules/team";
import type { Queryable } from "./db";
import { AppError } from "./errors";

// A company's own working hours (companies.work_hours): each weekday open from–to or closed, and dates with other
// hours or closed (holidays). Free times of day fit inside them and Cleany's service hours (@cleany/rules/team).
// Saving them also sets the simple hours customers read on the company's profile (no review needed: they're the
// company's own hours, not its description).

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
const hours = z.object({ from: time, to: time }).refine((h) => h.from < h.to, { message: "The hours end after they start", path: ["to"] });
const dayKey = z.enum(DAY_KEYS as [DayKey, ...DayKey[]]);

export const workHoursBody = z.object({
  week: z.record(dayKey, hours.nullable()),
  dates: z
    .record(z.string().refine(isDay, "Use YYYY-MM-DD"), hours.nullable())
    .refine((d) => Object.keys(d).length <= 200, "Up to 200 dates")
    .default({}),
});

/** The company's working hours, and Cleany's service hours for comparison (and as the starting point) */
export async function loadWorkHours(q: Queryable, companyId: string) {
  const { rows } = await q.query<{ work_hours: WorkHours; hours: { days?: string; from?: string; to?: string }; booking: unknown }>(
    `SELECT c.work_hours, c.hours, (SELECT value FROM platform_settings WHERE key = 'booking') AS booking FROM companies c WHERE c.id = $1`,
    [companyId],
  );
  const row = rows[0];
  if (!row) throw new AppError("COMPANY_NOT_FOUND", "This company doesn't exist");
  const service = readBooking(row.booking).hours;
  const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const saved = Object.keys(row.work_hours?.week ?? {}).length > 0;
  // Not set yet: the profile's simple hours (the application's), else Cleany's service hours
  const fromProfile = (d: DayKey): { from: string; to: string } | null => {
    const h = row.hours;
    if (!h?.from || !h?.to || !h.days) return service[d] ? { from: service[d]![0], to: service[d]![1] } : null;
    const open = h.days === "all_week" || (h.days === "sat_thu" ? d !== "fri" : d !== "fri" && d !== "sat");
    return open ? { from: h.from, to: h.to } : null;
  };
  return {
    /** Saved by the company (else a suggestion to start from) */
    saved,
    week: Object.fromEntries(DAY_KEYS.map((d) => [d, saved ? (row.work_hours.week?.[d] ?? null) : fromProfile(d)])),
    /** Dates from today on (older ones are kept) */
    dates: Object.fromEntries(Object.entries(row.work_hours?.dates ?? {}).filter(([d]) => d >= today).sort(([a], [b]) => a.localeCompare(b))),
    /** Cleany's service hours: free times never go outside them */
    service: Object.fromEntries(DAY_KEYS.map((d) => [d, service[d] ? { from: service[d]![0], to: service[d]![1] } : null])),
  };
}

/** Saves the working hours, and the profile's simple hours from them */
export async function saveWorkHours(q: Queryable, companyId: string, body: z.infer<typeof workHoursBody>) {
  const week = Object.fromEntries(DAY_KEYS.map((d) => [d, body.week[d] ?? null]));
  const value: WorkHours = { week, dates: body.dates };
  if (!workHoursValid(value)) throw new AppError("HOURS_INVALID", "Check the hours: each start before its end");
  if (!Object.values(week).some(Boolean)) throw new AppError("HOURS_INVALID", "Open on at least one day");
  const simple = profileHours(value);
  await q.query(
    `UPDATE companies SET work_hours = $2, hours = COALESCE($3::jsonb, hours),
            profile_changes = CASE WHEN profile_changes IS NULL THEN NULL ELSE profile_changes - 'hours' END
      WHERE id = $1`,
    [companyId, JSON.stringify(value), simple ? JSON.stringify(simple) : null],
  );
  return loadWorkHours(q, companyId);
}

/** The company's working hours as the availability rules read them (null when it has none of its own) */
export async function workHoursOf(q: Queryable, companyId: string): Promise<WorkHours | null> {
  const { rows } = await q.query<{ kind: string; work_hours: WorkHours }>(`SELECT kind, work_hours FROM companies WHERE id = $1`, [companyId]);
  const w = rows[0];
  // Cleany's own company sets them too, in its company dashboard (inside the service hours of Booking form & rates)
  return w && Object.keys(w.work_hours?.week ?? {}).length ? w.work_hours : null;
}
