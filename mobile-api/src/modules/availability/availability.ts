import { z } from "zod";
import { readBooking } from "@cleany/rules/settings";
import { addDays, dayWindows, isDay, nextFreeTimes, qatarDay, qatarTime } from "@cleany/rules/team";
import { availabilityInputs } from "@cleany/server/team";
import { db, queryOne, queryRows } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { hitRateLimit } from "@/lib/rate-limit";
import { ok } from "@/lib/response";
import { parseQuery, publicRoute } from "@/middleware/route";

// The free times of day, for the booking form's schedule step and the Next free times pop-up (guests too): for one
// company (Cleany by default), a visit of these services, hours and team size, the times of day a team can take,
// day by day, and the next free ones. The rules are @cleany/rules/team (shifts, days off, skills, jobs and site
// visits with 30 minutes of travel, the lead time, the service hours and closed days); the company confirms the
// exact arrival time when it accepts. (Bookings not yet given a team are counted once Bookings is built.)

const list = z
  .string()
  .optional()
  .transform((v) => (v ? [...new Set(v.split(",").map((s) => s.trim()).filter(Boolean))].slice(0, 10) : []));

const availabilityQuery = z.object({
  company: z.string().uuid().optional(),
  types: list,
  hours: z.coerce.number().min(0.5).max(12).default(2),
  teamSize: z.coerce.number().int().min(1).max(10).default(1),
  from: z.string().refine(isDay, "Use YYYY-MM-DD").optional(),
  days: z.coerce.number().int().min(1).max(31).default(7),
});

// GET /api/v1/availability?company=&types=res_regular,deep_home&hours=3&teamSize=2&from=YYYY-MM-DD&days=7
//   -> { companyId, days: [{ day, windows: [{ k, from, to, ok, reason, start }] }], next: [{ day, k, start }] (up to 4) }
export const availabilityRoute = publicRoute(async ({ req, ip }) => {
  if (hitRateLimit(`availability:${ip}`, 120, 60_000)) throw Errors.tooManyAttempts();
  const q = parseQuery(req, availabilityQuery);
  const company = await queryOne<{ id: string }>(
    q.company
      ? `SELECT id FROM companies WHERE id = $1 AND deleted_at IS NULL AND (kind = 'cleany' OR (partner_status = 'active' AND account_status = 'active'))`
      : `SELECT id FROM companies WHERE kind = 'cleany' AND deleted_at IS NULL LIMIT 1`,
    q.company ? [q.company] : [],
  );
  if (!company) throw new AppError("COMPANY_NOT_FOUND", "This company doesn't take bookings");
  if (q.types.length) {
    const known = await queryRows<{ key: string }>(`SELECT key FROM service_types WHERE key = ANY($1::text[]) AND is_active`, [q.types]);
    if (known.length !== q.types.length) throw new AppError("SERVICE_NOT_FOUND", "One of these services isn't in the catalogue");
  }

  const booking = readBooking((await queryOne<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'booking'`))?.value ?? null);
  const now = new Date();
  const today = qatarDay(now);
  const from = q.from && q.from > today ? q.from : today;
  const last = addDays(today, booking.daysAhead);
  const days = Array.from({ length: q.days }, (_, i) => addDays(from, i)).filter((d) => d <= last);
  // The next free times look ahead up to two weeks (within the booking window)
  const lookAhead = Math.min(14, booking.daysAhead + 1);
  const until = addDays(today, Math.max(lookAhead, 0));
  const end = [days.at(-1) ?? from, until].sort().at(-1)!;

  const closed = await queryRows<{ day: string }>(`SELECT to_char(day, 'YYYY-MM-DD') AS day FROM service_closed_days WHERE day BETWEEN $1::date AND $2::date`, [today, end]);
  const { members, busy, holds, workHours } = await availabilityInputs(db, company.id, qatarTime(today, "00:00"), qatarTime(addDays(end, 1), "00:00"));
  const base = { settings: booking, closedDays: closed.map((c) => c.day), members, busy, holds, workHours, need: { types: q.types, hours: q.hours, teamSize: q.teamSize }, now };
  return ok({
    companyId: company.id,
    days: days.map((day) => ({ day, windows: dayWindows({ ...base, day }) })),
    next: nextFreeTimes({ ...base, fromDay: today, days: lookAhead }),
  });
});
