import type { NextRequest } from "next/server";
import { z } from "zod";
import { SERVICE_JOINS, SERVICE_SHOWS } from "@cleany/rules/catalog";
import { listingRankSql } from "@cleany/rules/listing";
import { AUDIENCE_NAMES } from "@cleany/rules/listing";
import { CANCEL_FEE_PCT, CANCEL_FREE_HOURS, FINAL_QUOTE_DAYS, RESCHEDULE_HOURS, SITE_VISIT_FEE, SITE_VISIT_MINUTES } from "@cleany/rules/orders";
import { appValues } from "@cleany/rules/values";
import { priceVisit, type CompanyPrice, type PriceType, type TimeModel } from "@cleany/rules/pricing";
import { WINDOW_KEYS, estimateRules, readBooking, readDiscounts } from "@cleany/rules/settings";
import type { Locale } from "@/config/constants";
import { cached, ttl } from "@/lib/cache";
import { queryOne, queryRows } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { picturesFor, type Picture } from "@/lib/media";
import { hitRateLimit } from "@/lib/rate-limit";
import { ok } from "@/lib/response";
import { noteViewed } from "@/lib/viewed";
import { authenticate } from "@/middleware/auth.middleware";
import { parseBody, parseQuery, publicRoute } from "@/middleware/route";
import { checkArea } from "@/modules/availability/area";

// Services for customers (the app's Home, a category's page and the booking form's price; the website's booking
// form uses the same): the categories Cleany's team switched on, and in each one who customers can book: Cleany
// first, then the partner companies showing in it, each with its own services and prices (a partner shows in a
// category while its wallet for that category holds money). The price is always calculated here, with the
// same calculator as the dashboard (@cleany/rules/pricing).

const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);
const n = (v: string | null) => (v === null ? null : Number(v));

async function settings() {
  const rows = await queryRows<{ key: string; value: unknown }>(`SELECT key, value FROM platform_settings WHERE key IN ('booking', 'discounts')`);
  const value = (key: string) => rows.find((r) => r.key === key)?.value ?? null;
  return { booking: readBooking(value("booking")), discounts: readDiscounts(value("discounts")) };
}

const todayInQatar = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);

// ---------------------------------------------------------------- the categories

interface CategoryRow {
  id: string;
  key: string;
  family: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  icon: string;
  tint: string;
  photo_position: string;
  pricing: "estimate" | "quote";
  providers: number;
  lowest_hourly: string | null;
  lowest_from: string | null;
  tips_en: string[];
  tips_ar: string[];
  keywords_en: string[];
  keywords_ar: string[];
}

const presentCategory = (c: CategoryRow, photo: Picture | null, locale: Locale) => ({
  key: c.key,
  family: c.family,
  name: pick(c.name_en, c.name_ar, locale),
  /** Both names (search matches either) */
  nameEn: c.name_en,
  nameAr: c.name_ar || c.name_en,
  description: pick(c.description_en, c.description_ar, locale),
  icon: c.icon,
  /** The tile's colour */
  tint: c.tint,
  photo,
  /** The point of the photo to keep in view when it is cropped (CSS object-position) */
  photoPosition: c.photo_position,
  /** estimate: the booking form shows a price · quote: a free inspection, then a quotation */
  pricing: c.pricing,
  /** How many companies customers can book in it now (Cleany included) */
  providers: c.providers,
  /** "From QAR 35 an hour": the lowest hourly price and the lowest starting price shown in it */
  lowest: { hourly: n(c.lowest_hourly), from: n(c.lowest_from) },
  /** The booking form's "Good to know" */
  tips: locale === "ar" && c.tips_ar.length ? c.tips_ar : c.tips_en,
  /** Search words and other names for it, both languages */
  keywords: [...new Set([...c.keywords_en, ...c.keywords_ar])],
});

