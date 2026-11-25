import { z } from "zod";
import { SERVICE_JOINS, SERVICE_SHOWS } from "@cleany/rules/catalog";
import { PARTNER_KIT } from "@cleany/rules/kits";
import { COMPANY_BADGE_NAMES, LANGUAGES, listingRank, listingSql } from "@cleany/rules/listing";
import type { PriceType } from "@cleany/rules/pricing";
import type { Locale } from "@/config/constants";
import { cached, ttl } from "@/lib/cache";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { picturesFor } from "@/lib/media";
import { ok } from "@/lib/response";
import { noteViewed } from "@/lib/viewed";
import { parseQuery, publicRoute } from "@/middleware/route";
import { optionalText, pageOf, paged, pageQuery } from "@/utils/paging";

// The partner companies customers can book (the app's Companies, a category's companies and a company's own
// page; the website's too). A company shows while it is an active partner (its profile published by Cleany),
// its account is active and at least one of its services shows: approved, switched on, in a category whose
// wallet holds money (@cleany/rules/catalog SERVICE_SHOWS). What customers read is the published profile: a
// change the company made waits for Cleany and is not shown. Premium, then featured listings first (set by Cleany's team, or a
// promotion the company bought, running now: @cleany/rules/listing listingSql), then the
// partners longest with Cleany. Cleany's own company has a page too (GET /companies/{id}), not a row in the list.

const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);
const n = (v: string | null) => (v === null ? null : Number(v));
const kitLabel = (list: Array<{ k: string; en: string; ar: string }>, key: string | null | undefined, locale: Locale) => {
  const o = key ? list.find((x) => x.k === key) : null;
  return o ? pick(o.en, o.ar, locale) : null;
};

interface CompanyRow {
  id: string;
  kind: "cleany" | "partner";
  name_en: string;
  name_ar: string;
  tagline_en: string;
  tagline_ar: string;
  about_en: string;
  about_ar: string;
  color: string | null;
  website: string;
  areas: string[];
  hours: { days?: string; from?: string; to?: string } | null;
  emergency: string | null;
  partner_since: Date;
  materials_per_hour: string;
  services: number;
  categories: string[];
  lowest_hourly: string | null;
  lowest_from: string | null;
  badges: string[];
  languages: string[];
  listing: string;
  promo_en: string;
  promo_ar: string;
  cover_position: string;
  rating: string | null;
  reviews: number;
  jobs_done: number;
  response_minutes: number | null;
}

/**
 * The companies showing now: the partners (one of them with `id`, the ones with a live service in `category`), or
 * with `id` Cleany's own company too. Its rating and reviews (published), completed jobs, and how fast it answers a
 * new request (the median minutes to accept or answer one, over the last 90 days; null under 3 requests).
 */
async function visibleCompanies(filter: { id?: string; category?: string }) {
  return queryRows<CompanyRow>(
    `SELECT co.id, co.kind, co.name_en, co.name_ar, co.tagline_en, co.tagline_ar, co.about_en, co.about_ar, co.color, co.website, co.areas, co.hours,
            co.emergency, COALESCE(co.published_at, co.activated_at, co.created_at) AS partner_since, co.materials_per_hour,
            co.badges, co.languages, ${listingSql("co")} AS listing, co.promo_en, co.promo_ar, co.cover_position,
            count(*)::int AS services,
            array_agg(DISTINCT s.category_key) AS categories,
            min(s.price) FILTER (WHERE s.price_type = 'hourly') AS lowest_hourly,
            min(s.price) FILTER (WHERE s.price_type = 'from') AS lowest_from,
            (SELECT round(avg(r.rating), 1) FROM reviews r WHERE r.company_id = co.id AND r.status = 'published') AS rating,
            (SELECT count(*)::int FROM reviews r WHERE r.company_id = co.id AND r.status = 'published') AS reviews,
            (SELECT count(*)::int FROM bookings b WHERE b.company_id = co.id AND b.status = 'completed') AS jobs_done,
            (SELECT CASE WHEN count(*) >= 3 THEN round(percentile_cont(0.5) WITHIN GROUP (ORDER BY x.minutes))::int END
               FROM (SELECT extract(epoch FROM (min(e.created_at) - b.created_at)) / 60 AS minutes
                       FROM bookings b JOIN booking_events e ON e.booking_id = b.id AND e.actor_type IN ('company_user', 'staff', 'admin')
                                                         AND e.status IN ('confirmed', 'assigned', 'visit_scheduled', 'unable', 'cancelled')
                      WHERE b.company_id = co.id AND b.created_at > now() - interval '90 days'
                      GROUP BY b.id, b.created_at) x) AS response_minutes
       FROM company_services s ${SERVICE_JOINS}
      WHERE ${SERVICE_SHOWS} AND ($1::uuid IS NULL AND co.kind = 'partner' OR co.id = $1::uuid)
      GROUP BY co.id
     HAVING ($2::text IS NULL OR bool_or(s.category_key = $2))
      ORDER BY partner_since, co.name_en`,
    [filter.id ?? null, filter.category ?? null],
  );
}

