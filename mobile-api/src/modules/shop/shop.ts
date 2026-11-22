import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { addDays, qatarDay } from "@cleany/rules/team";
import {
  belowMinOrder,
  cartTotals,
  CLEANY_STORE,
  customerCanCancel,
  deliveryDays,
  CLOSES_BEFORE_MS,
  maxPerOrder,
  PAY_METHODS,
  PRODUCT_UNIT_NAMES,
  paymentOnPlace,
  readShopSettings,
  shopReceiptReady,
  shopSteps,
  SLOT_IDS,
  standardWindow,
  stockState,
  visitFits,
  windowLabel,
  shopStatusLabel,
  type DeliveryType,
  type ProductUnit,
  type ShopSettings,
} from "@cleany/rules/shop";
import { readAppHome } from "@cleany/rules/app-home";
import { bookingFileFor, fileResponse } from "@cleany/server/booking-files";
import { deliversTo, pickBranch, productShown, storeCategories } from "@cleany/server/mart";
import { likePattern, normalizeSearch, normSql } from "@cleany/server/search-text";
import {
  cancelShopOrder,
  moveStock,
  noticeShopCompany,
  noticeShopCustomer,
  presentShopOrder,
  SHOP_ORDER_SELECT,
  shopDeliveryPhotos,
  shopOpen,
  shopOrderEvents,
  shopOrderItems,
  shopSettings,
  STORE_SELECT,
  storeByKey,
  storeNow,
  storeLive,
  storeOrThrow,
  takenWindows,
  type ShopOrderRow,
  type StoreRow,
} from "@cleany/server/shop";
import type { Locale } from "@/config/constants";
import { errorMessage } from "@/i18n/messages";
import { db, queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { hasValidSignature, signedPath } from "@/lib/signed-url";
import { picturesFor } from "@/lib/media";
import { getPrivate } from "@/lib/storage";
import { created, ok } from "@/lib/response";
import { noteViewed } from "@/lib/viewed";
import { authenticate } from "@/middleware/auth.middleware";
import { parseBody, parseQuery, publicRoute, route, type PublicContext } from "@/middleware/route";
import { savedAddress } from "@/modules/addresses/addresses";
import { shopReceiptHtml } from "./receipt-html";
import { paged, pageQuery } from "@/utils/paging";

// Cleany Shop in the app (the app spec v1.8, "Cleany Shop API"): the catalogue and a product (public), the cart (a
// customer's, or a guest's by X-Device-Id, joining the customer's at sign-in), the delivery times, checkout and the
// customer's orders (tracking, cancelling until packed, buy again). Prices and stock are the server's: the app sends
// products and quantities only. Products, stock, delivery settings and the orders are run in the dashboard
// (Cleany Shop).
//
// Several shops (C170): Cleany's own and partner shops (Lulu…), each run by its company. Every call takes the shop
// (`store`; none: Cleany's), a basket holds one shop's products at a time (another shop's: 409 CART_OTHER_STORE, or
// `replace: true` to start a new basket), and the products, cart and orders carry their shop.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const pick = (locale: Locale, en: string, ar: string) => (locale === "ar" ? ar || en : en);
const memberIfSignedIn = async (req: NextRequest) => (req.headers.get("authorization") ? authenticate(req) : null);
const UUID = /^[0-9a-f-]{36}$/i;

/** An expected refusal that carries what the app needs to show (the quantity left, the new total) */
class ShopError extends AppError {
  constructor(
    code: string,
    message: string,
    readonly data: unknown,
    readonly extra: { status?: 400 | 409; details?: Record<string, unknown>; text?: { en: string; ar: string } } = {},
  ) {
    super(code, message);
  }
}
async function answer(locale: Locale, fn: () => Promise<Response>) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ShopError)
      return NextResponse.json(
        { success: false, data: e.data, code: e.code, message: e.extra.text?.[locale] ?? errorMessage(e.code, locale, e.message), ...(e.extra.details ? { details: e.extra.details } : {}) },
        { status: e.extra.status ?? 400 },
      );
    throw e;
  }
}

async function assertOpen(q: Queryable = db) {
  if (!(await shopOpen(q))) throw new AppError("SHOP_CLOSED", "Cleany Shop is closed for now");
}

// ---------------------------------------------------------------- the shops

const storeField = z.preprocess(blank, z.string().trim().toLowerCase().max(40).optional());

/** The shop a call means (`store`; none: Cleany's): STORE_NOT_FOUND when there's no such shop on */
const storeFor = (key: string | undefined, q: Queryable = db) => storeOrThrow(q, key || CLEANY_STORE);

/** The shops' logos and covers */
const storePictures = (rows: Array<{ id: string }>) => picturesFor("shop_store", [...new Set(rows.map((r) => r.id))]);
const logoOf = (pics: Awaited<ReturnType<typeof storePictures>>, id: string) => pics.get(id)?.logo ?? null;

/** A shop, short: on a product, the cart and an order */
const briefStore = (s: { id: string; key: string; name_en: string; name_ar: string }, locale: Locale, logo: unknown) => ({ id: s.key, name: pick(locale, s.name_en, s.name_ar), logo });

/** The shops as the list shows them (`short`: the search's; `area`: whether each delivers there) */
async function presentStores(rows: StoreRow[], locale: Locale, short = false, area?: string) {
  const [pics, on, cleany, delivers] = await Promise.all([storePictures(rows), shopOpen(db), shopSettings(db), area ? deliversTo(db, rows.map((r) => r.key), area) : null]);
  const now = new Date();
  return rows.map((r) => {
    const settings = r.key === CLEANY_STORE ? cleany : readShopSettings(r.settings);
    const hours = storeNow(r, on, now);
    const tags = locale === "ar" && r.tags_ar.length ? r.tags_ar : r.tags_en;
    const eta = r.eta_min !== null && r.eta_max !== null ? { min: r.eta_min, max: r.eta_max } : null;
    const base = {
      id: r.key,
      name: pick(locale, r.name_en, r.name_ar),
      logo: pics.get(r.id)?.logo ?? null,
      // No shop ratings yet
      rating: null,
      eta,
      /** 0: free delivery */
      deliveryFee: settings.freeAll ? 0 : settings.fee,
      open: hours.open,
    };
    if (short) return base;
    return {
      ...base,
      tagline: pick(locale, r.tagline_en, r.tagline_ar) || null,
      cover: pics.get(r.id)?.cover ?? null,
      tags,
      ratingCount: null,
      freeOver: settings.freeAll ? null : settings.freeOver,
      minOrder: Number(r.min_order) > 0 ? Number(r.min_order) : null,
      opensAt: hours.opensAt,
      closesAt: hours.closesAt,
      promo: pick(locale, r.promo_en, r.promo_ar) || null,
      /** With `?area=`: whether it delivers there (its branches' zones); null without one */
      deliversHere: delivers ? (delivers.get(r.key) ?? true) : null,
    };
  });
}

const storesQuery = z.object({
  /** The customer's area (a service area's key, e.g. their address's): each shop says whether it delivers there */
  area: z.preprocess(blank, z.string().trim().max(60).optional()),
});

// GET /api/v1/shop/stores?area (public) -> [{ id, name, tagline, logo, cover, tags, rating, ratingCount, eta, deliveryFee, freeOver, minOrder, open, opensAt,
// closesAt, promo, deliversHere }] in the order to show them (the shops in the app; with one, the app keeps the single-shop Shop)
export const storesRoute = publicRoute(
  async ({ req, locale }) => {
    const q = parseQuery(req, storesQuery);
    const rows = await queryRows<StoreRow>(`${STORE_SELECT} AND ${storeLive("s")} ORDER BY s.sort_order, s.name_en`);
    return ok(await presentStores(rows, locale, false, q.area));
  },
  { empty: [] },
);

