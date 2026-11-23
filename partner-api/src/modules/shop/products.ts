import { NextResponse } from "next/server";
import { z } from "zod";
import { PRODUCT_GALLERY_MAX, stockState, STOCK_REASONS } from "@cleany/rules/shop";
import { checkCategory, checkProductSubcategory } from "@cleany/server/mart";
import {
  checkSku,
  IMPORT_MAX_BYTES,
  importProducts,
  importTemplate,
  joinGroup,
  leaveGroup,
  MART_PRODUCT_COLUMNS,
  martProductColumns,
  oneOffer,
  martProductFields,
  presentMartProduct,
  siblingsOf,
  type MartProductRow,
} from "@cleany/server/mart-products";
import { productSnapshots } from "@cleany/server/change-log";
import { adjustStock, branchStocks } from "@cleany/server/shop";
import { env } from "@/config/env";
import { logged, snap } from "@/lib/change-log";
import { db, queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import type { AuthUser } from "@/modules/auth/auth.types";
import { formFile, readForm, removeCurrent, savePicture } from "@/modules/partner/files";
import { photosOf } from "./orders";

// A partner shop's products and stock (C170), kept by its own company in the company dashboard → Shop: the products of
// its shops (not Cleany's shop: Cleany's team keeps that one in the main dashboard), in English and Arabic, with a
// photo, the price (and the price before an offer), the stock and its low-stock line. Every stock change is kept
// (an order, a cancelled order, a count, a delivery, damage). Cleany's team sees and can change the same products.
// Cleany Mart (step 2): the brand, unit, SKU, barcode, warnings, safety data sheet and a limit per order; sizes and
// packs (`variantOf`: products of one group, one product in the app); up to 5 more photos; each branch's stock; Cleany's
// review (a shop that reviews new products: they wait); many products at once from an Excel or CSV file.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const UUID = /^[0-9a-f-]{36}$/i;
const notFound = () => new AppError("PRODUCT_NOT_FOUND", "This product doesn't exist");
const shopOnly = { shopOnly: true } as const;

/** The partner shops this company runs (Cleany's own shop isn't kept here) */
export async function myStores(user: AuthUser, q: Queryable = db) {
  return queryRows<{ key: string; name_en: string; name_ar: string; review_products: boolean }>(
    `SELECT key, name_en, name_ar, review_products FROM shop_stores WHERE company_id = $1 AND deleted_at IS NULL ORDER BY sort_order, name_en`,
    [user.companyId],
    q,
  );
}
export async function myStore(user: AuthUser, key: string, q: Queryable = db) {
  const s = (await myStores(user, q)).find((x) => x.key === key);
  if (!s) throw new AppError("STORE_NOT_FOUND", "This shop isn't one of your company's");
  return s;
}

interface ProductRow extends MartProductRow {
  id: string;
  store_key: string;
  store_en: string;
  store_ar: string;
  category_key: string;
  category_en: string;
  category_ar: string;
  subcategory_id: string | null;
  sub_en: string | null;
  sub_ar: string | null;
  name_en: string;
  name_ar: string;
  size_en: string;
  size_ar: string;
  price: string;
  was_price: string | null;
  stock: number;
  low_stock: number;
  desc_en: string;
  desc_ar: string;
  how_en: string;
  how_ar: string;
  search_words: string;
  best_seller: boolean;
  sort_order: number;
  is_active: boolean;
  sold: number;
  created_at: Date;
  updated_at: Date;
}

const SELECT = `SELECT p.id, p.store_key, st.name_en AS store_en, st.name_ar AS store_ar, p.category_key, c.name_en AS category_en, c.name_ar AS category_ar,
                       p.subcategory_id, sub.name_en AS sub_en, sub.name_ar AS sub_ar,
                       p.name_en, p.name_ar, p.size_en, p.size_ar, p.price, p.was_price, p.stock, p.low_stock, p.desc_en, p.desc_ar, p.how_en, p.how_ar,
                       p.search_words, p.best_seller, p.sort_order, p.is_active, p.created_at, p.updated_at, ${MART_PRODUCT_COLUMNS},
                       (SELECT COALESCE(sum(i.qty), 0)::int FROM shop_order_items i JOIN shop_orders o ON o.id = i.order_id WHERE i.product_id = p.id AND o.status <> 'cancelled') AS sold
                  FROM shop_products p JOIN shop_categories c ON c.store_key = p.store_key AND c.key = p.category_key JOIN shop_stores st ON st.key = p.store_key
                  LEFT JOIN shop_subcategories sub ON sub.id = p.subcategory_id AND sub.deleted_at IS NULL
                 WHERE p.deleted_at IS NULL AND st.company_id = $1 AND st.deleted_at IS NULL`;

/** Each product's extra photos, in order (WebP, small / medium / large, and the id to remove one) */
async function galleryOf(ids: string[]) {
  const out = new Map<string, Array<{ id: string; small: string | null; medium: string | null; large: string | null }>>();
  if (!ids.length) return out;
  const base = env().MEDIA_BASE_URL.replace(/\/$/, "");
  const rows = await queryRows<{ id: string; owner_id: string; variants: Record<string, { key: string }> }>(
    `SELECT id, owner_id, variants FROM attachments WHERE owner_type = 'shop_product' AND purpose = 'gallery' AND owner_id = ANY($1::uuid[]) AND status = 'active'
      ORDER BY sort_order, created_at`,
    [ids],
  );
  for (const r of rows) {
    const url = (name: string) => (r.variants[name] ? `${base}/${r.variants[name].key}` : null);
    out.set(r.owner_id, [...(out.get(r.owner_id) ?? []), { id: r.id, small: url("small"), medium: url("medium"), large: url("large") }]);
  }
  return out;
}

async function present(rows: ProductRow[]) {
  const [pics, gallery] = await Promise.all([photosOf("shop_product", "photo", rows.map((r) => r.id)), galleryOf(rows.map((r) => r.id))]);
  return rows.map((r) => ({
    id: r.id,
    store: { key: r.store_key, nameEn: r.store_en, nameAr: r.store_ar || r.store_en },
    category: { key: r.category_key, nameEn: r.category_en, nameAr: r.category_ar },
    /** The shop's subcategory in the category (Mart; null: none) */
    subcategory: r.subcategory_id ? { id: r.subcategory_id, nameEn: r.sub_en, nameAr: r.sub_ar || r.sub_en } : null,
    nameEn: r.name_en,
    nameAr: r.name_ar,
    sizeEn: r.size_en,
    sizeAr: r.size_ar,
    price: Number(r.price),
    /** The price before an offer (the app strikes it through); null: not on offer */
    wasPrice: r.was_price === null ? null : Number(r.was_price),
    stock: r.stock,
    lowStock: r.low_stock,
    stockState: stockState(r.stock, r.low_stock),
    descEn: r.desc_en,
    descAr: r.desc_ar,
    howEn: r.how_en,
    howAr: r.how_ar,
    searchWords: r.search_words,
    bestSeller: r.best_seller,
    sortOrder: r.sort_order,
    active: r.is_active,
    sold: r.sold,
    photo: pics.get(r.id) ?? null,
    /** Up to 5 more photos (POST /shop/products/{id}/gallery) */
    gallery: gallery.get(r.id) ?? [],
    ...presentMartProduct(r),
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  }));
}

async function one(user: AuthUser, id: string) {
  const r = UUID.test(id) ? await queryOne<ProductRow>(`${SELECT} AND p.id = $2`, [user.companyId, id]) : null;
  if (!r) throw notFound();
  return (await present([r]))[0];
}

async function moves(id: string) {
  const rows = await queryRows<{ id: string; change: number; stock_after: number; reason: string; order_id: string | null; order_ref: string | null; note: string | null; by: string | null; branch_en: string | null; branch_ar: string | null; created_at: Date }>(
    `SELECT m.id, m.change, m.stock_after, m.reason, m.order_id, o.ref AS order_ref, m.note, COALESCE(cu.name, CASE WHEN m.user_id IS NOT NULL THEN 'Cleany' END) AS by,
            b.name_en AS branch_en, b.name_ar AS branch_ar, m.created_at
       FROM shop_stock_moves m LEFT JOIN shop_orders o ON o.id = m.order_id LEFT JOIN company_users cu ON cu.id = m.company_user_id LEFT JOIN shop_branches b ON b.id = m.branch_id
      WHERE m.product_id = $1 ORDER BY m.created_at DESC, m.id DESC LIMIT 30`,
    [id],
  );
  return rows.map((m) => ({
    id: m.id,
    change: m.change,
    stockAfter: m.stock_after,
    reason: m.reason,
    order: m.order_id ? { id: m.order_id, ref: m.order_ref } : null,
    note: m.note,
    by: m.by,
    /** The branch (a shop with branches) */
    branch: m.branch_en ? { nameEn: m.branch_en, nameAr: m.branch_ar || m.branch_en } : null,
    at: m.created_at.toISOString(),
  }));
}

const STOCK_SQL = {
  all: "true",
  low: "p.stock > 0 AND p.stock <= p.low_stock",
  out: "p.stock = 0",
  inactive: "NOT p.is_active",
  /** Waiting for Cleany's review, turned down, or hidden by Cleany */
  review: "(p.review_status <> 'approved' OR p.cleany_hidden)",
} as const;
const listQuery = z.object({
  store: z.preprocess(blank, z.string().trim().toLowerCase().max(40).optional()),
  stock: z.preprocess(blank, z.enum(["all", "low", "out", "inactive", "review"]).default("all")),
  category: z.preprocess(blank, z.string().trim().max(60).optional()),
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(50)),
});

