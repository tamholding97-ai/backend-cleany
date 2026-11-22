import { NextResponse } from "next/server";
import { z } from "zod";
import { CLEANY_STORE, stockState, STOCK_REASONS } from "@cleany/rules/shop";
import { checkProductSubcategory, ensureStoreCategory } from "@cleany/server/mart";
import {
  checkSku,
  importProducts,
  importTemplate,
  joinGroup,
  leaveGroup,
  MART_PRODUCT_COLUMNS,
  martProductColumns,
  martProductFields,
  presentMartProduct,
  siblingsOf,
  type MartProductRow,
} from "@cleany/server/mart-products";
import { adjustStock, branchStocks, CLEANY_COMPANY_SQL } from "@cleany/server/shop";
import { audit } from "@/lib/audit";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { picturesFor } from "@/modules/attachments/attachments.service";

// Cleany Shop -> Products & stock (shop.view; changes shop.manage): the products in their categories, in English and
// Arabic, with a picture (POST /api/v1/attachments, ownerType shop_product, purpose photo), the price, the stock and
// its low-stock line; every stock change is kept (an order, a cancelled order, a count, a delivery, damage). Each
// product belongs to a shop (C170: Cleany's, or a partner's such as Lulu; `store` filters the list).
// Cleany Mart (step 2): the brand, unit, SKU, barcode, warnings, safety data sheet, a limit per order; sizes and packs
// (`variantOf`); more photos (POST /api/v1/attachments, purpose gallery, up to 5); each branch's stock; Cleany's review
// (approve or turn down a shop's new product, hide any product, with a note its company sees); importing a file.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const UUID = /^[0-9a-f-]{36}$/i;

// ---------------------------------------------------------------- categories

interface CategoryRow {
  id: string;
  key: string;
  icon: string;
  tint: string;
  name_en: string;
  name_ar: string;
  desc_en: string;
  desc_ar: string;
  sort_order: number;
  is_active: boolean;
  products: number;
}
const presentCategory = (c: CategoryRow, photo: unknown = null) => ({
  id: c.id,
  key: c.key,
  nameEn: c.name_en,
  nameAr: c.name_ar,
  descEn: c.desc_en,
  descAr: c.desc_ar,
  /** The app's tile: its icon, colour and photo (POST /api/v1/attachments, ownerType shop_category, the category's id) */
  icon: c.icon,
  tint: c.tint,
  photo,
  sortOrder: c.sort_order,
  active: c.is_active,
  products: c.products,
});
const categories = () =>
  queryRows<CategoryRow>(
    `SELECT c.id, c.key, c.icon, c.tint, c.name_en, c.name_ar, c.desc_en, c.desc_ar, c.sort_order, c.is_active,
            (SELECT count(*)::int FROM shop_products p WHERE p.category_key = c.key AND p.deleted_at IS NULL) AS products
       FROM shop_categories c ORDER BY c.sort_order, c.name_en`,
  );

/** The categories with their photos */
async function presentCategories(rows: CategoryRow[]) {
  const pics = await picturesFor("shop_category", rows.map((c) => c.id));
  return rows.map((c) => presentCategory(c, pics.get(c.id)?.photo ?? null));
}

// GET /api/v1/shop/categories -> [{ id, key, nameEn, nameAr, descEn, descAr, icon, tint, photo, sortOrder, active, products }]
export const categoriesRoute = route(async () => ok(await presentCategories(await categories())), { permission: "shop.view" });