// GET /api/v1/shop/mart?area (public) -> { title, intro, featured, stores, shopOn } Cleany Mart's page: its title and
// introduction (Customer app -> Home & pop-up -> texts), Cleany's own shop for the banner at the top (its cover, tagline
// and promo, set in Cleany Shop -> Shops) and the other shops in the app below it ("Companies & stores")
export const martRoute = publicRoute(
  async ({ req, locale }) => {
    const q = parseQuery(req, storesQuery);
    const [rows, home, shopOn] = await Promise.all([
      queryRows<StoreRow>(`${STORE_SELECT} AND ${storeLive("s")} ORDER BY s.sort_order, s.name_en`),
      queryOne<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'app_home'`),
      shopOpen(db),
    ]);
    const texts = readAppHome(home?.value ?? null, []).texts;
    const shown = await presentStores(rows, locale, false, q.area);
    return ok({
      title: pick(locale, texts.martTitle.en, texts.martTitle.ar),
      intro: pick(locale, texts.martIntro.en, texts.martIntro.ar),
      /** Cleany's own shop, for the banner (null: it isn't in the app) */
      featured: shown.find((x) => x.id === CLEANY_STORE) ?? null,
      /** The other shops, in order */
      stores: shown.filter((x) => x.id !== CLEANY_STORE),
      /** The Shop tab's switch (off: the app hides the Shop tab) */
      shopOn,
    });
  },
  { empty: { title: "Cleany Mart", intro: "", featured: null, stores: [], shopOn: false } },
);

// ---------------------------------------------------------------- the catalogue

export interface ProductRow {
  id: string;
  category_key: string;
  name_en: string;
  name_ar: string;
  size_en: string;
  size_ar: string;
  price: string;
  stock: number;
  low_stock: number;
  desc_en: string;
  desc_ar: string;
  how_en: string;
  how_ar: string;
  best_seller: boolean;
  used_by_team: boolean;
  was_price: string | null;
  store_key: string;
  store_id: string;
  store_en: string;
  store_ar: string;
  subcategory_id: string | null;
  sub_en: string | null;
  sub_ar: string | null;
  // Cleany Mart step 2
  group_id: string | null;
  brand_en: string;
  brand_ar: string;
  unit: ProductUnit;
  warning_en: string;
  warning_ar: string;
  sds_url: string;
  max_per_order: number | null;
  /** For a list's order: the category's, the product's, the shop's, when it was added */
  cat_order: number;
  shelf_order: number;
  store_order: number;
  created_at: Date;
}

const PRODUCT_COLUMNS = `p.id, p.category_key, p.name_en, p.name_ar, p.size_en, p.size_ar, p.price, p.stock, p.low_stock, p.desc_en, p.desc_ar, p.how_en, p.how_ar, p.best_seller, p.used_by_team,
                         p.was_price, p.store_key, st.id AS store_id, st.name_en AS store_en, st.name_ar AS store_ar,
                         sub.id AS subcategory_id, sub.name_en AS sub_en, sub.name_ar AS sub_ar,
                         p.group_id, p.brand_en, p.brand_ar, p.unit, p.warning_en, p.warning_ar, p.sds_url, p.max_per_order,
                         c.sort_order AS cat_order, p.sort_order AS shelf_order, st.sort_order AS store_order, p.created_at`;
/** The products that can be shown: on (approved, not hidden by Cleany), in a category that's on, of a shop that's on */
export const PRODUCT_SELECT = `SELECT ${PRODUCT_COLUMNS}
                          FROM shop_products p JOIN shop_categories c ON c.key = p.category_key
                          JOIN shop_stores st ON st.key = p.store_key AND ${storeLive("st")}
                          LEFT JOIN shop_subcategories sub ON sub.id = p.subcategory_id AND sub.deleted_at IS NULL AND sub.is_active
                         WHERE ${productShown("p")} AND c.is_active`;

/**
 * A list's products, one of each product's sizes and packs (Mart step 2): of a group's that match, the one in stock,
 * then the first in its shop's order, then the cheapest. `sql` is PRODUCT_SELECT with its conditions; the result is
 * `p` again, with the columns of ProductRow (sort by them: p.cat_order, p.shelf_order, p.store_order, p.price…).
 */
export const leadsOnly = (sql: string) =>
  `SELECT * FROM (SELECT x.*, row_number() OVER (PARTITION BY COALESCE(x.group_id, x.id) ORDER BY (x.stock > 0) DESC, x.shelf_order, x.price, x.id) AS lead_rank FROM (${sql}) x) p WHERE p.lead_rank = 1`;

/** A group's sizes and packs the app can show: how many, and the lowest price */
async function groupSizes(groupIds: string[]) {
  const ids = [...new Set(groupIds)];
  if (!ids.length) return new Map<string, { n: number; low: number }>();
  const rows = await queryRows<{ group_id: string; n: number; low: string }>(
    `SELECT p.group_id, count(*)::int AS n, min(p.price) AS low FROM shop_products p JOIN shop_categories c ON c.key = p.category_key
      WHERE p.group_id = ANY($1::uuid[]) AND ${productShown("p")} AND c.is_active GROUP BY p.group_id`,
    [ids],
  );
  return new Map(rows.map((r) => [r.group_id, { n: r.n, low: Number(r.low) }]));
}

/** Each shop's limit of one product in an order (its settings) */
async function shopLimits(storeKeys: string[]) {
  const keys = [...new Set(storeKeys)];
  const all = await Promise.all(keys.map((k) => shopSettings(db, k)));
  return new Map(keys.map((k, i) => [k, all[i].maxPerProduct]));
}

export async function presentProducts(rows: ProductRow[], locale: Locale, full = false) {
  const [pics, logos, sizes, limits] = await Promise.all([
    picturesFor("shop_product", rows.map((r) => r.id)),
    storePictures(rows.map((r) => ({ id: r.store_id }))),
    groupSizes(rows.flatMap((r) => (r.group_id ? [r.group_id] : []))),
    shopLimits(rows.map((r) => r.store_key)),
  ]);
  return rows.map((r) => {
    const state = stockState(r.stock, r.low_stock);
    const was = r.was_price === null ? null : Number(r.was_price);
    const group = r.group_id ? sizes.get(r.group_id) : undefined;
    const pic = pics.get(r.id);
    return {
      id: r.id,
      category: r.category_key,
      /** Its shop's subcategory in the category (Mart; null: none) */
      subcategory: r.subcategory_id ? { id: r.subcategory_id, name: pick(locale, r.sub_en ?? "", r.sub_ar ?? "") } : null,
      name: pick(locale, r.name_en, r.name_ar),
      size: pick(locale, r.size_en, r.size_ar),
      price: Number(r.price),
      /** The price before a discount (struck through, "−20%"); null when it isn't on offer */
      wasPrice: was !== null && was > Number(r.price) ? was : null,
      /** Its shop */
      store: briefStore({ id: r.store_id, key: r.store_key, name_en: r.store_en, name_ar: r.store_ar }, locale, logoOf(logos, r.store_id)),
      /** in · low ("Only 3 left": `left`) · out; `count`: how many there are */
      stock: { state, left: state === "in" ? null : r.stock, count: Math.max(0, r.stock) },
      bestSeller: r.best_seller,
      /** "Used by our team": Cleany's teams use it on their visits */
      usedByTeam: r.used_by_team,
      photo: pic?.photo ?? null,
      /** Its brand ("Dettol"; empty: none) */
      brand: pick(locale, r.brand_en, r.brand_ar),
      /** How it's sold: piece, bottle, can, bag, box, carton, pack, set, roll, litre, kg, metre (`name` in the app's language) */
      unit: { key: r.unit, name: PRODUCT_UNIT_NAMES[r.unit]?.[locale] ?? r.unit },
      /** How many sizes and packs it comes in (1: this one only; more: GET /shop/products/:id `variants`) */
      sizes: group?.n ?? 1,
      /** Its sizes' lowest price ("from QAR 12"; null: one size) */
      priceFrom: group && group.n > 1 ? group.low : null,
      /** At most this many in one order (its own limit, or its shop's) */
      maxPerOrder: maxPerOrder(r.max_per_order, limits.get(r.store_key) ?? 10),
      ...(full
        ? {
            description: pick(locale, r.desc_en, r.desc_ar),
            howToUse: pick(locale, r.how_en, r.how_ar),
            /** Safety warnings to show with it (empty: none) */
            warning: pick(locale, r.warning_en, r.warning_ar),
            /** Its safety data sheet (a link; empty: none) */
            sdsUrl: r.sds_url || null,
            /** Its photo and its more photos, in order (`photo` is the first) */
            photos: [pic?.photo, ...(pic?.gallery ?? [])].filter((x): x is NonNullable<typeof x> => Boolean(x)),
          }
        : {}),
    };
  });
}

const settingsView = (s: ShopSettings, store: StoreRow) => ({
  fee: s.fee,
  freeOver: s.freeOver,
  freeAll: s.freeAll,
  maxPerProduct: s.maxPerProduct,
  /** The basket's products must reach this to order (null: no minimum) */
  minOrder: Number(store.min_order) > 0 ? Number(store.min_order) : null,
});

const catalogQuery = z.object({
  /** The shop ("lulu"; none: Cleany's) */
  store: storeField,
  category: z.preprocess(blank, z.string().trim().max(60).optional()),
  /** One of the shop's subcategories (its id, from `categories[].subcategories`) */
  subcategory: z.preprocess(blank, z.string().uuid().optional()),
  /** Search: the name, size, description and search words, in English or Arabic */
  q: z.preprocess(blank, z.string().trim().max(60).optional()),
  /** featured (the shop's order; the default) · best_sellers · price_asc · price_desc · name · newest */
  sort: z.preprocess(blank, z.enum(["featured", "best_sellers", "price_asc", "price_desc", "name", "newest"]).default("featured")),
  /** true: only what can be ordered now */
  inStock: z.preprocess(blank, z.enum(["true", "false"]).optional()),
  /** true: only the best sellers */
  bestSeller: z.preprocess(blank, z.enum(["true", "false"]).optional()),
  minPrice: z.preprocess(blank, z.coerce.number().min(0).optional()),
  maxPrice: z.preprocess(blank, z.coerce.number().min(0).optional()),
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(10_000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(50)),
});
/** Over leadsOnly's `p` */
const CATALOG_SORT = {
  featured: "p.cat_order, p.shelf_order, p.name_en",
  best_sellers: "p.best_seller DESC, (SELECT COALESCE(sum(i.qty), 0) FROM shop_order_items i JOIN shop_orders o ON o.id = i.order_id WHERE i.product_id = p.id AND o.status <> 'cancelled') DESC, p.name_en",
  price_asc: "p.price, p.name_en",
  price_desc: "p.price DESC, p.name_en",
  name: "p.name_en",
  newest: "p.created_at DESC",
} as const;

// GET /api/v1/shop?category&q&sort=featured|best_sellers|price_asc|price_desc|name|newest&inStock&bestSeller&minPrice&maxPrice&page&pageSize (public)
//   -> { open, categories: [{ key, name, description, products }], products, total, page, pageSize, pages, settings }
export const catalogRoute = publicRoute(
  async ({ req, locale }) => {
    const q = parseQuery(req, catalogQuery);
    const store = await storeFor(q.store);
    const like = q.q ? likePattern(normalizeSearch(q.q)) : null;
    const where = `${PRODUCT_SELECT} AND p.store_key = $7 AND ($1::text IS NULL OR p.category_key = $1)
           AND ($2::text IS NULL OR ${["p.name_en", "p.name_ar", "p.size_en", "p.size_ar", "p.search_words", "p.desc_en", "p.desc_ar"].map((c) => `${normSql(c)} LIKE $2`).join(" OR ")})
           AND ($3::boolean IS NULL OR NOT $3 OR p.stock > 0) AND ($4::boolean IS NULL OR NOT $4 OR p.best_seller)
           AND ($5::numeric IS NULL OR p.price >= $5) AND ($6::numeric IS NULL OR p.price <= $6) AND ($8::uuid IS NULL OR p.subcategory_id = $8)`;
    const values = [q.category ?? null, like, q.inStock ? q.inStock === "true" : null, q.bestSeller ? q.bestSeller === "true" : null, q.minPrice ?? null, q.maxPrice ?? null, store.key, q.subcategory ?? null];
    const [shopOn, settings, cats, rows, count, [shown]] = await Promise.all([
      shopOpen(db),
      shopSettings(db, store.key),
      // The shop's own categories, in its order (Mart): a partner's shop shows the ones it has products in; Cleany's every one (as before)
      storeCategories(db, store.key, true),
      // One of each product's sizes and packs (`sizes`, `priceFrom`)
      queryRows<ProductRow>(`${leadsOnly(where)} ORDER BY ${CATALOG_SORT[q.sort]} LIMIT $9 OFFSET $10`, [...values, q.pageSize, (q.page - 1) * q.pageSize]),
      queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM (${leadsOnly(where)}) x`, values),
      presentStores([store], locale),
    ]);
    const total = count?.n ?? 0;
    const catPics = await picturesFor("shop_category", cats.map((c) => c.id));
    return ok({
      /** The shop's switch: off (the Shop switch in Customer app -> Home & pop-up, the shop's own, or outside its hours), it can be browsed but not ordered from */
      open: shown.open,
      /** The shop (as in GET /shop/stores) */
      store: shown,
      /** The Shop tab's switch (off: the app hides the Shop tab) */
      shopOn,
      /** The shop's own categories, in its order: their names (both languages too), icon, colour, photo and its subcategories in them */
      categories: cats.map((c, i) => ({
        key: c.key,
        name: pick(locale, c.nameEn, c.nameAr),
        nameEn: c.nameEn,
        nameAr: c.nameAr,
        description: pick(locale, c.descEn, c.descAr),
        icon: c.icon,
        tint: c.tint,
        photo: catPics.get(c.id)?.photo ?? null,
        order: i + 1,
        products: c.products,
        /** The shop's subcategories in it that have products ({ id, name, products }; filter with `subcategory=`) */
        subcategories: c.subcategories.map((x) => ({ id: x.id, name: pick(locale, x.nameEn, x.nameAr), products: x.products })),
      })),
      products: await presentProducts(rows, locale),
      total,
      page: q.page,
      pageSize: q.pageSize,
      pages: Math.max(1, Math.ceil(total / q.pageSize)),
      settings: settingsView(settings, store),
    });
  },
  { empty: { open: false, store: null, shopOn: false, categories: [], products: [], total: 0, page: 1, pageSize: 50, pages: 1, settings: null } },
);