// GET /api/v1/shop/products?store&stock=all|low|out|inactive|review&category&q&page&pageSize -> { items, total, page, pageSize, counts, stores }
export const listRoute = route(
  async ({ req, user }) => {
    const q = parseQuery(req, listQuery);
    const like = q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const where = `($2::text IS NULL OR p.store_key = $2) AND ($3::text IS NULL OR p.category_key = $3) AND ($4::text IS NULL OR p.name_en ILIKE $4 OR p.name_ar ILIKE $4 OR p.search_words ILIKE $4 OR p.sku ILIKE $4 OR p.barcode ILIKE $4 OR p.brand_en ILIKE $4 OR p.brand_ar ILIKE $4)`;
    const values = [user.companyId, q.store ?? null, q.category ?? null, like];
    const [rows, counts, stores] = await Promise.all([
      queryRows<ProductRow>(`${SELECT} AND ${where} AND ${STOCK_SQL[q.stock]} ORDER BY st.sort_order, c.sort_order, p.sort_order, p.name_en LIMIT $5 OFFSET $6`, [...values, q.pageSize, (q.page - 1) * q.pageSize]),
      queryOne<Record<keyof typeof STOCK_SQL, number>>(
        `SELECT ${Object.entries(STOCK_SQL).map(([k, s]) => `count(*) FILTER (WHERE ${s})::int AS ${k}`).join(", ")}
           FROM shop_products p JOIN shop_stores st ON st.key = p.store_key WHERE p.deleted_at IS NULL AND st.company_id = $1 AND st.deleted_at IS NULL AND ${where}`,
        values,
      ),
      myStores(user),
    ]);
    const n = { all: counts?.all ?? 0, low: counts?.low ?? 0, out: counts?.out ?? 0, inactive: counts?.inactive ?? 0, review: counts?.review ?? 0 };
    return ok({
      items: await present(rows),
      total: n[q.stock],
      page: q.page,
      pageSize: q.pageSize,
      counts: n,
      /** The company's shops ({ key, nameEn, nameAr, reviewProducts: its new products wait for Cleany's review }) */
      stores: stores.map((s) => ({ key: s.key, nameEn: s.name_en, nameAr: s.name_ar || s.name_en, reviewProducts: s.review_products })),
    });
  },
  { ...shopOnly, empty: { items: [], total: 0, page: 1, pageSize: 50, counts: { all: 0, low: 0, out: 0, inactive: 0, review: 0 }, stores: [] } },
);

