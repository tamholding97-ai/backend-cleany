import { z } from "zod";
import { priceVisit, type CompanyPrice, type TimeModel } from "@cleany/rules/pricing";
import {
  DAY_KEYS,
  WINDOW_KEYS,
  estimateRules,
  readBooking,
  readDiscounts,
  writeBooking,
  writeDiscounts,
  type BookingSettings,
} from "@cleany/rules/settings";
import { audit, diff } from "@/lib/audit";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";

// Services & pricing -> Booking form & rates (the rules every company's prices go through), Offers & discounts,
// and the hours of Areas & hours. All in platform_settings (booking, discounts); the price calculator is
// @cleany/rules/pricing, the same one the app and the website use.

async function readSetting(key: string) {
  return (await queryOne<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = $1`, [key]))?.value ?? null;
}
async function writeSetting(key: string, value: unknown, userId: string) {
  await queryOne(
    `INSERT INTO platform_settings (key, value, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by`,
    [key, JSON.stringify(value), userId],
  );
}

export const loadBooking = async () => readBooking(await readSetting("booking"));
export const loadDiscounts = async () => readDiscounts(await readSetting("discounts"));

// ---------------------------------------------------------------- hours and times of day

const presentHours = (b: BookingSettings) => ({ hours: b.hours, windows: b.windows, leadMinutes: b.leadMinutes, daysAhead: b.daysAhead });

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "A time like 08:00");
const span = z.tuple([time, time]).refine(([from, to]) => from < to, "Closes after it opens");
const hoursBody = z.object({
  hours: z.object(Object.fromEntries(DAY_KEYS.map((d) => [d, span.nullable()])) as Record<(typeof DAY_KEYS)[number], z.ZodNullable<typeof span>>),
  windows: z
    .array(z.object({ k: z.enum(WINDOW_KEYS), from: time, to: time }).refine((w) => w.from < w.to, "Ends after it starts"))
    .length(WINDOW_KEYS.length)
    .refine((list) => WINDOW_KEYS.every((k) => list.some((w) => w.k === k)), "morning, afternoon and evening"),
  leadMinutes: z.coerce.number().int().min(0).max(1440),
  daysAhead: z.coerce.number().int().min(1).max(90),
});

// GET /api/v1/catalogue/hours -> { hours: { sat: ["08:00", "20:00"] | null, … }, windows, leadMinutes, daysAhead }
export const getHoursRoute = route(async () => ok(presentHours(await loadBooking())), { permission: "catalogue.view" });

// PUT /api/v1/catalogue/hours { hours, windows, leadMinutes, daysAhead }
export const updateHoursRoute = route(
  async ({ req, user }) => {
    const input = await parseBody(req, hoursBody);
    if (Object.values(input.hours).every((h) => h === null)) throw new AppError("HOURS_ALL_CLOSED", "Open at least one day of the week");
    const before = await loadBooking();
    const after: BookingSettings = { ...before, hours: input.hours, windows: WINDOW_KEYS.map((k) => input.windows.find((w) => w.k === k)!), leadMinutes: input.leadMinutes, daysAhead: input.daysAhead };
    await writeSetting("booking", writeBooking(after), user.id);
    await audit(req, user.id, { action: "catalogue.hours_update", entityType: "settings", entityId: "booking", changes: diff(presentHours(before), presentHours(after), ["hours", "windows", "leadMinutes", "daysAhead"]) });
    return ok(presentHours(after));
  },
  { permission: "catalogue.manage" },
);

// ---------------------------------------------------------------- the booking form's rules

const presentRules = (b: BookingSettings) => ({
  maxTypes: b.maxTypes,
  maxTypeHours: b.maxTypeHours,
  maxVisitHours: b.maxVisitHours,
  roundTo: b.roundTo,
  vatRate: b.vatRate,
  autoWorkers: b.autoWorkers,
  materialsPerHour: b.materialsPerHour,
  /** The app shows it after booking (empty: none) */
  confirmationNoteEn: String(b.other.confirmation_note_en ?? ""),
  confirmationNoteAr: String(b.other.confirmation_note_ar ?? ""),
});

const rulesBody = z.object({
  maxTypes: z.coerce.number().int().min(1).max(10),
  maxTypeHours: z.coerce.number().int().min(1).max(12),
  maxVisitHours: z.coerce.number().min(1).max(24).multipleOf(0.5),
  roundTo: z.union([z.literal(0.25), z.literal(0.5), z.literal(1)]),
  vatRate: z.coerce.number().min(0).max(30).multipleOf(0.01),
  /** [up to this many worker-hours, team size], in order; the last row covers everything above */
  autoWorkers: z
    .array(z.tuple([z.coerce.number().min(0.5).max(9999), z.coerce.number().int().min(1).max(10)]))
    .min(1)
    .max(10)
    .refine((rows) => rows.every((r, i) => i === 0 || (r[0] > rows[i - 1][0] && r[1] >= rows[i - 1][1])), "Each row covers more worker-hours, with the same or a bigger team"),
  /** A new company's price for cleaning materials, per worker-hour */
  materialsPerHour: z.coerce.number().min(0).max(100).multipleOf(0.01),
  /** Shown in the app after booking */
  confirmationNoteEn: z.string().trim().max(300).optional(),
  confirmationNoteAr: z.string().trim().max(300).optional(),
});

// GET /api/v1/catalogue/booking-rules
export const getRulesRoute = route(async () => ok(presentRules(await loadBooking())), { permission: "catalogue.view" });

// PUT /api/v1/catalogue/booking-rules { maxTypes, maxTypeHours, maxVisitHours, roundTo, vatRate, autoWorkers, materialsPerHour, confirmationNoteEn?, confirmationNoteAr? }
export const updateRulesRoute = route(
  async ({ req, user }) => {
    const input = await parseBody(req, rulesBody);
    if (input.maxTypeHours > input.maxVisitHours) throw new AppError("VALIDATION_ERROR", "maxTypeHours: no longer than the longest visit");
    const before = await loadBooking();
    const { confirmationNoteEn, confirmationNoteAr, ...rules } = input;
    const other = { ...before.other };
    if (confirmationNoteEn !== undefined) other.confirmation_note_en = confirmationNoteEn;
    if (confirmationNoteAr !== undefined) other.confirmation_note_ar = confirmationNoteAr;
    const after: BookingSettings = { ...before, ...rules, other };
    await writeSetting("booking", writeBooking(after), user.id);
    await audit(req, user.id, { action: "catalogue.rules_update", entityType: "settings", entityId: "booking", changes: diff(presentRules(before), presentRules(after), Object.keys(input)) });
    return ok(presentRules(after));
  },
  { permission: "catalogue.manage" },
);

// ---------------------------------------------------------------- discounts

const pct = z.coerce.number().min(0).max(90).multipleOf(0.01);
const discountsBody = z.object({
  firstBooking: z.object({ enabled: z.boolean(), pct }),
  morning: z.object({
    enabled: z.boolean(),
    pct,
    days: z.array(z.enum(DAY_KEYS as [string, ...string[]])).max(7),
    window: z.enum(WINDOW_KEYS),
  }),
});

// GET /api/v1/catalogue/discounts -> { firstBooking: { enabled, pct }, morning: { enabled, pct, days, window } }
export const getDiscountsRoute = route(async () => ok(await loadDiscounts()), { permission: ["offers.manage", "catalogue.view"] });

// PUT /api/v1/catalogue/discounts
export const updateDiscountsRoute = route(
  async ({ req, user }) => {
    const input = await parseBody(req, discountsBody);
    if (input.morning.enabled && !input.morning.days.length) throw new AppError("DISCOUNT_DAYS_REQUIRED", "Choose the days the morning discount applies");
    const before = await loadDiscounts();
    const after = { firstBooking: input.firstBooking, morning: { ...input.morning, days: DAY_KEYS.filter((d) => input.morning.days.includes(d)) } };
    await writeSetting("discounts", writeDiscounts(after), user.id);
    await audit(req, user.id, { action: "catalogue.discounts_update", entityType: "settings", entityId: "discounts", changes: diff(before, after, ["firstBooking", "morning"]) });
    return ok(after);
  },
  { permission: "offers.manage" },
);

// ---------------------------------------------------------------- the price preview

const previewBody = z.object({
  /** The company whose prices to use (Cleany when left out) */
  companyId: z.string().uuid().optional(),
  category: z.string().trim().min(1).max(60),
  types: z.array(z.string().trim().min(1).max(60)).min(1).max(10),
  rooms: z.coerce.number().int().min(0).max(50).default(0),
  bathrooms: z.coerce.number().int().min(0).max(50).default(0),
  size: z.coerce.number().min(0).max(100_000).default(0),
  workers: z.union([z.literal("auto"), z.coerce.number().int().min(1).max(5)]).default("auto"),
  hours: z.record(z.coerce.number().min(1).max(12)).default({}),
  materials: z.enum(["company", "customer"]).default("company"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  window: z.enum(WINDOW_KEYS).nullable().default(null),
  firstBooking: z.boolean().default(false),
});

interface PriceRow {
  key: string;
  family: string;
  pricing: string;
  min_hours: string | null;
  base_hours: string | null;
  room_hours: string | null;
  bath_hours: string | null;
  sqm_per_hour: string | null;
  price_type: CompanyPrice["priceType"] | null;
  price: string | null;
  company_min_hours: string | null;
}

// GET /api/v1/catalogue/preview -> { companies: [{ id, kind, nameEn, nameAr, categories }] }: the companies with prices to
// preview (Cleany first), and the categories each offers services in
export const previewCompaniesRoute = route(
  async () => {
    const rows = await queryRows<{ id: string; kind: string; name_en: string; name_ar: string; categories: string[] }>(
      `SELECT co.id, co.kind, co.name_en, co.name_ar, array_agg(DISTINCT s.category_key) AS categories
       FROM companies co JOIN company_services s ON s.company_id = co.id AND s.deleted_at IS NULL AND s.review_status = 'approved'
       WHERE co.deleted_at IS NULL
       GROUP BY co.id ORDER BY (co.kind = 'cleany') DESC, co.name_en`,
    );
    return ok({ companies: rows.map((r) => ({ id: r.id, kind: r.kind, nameEn: r.name_en, nameAr: r.name_ar, categories: r.categories })) });
  },
  { permission: "catalogue.view" },
);

// POST /api/v1/catalogue/preview { companyId?, category, types, rooms, bathrooms, size, workers, hours, materials, date, window, firstBooking }
//   -> the price a customer would see: lines, team, hours, materials, the one discount, VAT, total (or "quote" and why)
export const previewRoute = route(
  async ({ req }) => {
    const input = await parseBody(req, previewBody);
    const company = await queryOne<{ id: string; name_en: string; name_ar: string; kind: string; materials_per_hour: string }>(
      input.companyId
        ? `SELECT id, name_en, name_ar, kind, materials_per_hour FROM companies WHERE id = $1 AND deleted_at IS NULL`
        : `SELECT id, name_en, name_ar, kind, materials_per_hour FROM companies WHERE kind = 'cleany'`,
      input.companyId ? [input.companyId] : [],
    );
    if (!company) throw new AppError("COMPANY_NOT_FOUND", "This company doesn't exist");
    const rows = await queryRows<PriceRow>(
      `SELECT t.key, c.family, t.pricing, t.min_hours, t.base_hours, t.room_hours, t.bath_hours, t.sqm_per_hour,
              s.price_type, s.price, s.min_hours AS company_min_hours
       FROM service_types t JOIN service_categories c ON c.id = t.category_id
       LEFT JOIN company_services s ON s.type_key = t.key AND s.company_id = $1 AND s.deleted_at IS NULL AND s.review_status = 'approved'
       WHERE c.key = $2 AND t.key = ANY($3::text[])`,
      [company.id, input.category, input.types],
    );
    if (rows.length !== new Set(input.types).size) throw new AppError("SERVICE_TYPE_NOT_FOUND", "Choose services of this category");
    const models: Record<string, TimeModel | null> = {};
    const prices: Record<string, CompanyPrice | undefined> = {};
    for (const r of rows) {
      models[r.key] = r.pricing === "estimate" && r.min_hours !== null
        ? { base: Number(r.base_hours ?? 0), room: Number(r.room_hours ?? 0), bath: Number(r.bath_hours ?? 0), sqm: Number(r.sqm_per_hour ?? 0), minHours: Number(r.min_hours) }
        : null;
      prices[r.key] = r.price_type ? { priceType: r.price_type, price: r.price === null ? null : Number(r.price), minHours: r.company_min_hours === null ? null : Number(r.company_min_hours) } : undefined;
    }
    const [booking, discounts] = await Promise.all([loadBooking(), loadDiscounts()]);
    const result = priceVisit(
      {
        family: rows[0].family,
        types: input.types,
        models,
        prices,
        rooms: input.rooms,
        bathrooms: input.bathrooms,
        size: input.size,
        workers: input.workers,
        hours: input.hours,
        materials: input.materials,
        materialsPerHour: Number(company.materials_per_hour),
      },
      estimateRules(booking),
      discounts,
      { firstBooking: input.firstBooking, date: input.date, window: input.window },
    );
    return ok({
      company: { id: company.id, kind: company.kind, nameEn: company.name_en, nameAr: company.name_ar, materialsPerHour: Number(company.materials_per_hour) },
      /** What the company charges for each service asked about (null: it doesn't offer it) */
      prices,
      ...result,
    });
  },
  { permission: "catalogue.view" },
);