async function productRow(id: string, q: Queryable = db) {
  const r = UUID.test(id) ? await queryOne<ProductRow>(`${PRODUCT_SELECT} AND p.id = $1`, [id], q) : null;
  if (!r) throw new AppError("PRODUCT_NOT_FOUND", "This product isn't available");
  return r;
}

// GET /api/v1/shop/products/:id (public) -> the product with its description, how to use, warning, safety data sheet,
//   photos, `variants` (its sizes and packs, this one too) and `related` (You may also like)
export const productRoute = publicRoute<{ id: string }>(
  async ({ req, params, locale, client }) => {
    const r = await productRow(params.id);
    await noteViewed(req, client.deviceId, "product", r.id);
    const [related, sizes] = await Promise.all([
      queryRows<ProductRow>(
        `${leadsOnly(`${PRODUCT_SELECT} AND p.category_key = $1 AND p.id <> $2 AND p.store_key = $3 AND p.stock > 0 AND ($4::uuid IS NULL OR p.group_id IS DISTINCT FROM $4)`)}
         ORDER BY p.best_seller DESC, p.shelf_order LIMIT 4`,
        [r.category_key, r.id, r.store_key, r.group_id],
      ),
      r.group_id ? queryRows<ProductRow>(`${PRODUCT_SELECT} AND p.group_id = $1 ORDER BY p.sort_order, p.price, p.id`, [r.group_id]) : Promise.resolve([] as ProductRow[]),
    ]);
    const [product] = await presentProducts([r], locale, true);
    return ok({
      ...product,
      /** Its sizes and packs in the shop's order, this one too (`current`); empty: one size. Another one: GET /shop/products/:id */
      variants:
        sizes.length > 1
          ? sizes.map((v) => {
              const state = stockState(v.stock, v.low_stock);
              const was = v.was_price === null ? null : Number(v.was_price);
              return {
                id: v.id,
                size: pick(locale, v.size_en, v.size_ar),
                price: Number(v.price),
                wasPrice: was !== null && was > Number(v.price) ? was : null,
                stock: { state, left: state === "in" ? null : v.stock, count: Math.max(0, v.stock) },
                current: v.id === r.id,
              };
            })
          : [],
      related: await presentProducts(related, locale),
    });
  },
  { empty: null },
);

// ---------------------------------------------------------------- the cart

type Owner = { memberId: string; deviceId?: undefined } | { memberId?: undefined; deviceId: string };