/** The product with its last 30 stock changes, its other sizes and packs, and each branch's stock */
async function full(user: AuthUser, id: string) {
  const p = await one(user, id);
  const [m, siblings, branches] = await Promise.all([moves(p.id), siblingsOf(db, [p.id]), branchStocks(db, [p.id])]);
  return { ...p, moves: m, variants: siblings.get(p.id) ?? [], branches: branches.get(p.id) ?? [] };
}

// GET /api/v1/shop/products/:id -> the product with its last 30 stock changes (`moves`), its other sizes and packs (`variants`) and each
//   branch's stock (`branches`; a shop with branches)
export const detailRoute = route<{ id: string }>(async ({ params, user }) => ok(await full(user, params.id)), { ...shopOnly, empty: null });

const text = (max: number) => z.string().trim().max(max);
const fields = {
  category: z.string().trim().min(1).max(60),
  /** One of the shop's subcategories in that category (its id; null: none) */
  subcategory: z.string().uuid().nullable().default(null),
  nameEn: text(100).min(1, "Write the English name"),
  nameAr: text(100).default(""),
  sizeEn: text(40).default(""),
  sizeAr: text(40).default(""),
  price: z.number().positive().max(100_000),
  wasPrice: z.number().positive().max(100_000).nullable().default(null),
  lowStock: z.number().int().min(0).max(10_000).default(5),
  descEn: text(2000).default(""),
  descAr: text(2000).default(""),
  howEn: text(2000).default(""),
  howAr: text(2000).default(""),
  searchWords: text(300).default(""),
  bestSeller: z.boolean().default(false),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
  active: z.boolean().default(true),
  ...martProductFields,
};
export const createBody = z.object({
  ...fields,
  store: z.string().trim().toLowerCase().max(40),
  stock: z.number().int().min(0).max(100_000).default(0),
  /** The branch the opening stock is in (a shop with branches; none: the main one) */
  branch: z.string().uuid().optional(),
  /** Another size or pack of this product (its id): both become one product in the app, with a choice of sizes */
  variantOf: z.string().uuid().optional(),
});
export const patchBody = z
  .object(fields)
  .partial()
  .extend({
    /** true: it isn't a size of the others any more */
    leaveGroup: z.boolean().optional(),
  });