const CATEGORY_SELECT = `
  SELECT c.id, c.key, c.family, c.name_en, c.name_ar, c.description_en, c.description_ar, c.icon, c.tint, c.photo_position, c.pricing,
         c.tips_en, c.tips_ar, c.keywords_en, c.keywords_ar,
         count(DISTINCT s.company_id)::int AS providers,
         min(s.price) FILTER (WHERE s.price_type = 'hourly') AS lowest_hourly,
         min(s.price) FILTER (WHERE s.price_type = 'from') AS lowest_from
  FROM service_categories c
  LEFT JOIN (SELECT s.company_id, s.category_key, s.price_type, s.price FROM company_services s ${SERVICE_JOINS} WHERE ${SERVICE_SHOWS}) s
         ON s.category_key = c.key
  WHERE c.is_active`;

async function loadCatalog(locale: Locale) {
  const [categories, { booking, discounts }, closed, areas, featured] = await Promise.all([
    queryRows<CategoryRow>(`${CATEGORY_SELECT} GROUP BY c.id ORDER BY c.sort_order, c.key`),
    settings(),
    queryRows<{ day: string; name_en: string; name_ar: string }>(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, name_en, name_ar FROM service_closed_days WHERE day >= $1::date ORDER BY day LIMIT 60`,
      [todayInQatar()],
    ),
    queryRows<{ key: string; name_en: string; name_ar: string }>(`SELECT key, name_en, name_ar FROM service_areas WHERE is_active ORDER BY sort_order, name_en`),
    // Home's featured services: switched on, in a category that's on
    queryRows<{ id: string; key: string; name_en: string; name_ar: string; summary_en: string; summary_ar: string; icon: string; pricing: string; category_id: string; category_key: string }>(
      `SELECT t.id, t.key, t.name_en, t.name_ar, t.summary_en, t.summary_ar, t.icon, t.pricing, c.id AS category_id, c.key AS category_key
         FROM service_types t JOIN service_categories c ON c.id = t.category_id
        WHERE t.is_featured AND t.is_active AND c.is_active ORDER BY c.sort_order, t.sort_order`,
    ),
  ]);
  // C108: each family's subtitle and photo, as Cleany's team set them in the dashboard
  const familyRows = await queryRows<{ id: string; key: string; subtitle_en: string; subtitle_ar: string }>(`SELECT id, key, subtitle_en, subtitle_ar FROM service_families`);
  const familyByKey = new Map(familyRows.map((r) => [r.key, r]));
  const [photos, typePhotos, familyPhotos] = await Promise.all([
    picturesFor("service_category", categories.map((c) => c.id)),
    picturesFor("service_type", featured.map((t) => t.id)),
    picturesFor("service_family", familyRows.map((r) => r.id)),
  ]);
  const values = appValues();
  const label = (o: { en: string; ar: string }) => (locale === "ar" ? o.ar : o.en);
  return {
    categories: categories.map((c) => presentCategory(c, photos.get(c.id)?.photo ?? null, locale)),
    /** The service families (a category's `family`), in order */
    families: values.families.map((f) => {
      const row = familyByKey.get(f.key);
      return {
        key: f.key,
        name: label(f),
        /** A short line under the name (C108); null: none set */
        subtitle: (row && pick(row.subtitle_en, row.subtitle_ar, locale)) || null,
        /** The family's photo (C108); null: none set */
        photo: (row && familyPhotos.get(row.id)?.photo) ?? null,
      };
    }),
    /** Home's featured services: open the category's booking form with this service chosen */
    featured: featured.map((t) => ({
      category: t.category_key,
      type: t.key,
      name: pick(t.name_en, t.name_ar, locale),
      summary: pick(t.summary_en, t.summary_ar, locale),
      icon: t.icon,
      pricing: t.pricing,
      /** The service's own photo, else its category's */
      photo: typePhotos.get(t.id)?.photo ?? photos.get(t.category_id)?.photo ?? null,
    })),
    /** The areas Cleany serves (an address's `area`) */
    areas: areas.map((a) => ({ key: a.key, name: pick(a.name_en, a.name_ar, locale) })),
    /** What the booking form needs (the same for every category) */
    booking: {
      /** Service hours per day (sat … fri): [from, to], or null when closed that day */
      hours: booking.hours,
      /** The times of day to choose from, with their names */
      windows: booking.windows.map((w) => ({ ...w, name: label(values.windows.find((x) => x.key === w.k) ?? { en: w.k, ar: w.k }) })),
      /** The earliest booking is this many minutes from now; bookings up to this many days ahead */
      leadMinutes: booking.leadMinutes,
      daysAhead: booking.daysAhead,
      /** Public holidays and other days nobody can book */
      closedDays: closed.map((d) => ({ day: d.day, name: pick(d.name_en, d.name_ar, locale) })),
      /** Up to this many services in one visit; each 1 to this many hours; longer visits get a quotation */
      maxTypes: booking.maxTypes,
      maxTypeHours: booking.maxTypeHours,
      maxVisitHours: booking.maxVisitHours,
      vatRate: booking.vatRate,
      /** How the booking form estimates (each service's own numbers are on GET /catalog/{key} → types[].estimate) */
      estimate: {
        /** Total hours are rounded up to this */
        roundTo: booking.roundTo,
        /** [up to this many worker-hours, team size]: the team for "Auto" */
        autoWorkers: booking.autoWorkers,
        maxWorkers: 5,
        /** Cleaning materials, per worker-hour, when the company brings them (each company's own: providers[].materialsPerHour) */
        materialsPerHour: booking.materialsPerHour,
      },
      /** Moving and cancelling, the free site visit and the booking's confirmation */
      policy: {
        rescheduleMinHours: RESCHEDULE_HOURS,
        freeCancelHours: CANCEL_FREE_HOURS,
        lateCancelFeePct: CANCEL_FEE_PCT,
        siteVisitMinutes: SITE_VISIT_MINUTES,
        /** The inspection before a quotation, QAR: 0 = free ("Free inspection") */
        siteVisitFee: SITE_VISIT_FEE,
        quoteValidDays: FINAL_QUOTE_DAYS,
        /** Shown after booking (null: none) */
        confirmationNote: pick(String(booking.other.confirmation_note_en ?? ""), String(booking.other.confirmation_note_ar ?? ""), locale) || null,
      },
    },
    /** The discounts customers can get (one per visit, the largest; never on materials) */
    discounts: {
      /** A customer's first booking, on the services priced in the booking form (`categories`); eligible: signed in only */
      firstBooking: discounts.firstBooking.enabled
        ? { pct: discounts.firstBooking.pct, categories: categories.filter((c) => c.pricing === "estimate").map((c) => c.key), eligible: null as boolean | null }
        : null,
      morning: discounts.morning.enabled && discounts.morning.days.length ? { pct: discounts.morning.pct, days: discounts.morning.days, window: discounts.morning.window } : null,
    },
  };
}

const catalogQuery = z.object({
  /** types, providers (comma-separated): each category with its services and companies, as GET /catalog/{key} */
  include: z.preprocess((v) => (typeof v === "string" ? v.split(",").map((x) => x.trim()).filter(Boolean) : []), z.array(z.enum(["types", "providers"])).default([])),
});

/** Signed in: whether the first-booking discount is still theirs (no booking yet, other than cancelled ones) */
async function firstBookingEligible(req: NextRequest) {
  const member = await memberIfSignedIn(req);
  if (!member) return null;
  return !(await queryOne<{ found: boolean }>(`SELECT EXISTS (SELECT 1 FROM bookings WHERE member_id = $1 AND status NOT IN ('cancelled', 'unable')) AS found`, [member.id]))?.found;
}

// GET /api/v1/catalog?include=types,providers (no sign-in; signed in: discounts.firstBooking.eligible)
//   -> { categories: [{ key, name, …, photo, providers, lowest, tips, keywords (+ types, providers) }], families, featured,
//        booking: { hours, windows, closedDays, …, estimate, policy }, discounts }
export const catalogRoute = publicRoute(
  async ({ req, locale }) => {
    const q = parseQuery(req, catalogQuery);
    const catalog = await cached(`catalog:${locale}`, ttl(), () => loadCatalog(locale));
    const eligible = catalog.discounts.firstBooking ? await firstBookingEligible(req) : null;
    const categories = q.include.length
      ? await Promise.all(
          catalog.categories.map(async (c) => {
            const one = await cached(`catalog:${locale}:${c.key}`, ttl(), () => loadCategory(c.key, locale));
            return { ...c, ...(q.include.includes("types") ? { types: one.types } : {}), ...(q.include.includes("providers") ? { providers: one.providers } : {}) };
          }),
        )
      : catalog.categories;
    return ok({
      ...catalog,
      categories,
      discounts: { ...catalog.discounts, firstBooking: catalog.discounts.firstBooking ? { ...catalog.discounts.firstBooking, eligible } : null },
    });
  },
  { empty: { categories: [], families: [], featured: [], booking: null, discounts: null } },
);

// ---------------------------------------------------------------- one category: its services and who offers them

interface TypeRow {
  id: string;
  key: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  icon: string;
  pricing: "estimate" | "quote";
  min_hours: string | null;
  base_hours: string | null;
  room_hours: string | null;
  bath_hours: string | null;
  sqm_per_hour: string | null;
  summary_en: string;
  summary_ar: string;
  included_en: string[];
  included_ar: string[];
  excluded_en: string[];
  excluded_ar: string[];
  team_size: number | null;
  audience: string;
  default_hours: string | null;
  is_featured: boolean;
}

interface ProviderServiceRow {
  id: string;
  company_id: string;
  company_kind: "cleany" | "partner";
  company_name_en: string;
  company_name_ar: string;
  tagline_en: string;
  tagline_ar: string;
  color: string | null;
  materials_per_hour: string;
  areas: string[];
  type_key: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  price_type: PriceType;
  price: string | null;
  min_hours: string | null;
}

async function loadCategory(key: string, locale: Locale) {
  const category = await queryOne<CategoryRow>(`${CATEGORY_SELECT} AND c.key = $1 GROUP BY c.id`, [key]);
  if (!category) throw new AppError("CATEGORY_NOT_FOUND", "This category isn't available");
  const [types, services, photos] = await Promise.all([
    queryRows<TypeRow>(
      `SELECT t.id, t.key, t.name_en, t.name_ar, t.description_en, t.description_ar, t.icon, t.pricing, t.min_hours, t.base_hours, t.room_hours,
              t.bath_hours, t.sqm_per_hour, t.summary_en, t.summary_ar, t.included_en, t.included_ar, t.excluded_en, t.excluded_ar,
              t.team_size, t.audience, t.default_hours, t.is_featured
       FROM service_types t WHERE t.category_id = $1 AND t.is_active ORDER BY t.sort_order, t.key`,
      [category.id],
    ),
    queryRows<ProviderServiceRow>(
      `SELECT s.id, s.company_id, co.kind AS company_kind, co.name_en AS company_name_en, co.name_ar AS company_name_ar,
              co.tagline_en, co.tagline_ar, co.color, co.materials_per_hour, co.areas,
              s.type_key, s.name_en, s.name_ar, s.description_en, s.description_ar, s.price_type, s.price, s.min_hours
       FROM company_services s ${SERVICE_JOINS}
       WHERE s.category_key = $1 AND ${SERVICE_SHOWS}
       -- Cleany's own first, then premium and featured companies (set by Cleany's team, or a promotion running now)
       ORDER BY (co.kind = 'cleany') DESC, ${listingRankSql("co")}, co.name_en, t.sort_order`,
      [key],
    ),
    picturesFor("service_category", [category.id]),
  ]);
  const [servicePhotos, typePhotos, logos, areaNames] = await Promise.all([
    picturesFor("company_service", services.map((s) => s.id)),
    picturesFor("service_type", types.map((t) => t.id)),
    picturesFor("company", [...new Set(services.map((s) => s.company_id))]),
    queryRows<{ key: string; name_en: string; name_ar: string }>(`SELECT key, name_en, name_ar FROM service_areas WHERE is_active ORDER BY sort_order, name_en`),
  ]);
  const providers = new Map<string, { company: Record<string, unknown>; materialsPerHour: number; services: unknown[] }>();
  for (const s of services) {
    if (!providers.has(s.company_id)) {
      providers.set(s.company_id, {
        company: {
          id: s.company_id,
          /** cleany: Cleany's own team · partner: a partner company */
          kind: s.company_kind,
          name: pick(s.company_name_en, s.company_name_ar, locale),
          tagline: pick(s.tagline_en, s.tagline_ar, locale),
          color: s.color,
          logo: logos.get(s.company_id)?.logo ?? null,
          /** The areas it works in */
          areas: areaNames.filter((a) => s.areas.includes(a.key)).map((a) => ({ key: a.key, name: pick(a.name_en, a.name_ar, locale) })),
        },
        /** The company's price for cleaning materials, per worker-hour (when it brings them) */
        materialsPerHour: Number(s.materials_per_hour),
        services: [],
      });
    }
    providers.get(s.company_id)!.services.push({
      id: s.id,
      typeKey: s.type_key,
      name: pick(s.name_en, s.name_ar, locale),
      description: pick(s.description_en, s.description_ar, locale),
      /** hourly: per worker-hour · fixed: the visit · from: a starting price (a quotation follows) · quote */
      priceType: s.price_type,
      price: n(s.price),
      /** The company's minimum hours (null: the service's own) */
      minHours: n(s.min_hours),
      photo: servicePhotos.get(s.id)?.photo ?? null,
    });
  }
  return {
    category: presentCategory(category, photos.get(category.id)?.photo ?? null, locale),
    /** The booking form's services (up to booking.maxTypes in one visit) */
    types: types.map((t) => {
      const list = (en: string[], ar: string[]) => (locale === "ar" && ar.length ? ar : en);
      const audience = AUDIENCE_NAMES.find((a) => a.key === t.audience);
      return {
        key: t.key,
        name: pick(t.name_en, t.name_ar, locale),
        description: pick(t.description_en, t.description_ar, locale),
        /** One line for the service's card */
        summary: pick(t.summary_en, t.summary_ar, locale),
        icon: t.icon,
        photo: typePhotos.get(t.id)?.photo ?? null,
        /** estimate: priced in the booking form · quote: a quotation after a free inspection (a "quoted" tile) */
        pricing: t.pricing,
        minHours: n(t.min_hours),
        /** The hours the form starts with (null: the minimum) */
        defaultHours: n(t.default_hours),
        /** What the visit covers, and what it doesn't */
        included: list(t.included_en, t.included_ar),
        excluded: list(t.excluded_en, t.excluded_ar),
        /** The team it usually needs (null: from the hours, booking.estimate.autoWorkers) */
        teamSize: t.team_size,
        /** home · business · both */
        audience: { key: t.audience, name: audience ? (locale === "ar" ? audience.ar : audience.en) : t.audience },
        /** On Home's featured list */
        featured: t.is_featured,
        /** The booking form's estimate: worker-hours = base + rooms × room + bathrooms × bath, or size ÷ sqm; at least minHours (null: quoted) */
        estimate:
          t.pricing === "estimate" && t.min_hours !== null
            ? { minHours: Number(t.min_hours), base: Number(t.base_hours ?? 0), room: Number(t.room_hours ?? 0), bath: Number(t.bath_hours ?? 0), sqm: Number(t.sqm_per_hour ?? 0) }
            : null,
      };
    }),
    /** Cleany first, then the partner companies */
    providers: [...providers.values()],
  };
}

// GET /api/v1/catalog/:category?record=false (no sign-in) -> { category, types, providers: [{ company, materialsPerHour, services }] }
//   Opening it adds it to "recently viewed" unless record=false (loading it in the background)
export const categoryRoute = publicRoute<{ category: string }>(
  async ({ req, params, locale, client }) => {
    const category = await cached(`catalog:${locale}:${params.category}`, ttl(), () => loadCategory(params.category, locale));
    if (new URL(req.url).searchParams.get("record") !== "false") await noteViewed(req, client.deviceId, "category", params.category);
    return ok(category);
  },
  { empty: null },
);

// ---------------------------------------------------------------- the price

const estimateBody = z.object({
  /** The company to book (Cleany when left out) */
  companyId: z.string().uuid().optional(),
  category: z.string().trim().min(1).max(60),
  types: z.array(z.string().trim().min(1).max(60)).min(1).max(10),
  rooms: z.coerce.number().int().min(0).max(50).default(0),
  bathrooms: z.coerce.number().int().min(0).max(50).default(0),
  size: z.coerce.number().min(0).max(100_000).default(0),
  /** "auto" or 1–5 */
  workers: z.union([z.literal("auto"), z.coerce.number().int().min(1).max(5)]).default("auto"),
  /** Hours the customer chose per service (1–8); the others are estimated */
  hours: z.record(z.coerce.number().min(1).max(8)).default({}),
  materials: z.enum(["company", "customer"]).default("company"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  window: z.enum(WINDOW_KEYS).nullable().default(null),
  /** The customer asked for a quotation instead */
  wantsQuote: z.boolean().default(false),
  /** The customer's area, or one of their saved addresses (signed in): a company that doesn't work there answers AREA_NOT_SERVED */
  area: z.string().trim().max(60).optional(),
  addressId: z.string().uuid().optional(),
});

/** The signed-in member, when the request carries a token (a bad or old token answers 401: refresh and try again) */
const memberIfSignedIn = async (req: NextRequest) => (req.headers.get("authorization") ? authenticate(req) : null);

interface PriceRow {
  key: string;
  family: string;
  pricing: string;
  type_min_hours: string | null;
  base_hours: string | null;
  room_hours: string | null;
  bath_hours: string | null;
  sqm_per_hour: string | null;
  name_en: string;
  name_ar: string;
  price_type: PriceType;
  price: string | null;
  min_hours: string | null;
}

// POST /api/v1/estimate { companyId?, category, types, rooms, bathrooms, size, workers, hours, materials, date, window, wantsQuote }
//   (signed in or not: a signed-in customer's first booking gets its discount)
//   -> { company, pricing: "estimate" | "quote", quote (why), lines: [{ k, name, h, n, rate, fixed, amount }], workers, hours,
//        services, materials, discount, vat, total, firstBooking }
export type EstimateInput = z.infer<typeof estimateBody>;
export const estimateInput = estimateBody;

/** The price of a visit, as the estimate and a booking request both work it out (always on the server) */
export async function estimateFor(input: EstimateInput, memberId: string | null) {
  const company = await queryOne<{ id: string; kind: string; name_en: string; name_ar: string; materials_per_hour: string }>(
    input.companyId
      ? `SELECT id, kind, name_en, name_ar, materials_per_hour FROM companies WHERE id = $1 AND deleted_at IS NULL`
      : `SELECT id, kind, name_en, name_ar, materials_per_hour FROM companies WHERE kind = 'cleany' AND deleted_at IS NULL`,
    input.companyId ? [input.companyId] : [],
  );
  if (!company) throw new AppError("COMPANY_NOT_FOUND", "This company isn't available");
  const types = [...new Set(input.types)];
  // Only what the company offers now, in this category (approved, switched on, its category's wallet holding money)
  const rows = await queryRows<PriceRow>(
    `SELECT t.key, c.family, t.pricing, t.min_hours AS type_min_hours, t.base_hours, t.room_hours, t.bath_hours, t.sqm_per_hour,
            s.name_en, s.name_ar, s.price_type, s.price, s.min_hours
     FROM company_services s ${SERVICE_JOINS}
     WHERE s.company_id = $1 AND s.category_key = $2 AND s.type_key = ANY($3::text[]) AND ${SERVICE_SHOWS}`,
    [company.id, input.category, types],
  );
  if (rows.length !== types.length) throw new AppError("SERVICE_NOT_OFFERED", "This company doesn't offer one of these services now");
  const { booking, discounts } = await settings();
  if (types.length > booking.maxTypes) throw new AppError("TOO_MANY_SERVICES", `Up to ${booking.maxTypes} services in one visit`);

  const models: Record<string, TimeModel | null> = {};
  const prices: Record<string, CompanyPrice> = {};
  for (const r of rows) {
    models[r.key] =
      r.pricing === "estimate" && r.type_min_hours !== null
        ? { base: Number(r.base_hours ?? 0), room: Number(r.room_hours ?? 0), bath: Number(r.bath_hours ?? 0), sqm: Number(r.sqm_per_hour ?? 0), minHours: Number(r.type_min_hours) }
        : null;
    prices[r.key] = { priceType: r.price_type, price: n(r.price), minHours: n(r.min_hours) };
  }
  // The biggest team the company can send for these services: its active members trained for every one ("auto" never
  // picks more, so a company without a team of two isn't given one)
  const trained = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM company_staff WHERE company_id = $1 AND status = 'active' AND skills @> $2::text[]`, [
    company.id,
    types,
  ]);
  const maxTeam = Math.max(1, Math.min(5, trained?.n ?? 0));
  const firstBooking = memberId
    ? !(await queryOne<{ found: boolean }>(`SELECT EXISTS (SELECT 1 FROM bookings WHERE member_id = $1 AND status NOT IN ('cancelled', 'unable')) AS found`, [memberId]))?.found
    : false;
  const result = priceVisit(
    {
      family: rows[0].family,
      types,
      models,
      prices,
      rooms: input.rooms,
      bathrooms: input.bathrooms,
      size: input.size,
      workers: input.workers,
      hours: input.hours,
      materials: input.materials,
      materialsPerHour: Number(company.materials_per_hour),
      maxTeam,
    },
    estimateRules(booking),
    discounts,
    { firstBooking, date: input.date, window: input.window, wantsQuote: input.wantsQuote },
  );
  return { company, rows, result, firstBooking, booking, maxTeam };
}

export const estimateRoute = publicRoute(async ({ req, ip, locale }) => {
  if (hitRateLimit(`estimate:${ip}`, 120, 60_000)) throw Errors.tooManyAttempts();
  const input = await parseBody(req, estimateBody);
  const member = await memberIfSignedIn(req);
  if (input.area || input.addressId) {
    const c = await queryOne<{ areas: string[] }>(
      input.companyId ? `SELECT areas FROM companies WHERE id = $1 AND deleted_at IS NULL` : `SELECT areas FROM companies WHERE kind = 'cleany' AND deleted_at IS NULL LIMIT 1`,
      input.companyId ? [input.companyId] : [],
    );
    if (!c) throw new AppError("COMPANY_NOT_FOUND", "This company isn't available");
    await checkArea(req, c.areas, input.area, input.addressId);
  }
  const { company, rows, result, firstBooking, maxTeam } = await estimateFor(input, member?.id ?? null);
  const names = new Map(rows.map((r) => [r.key, pick(r.name_en, r.name_ar, locale)]));
  return ok({
    company: { id: company.id, kind: company.kind, name: pick(company.name_en, company.name_ar, locale) },
    ...result,
    lines: result.lines.map((l) => ({ ...l, name: names.get(l.k) ?? l.k })),
    /** The first-booking discount could apply (a signed-in customer with no booking yet) */
    firstBooking,
    /** The biggest team this company can send for these services (1–5): the workers picker's most; "auto" never picks more */
    maxWorkers: maxTeam,
  });
});

/** The categories as the catalog shows them (for Search and its Browse categories) */
export async function catalogCategories(locale: Locale) {
  return (await cached(`catalog:${locale}`, ttl(), () => loadCatalog(locale))).categories;
}