/** The signed-in customer (a guest cart on this device joins theirs), or the guest's device */
async function cartOwner(ctx: PublicContext): Promise<Owner> {
  const member = await memberIfSignedIn(ctx.req);
  if (member) {
    if (ctx.client.deviceId) await joinGuestCart(member.id, ctx.client.deviceId);
    return { memberId: member.id };
  }
  if (!ctx.client.deviceId) throw new AppError("CART_NEEDS_DEVICE", "Send X-Device-Id, or sign in");
  return { deviceId: ctx.client.deviceId };
}

async function findCart(o: Owner, q: Queryable = db) {
  return (await queryOne<{ id: string }>(o.memberId ? `SELECT id FROM shop_carts WHERE member_id = $1` : `SELECT id FROM shop_carts WHERE device_id = $1`, [o.memberId ?? o.deviceId], q))?.id ?? null;
}
async function cartId(o: Owner, q: Queryable = db) {
  const r = await queryOne<{ id: string }>(
    o.memberId
      ? `INSERT INTO shop_carts (member_id) VALUES ($1) ON CONFLICT (member_id) DO UPDATE SET updated_at = now() RETURNING id`
      : `INSERT INTO shop_carts (device_id) VALUES ($1) ON CONFLICT (device_id) DO UPDATE SET updated_at = now() RETURNING id`,
    [o.memberId ?? o.deviceId],
    q,
  );
  return r!.id;
}

/**
 * A guest's cart joins the customer's at sign-in (quantities added, at most the per-product limit). Two shops' carts:
 * the guest's (the newest) is kept, and the customer's earlier one is emptied.
 */
async function joinGuestCart(memberId: string, deviceId: string) {
  const guest = await findCart({ deviceId });
  if (!guest) return;
  const guestStore = await cartStore(guest);
  // The shop's limit of one product, or the product's own
  const max = (await shopSettings(db, guestStore ?? CLEANY_STORE)).maxPerProduct;
  await withTransaction(async (tx) => {
    const mine = await cartId({ memberId }, tx);
    const myStore = await cartStore(mine, tx);
    if (guestStore && myStore && myStore !== guestStore) await tx.query(`DELETE FROM shop_cart_lines WHERE cart_id = $1`, [mine]);
    await tx.query(
      `INSERT INTO shop_cart_lines (cart_id, product_id, qty)
       SELECT $1, l.product_id, LEAST(l.qty, COALESCE(p.max_per_order, $3)) FROM shop_cart_lines l JOIN shop_products p ON p.id = l.product_id WHERE l.cart_id = $2
       ON CONFLICT (cart_id, product_id) DO UPDATE SET qty = LEAST(shop_cart_lines.qty + EXCLUDED.qty, (SELECT COALESCE(x.max_per_order, $3) FROM shop_products x WHERE x.id = EXCLUDED.product_id))`,
      [mine, guest, max],
    );
    await tx.query(`DELETE FROM shop_carts WHERE id = $1`, [guest]);
  });
}

interface LineRow extends ProductRow {
  qty: number;
}
async function cartLines(id: string | null, q: Queryable = db, lock = false) {
  if (!id) return [];
  return queryRows<LineRow>(
    `SELECT l.qty, ${PRODUCT_COLUMNS}
       FROM shop_cart_lines l JOIN shop_products p ON p.id = l.product_id JOIN shop_categories c ON c.key = p.category_key
       JOIN shop_stores st ON st.key = p.store_key AND ${storeLive("st")}
       LEFT JOIN shop_subcategories sub ON sub.id = p.subcategory_id AND sub.deleted_at IS NULL AND sub.is_active
      WHERE l.cart_id = $1 AND ${productShown("p")} AND c.is_active ORDER BY l.added_at, p.name_en ${lock ? "FOR UPDATE OF p" : ""}`,
    [id],
    q,
  );
}

/** The shop of a cart's products (null: empty). A basket holds one shop's at a time. */
async function cartStore(id: string | null, q: Queryable = db) {
  if (!id) return null;
  return (await queryOne<{ key: string }>(`SELECT p.store_key AS key FROM shop_cart_lines l JOIN shop_products p ON p.id = l.product_id WHERE l.cart_id = $1 ORDER BY l.added_at LIMIT 1`, [id], q))?.key ?? null;
}

async function cartView(id: string | null, locale: Locale, type: DeliveryType | null = null) {
  const lines = await cartLines(id);
  const store = lines.length ? await storeByKey(db, lines[0].store_key) : null;
  const settings = await shopSettings(db, store?.key ?? CLEANY_STORE);
  const [products, logos] = await Promise.all([presentProducts(lines, locale), store ? storePictures([store]) : null]);
  return {
    lines: lines.map((l, i) => ({ ...products[i], qty: l.qty, total: Math.round(Number(l.price) * l.qty * 100) / 100, short: l.qty > l.stock })),
    ...cartTotals(lines.map((l) => ({ price: Number(l.price), qty: l.qty })), type, settings),
    /** The basket's products must reach this to order (null: no minimum) */
    minOrder: store && Number(store.min_order) > 0 ? Number(store.min_order) : null,
    /** The basket's shop (null: empty) */
    store: store ? briefStore(store, locale, logoOf(logos!, store.id)) : null,
  };
}

// GET /api/v1/shop/cart (signed in, or a guest with X-Device-Id) -> { lines: [{ …product, qty, total, short }], count, subtotal, fee, total, freeOver, freeAll, toFree, minOrder, store }
export const cartRoute = publicRoute(async (ctx) => ok(await cartView(await findCart(await cartOwner(ctx)), ctx.locale)), {
  empty: { lines: [], count: 0, subtotal: 0, fee: 0, total: 0, freeOver: 0, freeAll: false, toFree: 0, minOrder: null, store: null },
});

/** Another shop's product while the basket holds this one's: 409 CART_OTHER_STORE with the basket's shop */
async function otherStore(cartStoreKey: string, locale: Locale) {
  const s = await storeByKey(db, cartStoreKey);
  const name = { en: s?.name_en ?? cartStoreKey, ar: s?.name_ar || s?.name_en || cartStoreKey };
  const logos = s ? await storePictures([s]) : null;
  return new ShopError("CART_OTHER_STORE", `Your basket has items from ${name.en}.`, null, {
    status: 409,
    details: { store: s ? briefStore(s, locale, logoOf(logos!, s.id)) : { id: cartStoreKey, name: name[locale], logo: null } },
    text: { en: `Your basket has items from ${name.en}.`, ar: `سلتك فيها منتجات من ${name.ar}.` },
  });
}

const setQtyBody = z.object({
  productId: z.string().uuid(),
  qty: z.number().int().min(0).max(99),
  /** The product's shop (optional: the product says it) */
  store: z.string().trim().toLowerCase().max(40).optional(),
  /** true: the basket holds another shop's products; empty it first */
  replace: z.boolean().default(false),
});

// POST /api/v1/shop/cart { productId, qty, store?, replace? } (0 takes it out) -> the cart · OUT_OF_STOCK { left } · MAX_QTY · PRODUCT_NOT_FOUND · SHOP_CLOSED
//   · 409 CART_OTHER_STORE { details: { store } } (the basket holds another shop's products: send again with replace: true)
export const setQtyRoute = publicRoute(async (ctx) =>
  answer(ctx.locale, async () => {
    const b = await parseBody(ctx.req, setQtyBody);
    const owner = await cartOwner(ctx);
    if (b.qty === 0) {
      const id = await findCart(owner);
      if (id) await db.query(`DELETE FROM shop_cart_lines WHERE cart_id = $1 AND product_id = $2`, [id, b.productId]);
      return ok(await cartView(id, ctx.locale));
    }
    await assertOpen();
    const p = await productRow(b.productId);
    if (b.store && b.store !== p.store_key) throw new AppError("PRODUCT_NOT_FOUND", "This product isn't available");
    const settings = await shopSettings(db, p.store_key);
    // Its own limit (Mart step 2), or the shop's
    const max = maxPerOrder(p.max_per_order, settings.maxPerProduct);
    if (b.qty > max)
      throw new ShopError("MAX_QTY", `At most ${max} of this product`, { max }, { text: { en: `You can order up to ${max} of this product.`, ar: `يمكنك طلب ${max} كحد أقصى من هذا المنتج.` } });
    if (b.qty > p.stock) throw new ShopError("OUT_OF_STOCK", "Not enough in stock", { left: p.stock });
    const id = await cartId(owner);
    const current = await cartStore(id);
    if (current && current !== p.store_key) {
      if (!b.replace) throw await otherStore(current, ctx.locale);
      await db.query(`DELETE FROM shop_cart_lines WHERE cart_id = $1`, [id]);
    }
    await db.query(`INSERT INTO shop_cart_lines (cart_id, product_id, qty) VALUES ($1, $2, $3) ON CONFLICT (cart_id, product_id) DO UPDATE SET qty = EXCLUDED.qty`, [id, p.id, b.qty]);
    return ok(await cartView(id, ctx.locale));
  }),
);