const categoryBody = z
  .object({
    nameEn: z.string().trim().min(1).max(60),
    nameAr: z.string().trim().max(60),
    descEn: z.string().trim().max(300),
    descAr: z.string().trim().max(300),
    sortOrder: z.number().int().min(0).max(1000),
    active: z.boolean(),
    icon: z.string().trim().regex(/^[a-z][a-z0-9-]{0,39}$/, "An icon name (letters and dashes)"),
    tint: z.string().trim().toLowerCase().regex(/^#[0-9a-f]{6}$/, "A colour like #80612f"),
  })
  .partial();

const newCategoryBody = z.object({
  /** Its id (lower-case letters, digits and _; none: made from the English name) */
  key: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{1,59}$/, "Lower-case letters, digits and _, starting with a letter").optional(),
  nameEn: z.string().trim().min(1).max(60),
  nameAr: z.string().trim().max(60).default(""),
  descEn: z.string().trim().max(300).default(""),
  descAr: z.string().trim().max(300).default(""),
  sortOrder: z.number().int().min(0).max(1000).optional(),
  active: z.boolean().default(true),
  icon: z.string().trim().regex(/^[a-z][a-z0-9-]{0,39}$/, "An icon name (letters and dashes)").default("bag"),
  tint: z.string().trim().toLowerCase().regex(/^#[0-9a-f]{6}$/, "A colour like #80612f").default("#80612f"),
});

// POST /api/v1/shop/categories { key?, nameEn, nameAr?, descEn?, descAr?, sortOrder? (the last by default), active?, icon?, tint? } -> 201 the category
//   (Cleany Mart: Cleany's list is what every shop chooses its categories from: cleaning products, tools and equipment only) · CATEGORY_KEY_TAKEN
export const createCategoryRoute = route(
  async ({ req, user }) => {
    const b = await parseBody(req, newCategoryBody);
    const key =
      b.key ??
      (b.nameEn
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .replace(/^(?![a-z])/, "c_")
        .slice(0, 60)
        .padEnd(2, "_"));
    if (await queryOne(`SELECT 1 FROM shop_categories WHERE key = $1`, [key])) throw new AppError("CATEGORY_KEY_TAKEN", "Another category has this id");
    await queryOne(
      `INSERT INTO shop_categories (key, name_en, name_ar, desc_en, desc_ar, sort_order, is_active, icon, tint)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, (SELECT COALESCE(max(sort_order), 0) + 1 FROM shop_categories)), $7, $8, $9)`,
      [key, b.nameEn, b.nameAr, b.descEn, b.descAr, b.sortOrder ?? null, b.active, b.icon, b.tint],
    );
    await audit(req, user.id, { action: "shop_category.create", entityType: "shop_category", entityId: null, summary: `${key} · ${b.nameEn}` });
    return created((await presentCategories((await categories()).filter((c) => c.key === key)))[0]);
  },
  { permission: "shop.manage" },
);

// DELETE /api/v1/shop/categories/:key -> { ok } · CATEGORY_IN_USE (a product was ever in it: switch it off instead)
export const removeCategoryRoute = route<{ key: string }>(
  async ({ req, params, user }) => {
    const c = await queryOne<{ key: string; name_en: string }>(`SELECT key, name_en FROM shop_categories WHERE key = $1`, [params.key]);
    if (!c) throw new AppError("SHOP_CATEGORY_NOT_FOUND", "This category doesn't exist");
    if (await queryOne(`SELECT 1 FROM shop_products WHERE category_key = $1 LIMIT 1`, [c.key])) throw new AppError("CATEGORY_IN_USE", "Products are in this category: switch it off instead");
    await queryOne(`DELETE FROM shop_categories WHERE key = $1`, [c.key]);
    await audit(req, user.id, { action: "shop_category.delete", entityType: "shop_category", entityId: null, summary: `${c.key} · ${c.name_en}` });
    return ok({ ok: true });
  },
  { permission: "shop.manage" },
);

// PATCH /api/v1/shop/categories/:key { nameEn?, nameAr?, descEn?, descAr?, sortOrder?, active?, icon?, tint? } -> the category
export const updateCategoryRoute = route<{ key: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, categoryBody);
    const cols: Array<[string, unknown]> = [
      ["name_en", b.nameEn],
      ["name_ar", b.nameAr],
      ["desc_en", b.descEn],
      ["desc_ar", b.descAr],
      ["sort_order", b.sortOrder],
      ["is_active", b.active],
      ["icon", b.icon],
      ["tint", b.tint],
    ];
    const set = cols.filter(([, v]) => v !== undefined);
    const r = await queryOne<{ key: string }>(
      set.length ? `UPDATE shop_categories SET ${set.map(([c], i) => `${c} = $${i + 2}`).join(", ")} WHERE key = $1 RETURNING key` : `SELECT key FROM shop_categories WHERE key = $1`,
      [params.key, ...set.map(([, v]) => v)],
    );
    if (!r) throw new AppError("SHOP_CATEGORY_NOT_FOUND", "This category doesn't exist");
    await audit(req, user.id, { action: "shop_category.update", entityType: "shop_category", entityId: null, summary: `${r.key}${b.active === undefined ? "" : b.active ? " on" : " off"}` });
    return ok((await presentCategories((await categories()).filter((c) => c.key === r.key)))[0]);
  },
  { permission: "shop.manage" },
);