function checkWasPrice(price: number, was: number | null | undefined) {
  if (was !== null && was !== undefined && was <= price) throw new AppError("VALIDATION_ERROR", "wasPrice: Higher than the price");
}

// POST /api/v1/shop/products { store, category, subcategory?, nameEn, nameAr?, sizeEn?, sizeAr?, price, wasPrice?, stock?, lowStock?, descEn?, descAr?, howEn?,
//   howAr?, searchWords?, bestSeller?, sortOrder?, active?, sku?, barcode?, brandEn?, brandAr?, unit?, warningEn?, warningAr?, sdsUrl?, maxPerOrder?,
//   branch?, variantOf? } -> 201 the product · STORE_NOT_FOUND (not the company's shop) · SHOP_CATEGORY_NOT_FOUND · SUBCATEGORY_NOT_FOUND · SKU_TAKEN
//   · VARIANT_NOT_FOUND · BRANCH_NOT_FOUND (`category`: one of the shop's own, by its key; a shop that reviews new products: it waits for
//   Cleany, `review.status` pending)
export const createRoute = route(async ({ req, user }) => {
  const b = await parseBody(req, createBody);
  const store = await myStore(user, b.store);
  await checkCategory(db, b.store, b.category);
  await checkProductSubcategory(db, b.store, b.category, b.subcategory);
  await checkSku(db, b.store, b.sku);
  checkWasPrice(b.price, b.wasPrice);
  oneOffer(b);
  const id = await withTransaction(async (tx) => {
    const group = b.variantOf ? await joinGroup(tx, b.store, b.variantOf) : null;
    const extra = martProductColumns(b);
    const row = await queryOne<{ id: string }>(
      `INSERT INTO shop_products (store_key, category_key, subcategory_id, name_en, name_ar, size_en, size_ar, price, was_price, low_stock, desc_en, desc_ar, how_en, how_ar, search_words, best_seller, sort_order, is_active,
                                  group_id, review_status, ${extra.map(([c]) => c).join(", ")})
       VALUES ($1, $2, $18, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $19, $20, ${extra.map((_, i) => `$${i + 21}`).join(", ")}) RETURNING id`,
      [
        b.store,
        b.category,
        b.nameEn,
        b.nameAr,
        b.sizeEn,
        b.sizeAr,
        b.price,
        b.wasPrice,
        b.lowStock,
        b.descEn,
        b.descAr,
        b.howEn,
        b.howAr,
        b.searchWords,
        b.bestSeller,
        b.sortOrder,
        b.active,
        b.subcategory,
        group,
        store.review_products ? "pending" : "approved",
        ...extra.map(([, v]) => v),
      ],
      tx,
    );
    if (b.stock > 0) await adjustStock(tx, row!.id, "received", b.stock, { note: "Opening stock", companyUserId: user.id, branchId: b.branch ?? null });
    return row!.id;
  });
  await logged(req, user, { action: "shop_product.create", entityType: "shop_product", entityId: id, after: await snap("shop_product", id), facts: { stock: b.stock || null } });
  return created(await full(user, id));
}, shopOnly);