// ---------------------------------------------------------------- delivery

/**
 * The customer's next visit by the shop's own company that an order can come with (Cleany's shop: Cleany's team;
 * confirmed or team assigned, 3 h to 7 days away)
 */
async function nextVisit(memberId: string, companyId: string | null, q: Queryable = db) {
  if (!companyId) return null;
  const r = await queryOne<{ id: string; ref: string; start_at: Date; end_at: Date | null; address: Record<string, string>; area_key: string | null; contact_phone: string | null }>(
    `SELECT b.id, b.ref, b.start_at, b.end_at, b.address, b.area_key, b.contact_phone FROM bookings b
      WHERE b.member_id = $1 AND b.company_id = $2 AND b.status IN ('confirmed', 'assigned') AND b.start_at IS NOT NULL
        AND b.start_at >= now() + interval '3 hours' AND b.start_at <= now() + interval '7 days'
      ORDER BY b.start_at LIMIT 1`,
    [memberId, companyId],
    q,
  );
  return r && visitFits(r.start_at, new Date()) ? r : null;
}

async function windows(store: string, q: Queryable = db) {
  const now = new Date();
  const settings = await shopSettings(q, store);
  const taken = await takenWindows(q, qatarDay(now), addDays(qatarDay(now), 14), store);
  return { now, settings, taken, days: deliveryDays({ now, settings, taken }), standard: standardWindow({ now, settings, taken }) };
}

// GET /api/v1/shop/delivery?store (public; signed in: the visit) -> { days: [{ day, slots: [{ id, from, to, open, why }] }], standard: { day, slot, from, to } | null,
//   visit: { bookingId, ref, startAt, endAt, address } | null }   why (a slot not open): past · friday · closed · full
export const deliveryRoute = publicRoute(
  async ({ req }) => {
    const store = await storeFor(parseQuery(req, z.object({ store: storeField })).store);
    const member = await memberIfSignedIn(req);
    const [w, visit] = await Promise.all([windows(store.key), member ? nextVisit(member.id, store.run_by) : null]);
    return ok({
      /** Each window's `closesAt`: orders for it close 2 hours before it starts */
      cutoffMinutes: CLOSES_BEFORE_MS / 60_000,
      days: w.days,
      standard: w.standard,
      /** "With my next visit": a visit by the shop's own company in the next days (Cleany's shop: Cleany's team), where it's delivered */
      visit: visit
        ? { bookingId: visit.id, ref: visit.ref, startAt: visit.start_at.toISOString(), endAt: visit.end_at?.toISOString() ?? null, address: { ...visit.address, area: visit.area_key } }
        : null,
    });
  },
  { empty: { days: [], standard: null, visit: null } },
);

const quoteBody = z.object({ delivery: z.object({ type: z.enum(["window", "standard", "visit"]) }), store: z.string().trim().toLowerCase().max(40).optional() });

// POST /api/v1/shop/quote { delivery: { type }, store? } -> the cart's totals with that delivery's fee (the cart's shop's)
export const quoteRoute = publicRoute(async (ctx) =>
  answer(ctx.locale, async () => {
    const b = await parseBody(ctx.req, quoteBody);
    const id = await findCart(await cartOwner(ctx));
    const current = await cartStore(id);
    if (b.store && current && b.store !== current) throw await otherStore(current, ctx.locale);
    return ok(await cartView(id, ctx.locale, b.delivery.type));
  }),
);

// ---------------------------------------------------------------- placing an order

const placeBody = z.object({
  delivery: z.discriminatedUnion("type", [
    z.object({ type: z.literal("window"), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), slot: z.enum(SLOT_IDS) }),
    /** Free delivery in 2-3 days: the server picks the window */
    z.object({ type: z.literal("standard") }),
    z.object({ type: z.literal("visit"), bookingId: z.string().uuid() }),
  ]),
  /** A saved address (a day and time, or in 2-3 days); with a visit, the visit's address */
  addressId: z.string().uuid().optional(),
  payMethod: z.enum(PAY_METHODS),
  /** The total the app showed: a different one is PRICE_CHANGED { total } */
  expectTotal: z.number().min(0).optional(),
  contactPhone: z.string().trim().max(20).optional(),
  notes: z.string().trim().max(500).default(""),
  /** The cart's shop (optional; another one: 409 CART_OTHER_STORE) */
  store: z.string().trim().toLowerCase().max(40).optional(),
});

async function customerOrder(id: string, memberId: string, locale: Locale) {
  const r = UUID.test(id) ? await queryOne<ShopOrderRow>(`${SHOP_ORDER_SELECT} WHERE o.id = $1 AND o.member_id = $2`, [id, memberId]) : null;
  if (!r) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  return (await customerOrders([r], locale, true))[0];
}

/**
 * The order as the customer sees it, in their language: the driver only while it's on its way (Cleany's team member by
 * name only, no personal phone), its steps for the timeline, and with the items the photos taken when it was delivered
 */
