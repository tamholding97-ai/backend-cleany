import { z } from "zod";
import { readAppHome } from "@cleany/rules/app-home";
import { likePattern, normalizeSearch, normSql } from "@cleany/server/search-text";
import { shopOpen } from "@cleany/server/shop";
import type { Locale } from "@/config/constants";
import { db, queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { authenticate } from "@/middleware/auth.middleware";
import { parseQuery, publicRoute, type PublicContext } from "@/middleware/route";
import { catalogCategories } from "@/modules/catalog/catalog";
import { companyCards } from "@/modules/companies/companies";
import { listingRank } from "@cleany/rules/listing";
import { leadsOnly, PRODUCT_SELECT, presentProducts, type ProductRow } from "@/modules/shop/shop";
import { pageOf, paged } from "@/utils/paging";

// Search in the customer app: one box for the service categories, the services, the partner companies and the shop's
// products, in English or Arabic (letter forms and diacritics don't matter). The Search screen before typing: recent
// searches (the customer's, or a guest's by X-Device-Id), popular searches (set in the dashboard), trending searches
// (what people searched this week and found), recently viewed, and the categories to browse. Companies near you: the
// ones that work in the customer's area.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const pick = (locale: Locale, en: string, ar: string) => (locale === "ar" ? ar || en : en);
const KINDS = ["categories", "services", "companies", "products"] as const;
type Kind = (typeof KINDS)[number];
/** How many of each a combined search shows (the rest: type=…) */
const PREVIEW: Record<Kind, number> = { categories: 4, services: 6, companies: 5, products: 6 };

// ---------------------------------------------------------------- who is searching

type Owner = { memberId: string; deviceId: null } | { memberId: null; deviceId: string };

/** The signed-in customer, or a guest's device; null when neither (nothing is remembered then) */
async function ownerOf(ctx: PublicContext): Promise<Owner | null> {
  if (ctx.req.headers.get("authorization")) {
    const member = await authenticate(ctx.req);
    return { memberId: member.id, deviceId: null };
  }
  return ctx.client.deviceId ? { memberId: null, deviceId: ctx.client.deviceId } : null;
}
const OWNER_SQL = (alias = "") => `((${alias}member_id = $1) OR ($1::uuid IS NULL AND ${alias}member_id IS NULL AND ${alias}device_id = $2))`;
const ownerValues = (o: Owner) => [o.memberId, o.deviceId];

// ---------------------------------------------------------------- matching

const words = (text: string) => normalizeSearch(text);
/** 0: the name starts with it · 1: a word in the name does · 2: it's somewhere */
const score = (name: string, q: string) => {
  const n = words(name);
  return n.startsWith(q) ? 0 : n.split(" ").some((w) => w.startsWith(q)) ? 1 : 2;
};

async function findCategories(q: string, locale: Locale) {
  const [mine, en, ar] = await Promise.all([catalogCategories(locale), catalogCategories("en" as Locale), catalogCategories("ar" as Locale)]);
  const hit = (key: string) =>
    [en, ar].some((list) => {
      const c = list.find((x) => x.key === key);
      // Its names, description and search words (set in the dashboard: "maid", "مكيف"…)
      return !!c && (words(c.name).includes(q) || words(c.description).includes(q) || c.keywords.some((k) => words(k).includes(q)));
    });
  return mine.filter((c) => hit(c.key)).sort((a, b) => score(a.name, q) - score(b.name, q));
}

async function findServices(q: string, locale: Locale) {
  const like = likePattern(q);
  const rows = await queryRows<{ key: string; name_en: string; name_ar: string; description_en: string; description_ar: string; pricing: string; category_key: string; category_en: string; category_ar: string }>(
    `SELECT t.key, t.name_en, t.name_ar, t.description_en, t.description_ar, t.pricing, c.key AS category_key, c.name_en AS category_en, c.name_ar AS category_ar
       FROM service_types t JOIN service_categories c ON c.id = t.category_id
      WHERE t.is_active AND c.is_active AND (${["t.name_en", "t.name_ar", "t.description_en", "t.description_ar"].map((col) => `${normSql(col)} LIKE $1`).join(" OR ")})
      ORDER BY c.sort_order, t.sort_order LIMIT 200`,
    [like],
  );
  return rows
    .map((t) => ({
      key: t.key,
      name: pick(locale, t.name_en, t.name_ar),
      description: pick(locale, t.description_en, t.description_ar),
      /** estimate: priced in the booking form · quote: a quotation after a free inspection */
      pricing: t.pricing,
      /** The app opens the category's booking form with this service chosen */
      category: { key: t.category_key, name: pick(locale, t.category_en, t.category_ar) },
    }))
    .sort((a, b) => score(a.name, q) - score(b.name, q));
}

async function findCompanies(q: string, locale: Locale, sort: string) {
  const [mine, en, ar] = await Promise.all([companyCards(locale), companyCards("en" as Locale), companyCards("ar" as Locale)]);
  const hit = (id: string) =>
    [en, ar].some((list) => {
      const c = list.find((x) => x.id === id);
      return !!c && (words(c.name).includes(q) || words(c.tagline).includes(q) || c.categories.some((k) => words(k.name).includes(q)));
    });
  const lowest = (c: (typeof mine)[number]) => c.lowest.hourly ?? c.lowest.from ?? Number.POSITIVE_INFINITY;
  const list = mine.filter((c) => hit(c.id));
  if (sort === "name") return list.sort((a, b) => a.name.localeCompare(b.name, locale));
  if (sort === "price_asc") return list.sort((a, b) => lowest(a) - lowest(b));
  // The best matches, premium and featured companies first (set by Cleany's team, or a promotion running now)
  return list.sort((a, b) => listingRank(a.listing) - listingRank(b.listing) || score(a.name, q) - score(b.name, q));
}

async function findProducts(q: string, locale: Locale, sort: string) {
  if (!(await shopOpen(db))) return [];
  const like = likePattern(q);
  const order = { price_asc: "p.price", price_desc: "p.price DESC", name: "p.name_en" }[sort] ?? `(${normSql(locale === "ar" ? "p.name_ar" : "p.name_en")} LIKE $2) DESC, p.best_seller DESC, p.name_en`;
  const rows = await queryRows<ProductRow>(
    // One of each product's sizes and packs
    `${leadsOnly(`${PRODUCT_SELECT} AND (${["p.name_en", "p.name_ar", "p.size_en", "p.size_ar", "p.search_words", "p.desc_en", "p.desc_ar"].map((c) => `${normSql(c)} LIKE $1`).join(" OR ")})`)}
      ORDER BY ${order} LIMIT 200`,
    sort in { price_asc: 1, price_desc: 1, name: 1 } ? [like] : [like, like.slice(1)],
  );
  return presentProducts(rows, locale);
}

async function find(kind: Kind, q: string, locale: Locale, sort: string): Promise<unknown[]> {
  if (kind === "categories") return findCategories(q, locale);
  if (kind === "services") return findServices(q, locale);
  if (kind === "companies") return findCompanies(q, locale, sort);
  return findProducts(q, locale, sort);
}

/** Remembers a search (a customer's, or a guest's device); the same words again within 2 minutes count once */
async function remember(owner: Owner, query: string, normalized: string, locale: Locale, results: number) {
  const again = await queryOne<{ id: string }>(
    `SELECT id FROM search_queries WHERE ${OWNER_SQL()} AND normalized = $3 AND created_at > now() - interval '2 minutes' ORDER BY created_at DESC LIMIT 1`,
    [...ownerValues(owner), normalized],
  );
  if (again) await db.query(`UPDATE search_queries SET results = $2, hidden = false, created_at = now() WHERE id = $1`, [again.id, results]);
  else
    await db.query(`INSERT INTO search_queries (member_id, device_id, query, normalized, lang, results) VALUES ($1, $2, $3, $4, $5, $6)`, [
      owner.memberId,
      owner.deviceId,
      query.slice(0, 100),
      normalized,
      locale === "ar" ? "ar" : "en",
      results,
    ]);
}

const searchQuery = z.object({
  q: z.string().trim().min(1).max(100),
  /** all (a few of each, with each kind's total; the default) · categories · services · companies · products (a page of one kind) */
  type: z.preprocess(blank, z.enum(["all", ...KINDS]).default("all")),
  /** relevance (the default) · name · price_asc · price_desc (products; companies: price_asc) */
  sort: z.preprocess(blank, z.enum(["relevance", "name", "price_asc", "price_desc"]).default("relevance")),
  /** false: don't keep it in Recent searches (search as you type) */
  record: z.preprocess(blank, z.enum(["true", "false"]).default("true")),
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(10_000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(50).default(20)),
});

// GET /api/v1/search?q&type=all|categories|services|companies|products&sort=relevance|name|price_asc|price_desc&record&page&pageSize (public)
//   type=all -> { q, total, categories: { items, total }, services: { … }, companies: { … }, products: { … } }
//   one type -> { q, type, items, total, page, pageSize, pages }
export const searchRoute = publicRoute(
  async (ctx) => {
    const p = parseQuery(ctx.req, searchQuery);
    const q = normalizeSearch(p.q);
    if (!q) throw new AppError("VALIDATION_ERROR", "Type what to search for");
    const owner = await ownerOf(ctx);
    let body: Record<string, unknown>;
    let total: number;
    if (p.type === "all") {
      const found = await Promise.all(KINDS.map((k) => find(k, q, ctx.locale, p.sort)));
      total = found.reduce((n, list) => n + list.length, 0);
      body = { q: p.q, total, ...Object.fromEntries(KINDS.map((k, i) => [k, { items: found[i].slice(0, PREVIEW[k]), total: found[i].length }])) };
    } else {
      const list = await find(p.type, q, ctx.locale, p.sort);
      total = list.length;
      body = { q: p.q, type: p.type, ...pageOf(list, p.page, p.pageSize) };
    }
    if (owner && p.record === "true" && p.page === 1) await remember(owner, p.q, q, ctx.locale, total).catch((error) => console.error("[mobile-api] remember search", error));
    return ok(body);
  },
  { empty: { q: "", total: 0, categories: { items: [], total: 0 }, services: { items: [], total: 0 }, companies: { items: [], total: 0 }, products: { items: [], total: 0 } } },
);

// ---------------------------------------------------------------- suggestions while typing

async function popularSearches(locale: Locale) {
  const row = await queryOne<{ value: { popular?: Array<{ en?: string; ar?: string }> } }>(`SELECT value FROM platform_settings WHERE key = 'search'`);
  return (row?.value?.popular ?? []).map((x) => pick(locale, x.en ?? "", x.ar ?? "")).filter(Boolean);
}

async function trending(days: number, limit: number) {
  return queryRows<{ query: string; searches: number }>(
    `SELECT (array_agg(query ORDER BY created_at DESC))[1] AS query, count(DISTINCT COALESCE(member_id::text, device_id))::int AS searches
       FROM search_queries WHERE created_at > now() - make_interval(days => $1) AND results > 0
      GROUP BY normalized ORDER BY searches DESC, max(created_at) DESC LIMIT $2`,
    [days, limit],
  );
}

const suggestQuery = z.object({ q: z.string().trim().min(1).max(100), limit: z.preprocess(blank, z.coerce.number().int().min(1).max(20).default(8)) });

// GET /api/v1/search/suggest?q&limit=8 (public) -> { items: [{ kind: query|category|service|company|product, text, key?, id? }] } (as you type; nothing is remembered)
export const suggestRoute = publicRoute(
  async ({ req, locale }) => {
    const p = parseQuery(req, suggestQuery);
    const q = normalizeSearch(p.q);
    const [popular, hot, categories, services, companies, products] = await Promise.all([
      popularSearches(locale),
      trending(30, 30),
      findCategories(q, locale),
      findServices(q, locale),
      findCompanies(q, locale, "relevance"),
      findProducts(q, locale, "relevance"),
    ]);
    const queries = [...new Set([...popular, ...hot.map((h) => h.query)])].filter((x) => words(x).startsWith(q) && words(x) !== q).slice(0, 3);
    const items = [
      ...queries.map((text) => ({ kind: "query", text })),
      ...categories.slice(0, 2).map((c) => ({ kind: "category", text: c.name, key: c.key })),
      ...services.slice(0, 3).map((s) => ({ kind: "service", text: s.name, key: s.key, category: s.category.key })),
      ...companies.slice(0, 2).map((c) => ({ kind: "company", text: c.name, id: c.id })),
      ...products.slice(0, 3).map((x) => ({ kind: "product", text: x.name, id: x.id })),
    ];
    return ok({ items: items.slice(0, p.limit) });
  },
  { empty: { items: [] } },
);

// ---------------------------------------------------------------- recent searches

async function recent(owner: Owner, limit: number) {
  const rows = await queryRows<{ id: string; query: string; created_at: Date }>(
    `SELECT DISTINCT ON (normalized) id, query, created_at FROM search_queries WHERE ${OWNER_SQL()} AND NOT hidden ORDER BY normalized, created_at DESC`,
    ownerValues(owner),
  );
  return rows
    .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
    .slice(0, limit)
    .map((r) => ({ id: r.id, query: r.query, at: r.created_at.toISOString() }));
}

// GET /api/v1/search/recent (signed in, or a guest with X-Device-Id) -> { items: [{ id, query, at }] } (newest first, each words once, up to 15)
export const recentRoute = publicRoute(
  async (ctx) => {
    const owner = await ownerOf(ctx);
    return ok({ items: owner ? await recent(owner, 15) : [] });
  },
  { empty: { items: [] } },
);

// DELETE /api/v1/search/recent -> { ok } (Clear all)
export const clearRecentRoute = publicRoute(async (ctx) => {
  const owner = await ownerOf(ctx);
  if (owner) await db.query(`UPDATE search_queries SET hidden = true WHERE ${OWNER_SQL()} AND NOT hidden`, ownerValues(owner));
  return ok({ ok: true });
});

// DELETE /api/v1/search/recent/:id -> { ok } (the ×: that search's words are gone from Recent searches)
export const removeRecentRoute = publicRoute<{ id: string }>(async (ctx) => {
  const owner = await ownerOf(ctx);
  if (!owner || !/^\d{1,18}$/.test(ctx.params.id)) throw new AppError("SEARCH_NOT_FOUND", "This search isn't in your recent searches");
  const res = await db.query(
    `UPDATE search_queries SET hidden = true WHERE ${OWNER_SQL()} AND normalized = (SELECT normalized FROM search_queries WHERE id = $3 AND ${OWNER_SQL()}) AND NOT hidden`,
    [...ownerValues(owner), ctx.params.id],
  );
  if (!res.rowCount) throw new AppError("SEARCH_NOT_FOUND", "This search isn't in your recent searches");
  return ok({ ok: true });
});

// ---------------------------------------------------------------- trending

const trendingQuery = z.object({ days: z.preprocess(blank, z.coerce.number().int().min(1).max(90).default(7)), limit: z.preprocess(blank, z.coerce.number().int().min(1).max(30).default(10)) });

// GET /api/v1/search/trending?days=7&limit=10 (public) -> { items: [{ query, searches }] } (what most people searched and found, lately)
export const trendingRoute = publicRoute(
  async ({ req }) => {
    const p = parseQuery(req, trendingQuery);
    return ok({ items: await trending(p.days, p.limit) });
  },
  { empty: { items: [] } },
);

// ---------------------------------------------------------------- recently viewed

async function viewed(owner: Owner, locale: Locale, limit: number) {
  const rows = await queryRows<{ kind: "company" | "category" | "product"; ref: string; viewed_at: Date }>(
    `SELECT kind, ref, viewed_at FROM recently_viewed WHERE ${OWNER_SQL()} ORDER BY viewed_at DESC LIMIT 50`,
    ownerValues(owner),
  );
  if (!rows.length) return [];
  const productIds = rows.filter((r) => r.kind === "product" && /^[0-9a-f-]{36}$/i.test(r.ref)).map((r) => r.ref);
  const [companies, categories, products] = await Promise.all([
    rows.some((r) => r.kind === "company") ? companyCards(locale) : [],
    rows.some((r) => r.kind === "category") ? catalogCategories(locale) : [],
    productIds.length ? queryRows<ProductRow>(`${PRODUCT_SELECT} AND p.id = ANY($1::uuid[])`, [productIds]).then((p) => presentProducts(p, locale)) : [],
  ]);
  const out: Array<{ kind: string; viewedAt: string; item: unknown }> = [];
  for (const r of rows) {
    // Something no longer shown (a company paused, a product taken off) is left out
    const item = r.kind === "company" ? companies.find((c) => c.id === r.ref) : r.kind === "category" ? categories.find((c) => c.key === r.ref) : products.find((p) => p.id === r.ref);
    if (item) out.push({ kind: r.kind, viewedAt: r.viewed_at.toISOString(), item });
    if (out.length >= limit) break;
  }
  return out;
}

const viewedQuery = z.object({ kind: z.preprocess(blank, z.enum(["company", "category", "product"]).optional()), limit: z.preprocess(blank, z.coerce.number().int().min(1).max(30).default(15)) });

// GET /api/v1/search/recently-viewed?kind=company|category|product&limit=15 (signed in, or a guest with X-Device-Id) -> { items: [{ kind, viewedAt, item }] }
export const recentlyViewedRoute = publicRoute(
  async (ctx) => {
    const p = parseQuery(ctx.req, viewedQuery);
    const owner = await ownerOf(ctx);
    const items = owner ? await viewed(owner, ctx.locale, 50) : [];
    return ok({ items: items.filter((i) => !p.kind || i.kind === p.kind).slice(0, p.limit) });
  },
  { empty: { items: [] } },
);

// DELETE /api/v1/search/recently-viewed -> { ok }
export const clearViewedRoute = publicRoute(async (ctx) => {
  const owner = await ownerOf(ctx);
  if (owner) await db.query(`DELETE FROM recently_viewed WHERE ${OWNER_SQL()}`, ownerValues(owner));
  return ok({ ok: true });
});

// ---------------------------------------------------------------- the Search screen in one call

// GET /api/v1/search/home (public; signed in or with X-Device-Id: their own) -> { recent, popular, trending, recentlyViewed, categories, shopOpen }
export const homeRoute = publicRoute(
  async (ctx) => {
    const owner = await ownerOf(ctx);
    const [popular, hot, cats, saved, open, mine, seen] = await Promise.all([
      popularSearches(ctx.locale),
      trending(7, 8),
      catalogCategories(ctx.locale),
      queryOne<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'app_home'`),
      shopOpen(db),
      owner ? recent(owner, 8) : [],
      owner ? viewed(owner, ctx.locale, 10) : [],
    ]);
    // Browse categories: the Home's order and visibility (Customer app -> Home & pop-up)
    const home = readAppHome(saved?.value ?? null, cats.map((c) => c.key));
    const categories = home.categories.filter((c) => c.visible).map((c) => cats.find((x) => x.key === c.key)!).filter(Boolean);
    return ok({ recent: mine, popular, trending: hot, recentlyViewed: seen, categories, shopOpen: open });
  },
  { empty: { recent: [], popular: [], trending: [], recentlyViewed: [], categories: [], shopOpen: false } },
);

// ---------------------------------------------------------------- companies near you

const nearbyQuery = z.object({
  /** The area (its key); or, signed in, `addressId` or the default address */
  area: z.preprocess(blank, z.string().trim().max(60).optional()),
  addressId: z.preprocess(blank, z.string().uuid().optional()),
  category: z.preprocess(blank, z.string().trim().max(60).optional()),
  /** featured (the default) · name · price */
  sort: z.preprocess(blank, z.enum(["featured", "name", "price"]).default("featured")),
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(10_000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(50).default(20)),
});

// GET /api/v1/companies/nearby?area|addressId&category&sort=featured|name|price&page&pageSize (public; signed in: the default address by default)
//   -> { area: { key, name }, items, total, page, pageSize, pages } · AREA_REQUIRED (no area, and no saved address)
export const nearbyRoute = publicRoute(
  async ({ req, locale }) => {
    const p = parseQuery(req, nearbyQuery);
    let area = p.area ?? null;
    if (!area && req.headers.get("authorization")) {
      const member = await authenticate(req);
      const a = await queryOne<{ area_key: string | null }>(
        p.addressId
          ? `SELECT area_key FROM customer_addresses WHERE id = $2 AND member_id = $1 AND deleted_at IS NULL`
          : `SELECT area_key FROM customer_addresses WHERE member_id = $1 AND deleted_at IS NULL ORDER BY is_default DESC, created_at DESC LIMIT 1`,
        p.addressId ? [member.id, p.addressId] : [member.id],
      );
      if (p.addressId && !a) throw new AppError("ADDRESS_NOT_FOUND", "This address doesn't exist");
      area = a?.area_key ?? null;
    }
    if (!area) throw new AppError("AREA_REQUIRED", "Choose your area");
    const named = await queryOne<{ key: string; name_en: string; name_ar: string }>(`SELECT key, name_en, name_ar FROM service_areas WHERE key = $1 AND is_active`, [area]);
    if (!named) throw new AppError("AREA_NOT_FOUND", "Choose one of the areas Cleany serves");
    const lowest = (c: Awaited<ReturnType<typeof companyCards>>[number]) => c.lowest.hourly ?? c.lowest.from ?? Number.POSITIVE_INFINITY;
    let list = (await companyCards(locale)).filter((c) => c.areas.some((a) => a.key === named.key) && (!p.category || c.categories.some((k) => k.key === p.category)));
    if (p.sort === "name") list = [...list].sort((a, b) => a.name.localeCompare(b.name, locale));
    if (p.sort === "price") list = [...list].sort((a, b) => lowest(a) - lowest(b));
    else if (p.sort !== "name") list = [...list].sort((a, b) => listingRank(a.listing) - listingRank(b.listing));
    const page = pageOf(list, p.page, p.pageSize);
    return ok({ area: { key: named.key, name: pick(locale, named.name_en, named.name_ar) }, ...paged(page.items, page.total, page.page, page.pageSize) });
  },
  { empty: { area: null, items: [], total: 0, page: 1, pageSize: 20, pages: 1 } },
);