/** The catalogue's categories and the service areas, in their order, by key */
async function names() {
  const [categories, areas] = await Promise.all([
    queryRows<{ key: string; name_en: string; name_ar: string; pricing: "estimate" | "quote"; sort_order: number }>(
      `SELECT key, name_en, name_ar, pricing, sort_order FROM service_categories WHERE is_active ORDER BY sort_order, key`,
    ),
    queryRows<{ key: string; name_en: string; name_ar: string; sort_order: number }>(`SELECT key, name_en, name_ar, sort_order FROM service_areas ORDER BY sort_order, key`),
  ]);
  return { categories, areas };
}

function present(c: CompanyRow, pictures: Awaited<ReturnType<typeof picturesFor>>, lists: Awaited<ReturnType<typeof names>>, locale: Locale) {
  const pics = pictures.get(c.id);
  const hours = c.hours ?? {};
  const named = <T extends { key: string; en: string; ar: string }>(list: T[], keys: string[]) =>
    list.filter((x) => keys.includes(x.key)).map(({ en, ar, ...rest }) => ({ ...rest, name: locale === "ar" ? ar : en }));
  return {
    id: c.id,
    /** cleany: Cleany's own team · partner: a partner company */
    kind: c.kind,
    name: pick(c.name_en, c.name_ar, locale),
    tagline: pick(c.tagline_en, c.tagline_ar, locale),
    /** The company's colour (its page's accent), "#3E7C6B" */
    color: c.color,
    logo: pics?.logo ?? null,
    /** A landscape photo for the top of its page, and the point to keep in view when it's cropped (CSS object-position) */
    cover: pics?.cover ?? null,
    coverPosition: c.cover_position,
    /** About the company (its page's text) */
    about: pick(c.about_en, c.about_ar, locale),
    website: c.website || null,
    /** Its price for cleaning materials, per worker-hour (when it brings them) */
    materialsPerHour: Number(c.materials_per_hour),
    /** Published reviews: the average (null: none yet) and how many */
    rating: c.rating === null ? null : Number(c.rating),
    reviewsCount: c.reviews,
    /** Jobs it has completed through Cleany */
    jobsDone: c.jobs_done,
    /** How fast it usually answers a new request, in minutes (null: not enough requests yet) */
    responseMinutes: c.response_minutes,
    badges: named(COMPANY_BADGE_NAMES, c.badges),
    /** The languages its team speaks */
    languages: named(LANGUAGES, c.languages),
    /** standard · featured · premium (featured and premium show first) */
    listing: c.listing,
    featured: c.listing !== "standard",
    /** A promotion line for its card (null: none) */
    promo: pick(c.promo_en, c.promo_ar, locale) || null,
    /** The categories it can be booked in now, in the catalogue's order */
    categories: lists.categories.filter((k) => c.categories.includes(k.key)).map((k) => ({ key: k.key, name: pick(k.name_en, k.name_ar, locale) })),
    /** How many of its services customers can book now */
    services: c.services,
    /** "From QAR 35 an hour": its lowest hourly price and lowest starting price */
    lowest: { hourly: n(c.lowest_hourly), from: n(c.lowest_from) },
    areas: lists.areas.filter((a) => c.areas.includes(a.key)).map((a) => ({ key: a.key, name: pick(a.name_en, a.name_ar, locale) })),
    /** Its working days (sun_thu · sat_thu · all_week) and hours */
    hours: { days: hours.days ?? null, daysLabel: kitLabel(PARTNER_KIT.days, hours.days, locale), from: hours.from ?? null, to: hours.to ?? null },
    /** Emergency call-outs: 24_7 · limited · no */
    emergency: c.emergency ? { key: c.emergency, label: kitLabel(PARTNER_KIT.emergency, c.emergency, locale) } : null,
    /** A Cleany partner since (its profile was published) */
    partnerSince: c.partner_since.toISOString(),
  };
}