async function customerOrders(rows: ShopOrderRow[], locale: Locale, withItems = false) {
  const items = await shopOrderItems(db, rows.map((r) => r.id));
  const pics = withItems ? await picturesFor("shop_product", [...new Set([...items.values()].flat().map((i) => i.productId))]) : null;
  const photos = withItems ? new Map(await Promise.all(rows.map(async (r) => [r.id, await shopDeliveryPhotos(db, r.id)] as const))) : null;
  const history = withItems ? new Map(await Promise.all(rows.map(async (r) => [r.id, await shopOrderEvents(db, r.id)] as const))) : null;
  const logos = await storePictures(rows.map((r) => ({ id: r.store_id })));
  /** Who did it, as the customer reads it */
  const who = (type: string) => (type === "customer" ? "you" : type === "staff" ? "driver" : type === "system" ? "system" : "cleany");
  return rows.map((r) => {
    const o = presentShopOrder(r);
    // Who brings it, once Cleany has chosen them (C145): by name only (a team member's own number isn't shared)
    const driver =
      !["confirmed", "packed", "out_for_delivery", "delivered"].includes(o.status)
        ? null
        : o.driver
          ? { name: o.driver.name, phone: o.driver.phone, plate: o.driver.plate }
          : o.staff
            ? { name: pick(locale, o.staff.name ?? "", o.staff.nameAr ?? ""), phone: null, plate: null }
            : null;
    const lines = items.get(o.id) ?? [];
    const receipt = shopReceiptReady(o.status, o.payment.status);
    const paidAt = o.payment.status === "paid" ? o.times.placed : o.payment.status === "collected" ? o.times.delivered : null;
    const pin = o.address as { lat?: number; lng?: number };
    return {
      id: o.id,
      ref: o.ref,
      /** Its shop */
      store: briefStore({ id: r.store_id, key: r.store_key, name_en: r.store_en, name_ar: r.store_ar }, locale, logoOf(logos, r.store_id)),
      /** The shop's branch it comes from (Mart; null: the shop has no branches) */
      branch: o.branch ? { name: pick(locale, o.branch.nameEn ?? "", o.branch.nameAr ?? "") } : null,
      status: o.status,
      /** The status in words, in the request's language (show it for a status the app doesn't know) */
      statusLabel: shopStatusLabel(o.status, o.delivery.type)[locale],
      delivery: { ...o.delivery, label: o.delivery.label[locale] },
      address: { ...o.address, area: o.address.area ? { key: o.address.area.key, name: pick(locale, o.address.area.nameEn ?? "", o.address.area.nameAr ?? "") } : null },
      /** The delivery address on a map (null without a pin; there's no live position of the driver) */
      mapUrl: typeof pin.lat === "number" && typeof pin.lng === "number" ? `https://www.google.com/maps?q=${pin.lat},${pin.lng}` : null,
      itemCount: o.itemCount,
      /** What's in it (the list's row): the first three items, and how many more */
      summary: { items: lines.slice(0, 3).map((i) => ({ productId: i.productId, name: pick(locale, i.nameEn, i.nameAr), qty: i.qty })), more: Math.max(0, lines.length - 3) },
      subtotal: o.subtotal,
      fee: o.fee,
      total: o.total,
      /**
       * method: cash · card_on_delivery · online; status: due (to pay) · collected (paid on delivery) · paid (online) ·
       * refunded · void (cancelled before paying). Card details and the transaction come with the card gateway.
       */
      payment: {
        ...o.payment,
        amount: o.total,
        paidAt,
        refundedAt: o.payment.status === "refunded" ? o.times.cancelled : null,
        cardBrand: null,
        cardLast4: null,
        txn: null,
        receiptNo: receipt ? o.ref : null,
      },
      driver,
      tracking: o.tracking,
      /** A cancelled order: who cancelled it (you · cleany), why (Cleany's reason is written for the customer; yours as you gave it) and when */
      cancel: o.cancel ? { by: o.cancel.by === "customer" ? "you" : "cleany", reason: o.cancel.reason || null, at: o.cancel.at } : null,
      times: o.times,
      /** The timeline: placed → accepted → packed → on the way (with a visit: with your team) → delivered, or cancelled */
      steps: shopSteps({ status: o.status, deliveryType: o.delivery.type, times: o.times }).map((x) => ({ ...x, label: x.label[locale] })),
      can: { cancel: customerCanCancel(o.status), buyAgain: o.status === "delivered" || o.status === "cancelled", receipt },
      ...(withItems
        ? {
            items: lines.map((i) => ({ productId: i.productId, category: i.category, name: pick(locale, i.nameEn, i.nameAr), size: pick(locale, i.sizeEn, i.sizeAr), price: i.price, qty: i.qty, total: i.total, photo: pics?.get(i.productId)?.photo ?? null })),
            /** The photos taken when it was delivered (load each `url` with the customer's token) */
            deliveryPhotos: (photos?.get(o.id) ?? []).map((f) => ({ ...f, url: `/api/v1/shop/orders/${o.id}/files/${f.id}` })),
            /**
             * Everything that happened, oldest first: kind status (status), payment (status: collected), picked_up, moved (its
             * visit was cancelled: it goes out in a delivery window), driver (given to a driver); by: you · cleany · driver · system
             */
            history: (history?.get(o.id) ?? []).map((e) => ({ kind: e.kind, status: e.status, at: e.at, by: who(e.by.type) })),
          }
        : {}),
      createdAt: o.createdAt,
    };
  });
}

// POST /api/v1/shop/orders (Idempotency-Key header) { delivery, addressId?, payMethod, expectTotal?, contactPhone?, notes? } -> 201 the order
//   CART_EMPTY · OUT_OF_STOCK { items: [{ id, left }] } · WINDOW_CLOSED · NO_DELIVERY_TIME · VISIT_UNAVAILABLE · ADDRESS_REQUIRED · AREA_NOT_FOUND
//   · PRICE_CHANGED { total } · ONLINE_PAYMENT_OFF · SHOP_CLOSED · STORE_CLOSED { opensAt } · BELOW_MIN_ORDER { minOrder, subtotal } · 409 CART_OTHER_STORE
//   · NOT_DELIVERED_HERE (none of the shop's branches delivers to the address's area) · STORE_NOT_FOUND (the shop isn't in the app any more)
export const placeRoute = route(async ({ req, member, locale }) =>
  answer(locale, async () => {
    const b = await parseBody(req, placeBody);
    const key = req.headers.get("idempotency-key")?.trim().slice(0, 100) || null;
    if (key) {
      const again = await queryOne<{ id: string }>(`SELECT id FROM shop_orders WHERE member_id = $1 AND idempotency_key = $2`, [member.id, key]);
      if (again) return created(await customerOrder(again.id, member.id, locale));
    }
    // Online payment comes with the card gateway (Go live): until then it's refused, nothing is placed
    if (b.payMethod === "online") throw new AppError("ONLINE_PAYMENT_OFF", "Online payment isn't available yet");
    // Cash only for now (decided 15 November): a card on delivery comes with the card gateway too
    if (b.payMethod === "card_on_delivery") throw new AppError("CARD_PAYMENT_OFF", "Card payment isn't available yet: pay in cash");
    const address = b.delivery.type === "visit" ? null : b.addressId ? await savedAddress(member.id, b.addressId) : null;
    if (b.delivery.type !== "visit" && !address) throw new AppError("ADDRESS_REQUIRED", "Choose a saved address");

    const placed = await withTransaction(async (tx) => {
      // One order at a time, so two customers can't take the last item or a window's last place
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext('shop_place'))`);
      // The same Idempotency-Key again, sent while the first was being placed: that order, not a second one
      if (key) {
        const again = await queryOne<{ id: string }>(`SELECT id FROM shop_orders WHERE member_id = $1 AND idempotency_key = $2`, [member.id, key], tx);
        if (again) return again.id;
      }
      await assertOpen(tx);
      const cart = await findCart({ memberId: member.id }, tx);
      const lines = await cartLines(cart, tx, true);
      if (!lines.length) throw new AppError("CART_EMPTY", "Your cart is empty");
      const storeKey = lines[0].store_key;
      if (b.store && b.store !== storeKey) throw await otherStore(storeKey, locale);
      const store = await storeOrThrow(tx, storeKey);
      // Browsing and filling the basket stay open; ordering waits for the shop's hours
      const hours = storeNow(store, true);
      if (!hours.open) throw new ShopError("STORE_CLOSED", "This shop is closed now", { opensAt: hours.opensAt }, { details: { opensAt: hours.opensAt } });
      const short = lines.filter((l) => l.qty > l.stock);
      if (short.length) throw new ShopError("OUT_OF_STOCK", "Not enough in stock", { items: short.map((l) => ({ id: l.id, left: l.stock })) });

      // When and where
      const w = await windows(storeKey, tx);
      // At most so many of one product (its own limit, or the shop's): the shop may have lowered it since
      const over = lines.filter((l) => l.qty > maxPerOrder(l.max_per_order, w.settings.maxPerProduct));
      if (over.length)
        throw new ShopError(
          "MAX_QTY",
          "Too many of one product",
          { items: over.map((l) => ({ id: l.id, max: maxPerOrder(l.max_per_order, w.settings.maxPerProduct) })) },
          { text: { en: "Some products are over their limit per order: lower them in your cart.", ar: "بعض المنتجات تجاوزت الحد الأقصى للطلب: قلّل الكمية في سلتك." } },
        );
      let day: string;
      let slot: string | null = null;
      let bookingId: string | null = null;
      let where: { address: Record<string, unknown>; area: string | null; phone: string | null };
      if (b.delivery.type === "visit") {
        const visit = await nextVisit(member.id, store.run_by, tx);
        if (!visit || visit.id !== b.delivery.bookingId) throw new AppError("VISIT_UNAVAILABLE", "This visit can't bring the order");
        day = qatarDay(visit.start_at);
        bookingId = visit.id;
        where = { address: visit.address, area: visit.area_key, phone: visit.contact_phone };
      } else {
        if (b.delivery.type === "window") {
          const d = b.delivery;
          if (!w.days.find((x) => x.day === d.day)?.slots.find((s) => s.id === d.slot)?.open) throw new AppError("WINDOW_CLOSED", "This delivery time isn't available any more");
          day = d.day;
          slot = d.slot;
        } else {
          if (!w.standard) throw new AppError("NO_DELIVERY_TIME", "No delivery time is free");
          day = w.standard.day;
          slot = w.standard.slot;
        }
        const area = await queryOne<{ key: string }>(`SELECT key FROM service_areas WHERE key = $1 AND is_active`, [address!.area], tx);
        if (!area) throw new AppError("AREA_NOT_FOUND", "Choose one of the areas Cleany serves");
        const { area: _area, ...rest } = address!;
        where = { address: rest, area: area.key, phone: null };
      }

      // The branch it goes out from (Mart): the first whose delivery zones cover the area and has everything in stock; a
      // shop without branches: none (NOT_DELIVERED_HERE: no branch covers the area; OUT_OF_STOCK: none has it all)
      const branch = await pickBranch(tx, storeKey, where.area, lines.map((l) => ({ id: l.id, qty: l.qty })));
      if (branch.short.length) throw new ShopError("OUT_OF_STOCK", "Not enough in stock", { items: branch.short });
      const branchId = branch.id;

      const totals = cartTotals(lines.map((l) => ({ price: Number(l.price), qty: l.qty })), b.delivery.type, w.settings);
      const minOrder = Number(store.min_order);
      if (belowMinOrder(totals.subtotal, minOrder))
        throw new ShopError("BELOW_MIN_ORDER", `The minimum order is QAR ${minOrder}`, { minOrder, subtotal: totals.subtotal }, {
          details: { minOrder, subtotal: totals.subtotal },
          text: { en: `The minimum order at this shop is QAR ${minOrder}: add QAR ${(minOrder - totals.subtotal).toFixed(2)} more.`, ar: `الحد الأدنى للطلب في هذا المتجر ${minOrder} ر.ق: أضف ${(minOrder - totals.subtotal).toFixed(2)} ر.ق أخرى.` },
        });
      if (b.expectTotal !== undefined && Math.abs(b.expectTotal - totals.total) > 0.005) throw new ShopError("PRICE_CHANGED", "The total has changed", { total: totals.total, subtotal: totals.subtotal, fee: totals.fee });

      const row = await queryOne<{ id: string; ref: string }>(
        `INSERT INTO shop_orders (member_id, delivery_type, delivery_day, delivery_slot, booking_id, address, area_key, contact_phone, notes, subtotal, fee, total, pay_method, payment_status, idempotency_key, store_key, branch_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id, ref`,
        [member.id, b.delivery.type, day, slot, bookingId, JSON.stringify(where.address), where.area, b.contactPhone || where.phone, b.notes || null, totals.subtotal, totals.fee, totals.total, b.payMethod, paymentOnPlace(b.payMethod), key, storeKey, branchId],
        tx,
      );
      const id = row!.id;
      for (const l of lines) {
        await tx.query(`INSERT INTO shop_order_items (order_id, product_id, name_en, name_ar, size_en, size_ar, price, qty, total) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [
          id,
          l.id,
          l.name_en,
          l.name_ar,
          l.size_en,
          l.size_ar,
          l.price,
          l.qty,
          Math.round(Number(l.price) * l.qty * 100) / 100,
        ]);
        await moveStock(tx, l.id, -l.qty, "order", { orderId: id });
      }
      // Placed: it waits for the shop's company to accept it (the Team app's bell says so)
      await tx.query(`INSERT INTO shop_order_events (order_id, kind, status, actor_type, actor_id) VALUES ($1, 'status', 'placed', 'customer', $2)`, [id, member.id]);
      // Only what was ordered leaves the cart: a line added (or raised) meanwhile stays, with what's left of it
      const ordered = [cart, lines.map((l) => l.id), lines.map((l) => l.qty)];
      await tx.query(`DELETE FROM shop_cart_lines l USING unnest($2::uuid[], $3::int[]) AS o(product_id, qty) WHERE l.cart_id = $1 AND l.product_id = o.product_id AND l.qty <= o.qty`, ordered);
      await tx.query(`UPDATE shop_cart_lines l SET qty = l.qty - o.qty FROM unnest($2::uuid[], $3::int[]) AS o(product_id, qty) WHERE l.cart_id = $1 AND l.product_id = o.product_id`, ordered);
      await noticeShopCustomer(tx, member.id, "shop_placed", { ref: row!.ref, when: windowLabel(day, slot), visit: !!bookingId }, id);
      await noticeShopCompany(tx, "shop_new", { id, ref: row!.ref });
      return id;
    });
    return created(await customerOrder(placed, member.id, locale));
  }),
);