// ---------------------------------------------------------------- products

interface ProductRow extends MartProductRow {
  id: string;
  category_key: string;
  category_en: string;
  category_ar: string;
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
  search_words: string;
  best_seller: boolean;
  used_by_team: boolean;
  sort_order: number;
  is_active: boolean;
  sold: number;
  created_at: Date;
  updated_at: Date;
  was_price: string | null;
  store_key: string;
  store_en: string;
  store_ar: string;
  subcategory_id: string | null;
  sub_en: string | null;
  sub_ar: string | null;
}

const SELECT = `SELECT p.subcategory_id, sub.name_en AS sub_en, sub.name_ar AS sub_ar, p.was_price, p.store_key, st.name_en AS store_en, st.name_ar AS store_ar, p.id, p.category_key, c.name_en AS category_en, c.name_ar AS category_ar, p.name_en, p.name_ar, p.size_en, p.size_ar, p.price, p.stock,
                       p.low_stock, p.desc_en, p.desc_ar, p.how_en, p.how_ar, p.search_words, p.best_seller, p.used_by_team, p.sort_order, p.is_active,
                       (SELECT COALESCE(sum(i.qty), 0)::int FROM shop_order_items i JOIN shop_orders o ON o.id = i.order_id WHERE i.product_id = p.id AND o.status <> 'cancelled') AS sold,
                       p.created_at, p.updated_at, ${MART_PRODUCT_COLUMNS}
                  FROM shop_products p JOIN shop_categories c ON c.key = p.category_key JOIN shop_stores st ON st.key = p.store_key
                  LEFT JOIN shop_subcategories sub ON sub.id = p.subcategory_id AND sub.deleted_at IS NULL`;

async function present(rows: ProductRow[]) {
  const pics = await picturesFor("shop_product", rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    /** Its shop */
    store: { key: r.store_key, nameEn: r.store_en, nameAr: r.store_ar },
    category: { key: r.category_key, nameEn: r.category_en, nameAr: r.category_ar },
    /** The shop's subcategory in the category (Mart; null: none) */
    subcategory: r.subcategory_id ? { id: r.subcategory_id, nameEn: r.sub_en, nameAr: r.sub_ar || r.sub_en } : null,
    nameEn: r.name_en,
    nameAr: r.name_ar,
    sizeEn: r.size_en,
    sizeAr: r.size_ar,
    price: Number(r.price),
    /** The price before a discount (the app strikes it through); null: not on offer */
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
    /** "Used by our team": the teams use it on their visits */
    usedByTeam: r.used_by_team,
    sortOrder: r.sort_order,
    active: r.is_active,
    sold: r.sold,
    photo: pics.get(r.id)?.photo ?? null,
    /** Up to 5 more photos (POST /api/v1/attachments, ownerType shop_product, purpose gallery) */
    gallery: pics.get(r.id)?.gallery ?? [],
    ...presentMartProduct(r),
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  }));
}

const STOCK_SQL = {
  all: "true",
  low: "p.stock > 0 AND p.stock <= p.low_stock",
  out: "p.stock = 0",
  inactive: "NOT p.is_active",
  /** A shop's new product waiting for Cleany's review */
  review: "p.review_status = 'pending'",
  /** Hidden from the app by Cleany */
  hidden: "p.cleany_hidden",
} as const;

const listQuery = z.object({
  /** One shop's products ("lulu"); none: every shop's */
  store: z.preprocess(blank, z.string().trim().toLowerCase().max(40).optional()),
  stock: z.preprocess(blank, z.enum(["all", "low", "out", "inactive", "review", "hidden"]).default("all")),
  category: z.preprocess(blank, z.string().trim().max(60).optional()),
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  /** shelf (category, then the app's order; the default) · name · price · price_desc · stock (lowest first) · sold (most first) · newest */
  sort: z.preprocess(blank, z.enum(["shelf", "name", "price", "price_desc", "stock", "sold", "newest"]).default("shelf")),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(50)),
});
const PRODUCT_SORT = {
  shelf: "c.sort_order, p.sort_order, p.name_en",
  name: "p.name_en",
  price: "p.price, p.name_en",
  price_desc: "p.price DESC, p.name_en",
  stock: "p.stock, p.name_en",
  sold: "sold DESC, p.name_en",
  newest: "p.created_at DESC",
} as const;

