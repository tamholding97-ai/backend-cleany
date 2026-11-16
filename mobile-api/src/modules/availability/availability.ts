import { z } from "zod";
import { readBooking, readDiscounts } from "@cleany/rules/settings";
import { addDays, dayKey, dayWindows, isDay, nextFreeTimes, qatarDay, qatarTime } from "@cleany/rules/team";
import { availabilityInputs } from "@cleany/server/team";
import { db, queryOne, queryRows } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { hitRateLimit } from "@/lib/rate-limit";
import { ok } from "@/lib/response";
import { parseQuery, publicRoute } from "@/middleware/route";
import { estimateFor } from "@/modules/catalog/catalog";
import { checkArea } from "./area";

// The free times of day, for the booking form's schedule step and the Next free times pop-up (guests too): for one
// company (Cleany by default), a visit of these services, hours and team size, the times of day a team can take,
// day by day, and the next free ones. The rules are @cleany/rules/team (shifts, days off, skills, jobs and site
// visits with 30 minutes of travel, the lead time, the service hours and closed days); the company confirms the
// exact arrival time when it accepts. With the customer's area (or saved address) a company that doesn't work there
// answers AREA_NOT_SERVED at once. With the form's answers (rooms, bathrooms, size, workers, hours per service) the
// visit's hours and team are worked out here, as POST /estimate does. A time of day with the quiet-morning discount
// has its `promo`.

const list = z
  .string()
  .optional()
  .transform((v) => (v ? [...new Set(v.split(",").map((s) => s.trim()).filter(Boolean))].slice(0, 10) : []));
const blank = (v: unknown) => (v === "" || v === null ? undefined : v);

const availabilityQuery = z.object({
  company: z.string().uuid().optional(),
  types: list,
  /** The visit's hours and team, when the form's answers aren't sent (2 hours, 1 person by default) */
  hours: z.coerce.number().min(0.5).max(12).optional(),
  teamSize: z.coerce.number().int().min(1).max(10).optional(),
  /** immediate: no `promo` (the morning offer is for Scheduled visits only, as POST /bookings prices them) */
  bookingType: z.preprocess(blank, z.enum(["scheduled", "immediate"]).optional()),
  /** The same as POST /estimate's: "auto" or 1–5 (teamSize is its older name) */
  workers: z.preprocess(blank, z.union([z.literal("auto"), z.coerce.number().int().min(1).max(5)]).optional()),
  rooms: z.preprocess(blank, z.coerce.number().int().min(0).max(50).optional()),
  bathrooms: z.preprocess(blank, z.coerce.number().int().min(0).max(50).optional()),
  size: z.preprocess(blank, z.coerce.number().min(0).max(100_000).optional()),
  /** Hours the customer chose per service: res_regular:3,deep_home:2 */
  typeHours: z.preprocess(
    blank,
    z
      .string()
      .max(300)
      .transform((v, ctx) => {
        const out: Record<string, number> = {};
        for (const part of v.split(",").map((x) => x.trim()).filter(Boolean)) {
          const [k, h] = part.split(":");
          const n = Number(h);
          if (!k || !Number.isFinite(n) || n < 1 || n > 8) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "typeHours: service:hours (1–8), separated by commas" });
            return z.NEVER;
          }
          out[k.trim()] = n;
        }
        return out;
      })
      .optional(),
  ),
  /** The customer's area, or one of their saved addresses (signed in) */
  area: z.preprocess(blank, z.string().trim().max(60).optional()),
  addressId: z.preprocess(blank, z.string().uuid().optional()),
  from: z.string().refine(isDay, "Use YYYY-MM-DD").optional(),
  days: z.coerce.number().int().min(1).max(31).default(7),
});

// GET /api/v1/availability?company=&types=res_regular,deep_home&rooms=3&bathrooms=2&workers=auto&area=al_sadd&from=YYYY-MM-DD&days=7
//   (or hours=3&teamSize=2 instead of the form's answers)
//   -> { companyId, need: { hours, teamSize }, days: [{ day, windows: [{ k, from, to, ok, reason, start, promo }] }], next: [{ day, k, start }] (up to 4) }
export const availabilityRoute = publicRoute(async ({ req, ip }) => {
  if (hitRateLimit(`availability:${ip}`, 120, 60_000)) throw Errors.tooManyAttempts();
  const q = parseQuery(req, availabilityQuery);
  const company = await queryOne<{ id: string; areas: string[] }>(
    q.company
      ? `SELECT id, areas FROM companies WHERE id = $1 AND deleted_at IS NULL AND (kind = 'cleany' OR (partner_status = 'active' AND account_status = 'active'))`
      : `SELECT id, areas FROM companies WHERE kind = 'cleany' AND deleted_at IS NULL LIMIT 1`,
    q.company ? [q.company] : [],
  );
  if (!company) throw new AppError("COMPANY_NOT_FOUND", "This company doesn't take bookings");
  await checkArea(req, company.areas, q.area, q.addressId);
  let category: string | null = null;
  if (q.types.length) {
    const known = await queryRows<{ key: string; category_key: string }>(
      `SELECT t.key, c.key AS category_key FROM service_types t JOIN service_categories c ON c.id = t.category_id WHERE t.key = ANY($1::text[]) AND t.is_active`,
      [q.types],
    );
    if (known.length !== q.types.length) throw new AppError("SERVICE_NOT_FOUND", "One of these services isn't in the catalogue");
    category = new Set(known.map((k) => k.category_key)).size === 1 ? known[0].category_key : null;
  }

  // The visit's hours and team: from the form's answers (as the estimate works them out), else as given
  const answers = q.rooms !== undefined || q.bathrooms !== undefined || q.size !== undefined || q.typeHours !== undefined;
  let need = { hours: q.hours ?? 2, teamSize: q.teamSize ?? (typeof q.workers === "number" ? q.workers : 1) };
  if (answers && category && q.types.length) {
    const est = await estimateFor(
      {
        companyId: company.id,
        category,
        types: q.types,
        rooms: q.rooms ?? 0,
        bathrooms: q.bathrooms ?? 0,
        size: q.size ?? 0,
        workers: q.workers ?? "auto",
        hours: q.typeHours ?? {},
        materials: "company",
        date: null,
        window: null,
        wantsQuote: false,
      },
      null,
    );
    if (est.result.hours > 0) need = { hours: est.result.hours, teamSize: Math.max(1, est.result.workers) };
  }

  const settings = await queryRows<{ key: string; value: unknown }>(`SELECT key, value FROM platform_settings WHERE key IN ('booking', 'discounts')`);
  const booking = readBooking(settings.find((r) => r.key === "booking")?.value ?? null);
  const discounts = readDiscounts(settings.find((r) => r.key === "discounts")?.value ?? null);
  const morning = discounts.morning;
  /** The quiet-morning discount on that day's time of day, or null */
  const promo = (day: string, k: string) => (q.bookingType !== "immediate" && morning.enabled && morning.window === k && morning.days.includes(dayKey(day)) ? { kind: "morning", pct: morning.pct } : null);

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
  const base = { settings: booking, closedDays: closed.map((c) => c.day), members, busy, holds, workHours, need: { types: q.types, hours: need.hours, teamSize: need.teamSize }, now };
  return ok({
    companyId: company.id,
    /** The visit these times are for: its hours on site and the team */
    need,
    days: days.map((day) => ({ day, windows: dayWindows({ ...base, day }).map((w) => ({ ...w, promo: promo(day, w.k) })) })),
    next: nextFreeTimes({ ...base, fromDay: today, days: lookAhead }),
  });
});