// ---------------------------------------------------------------- the customer's orders

const ACTIVE = "o.status IN ('placed', 'confirmed', 'packed', 'out_for_delivery')";
const PAST = "o.status IN ('delivered', 'cancelled')";

const ordersQuery = z.object({
  /** active: the ones on their way (soonest delivery first) · past: delivered or cancelled (the order history, newest first) */
  tab: z.preprocess(blank, z.enum(["active", "past"]).optional()),
  /** true: the same as tab=active (Bookings -> Upcoming, the Shop tab's card) */
  active: z.preprocess(blank, z.enum(["true", "false"]).optional()),
  status: z.preprocess(blank, z.enum(["placed", "confirmed", "packed", "out_for_delivery", "delivered", "cancelled"]).optional()),
  ...pageQuery,
});

// GET /api/v1/shop/orders?tab=active|past&active=true&status&page&pageSize (signed in) -> { items, total, page, pageSize, pages, counts: { active, past } },
// newest first (active: soonest delivery first)
export const ordersRoute = route(
  async ({ req, member, locale }) => {
    const q = parseQuery(req, ordersQuery);
    const tab = q.tab ?? (q.active === "true" ? "active" : null);
    const where = `o.member_id = $1 ${tab === "active" ? `AND ${ACTIVE}` : tab === "past" ? `AND ${PAST}` : ""} ${q.status ? `AND o.status = '${q.status}'` : ""}`;
    const [rows, count, counts] = await Promise.all([
      queryRows<ShopOrderRow>(`${SHOP_ORDER_SELECT} WHERE ${where} ORDER BY ${tab === "active" ? "o.delivery_day, o.delivery_slot, o.created_at" : "o.created_at DESC"} LIMIT $2 OFFSET $3`, [
        member.id,
        q.pageSize,
        (q.page - 1) * q.pageSize,
      ]),
      queryOne<{ n: string }>(`SELECT count(*) AS n FROM shop_orders o WHERE ${where}`, [member.id]),
      queryOne<{ active: number; past: number }>(`SELECT count(*) FILTER (WHERE ${ACTIVE})::int AS active, count(*) FILTER (WHERE ${PAST})::int AS past FROM shop_orders o WHERE o.member_id = $1`, [member.id]),
    ]);
    return ok({ ...paged(await customerOrders(rows, locale), Number(count?.n ?? 0), q.page, q.pageSize), counts: { active: counts?.active ?? 0, past: counts?.past ?? 0 } });
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 20, pages: 1, counts: { active: 0, past: 0 } } },
);

// GET /api/v1/shop/orders/:id (signed in) -> the order with its items
export const orderRoute = route<{ id: string }>(async ({ params, member, locale }) => ok(await customerOrder(params.id, member.id, locale)), { empty: null });

// GET /api/v1/shop/orders/:id/track (signed in) -> { status, tracking: { phase, progress, eta, etaMin, leaves, at }, driver, steps, mapUrl }
// (the app asks again every few seconds while it's on its way)
export const trackRoute = route<{ id: string }>(
  async ({ params, member, locale }) => {
    const o = await customerOrder(params.id, member.id, locale);
    return ok({ status: o.status, tracking: o.tracking, driver: o.driver, steps: o.steps, mapUrl: o.mapUrl });
  },
  { empty: null },
);

/** The order's receipt (SHOP_RECEIPT_NOT_READY until it's delivered or paid online): seller (the shop's company), customer, items and money, both languages */
export async function shopReceipt(id: string, memberId: string) {
  const r = UUID.test(id) ? await queryOne<ShopOrderRow>(`${SHOP_ORDER_SELECT} WHERE o.id = $1 AND o.member_id = $2`, [id, memberId]) : null;
  if (!r) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  const o = presentShopOrder(r);
  if (!shopReceiptReady(o.status, o.payment.status)) throw new AppError("SHOP_RECEIPT_NOT_READY", "The receipt is ready once the order is delivered or paid");
  const [items, seller] = await Promise.all([
    shopOrderItems(db, [r.id]),
    queryOne<{ name_en: string; name_ar: string; cr_number: string | null }>(`SELECT COALESCE(NULLIF(name_en, ''), legal_name) AS name_en, name_ar, cr_number FROM companies WHERE id = $1`, [r.company_id]),
  ]);
  const settled = o.payment.status === "paid" || o.payment.status === "collected";
  return {
    number: o.ref,
    issuedAt: o.times.delivered ?? o.times.placed ?? o.createdAt,
    /** The shop it came from */
    store: { id: o.store.key, nameEn: o.store.nameEn, nameAr: o.store.nameAr },
    seller: { nameEn: seller?.name_en ?? "Cleany", nameAr: seller?.name_ar || "كليني", crNumber: seller?.cr_number ?? null },
    customer: { name: o.customer.name, phone: o.contactPhone || o.customer.phone },
    address: o.address,
    delivery: { type: o.delivery.type, day: o.delivery.day, label: o.delivery.label, window: o.delivery.window, deliveredAt: o.times.delivered },
    items: (items.get(r.id) ?? []).map((i) => ({ nameEn: i.nameEn, nameAr: i.nameAr, sizeEn: i.sizeEn, sizeAr: i.sizeAr, price: i.price, qty: i.qty, total: i.total })),
    money: { subtotal: o.subtotal, fee: o.fee, total: o.total, currency: "QAR" },
    payment: o.payment,
    paid: settled ? o.total : 0,
    due: settled ? 0 : o.total,
  };
}