const listQuery = z.object({
  category: optionalText(60),
  area: optionalText(60),
  /** A part of the name */
  q: optionalText(80),
  /** featured (the default: partners longest with Cleany first) · name · price (the lowest first) · newest */
  sort: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["featured", "name", "price", "newest"]).default("featured")),
  ...pageQuery,
});

async function loadList(locale: Locale, category: string | null) {
  const [rows, lists] = await Promise.all([visibleCompanies({ category: category ?? undefined }), names()]);
  const pictures = await picturesFor("company", rows.map((r) => r.id));
  return { companies: rows.map((r) => present(r, pictures, lists, locale)) };
}

// GET /api/v1/companies?category=&area=&q=&sort=featured|name|price|newest&page=&pageSize= (no sign-in)
//   -> { items: [{ id, kind, name, tagline, color, logo, cover, coverPosition, about, website, materialsPerHour, rating, reviewsCount,
//        jobsDone, responseMinutes, badges, languages, listing, featured, promo, categories, services, lowest, areas, hours,
//        emergency, partnerSince }], total, page, pageSize, pages }
export const listRoute = publicRoute(
  async ({ req, locale }) => {
    const query = parseQuery(req, listQuery);
    // An area Cleany doesn't serve answers AREA_NOT_FOUND, like GET /companies/nearby
    if (query.area && !(await queryOne(`SELECT 1 FROM service_areas WHERE key = $1 AND is_active`, [query.area]))) throw new AppError("AREA_NOT_FOUND", "Choose one of the areas Cleany serves");
    const { companies } = await cached(`companies:${locale}:${query.category ?? ""}`, ttl(), () => loadList(locale, query.category ?? null));
    const q = query.q?.toLowerCase();
    let list = companies.filter((c) => (!query.area || c.areas.some((a) => a.key === query.area)) && (!q || c.name.toLowerCase().includes(q)));
    if (query.sort === "featured") list = [...list].sort((a, b) => listingRank(a.listing) - listingRank(b.listing));
    const lowest = (c: (typeof list)[number]) => c.lowest?.hourly ?? c.lowest?.from ?? Number.POSITIVE_INFINITY;
    if (query.sort === "name") list = [...list].sort((a, b) => a.name.localeCompare(b.name, locale));
    else if (query.sort === "price") list = [...list].sort((a, b) => lowest(a) - lowest(b));
    else if (query.sort === "newest") list = [...list].sort((a, b) => String(b.partnerSince ?? "").localeCompare(String(a.partnerSince ?? "")));
    return ok(pageOf(list, query.page, query.pageSize));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 20, pages: 1 } },
);

interface ServiceRow {
  id: string;
  category_key: string;
  type_key: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  price_type: PriceType;
  price: string | null;
  min_hours: string | null;
}

async function loadCompany(id: string, locale: Locale) {
  const [rows, lists] = await Promise.all([visibleCompanies({ id }), names()]);
  const c = rows[0];
  if (!c) throw new AppError("COMPANY_NOT_FOUND", "This company isn't available");
  const services = await queryRows<ServiceRow>(
    `SELECT s.id, s.category_key, s.type_key, s.name_en, s.name_ar, s.description_en, s.description_ar, s.price_type, s.price, s.min_hours
       FROM company_services s ${SERVICE_JOINS}
      WHERE s.company_id = $1 AND ${SERVICE_SHOWS}
      ORDER BY c.sort_order, t.sort_order, s.sort_order, s.created_at`,
    [c.id],
  );
  const [pictures, photos] = await Promise.all([picturesFor("company", [c.id]), picturesFor("company_service", services.map((s) => s.id))]);
  const company = present(c, pictures, lists, locale);
  return {
    company,
    /** Its price for cleaning materials, per worker-hour (when it brings them) */
    materialsPerHour: Number(c.materials_per_hour),
    /** Its services customers can book now, by category (book them with POST /estimate and its companyId) */
    categories: lists.categories
      .filter((k) => services.some((s) => s.category_key === k.key))
      .map((k) => ({
        key: k.key,
        name: pick(k.name_en, k.name_ar, locale),
        /** estimate: the booking form shows a price · quote: a free inspection, then a quotation */
        pricing: k.pricing,
        services: services
          .filter((s) => s.category_key === k.key)
          .map((s) => ({
            id: s.id,
            typeKey: s.type_key,
            name: pick(s.name_en, s.name_ar, locale),
            description: pick(s.description_en, s.description_ar, locale),
            /** hourly: per worker-hour · fixed: the visit · from: a starting price (a quotation follows) · quote */
            priceType: s.price_type,
            price: n(s.price),
            /** The company's minimum hours (null: the service's own) */
            minHours: n(s.min_hours),
            photo: photos.get(s.id)?.photo ?? null,
          })),
      })),
  };
}