// PATCH /api/v1/shop/products/:id { any of the fields but the shop and the stock, leaveGroup? } -> the product (the stock: POST …/stock)
//   · SKU_TAKEN (a product Cleany turned down goes back to its review once changed)
export const updateRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, patchBody);
  const cur = await one(user, params.id);
  const before = await snap("shop_product", cur.id);
  await checkSku(db, cur.store.key, b.sku, cur.id);
  if (b.category !== undefined) await checkCategory(db, cur.store.key, b.category);
  const category = b.category ?? cur.category.key;
  // Another category: its subcategory goes unless a new one comes with it
  const subcategory = b.subcategory !== undefined ? b.subcategory : category !== cur.category.key ? null : undefined;
  await checkProductSubcategory(db, cur.store.key, category, subcategory);
  // One offer at a time (delivery 7 part 5): Buy X get Y ends the price before the offer (nothing to check it against)
  checkWasPrice(b.price ?? cur.price, b.offer ? null : b.wasPrice === undefined ? (b.price === undefined ? undefined : cur.wasPrice) : b.wasPrice);
  const cols: Array<[string, unknown]> = [
    ["category_key", b.category],
    ["subcategory_id", subcategory],
    ["name_en", b.nameEn],
    ["name_ar", b.nameAr],
    ["size_en", b.sizeEn],
    ["size_ar", b.sizeAr],
    ["price", b.price],
    ["was_price", b.wasPrice],
    ["low_stock", b.lowStock],
    ["desc_en", b.descEn],
    ["desc_ar", b.descAr],
    ["how_en", b.howEn],
    ["how_ar", b.howAr],
    ["search_words", b.searchWords],
    ["best_seller", b.bestSeller],
    ["sort_order", b.sortOrder],
    ["is_active", b.active],
    ...martProductColumns(b),
    ...oneOffer(b),
  ];
  const set = cols.filter(([, v]) => v !== undefined);
  // Turned down by Cleany, then changed: it waits for Cleany's review again
  if (set.length && cur.review.status === "rejected") set.push(["review_status", "pending"], ["review_note", ""]);
  await withTransaction(async (tx) => {
    if (set.length) await tx.query(`UPDATE shop_products SET ${set.map(([c], i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`, [cur.id, ...set.map(([, v]) => v)]);
    if (b.leaveGroup) await leaveGroup(tx, cur.id);
  });
  await logged(req, user, {
    action: "shop_product.update",
    entityType: "shop_product",
    entityId: cur.id,
    before,
    after: await snap("shop_product", cur.id),
    facts: b.leaveGroup ? { sizes: { en: "No longer a size of the others", ar: "لم يعد من أحجام المنتج الأخرى" } } : undefined,
  });
  return ok(await full(user, cur.id));
}, shopOnly);

// DELETE /api/v1/shop/products/:id -> { ok } (gone from the app and the baskets; kept on the orders that have it)
export const removeRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const cur = await one(user, params.id);
  const before = await snap("shop_product", cur.id);
  await withTransaction(async (tx) => {
    await tx.query(`UPDATE shop_products SET deleted_at = now(), is_active = false WHERE id = $1`, [cur.id]);
    await tx.query(`DELETE FROM shop_cart_lines WHERE product_id = $1`, [cur.id]);
  });
  await logged(req, user, { action: "shop_product.delete", entityType: "shop_product", entityId: cur.id, before });
  return ok({ ok: true });
}, shopOnly);