// GET /api/v1/shop/orders/:id/receipt (signed in, or the signed link) -> { number, issuedAt, seller, customer, address, delivery, items, money, payment, paid, due, htmlUrl }
//   ?format=html: the printable receipt (English and Arabic) · SHOP_RECEIPT_NOT_READY until it's delivered or paid online. `htmlUrl`: that page
//   as a signed link (7 days, no token: to open in a browser or share)
export const receiptRoute = publicRoute<{ id: string }>(
  async ({ req, params }) => {
    const memberId = hasValidSignature(req)
      ? ((UUID.test(params.id) ? await queryOne<{ member_id: string }>(`SELECT member_id FROM shop_orders WHERE id = $1`, [params.id]) : null)?.member_id ?? "00000000-0000-0000-0000-000000000000")
      : (await authenticate(req)).id;
    const receipt = await shopReceipt(params.id, memberId);
    if (req.nextUrl.searchParams.get("format") === "html") return new Response(shopReceiptHtml(receipt), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } });
    return ok({ ...receipt, htmlUrl: signedPath(`/api/v1/shop/orders/${params.id}/receipt?format=html`, 7 * 24 * 60) });
  },
  { empty: null },
);

// GET /api/v1/shop/orders/:id/files/:fileId (signed in) -> a photo taken when the order was delivered
export const fileRoute = route<{ id: string; fileId: string }>(async ({ params, member }) => {
  const own = UUID.test(params.id) ? await queryOne(`SELECT 1 FROM shop_orders WHERE id = $1 AND member_id = $2`, [params.id, member.id]) : null;
  if (!own) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  const file = await bookingFileFor(db, params.id, params.fileId, "shop_order");
  const body = await getPrivate(file.storage_key);
  if (!body) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
  return fileResponse(file, body);
});

const cancelBody = z.object({ reason: z.string().trim().max(500).default("") });

// POST /api/v1/shop/orders/:id/cancel { reason? } -> the order (an online payment refunded) · TOO_LATE (packed or later)
export const cancelRoute = route<{ id: string }>(async ({ req, params, member, locale }) => {
  // The reason is optional: no body at all is fine
  const text = await req.text();
  let json: unknown = {};
  try {
    json = text.trim() ? JSON.parse(text) : {};
  } catch {
    throw new AppError("INVALID_REQUEST", "Request body must be valid JSON");
  }
  const b = cancelBody.parse(json);
  if (!UUID.test(params.id)) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  await withTransaction(async (tx) => {
    const c = await cancelShopOrder(tx, params.id, { type: "customer", id: member.id, memberId: member.id }, b.reason || null);
    await noticeShopCustomer(tx, member.id, "shop_cancelled", { ref: c.ref, refund: c.refund }, c.id);
  });
  return ok(await customerOrder(params.id, member.id, locale));
});

// POST /api/v1/shop/orders/:id/buy-again { replace? } (signed in) -> { added: [productId], skipped: [productId], cart } (what's in stock goes back in the cart)
//   · 409 CART_OTHER_STORE { details: { store } } (the basket holds another shop's products: send again with replace: true)
export const buyAgainRoute = route<{ id: string }>(async ({ req, params, member, locale }) =>
  answer(locale, async () => {
  const text = await req.text();
  let replace = false;
  try {
    replace = text.trim() ? JSON.parse(text)?.replace === true : false;
  } catch {
    throw new AppError("INVALID_REQUEST", "Request body must be valid JSON");
  }
  await assertOpen();
  const o = await customerOrder(params.id, member.id, locale);
  const settings = await shopSettings(db, o.store.id);
  const id = await cartId({ memberId: member.id });
  const current = await cartStore(id);
  if (current && current !== o.store.id) {
    if (!replace) throw await otherStore(current, locale);
    await db.query(`DELETE FROM shop_cart_lines WHERE cart_id = $1`, [id]);
  }
  const added: string[] = [];
  const skipped: string[] = [];
  for (const i of o.items ?? []) {
    const p = await queryOne<ProductRow>(`${PRODUCT_SELECT} AND p.id = $1`, [i.productId]);
    const have = (await queryOne<{ qty: number }>(`SELECT qty FROM shop_cart_lines WHERE cart_id = $1 AND product_id = $2`, [id, i.productId]))?.qty ?? 0;
    const qty = Math.min(have + i.qty, maxPerOrder(p?.max_per_order ?? null, settings.maxPerProduct), p?.stock ?? 0);
    if (!p || qty <= have) {
      skipped.push(i.productId);
      continue;
    }
    await db.query(`INSERT INTO shop_cart_lines (cart_id, product_id, qty) VALUES ($1, $2, $3) ON CONFLICT (cart_id, product_id) DO UPDATE SET qty = EXCLUDED.qty`, [id, i.productId, qty]);
    added.push(i.productId);
  }
  return ok({ added, skipped, cart: await cartView(id, locale) });
  }),
);

// ---------------------------------------------------------------- one search across the shops

const searchQuery = z.object({
  /** At least 2 letters: the shops' names and tags, the products' names (English and Arabic, whatever the language) */
  q: z.preprocess(blank, z.string().trim().min(2).max(60)),
  /** Only this shop's products (and no shops) */
  store: storeField,
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(10_000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(30).default(30)),
});

// GET /api/v1/shop/search?q&store&page&pageSize (public) -> { shops, products, total, page, pages } (total, page, pages: the products')
export const searchRoute = publicRoute(
  async ({ req, locale }) => {
    const q = parseQuery(req, searchQuery);
    const store = q.store ? await storeFor(q.store) : null;
    if (!(await shopOpen(db))) return ok({ shops: [], products: [], total: 0, page: q.page, pages: 1 });
    const like = likePattern(normalizeSearch(q.q));
    const match = ["p.name_en", "p.name_ar", "p.search_words", "c.name_en", "c.name_ar"].map((c) => `${normSql(c)} LIKE $1`).join(" OR ");
    const where = `${PRODUCT_SELECT} AND ($2::text IS NULL OR p.store_key = $2) AND (${match})`;
    const [rows, count, shops] = await Promise.all([
      // One of each product's sizes and packs
      queryRows<ProductRow>(`${leadsOnly(where)} ORDER BY (p.stock > 0) DESC, p.best_seller DESC, p.store_order, p.shelf_order, p.name_en LIMIT $3 OFFSET $4`, [
        like,
        store?.key ?? null,
        q.pageSize,
        (q.page - 1) * q.pageSize,
      ]),
      queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM (${leadsOnly(where)}) x`, [like, store?.key ?? null]),
      store
        ? Promise.resolve([] as StoreRow[])
        : queryRows<StoreRow>(
            `${STORE_SELECT} AND ${storeLive("s")} AND (${["s.name_en", "s.name_ar", "array_to_string(s.tags_en, ' ')", "array_to_string(s.tags_ar, ' ')"].map((c) => `${normSql(c)} LIKE $1`).join(" OR ")})
              ORDER BY s.sort_order, s.name_en LIMIT 10`,
            [like],
          ),
    ]);
    const total = count?.n ?? 0;
    return ok({ shops: await presentStores(shops, locale, true), products: await presentProducts(rows, locale), total, page: q.page, pages: Math.max(1, Math.ceil(total / q.pageSize)) });
  },
  { empty: { shops: [], products: [], total: 0, page: 1, pages: 1 } },
);