// GET /api/v1/shop/products?stock=all|low|out|inactive|review|hidden&category&q&sort=shelf|name|price|price_desc|stock|sold|newest&page&pageSize
//   -> { items, total, page, pageSize, counts }
export const listRoute = route(
  async ({ req }) => {
    const q = parseQuery(req, listQuery);
    const like = q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const where = `p.deleted_at IS NULL AND ($1::text IS NULL OR p.category_key = $1) AND ($2::text IS NULL OR p.name_en ILIKE $2 OR p.name_ar ILIKE $2 OR p.search_words ILIKE $2 OR p.sku ILIKE $2 OR p.barcode ILIKE $2 OR p.brand_en ILIKE $2 OR p.brand_ar ILIKE $2)
                   AND ($3::text IS NULL OR p.store_key = $3)`;
    const values = [q.category ?? null, like, q.store ?? null];
    const [rows, counts] = await Promise.all([
      queryRows<ProductRow>(`${SELECT} WHERE ${where} AND ${STOCK_SQL[q.stock]} ORDER BY ${PRODUCT_SORT[q.sort]} LIMIT $4 OFFSET $5`, [...values, q.pageSize, (q.page - 1) * q.pageSize]),
      queryOne<Record<keyof typeof STOCK_SQL, string>>(`SELECT ${Object.entries(STOCK_SQL).map(([k, s]) => `count(*) FILTER (WHERE ${s}) AS ${k}`).join(", ")} FROM shop_products p WHERE ${where}`, values),
    ]);
    const n = Object.fromEntries(Object.keys(STOCK_SQL).map((k) => [k, Number(counts?.[k as keyof typeof STOCK_SQL] ?? 0)])) as Record<keyof typeof STOCK_SQL, number>;
    return ok({ items: await present(rows), total: n[q.stock], page: q.page, pageSize: q.pageSize, counts: n });
  },
  { permission: "shop.view" },
);

async function one(id: string) {
  const r = UUID.test(id) ? await queryOne<ProductRow>(`${SELECT} WHERE p.id = $1 AND p.deleted_at IS NULL`, [id]) : null;
  if (!r) throw new AppError("PRODUCT_NOT_FOUND", "This product doesn't exist");
  return (await present([r]))[0];
}