// GET /api/v1/companies/:id?record=false (no sign-in) -> { company, materialsPerHour, categories: [{ key, name, pricing, services }] }
//   Cleany's own company too. Opening it adds it to "recently viewed" unless record=false (loading it in the background)
export const companyRoute = publicRoute<{ id: string }>(
  async ({ req, params, locale, client }) => {
    if (!z.string().uuid().safeParse(params.id).success) throw new AppError("COMPANY_NOT_FOUND", "This company isn't available");
    const company = await cached(`company:${locale}:${params.id}`, ttl(), () => loadCompany(params.id, locale));
    if (new URL(req.url).searchParams.get("record") !== "false") await noteViewed(req, client.deviceId, "company", params.id);
    return ok(company);
  },
  { empty: null },
);

const reviewsQuery = z.object({
  /** newest (the default) · highest · lowest */
  sort: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["newest", "highest", "lowest"]).default("newest")),
  /** Only this many stars */
  rating: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(1).max(5).optional()),
  ...pageQuery,
});

// GET /api/v1/companies/:id/reviews?sort=newest|highest|lowest&rating&page&pageSize (public; `count` and `average` are all the company's reviews, `total` the filtered ones) -> { average, count, items: [{ rating, tags, comment, reply, name, createdAt }], total, page, pageSize, pages }
// Published reviews, newest first; the customer by first name only. Cleany's own company works too.
export const reviewsRoute = publicRoute<{ id: string }>(
  async ({ req, params }) => {
    if (!z.string().uuid().safeParse(params.id).success) throw new AppError("COMPANY_NOT_FOUND", "This company isn't available");
    const q = parseQuery(req, reviewsQuery);
    const [rows, summary] = await Promise.all([
      queryRows<{ id: string; rating: number; tags: string[]; comment: string | null; reply: string | null; first_name: string | null; created_at: Date }>(
        `SELECT r.id, r.rating, r.tags, r.comment, r.reply, split_part(btrim(COALESCE(m.name, b.contact_name, '')), ' ', 1) AS first_name, r.created_at
           FROM reviews r JOIN bookings b ON b.id = r.booking_id LEFT JOIN members m ON m.id = r.member_id
          WHERE r.company_id = $1 AND r.status = 'published' AND ($4::int IS NULL OR r.rating = $4)
          ORDER BY ${{ newest: "r.created_at DESC", highest: "r.rating DESC, r.created_at DESC", lowest: "r.rating, r.created_at DESC" }[q.sort]} LIMIT $2 OFFSET $3`,
        [params.id, q.pageSize, (q.page - 1) * q.pageSize, q.rating ?? null],
      ),
      queryRows<{ n: string; shown: string; avg: string | null; spread: Record<string, number> }>(
        `SELECT count(*) AS n, count(*) FILTER (WHERE $2::int IS NULL OR rating = $2) AS shown, round(avg(rating), 1) AS avg,
                jsonb_build_object('5', count(*) FILTER (WHERE rating = 5), '4', count(*) FILTER (WHERE rating = 4), '3', count(*) FILTER (WHERE rating = 3), '2', count(*) FILTER (WHERE rating = 2), '1', count(*) FILTER (WHERE rating = 1)) AS spread
           FROM reviews WHERE company_id = $1 AND status = 'published'`,
        [params.id, q.rating ?? null],
      ),
    ]);
    const total = Number(summary[0]?.shown ?? 0);
    return ok({
      average: summary[0]?.avg === null || summary[0]?.avg === undefined ? null : Number(summary[0].avg),
      count: Number(summary[0]?.n ?? 0),
      /** How many of each star (the rating filter's chips) */
      spread: summary[0]?.spread ?? { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
      ...paged(
        rows.map((r) => ({ id: r.id, rating: r.rating, tags: r.tags, comment: r.comment, reply: r.reply, name: r.first_name || null, createdAt: r.created_at.toISOString() })),
        total,
        q.page,
        q.pageSize,
      ),
    });
  },
  { empty: { average: null, count: 0, items: [], total: 0, page: 1, pageSize: 20, pages: 1 } },
);

/** The partner companies customers can book now, as the list shows them (for Search and Nearby) */
export async function companyCards(locale: Locale) {
  return (await cached(`companies:${locale}:`, ttl(), () => loadList(locale, null))).companies;
}