export const stockBody = z.object({
  /** count: the number on the shelf now · received: a delivery came (added) · damaged: taken out */
  reason: z.enum(STOCK_REASONS),
  qty: z.number().int().min(0).max(100_000),
  note: text(300).default(""),
  /** The branch (a shop with branches; none: the main one) */
  branch: z.string().uuid().optional(),
});

// POST /api/v1/shop/products/:id/stock { reason: count|received|damaged, qty, note?, branch? } -> the product with its moves · NO_CHANGE · OUT_OF_STOCK
//   · BRANCH_NOT_FOUND (a shop with branches: that branch's stock; the product's is their total) · BRANCH_NOT_YOURS (a branch
//   manager: one of its branches, named)
export const stockRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, stockBody);
  if (user.branchIds.length && (!b.branch || !user.branchIds.includes(b.branch))) {
    throw new AppError("BRANCH_NOT_YOURS", "Change the stock of your own branches: choose one of them");
  }
  const cur = await one(user, params.id);
  await withTransaction((tx) => adjustStock(tx, cur.id, b.reason, b.qty, { note: b.note || null, companyUserId: user.id, branchId: b.branch ?? null }));
  const after = await full(user, cur.id);
  const branch = b.branch ? after.branches.find((x) => x.id === b.branch) : null;
  await logged(req, user, {
    action: "shop_product.stock",
    entityType: "shop_product",
    entityId: cur.id,
    subject: await snap("shop_product", cur.id),
    changes: { stock: [cur.stock, after.stock] },
    facts: { reason: b.reason, qty: b.qty, note: b.note || null, branch: branch ? { en: branch.nameEn, ar: branch.nameAr } : null },
  });
  return ok(after);
}, shopOnly);

// POST /api/v1/shop/products/:id/gallery (multipart: file; JPG, PNG or WebP) -> the product (one more photo, up to 5) · TOO_MANY_PHOTOS
export const addGalleryRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const cur = await one(user, params.id);
  if (cur.gallery.length >= PRODUCT_GALLERY_MAX) throw new AppError("TOO_MANY_PHOTOS", `Up to ${PRODUCT_GALLERY_MAX} more photos`);
  const form = await readForm(req);
  const file = formFile(form);
  const body = Buffer.from(await file.arrayBuffer());
  await withTransaction((tx) => savePicture(tx, body, { ownerType: "shop_product", ownerId: cur.id, purpose: "gallery", originalName: file.name, user }, "shop"));
  await logged(req, user, { action: "shop_product.gallery_add", entityType: "shop_product", entityId: cur.id, subject: await snap("shop_product", cur.id), facts: { file: file.name } });
  return ok(await full(user, cur.id));
}, shopOnly);

// DELETE /api/v1/shop/products/:id/gallery/:photoId -> the product · PICTURE_NOT_FOUND
export const removeGalleryRoute = route<{ id: string; photoId: string }>(async ({ req, params, user }) => {
  const cur = await one(user, params.id);
  if (!cur.gallery.some((g) => g.id === params.photoId)) throw new AppError("PICTURE_NOT_FOUND", "There's no such photo");
  await queryOne(`UPDATE attachments SET status = 'removed', removed_at = now() WHERE id = $1 AND owner_id = $2 AND purpose = 'gallery'`, [params.photoId, cur.id]);
  await logged(req, user, { action: "shop_product.gallery_remove", entityType: "shop_product", entityId: cur.id, subject: await snap("shop_product", cur.id) });
  return ok(await full(user, cur.id));
}, shopOnly);

// GET /api/v1/shop/products/import-template -> a CSV file: the columns of an import, with two example rows (a product in two sizes)
export const importTemplateRoute = route(
  async () =>
    new NextResponse(importTemplate(), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="cleany-mart-products.csv"' },
    }),
  shopOnly,
);

const importQuery = z.object({
  store: z.preprocess(blank, z.string().trim().toLowerCase().max(40).optional()),
  /** true: import the rows that are fine; otherwise only check them (the preview) */
  apply: z.preprocess(blank, z.enum(["true", "false"]).default("false")),
});