async function moves(id: string) {
  const rows = await queryRows<{ id: string; change: number; stock_after: number; reason: string; order_id: string | null; order_ref: string | null; note: string | null; user_name: string | null; branch_en: string | null; branch_ar: string | null; created_at: Date }>(
    `SELECT m.id, m.change, m.stock_after, m.reason, m.order_id, o.ref AS order_ref, m.note, COALESCE(u.name, cu.name) AS user_name, b.name_en AS branch_en, b.name_ar AS branch_ar, m.created_at
       FROM shop_stock_moves m LEFT JOIN shop_orders o ON o.id = m.order_id LEFT JOIN users u ON u.id = m.user_id LEFT JOIN company_users cu ON cu.id = m.company_user_id
            LEFT JOIN shop_branches b ON b.id = m.branch_id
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
    by: m.user_name,
    /** The branch it was in (a shop with branches) */
    branch: m.branch_en ? { nameEn: m.branch_en, nameAr: m.branch_ar || m.branch_en } : null,
    at: m.created_at.toISOString(),
  }));
}

/** The product with its last 30 stock changes, its other sizes and packs, and each branch's stock */
async function full(id: string) {
  const p = await one(id);
  const [m, siblings, branches] = await Promise.all([moves(p.id), siblingsOf(db, [p.id]), branchStocks(db, [p.id])]);
  return { ...p, moves: m, variants: siblings.get(p.id) ?? [], branches: branches.get(p.id) ?? [] };
}

// GET /api/v1/shop/products/:id -> the product with its last 30 stock changes (`moves`), its other sizes and packs (`variants`), each branch's stock
export const detailRoute = route<{ id: string }>(async ({ params }) => ok(await full(params.id)), { permission: "shop.view" });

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
  /** The price before a discount (higher than the price); null: not on offer */
  wasPrice: z.number().positive().max(100_000).nullable().default(null),
  lowStock: z.number().int().min(0).max(10_000).default(5),
  descEn: text(2000).default(""),
  descAr: text(2000).default(""),
  howEn: text(2000).default(""),
  howAr: text(2000).default(""),
  searchWords: text(300).default(""),
  bestSeller: z.boolean().default(false),
  usedByTeam: z.boolean().default(false),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
  active: z.boolean().default(true),
  ...martProductFields,
};
const createBody = z.object({
  ...fields,
  stock: z.number().int().min(0).max(100_000).default(0),
  /** Its shop (none: Cleany's) */
  store: z.string().trim().toLowerCase().max(40).default(CLEANY_STORE),
  /** The branch the opening stock is in (a shop with branches; none: the main one) */
  branch: z.string().uuid().optional(),
  /** Another size or pack of this product (its id) */
  variantOf: z.string().uuid().optional(),
});
const patchBody = z.object(fields).partial().extend({ leaveGroup: z.boolean().optional() });

async function checkStore(key: string) {
  if (!(await queryOne(`SELECT 1 FROM shop_stores WHERE key = $1 AND deleted_at IS NULL`, [key]))) throw new AppError("STORE_NOT_FOUND", "This shop doesn't exist");
}
function checkWasPrice(price: number, was: number | null | undefined) {
  if (was !== null && was !== undefined && was <= price) throw new AppError("VALIDATION_ERROR", "wasPrice: Higher than the price");
}

async function checkCategory(key: string | undefined) {
  if (key !== undefined && !(await queryOne(`SELECT 1 FROM shop_categories WHERE key = $1`, [key]))) throw new AppError("SHOP_CATEGORY_NOT_FOUND", "This category doesn't exist");
}

// POST /api/v1/shop/products { category, nameEn, nameAr?, sizeEn?, sizeAr?, price, stock?, lowStock?, descEn?, descAr?, howEn?, howAr?, searchWords?, bestSeller?, sortOrder?, active? } -> 201 the product
export const createRoute = route(
  async ({ req, user }) => {
    const b = await parseBody(req, createBody);
    await checkCategory(b.category);
    await checkStore(b.store);
    await checkProductSubcategory(db, b.store, b.category, b.subcategory);
    await checkSku(db, b.store, b.sku);
    checkWasPrice(b.price, b.wasPrice);
    const id = await withTransaction(async (tx) => {
      const group = b.variantOf ? await joinGroup(tx, b.store, b.variantOf) : null;
      const extra = martProductColumns(b);
      const row = await queryOne<{ id: string }>(
        `INSERT INTO shop_products (category_key, name_en, name_ar, size_en, size_ar, price, low_stock, desc_en, desc_ar, how_en, how_ar, search_words, best_seller, sort_order, is_active, created_by, used_by_team, store_key, was_price, subcategory_id,
                                    group_id, ${extra.map(([c]) => c).join(", ")})
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, ${extra.map((_, i) => `$${i + 22}`).join(", ")}) RETURNING id`,
        [b.category, b.nameEn, b.nameAr, b.sizeEn, b.sizeAr, b.price, b.lowStock, b.descEn, b.descAr, b.howEn, b.howAr, b.searchWords, b.bestSeller, b.sortOrder, b.active, user.id, b.usedByTeam, b.store, b.wasPrice, b.subcategory, group, ...extra.map(([, v]) => v)],
        tx,
      );
      // The category becomes one of the shop's own (at the end) if it wasn't
      await ensureStoreCategory(tx, b.store, b.category);
      if (b.stock > 0) await adjustStock(tx, row!.id, "received", b.stock, { note: "Opening stock", userId: user.id, branchId: b.branch ?? null });
      return row!.id;
    });
    await audit(req, user.id, { action: "shop_product.create", entityType: "shop_product", entityId: id, summary: `${b.nameEn} · QAR ${b.price} · ${b.stock} in stock` });
    return created(await full(id));
  },
  { permission: "shop.manage" },
);

// PATCH /api/v1/shop/products/:id { any of the fields but the stock } -> the product (the stock: POST …/stock)
export const updateRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, patchBody);
    const cur = await one(params.id);
    await checkSku(db, cur.store.key, b.sku, cur.id);
    await checkCategory(b.category);
    const category = b.category ?? cur.category.key;
    // Another category: its subcategory goes unless a new one comes with it
    const subcategory = b.subcategory !== undefined ? b.subcategory : category !== cur.category.key ? null : undefined;
    await checkProductSubcategory(db, cur.store.key, category, subcategory);
    checkWasPrice(b.price ?? cur.price, b.wasPrice === undefined ? (b.price === undefined ? undefined : cur.wasPrice) : b.wasPrice);
    if (b.category) await ensureStoreCategory(db, cur.store.key, b.category);
    const cols: Array<[string, unknown]> = [
      ["was_price", b.wasPrice],
      ["category_key", b.category],
      ["subcategory_id", subcategory],
      ["name_en", b.nameEn],
      ["name_ar", b.nameAr],
      ["size_en", b.sizeEn],
      ["size_ar", b.sizeAr],
      ["price", b.price],
      ["low_stock", b.lowStock],
      ["desc_en", b.descEn],
      ["desc_ar", b.descAr],
      ["how_en", b.howEn],
      ["how_ar", b.howAr],
      ["search_words", b.searchWords],
      ["best_seller", b.bestSeller],
      ["used_by_team", b.usedByTeam],
      ["sort_order", b.sortOrder],
      ["is_active", b.active],
      ...martProductColumns(b),
    ];
    const set = cols.filter(([, v]) => v !== undefined);
    await withTransaction(async (tx) => {
      if (set.length) await tx.query(`UPDATE shop_products SET ${set.map(([c], i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`, [cur.id, ...set.map(([, v]) => v)]);
      if (b.leaveGroup) await leaveGroup(tx, cur.id);
    });
    const changed = [b.price !== undefined && b.price !== cur.price ? `price ${cur.price} → ${b.price}` : null, b.active === undefined || b.active === cur.active ? null : b.active ? "on" : "off"].filter(Boolean);
    await audit(req, user.id, { action: "shop_product.update", entityType: "shop_product", entityId: cur.id, summary: [b.nameEn ?? cur.nameEn, ...changed].join(" · ") });
    return ok(await full(cur.id));
  },
  { permission: "shop.manage" },
);

// DELETE /api/v1/shop/products/:id -> { ok } (gone from the app and the carts; kept for the orders that have it)
export const removeRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const cur = await one(params.id);
    await withTransaction(async (tx) => {
      await tx.query(`UPDATE shop_products SET deleted_at = now(), is_active = false WHERE id = $1`, [cur.id]);
      await tx.query(`DELETE FROM shop_cart_lines WHERE product_id = $1`, [cur.id]);
    });
    await audit(req, user.id, { action: "shop_product.delete", entityType: "shop_product", entityId: cur.id, summary: cur.nameEn });
    return ok({ ok: true });
  },
  { permission: "shop.manage" },
);

const stockBody = z.object({
  /** count: the number on the shelf now · received: a delivery came (added) · damaged: taken out */
  reason: z.enum(STOCK_REASONS),
  qty: z.number().int().min(0).max(100_000),
  note: text(300).default(""),
  /** The branch (a shop with branches; none: the main one) */
  branch: z.string().uuid().optional(),
});

// POST /api/v1/shop/products/:id/stock { reason: count|received|damaged, qty, note? } -> the product with its moves
export const stockRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, stockBody);
    const cur = await one(params.id);
    // Worked out from the stock under a lock (two counts at once can't both start from the same number)
    const after = await withTransaction((tx) => adjustStock(tx, cur.id, b.reason, b.qty, { note: b.note || null, userId: user.id, branchId: b.branch ?? null }));
    await audit(req, user.id, { action: "shop_product.stock", entityType: "shop_product", entityId: cur.id, summary: `${cur.nameEn}: ${b.reason} ${b.qty} → ${after}` });
    return ok(await full(cur.id));
  },
  { permission: "shop.manage" },
);

// ---------------------------------------------------------------- Cleany's review (Mart step 2)

const moderateBody = z.object({
  /** approve · reject (a shop's new product waiting) · hide · show (any product) */
  action: z.enum(["approve", "reject", "hide", "show"]),
  /** Why (reject, hide): its company sees it */
  note: z.string().trim().max(500).default(""),
});

// POST /api/v1/shop/products/:id/moderate { action: approve|reject|hide|show, note? } -> the product (its company is told) · NOT_PENDING
export const moderateRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, moderateBody);
    const cur = await one(params.id);
    if ((b.action === "approve" || b.action === "reject") && cur.review.status === "approved") throw new AppError("NOT_PENDING", "This product isn't waiting for a review");
    const set: Record<typeof b.action, [string, string, boolean | string, string]> = {
      approve: ["review_status", "review_note", "approved", ""],
      reject: ["review_status", "review_note", "rejected", b.note],
      hide: ["cleany_hidden", "hidden_note", true, b.note],
      show: ["cleany_hidden", "hidden_note", false, ""],
    };
    const [col, noteCol, value, note] = set[b.action];
    const text = {
      approve: { en: ["Product approved", `${cur.nameEn} is in the Cleany app.`], ar: ["تمت الموافقة على المنتج", `${cur.nameAr || cur.nameEn} متاح في تطبيق كليني.`] },
      reject: { en: ["Product not approved", `${cur.nameEn}: ${b.note || "change it and it goes back to Cleany's review."}`], ar: ["لم تتم الموافقة على المنتج", `${cur.nameAr || cur.nameEn}: ${b.note || "عدّله ليعود إلى مراجعة كليني."}`] },
      hide: { en: ["Product hidden by Cleany", `${cur.nameEn} is out of the Cleany app.${b.note ? ` ${b.note}` : ""}`], ar: ["أخفت كليني المنتج", `${cur.nameAr || cur.nameEn} خارج تطبيق كليني.${b.note ? ` ${b.note}` : ""}`] },
      show: { en: ["Product back in the app", `${cur.nameEn} is in the Cleany app again.`], ar: ["عاد المنتج إلى التطبيق", `${cur.nameAr || cur.nameEn} متاح في تطبيق كليني مجددًا.`] },
    }[b.action];
    await withTransaction(async (tx) => {
      await tx.query(`UPDATE shop_products SET ${col} = $2, ${noteCol} = $3 WHERE id = $1`, [cur.id, value, note]);
      // Its shop's company is told (a partner's shop; Cleany's own shop is Cleany's team's)
      await tx.query(
        `INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data)
         SELECT s.company_id, 'shop_product_review', $2, $3, $4, $5, $6 FROM shop_stores s WHERE s.key = $1 AND s.company_id IS NOT NULL AND s.company_id <> ${CLEANY_COMPANY_SQL}`,
        [cur.store.key, text.en[0], text.ar[0], text.en[1], text.ar[1], JSON.stringify({ productId: cur.id, action: b.action })],
      );
    });
    await audit(req, user.id, { action: `shop_product.${b.action}`, entityType: "shop_product", entityId: cur.id, summary: [cur.nameEn, b.note].filter(Boolean).join(" · ") });
    return ok(await full(cur.id));
  },
  { permission: "shop.manage" },
);

// GET /api/v1/shop/products/import-template -> a CSV file: the columns of an import, with two example rows
export const importTemplateRoute = route(
  async () => new NextResponse(importTemplate(), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="cleany-mart-products.csv"' } }),
  { permission: "shop.view" },
);

const importQuery = z.object({
  store: z.preprocess(blank, z.string().trim().toLowerCase().max(40).default(CLEANY_STORE)),
  apply: z.preprocess(blank, z.enum(["true", "false"]).default("false")),
});

// POST /api/v1/shop/products/import?store&apply=false|true (multipart: file, .xlsx or .csv) -> { store, applied, summary, rows } as the Companies API's
export const importRoute = route(
  async ({ req, user }) => {
    const q = parseQuery(req, importQuery);
    await checkStore(q.store);
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw new AppError("VALIDATION_ERROR", "file: Choose an .xlsx or .csv file");
    const body = Buffer.from(await file.arrayBuffer());
    const ctx = { storeKey: q.store, reviewNew: false, by: { userId: user.id } };
    const result = q.apply === "true" ? await withTransaction((tx) => importProducts(tx, body, ctx, true)) : await importProducts(db, body, ctx, false);
    if (result.applied) await audit(req, user.id, { action: "shop_product.import", entityType: "shop_store", entityId: q.store, summary: `${result.summary.create} new · ${result.summary.update} changed · ${result.summary.errors} left out` });
    return ok({ store: q.store, ...result });
  },
  { permission: "shop.manage" },
);