// POST /api/v1/shop/products/import?store&apply=false|true (multipart: file, an .xlsx or .csv) -> { applied, summary: { rows, create, update, errors },
//   rows: [{ line, sku, nameEn, sizeEn, action: create|update|error, errors, notes }] } · IMPORT_EMPTY · IMPORT_TOO_MANY (1000) · IMPORT_NO_HEADER
//   · IMPORT_FILE_INVALID · FILE_TOO_LARGE (5 MB). A row with an SKU the shop has changes that product; the others are new. Check first, then apply.
export const importRoute = route(async ({ req, user }) => {
  const q = parseQuery(req, importQuery);
  const stores = await myStores(user);
  const store = q.store ? await myStore(user, q.store) : stores[0];
  if (!store) throw new AppError("STORE_NOT_FOUND", "This company runs no shop on Cleany");
  const form = await readForm(req);
  const raw = form.get("file");
  if (raw instanceof File && raw.size > IMPORT_MAX_BYTES) throw new AppError("IMPORT_TOO_LARGE", "The file is over 5 MB");
  const file = formFile(form);
  const body = Buffer.from(await file.arrayBuffer());
  const ctx = { storeKey: store.key, reviewNew: store.review_products, by: { companyUserId: user.id } };
  if (q.apply !== "true") return ok({ store: store.key, ...(await importProducts(db, body, ctx, false)) });
  // The change log: each product made or changed, against how it was (the ones it can change have an SKU)
  const before = await productSnapshots(db, (await queryRows<{ id: string }>(`SELECT id FROM shop_products WHERE store_key = $1 AND sku <> '' AND deleted_at IS NULL`, [store.key])).map((r) => r.id));
  const touched: Array<{ id: string; created: boolean; stock: number | null }> = [];
  const result = await withTransaction((tx) => importProducts(tx, body, { ...ctx, touched }, true));
  const after = await productSnapshots(db, touched.map((t) => t.id));
  for (const t of touched) {
    await logged(req, user, {
      action: t.created ? "shop_product.create" : "shop_product.update",
      entityType: "shop_product",
      entityId: t.id,
      before: t.created ? null : (before.get(t.id) ?? null),
      after: after.get(t.id) ?? null,
      facts: { stock: t.stock },
    });
  }
  const s = result.summary;
  await logged(req, user, {
    action: "shop_product.import",
    entityType: "shop_store",
    entityId: store.key,
    subject: await snap("shop_store", store.key),
    facts: { file: file.name, rows: { en: `${s.create} new, ${s.update} changed, ${s.errors} left out`, ar: `${s.create} جديد، ${s.update} معدّل، ${s.errors} مستبعد` } },
  });
  return ok({ store: store.key, ...result });
}, shopOnly);

// POST /api/v1/shop/products/:id/photo (multipart: file; JPG, PNG or WebP) -> the product (live in the app at once)
export const uploadPhotoRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const cur = await one(user, params.id);
  const form = await readForm(req);
  const file = formFile(form);
  const body = Buffer.from(await file.arrayBuffer());
  await withTransaction(async (tx) => {
    await removeCurrent(tx, "shop_product", cur.id, "photo");
    await savePicture(tx, body, { ownerType: "shop_product", ownerId: cur.id, purpose: "photo", originalName: file.name, user }, "shop");
  });
  await logged(req, user, { action: "shop_product.photo", entityType: "shop_product", entityId: cur.id, subject: await snap("shop_product", cur.id), facts: { file: file.name } });
  return ok(await one(user, cur.id));
}, shopOnly);

// DELETE /api/v1/shop/products/:id/photo -> the product
export const removePhotoRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const cur = await one(user, params.id);
  if (!cur.photo) throw new AppError("PICTURE_NOT_FOUND", "There's no photo to remove");
  await removeCurrent(db, "shop_product", cur.id, "photo");
  await logged(req, user, { action: "shop_product.photo_remove", entityType: "shop_product", entityId: cur.id, subject: await snap("shop_product", cur.id) });
  return ok(await one(user, cur.id));
}, shopOnly);
