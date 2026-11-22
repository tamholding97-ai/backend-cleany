import { z } from "zod";
import { CLEANY_STORE, inQatar, qatarPhone, storeHours, type StoreReadyCheck } from "@cleany/rules/shop";
import type { Queryable } from "./db";
import { AppError } from "./errors";

// Cleany Mart, step 1 (docs/mart/README.md), shared by the Companies API (a partner's company dashboard -> Shop: its
// own shops) and the Dashboard API (Cleany Shop -> Shops: any shop):
// - what a shop needs before Cleany makes it active (its company onboarded, a branch, a product in stock, a logo);
// - its branches: where it delivers from. An order goes to the first branch (the main one, then in order) whose
//   delivery zones (areas; none: every area) cover the address's area; a shop without branches delivers everywhere;
// - its categories: the ones it chose from Cleany's list (only what Cleany allows), in its own order, some hidden,
//   plus any its products are in; and its own subcategories under them.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const UUID = /^[0-9a-f-]{36}$/i;

/**
 * A product the customer app can show (SQL over a shop_products row `a`): not removed, on, approved (not waiting for
 * Cleany's review or turned down) and not hidden by Cleany (Mart step 2). Its shop and category are checked apart.
 */
export const productShown = (a: string) => `(${a}.deleted_at IS NULL AND ${a}.is_active AND ${a}.review_status = 'approved' AND NOT ${a}.cleany_hidden)`;
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "A time like 08:00");

// ---------------------------------------------------------------- before it's active

/** What the shop has (true), lacks (false) or doesn't need (null: Cleany's own shop needs no company, branch or logo) */
export async function storeReadiness(q: Queryable, key: string) {
  const { rows } = await q.query<{ cleany: boolean; company: boolean; branch: boolean; products: boolean; logo: boolean }>(
    `SELECT s.company_id IS NULL AS cleany,
            EXISTS (SELECT 1 FROM companies k WHERE k.id = s.company_id AND k.deleted_at IS NULL AND k.partner_status = 'active' AND k.account_status = 'active') AS company,
            EXISTS (SELECT 1 FROM shop_branches b WHERE b.store_key = s.key AND b.deleted_at IS NULL AND b.is_active) AS branch,
            EXISTS (SELECT 1 FROM shop_products p WHERE p.store_key = s.key AND ${productShown("p")} AND p.stock > 0) AS products,
            EXISTS (SELECT 1 FROM attachments a WHERE a.owner_type = 'shop_store' AND a.owner_id = s.id AND a.purpose = 'logo' AND a.status = 'active') AS logo
       FROM shop_stores s WHERE s.key = $1 AND s.deleted_at IS NULL`,
    [key],
  );
  const r = rows[0];
  if (!r) throw new AppError("STORE_NOT_FOUND", "This shop doesn't exist");
  const checks: Record<StoreReadyCheck, boolean | null> = r.cleany
    ? { company: null, branch: null, products: r.products, logo: null }
    : { company: r.company, branch: r.branch, products: r.products, logo: r.logo };
  const missing = (Object.keys(checks) as StoreReadyCheck[]).filter((k) => checks[k] === false);
  return { ready: missing.length === 0, missing, checks };
}

// ---------------------------------------------------------------- branches

interface BranchRow {
  id: string;
  store_key: string;
  name_en: string;
  name_ar: string;
  area_key: string | null;
  address: string;
  lat: string | null;
  lng: string | null;
  phone: string;
  zones: string[];
  opens_at: string | null;
  closes_at: string | null;
  prep_minutes: number;
  is_main: boolean;
  sort_order: number;
  is_active: boolean;
  open_orders: number;
  orders: number;
  created_at: Date;
  updated_at: Date;
}

const BRANCH_SELECT = `SELECT b.id, b.store_key, b.name_en, b.name_ar, b.area_key, b.address, b.lat, b.lng, b.phone, b.zones,
         to_char(b.opens_at, 'HH24:MI') AS opens_at, to_char(b.closes_at, 'HH24:MI') AS closes_at, b.prep_minutes, b.is_main, b.sort_order, b.is_active,
         (SELECT count(*)::int FROM shop_orders o WHERE o.branch_id = b.id AND o.status NOT IN ('delivered', 'cancelled')) AS open_orders,
         (SELECT count(*)::int FROM shop_orders o WHERE o.branch_id = b.id) AS orders, b.created_at, b.updated_at
    FROM shop_branches b WHERE b.deleted_at IS NULL`;
const BRANCH_ORDER = "b.is_main DESC, b.sort_order, b.name_en";

async function areaNames(q: Queryable) {
  const { rows } = await q.query<{ key: string; name_en: string; name_ar: string; is_active: boolean }>(`SELECT key, name_en, name_ar, is_active FROM service_areas`);
  return new Map(rows.map((a) => [a.key, a]));
}

function presentBranch(r: BranchRow, areas: Awaited<ReturnType<typeof areaNames>>, now = new Date()) {
  const area = (key: string) => ({ key, nameEn: areas.get(key)?.name_en ?? key, nameAr: areas.get(key)?.name_ar ?? key });
  return {
    id: r.id,
    store: r.store_key,
    nameEn: r.name_en,
    nameAr: r.name_ar,
    /** The area it's in */
    area: r.area_key ? area(r.area_key) : null,
    address: r.address,
    /** Its map pin (null: not set) */
    location: r.lat !== null && r.lng !== null ? { lat: Number(r.lat), lng: Number(r.lng) } : null,
    phone: r.phone || null,
    /** The areas it delivers to; empty: every area */
    zones: r.zones.map(area),
    /** Its hours each day, Qatar time ("08:00"; both null: all day) */
    opensAt: r.opens_at,
    closesAt: r.closes_at,
    openNow: r.is_active && storeHours({ active: true, opensAt: r.opens_at, closesAt: r.closes_at, now }).open,
    /** Minutes to get an order ready */
    prepMinutes: r.prep_minutes,
    /** The main branch: orders go to it first */
    main: r.is_main,
    sortOrder: r.sort_order,
    active: r.is_active,
    openOrders: r.open_orders,
    orders: r.orders,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}
export type Branch = ReturnType<typeof presentBranch>;

/** A shop's branches (the main one first, then in order) */
export async function storeBranches(q: Queryable, storeKey: string) {
  const [{ rows }, areas] = await Promise.all([q.query<BranchRow>(`${BRANCH_SELECT} AND b.store_key = $1 ORDER BY ${BRANCH_ORDER}`, [storeKey]), areaNames(q)]);
  return rows.map((r) => presentBranch(r, areas));
}

/** A branch by its id (BRANCH_NOT_FOUND: none, removed, or not one of `storeKeys` when given) */
export async function branchById(q: Queryable, id: string, storeKeys?: string[]) {
  const { rows } = UUID.test(id) ? await q.query<BranchRow>(`${BRANCH_SELECT} AND b.id = $1`, [id]) : { rows: [] as BranchRow[] };
  const r = rows[0];
  if (!r || (storeKeys && !storeKeys.includes(r.store_key))) throw new AppError("BRANCH_NOT_FOUND", "This branch doesn't exist");
  return presentBranch(r, await areaNames(q));
}

const branchFields = {
  nameEn: z.string().trim().min(1, "Write the English name").max(80),
  nameAr: z.string().trim().max(80).default(""),
  /** The area it's in (a service area's key) */
  area: z.preprocess(blank, z.string().trim().max(60).nullable().default(null)),
  address: z.string().trim().max(300).default(""),
  /** The map pin, in Qatar */
  location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).nullable().default(null),
  /** +974 and 8 digits */
  phone: z.string().trim().max(20).default(""),
  /** The areas it delivers to (service area keys); empty: every area */
  zones: z.array(z.string().trim().min(1).max(60)).max(200).default([]),
  opensAt: time.nullable().default(null),
  closesAt: time.nullable().default(null),
  prepMinutes: z.number().int().min(0).max(1440).default(20),
  main: z.boolean().default(false),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
  active: z.boolean().default(true),
};
export const branchCreateBody = z.object({ store: z.string().trim().toLowerCase().max(40), ...branchFields });
export const branchPatchBody = z.object(branchFields).partial();
type BranchValues = z.infer<z.ZodObject<typeof branchFields>>;

/** The branch's values checked: its area and zones are areas Cleany serves, the pin is in Qatar, a Qatar phone, both hours or neither */
async function checkBranch(q: Queryable, v: BranchValues) {
  const areas = await areaNames(q);
  const known = (k: string) => areas.get(k)?.is_active === true;
  if (v.area && !known(v.area)) throw new AppError("AREA_NOT_FOUND", "Choose one of the areas Cleany serves");
  const unknown = v.zones.filter((k) => !known(k));
  if (unknown.length) throw new AppError("AREA_NOT_FOUND", `Not an area Cleany serves: ${unknown.join(", ")}`, 400, { areas: unknown });
  if (v.location && !inQatar(v.location.lat, v.location.lng)) throw new AppError("VALIDATION_ERROR", "location: A place in Qatar");
  let phone = "";
  if (v.phone) {
    const p = qatarPhone(v.phone);
    if (!p) throw new AppError("VALIDATION_ERROR", "phone: A Qatar number: +974 and 8 digits");
    phone = p;
  }
  if ((v.opensAt === null) !== (v.closesAt === null)) throw new AppError("VALIDATION_ERROR", "closesAt: Give both hours, or neither (all day)");
  if (v.opensAt && v.opensAt === v.closesAt) throw new AppError("VALIDATION_ERROR", "closesAt: Different from the opening time");
  return { ...v, phone, zones: [...new Set(v.zones)] };
}

/** Adds a branch to a shop (its first one is the main one); returns its id */
export async function createBranch(tx: Queryable, storeKey: string, body: BranchValues) {
  const v = await checkBranch(tx, body);
  await tx.query(`SELECT pg_advisory_xact_lock(hashtext('shop_branches:' || $1))`, [storeKey]);
  const { rows: first } = await tx.query(`SELECT 1 FROM shop_branches WHERE store_key = $1 AND deleted_at IS NULL LIMIT 1`, [storeKey]);
  const main = v.main || !first.length;
  if (main) await tx.query(`UPDATE shop_branches SET is_main = false WHERE store_key = $1 AND is_main`, [storeKey]);
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO shop_branches (store_key, name_en, name_ar, area_key, address, lat, lng, phone, zones, opens_at, closes_at, prep_minutes, is_main, sort_order, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
    [storeKey, v.nameEn, v.nameAr, v.area, v.address, v.location?.lat ?? null, v.location?.lng ?? null, v.phone, v.zones, v.opensAt, v.closesAt, v.prepMinutes, main, v.sortOrder, v.active],
  );
  // The shop's first branch: the products' stock is in it from now on (each branch keeps its own)
  if (!first.length)
    await tx.query(
      `INSERT INTO shop_branch_stock (product_id, branch_id, stock) SELECT id, $2, stock FROM shop_products WHERE store_key = $1 AND deleted_at IS NULL
       ON CONFLICT (product_id, branch_id) DO UPDATE SET stock = EXCLUDED.stock`,
      [storeKey, rows[0].id],
    );
  return rows[0].id;
}

/** Changes a branch (made the main one: the shop's other branch isn't any more) */
export async function updateBranch(tx: Queryable, cur: Branch, body: z.infer<typeof branchPatchBody>) {
  const v = await checkBranch(tx, {
    nameEn: body.nameEn ?? cur.nameEn,
    nameAr: body.nameAr ?? cur.nameAr,
    area: body.area === undefined ? (cur.area?.key ?? null) : body.area,
    address: body.address ?? cur.address,
    location: body.location === undefined ? cur.location : body.location,
    phone: body.phone ?? cur.phone ?? "",
    zones: body.zones ?? cur.zones.map((z) => z.key),
    opensAt: body.opensAt === undefined ? cur.opensAt : body.opensAt,
    closesAt: body.closesAt === undefined ? cur.closesAt : body.closesAt,
    prepMinutes: body.prepMinutes ?? cur.prepMinutes,
    main: body.main ?? cur.main,
    sortOrder: body.sortOrder ?? cur.sortOrder,
    active: body.active ?? cur.active,
  });
  await tx.query(`SELECT pg_advisory_xact_lock(hashtext('shop_branches:' || $1))`, [cur.store]);
  if (v.main && !cur.main) await tx.query(`UPDATE shop_branches SET is_main = false WHERE store_key = $1 AND is_main`, [cur.store]);
  await tx.query(
    `UPDATE shop_branches SET name_en = $2, name_ar = $3, area_key = $4, address = $5, lat = $6, lng = $7, phone = $8, zones = $9, opens_at = $10, closes_at = $11,
            prep_minutes = $12, is_main = $13, sort_order = $14, is_active = $15 WHERE id = $1`,
    [cur.id, v.nameEn, v.nameAr, v.area, v.address, v.location?.lat ?? null, v.location?.lng ?? null, v.phone, v.zones, v.opensAt, v.closesAt, v.prepMinutes, v.main, v.sortOrder, v.active],
  );
}

/**
 * Removes a branch (BRANCH_BUSY while it has orders under way); the shop's next branch becomes the main one and gets
 * its stock (written as a transfer); the shop's last branch: the products keep their stock as the shop's
 */
export async function removeBranch(tx: Queryable, cur: Branch) {
  if (cur.openOrders > 0) throw new AppError("BRANCH_BUSY", "This branch has orders under way");
  await tx.query(`SELECT pg_advisory_xact_lock(hashtext('shop_branches:' || $1))`, [cur.store]);
  await tx.query(`UPDATE shop_branches SET deleted_at = now(), is_active = false, is_main = false WHERE id = $1`, [cur.id]);
  if (cur.main)
    await tx.query(
      `UPDATE shop_branches SET is_main = true WHERE id = (SELECT id FROM shop_branches b WHERE b.store_key = $1 AND b.deleted_at IS NULL ORDER BY b.is_active DESC, b.sort_order, b.name_en LIMIT 1)`,
      [cur.store],
    );
  const { rows: next } = await tx.query<{ id: string }>(`SELECT id FROM shop_branches WHERE store_key = $1 AND deleted_at IS NULL ORDER BY is_main DESC, sort_order LIMIT 1`, [cur.store]);
  if (next[0]) {
    const { rows: moved } = await tx.query<{ product_id: string; stock: number }>(`SELECT product_id, stock FROM shop_branch_stock WHERE branch_id = $1 AND stock > 0`, [cur.id]);
    for (const m of moved) {
      await tx.query(
        `INSERT INTO shop_branch_stock (product_id, branch_id, stock) VALUES ($1, $2, $3)
         ON CONFLICT (product_id, branch_id) DO UPDATE SET stock = shop_branch_stock.stock + EXCLUDED.stock`,
        [m.product_id, next[0].id, m.stock],
      );
      await tx.query(
        `INSERT INTO shop_stock_moves (product_id, change, stock_after, reason, note, branch_id)
         SELECT $1, $2, stock, 'transfer', $3, $4 FROM shop_products WHERE id = $1`,
        [m.product_id, m.stock, `From the removed branch ${cur.nameEn}`, next[0].id],
      );
    }
  }
  await tx.query(`DELETE FROM shop_branch_stock WHERE branch_id = $1`, [cur.id]);
}

/**
 * The branch an order to `area` goes out from: the first one on (the main one, then in order) whose zones cover it
 * (no zones: every area). null: the shop has no branches (it delivers everywhere). NOT_DELIVERED_HERE: none covers it.
 */
export async function branchFor(q: Queryable, storeKey: string, area: string | null) {
  const { rows } = await q.query<{ id: string; zones: string[] }>(`SELECT b.id, b.zones FROM shop_branches b WHERE b.store_key = $1 AND b.deleted_at IS NULL AND b.is_active ORDER BY ${BRANCH_ORDER}`, [storeKey]);
  if (!rows.length) return null;
  const b = rows.find((r) => r.zones.length === 0 || (area !== null && r.zones.includes(area)));
  if (!b) throw new AppError("NOT_DELIVERED_HERE", "This shop doesn't deliver to this area");
  return b.id;
}

/**
 * The branch an order goes out from, with its stock (Mart step 2): the first branch that's on (the main one first)
 * whose zones cover `area` and has every item in stock. `{ id: null }`: the shop has no branches. `{ short }`: branches
 * cover the area but none has everything (what the first of them has left of each item short).
 * NOT_DELIVERED_HERE: none covers it.
 */
export async function pickBranch(q: Queryable, storeKey: string, area: string | null, items: Array<{ id: string; qty: number }>) {
  const { rows } = await q.query<{ id: string; zones: string[] }>(`SELECT b.id, b.zones FROM shop_branches b WHERE b.store_key = $1 AND b.deleted_at IS NULL AND b.is_active ORDER BY ${BRANCH_ORDER}`, [storeKey]);
  if (!rows.length) return { id: null as string | null, short: [] as Array<{ id: string; left: number }> };
  const covering = rows.filter((r) => r.zones.length === 0 || (area !== null && r.zones.includes(area)));
  if (!covering.length) throw new AppError("NOT_DELIVERED_HERE", "This shop doesn't deliver to this area");
  const { rows: stock } = await q.query<{ branch_id: string; product_id: string; stock: number }>(
    `SELECT branch_id, product_id, stock FROM shop_branch_stock WHERE branch_id = ANY($1::uuid[]) AND product_id = ANY($2::uuid[])`,
    [covering.map((b) => b.id), items.map((i) => i.id)],
  );
  const left = (branch: string, product: string) => stock.find((s) => s.branch_id === branch && s.product_id === product)?.stock ?? 0;
  const ready = covering.find((b) => items.every((i) => left(b.id, i.id) >= i.qty));
  if (ready) return { id: ready.id as string | null, short: [] as Array<{ id: string; left: number }> };
  const first = covering[0].id;
  return { id: null as string | null, short: items.filter((i) => left(first, i.id) < i.qty).map((i) => ({ id: i.id, left: left(first, i.id) })) };
}

/** Whether each shop delivers to `area` (a shop without branches does) */
export async function deliversTo(q: Queryable, storeKeys: string[], area: string) {
  const { rows } = await q.query<{ store_key: string; ok: boolean }>(
    `SELECT s.key AS store_key,
            NOT EXISTS (SELECT 1 FROM shop_branches b WHERE b.store_key = s.key AND b.deleted_at IS NULL AND b.is_active)
            OR EXISTS (SELECT 1 FROM shop_branches b WHERE b.store_key = s.key AND b.deleted_at IS NULL AND b.is_active AND (cardinality(b.zones) = 0 OR $2 = ANY(b.zones))) AS ok
       FROM shop_stores s WHERE s.key = ANY($1::text[])`,
    [storeKeys, area],
  );
  return new Map(rows.map((r) => [r.store_key, r.ok]));
}

// ---------------------------------------------------------------- the shop's categories and subcategories

interface CategoryRow {
  id: string;
  key: string;
  name_en: string;
  name_ar: string;
  desc_en: string;
  desc_ar: string;
  icon: string;
  tint: string;
  cleany_order: number;
  is_active: boolean;
  chosen: boolean;
  hidden: boolean;
  sort_order: number;
  products: number;
  all_products: number;
}
interface SubcategoryRow {
  id: string;
  store_key: string;
  category_key: string;
  name_en: string;
  name_ar: string;
  sort_order: number;
  is_active: boolean;
  products: number;
}

const SUB_SELECT = `SELECT s.id, s.store_key, s.category_key, s.name_en, s.name_ar, s.sort_order, s.is_active,
         (SELECT count(DISTINCT COALESCE(p.group_id, p.id))::int FROM shop_products p WHERE p.subcategory_id = s.id AND ${productShown("p")}) AS products
    FROM shop_subcategories s WHERE s.deleted_at IS NULL`;

const presentSub = (s: SubcategoryRow) => ({ id: s.id, category: s.category_key, nameEn: s.name_en, nameAr: s.name_ar || s.name_en, sortOrder: s.sort_order, active: s.is_active, products: s.products });
export type Subcategory = ReturnType<typeof presentSub>;

/**
 * A shop's categories in its order (the chosen ones, then any its products are in, in Cleany's order), each with its
 * subcategories. `forApp`: what the customer app shows (on, not hidden, with products on: Cleany's shop shows its
 * empty ones too, as before; subcategories with products on).
 */
export async function storeCategories(q: Queryable, storeKey: string, forApp = false) {
  const [{ rows }, { rows: subs }] = await Promise.all([
    q.query<CategoryRow>(
      `SELECT c.id, c.key, c.name_en, c.name_ar, c.desc_en, c.desc_ar, c.icon, c.tint, c.sort_order AS cleany_order, c.is_active,
              sc.store_key IS NOT NULL AS chosen, COALESCE(sc.is_hidden, false) AS hidden, COALESCE(sc.sort_order, 100000 + c.sort_order) AS sort_order,
              (SELECT count(DISTINCT COALESCE(p.group_id, p.id))::int FROM shop_products p WHERE p.store_key = $1 AND p.category_key = c.key AND ${productShown("p")}) AS products,
              (SELECT count(*)::int FROM shop_products p WHERE p.store_key = $1 AND p.category_key = c.key AND p.deleted_at IS NULL) AS all_products
         FROM shop_categories c LEFT JOIN shop_store_categories sc ON sc.category_key = c.key AND sc.store_key = $1
        WHERE sc.store_key IS NOT NULL OR EXISTS (SELECT 1 FROM shop_products p WHERE p.store_key = $1 AND p.category_key = c.key AND p.deleted_at IS NULL)
        ORDER BY 13, c.sort_order, c.name_en`,
      [storeKey],
    ),
    q.query<SubcategoryRow>(`${SUB_SELECT} AND s.store_key = $1 ORDER BY s.sort_order, s.name_en`, [storeKey]),
  ]);
  const shown = forApp ? rows.filter((c) => c.is_active && !c.hidden && (storeKey === CLEANY_STORE || c.products > 0)) : rows;
  return shown.map((c) => ({
    id: c.id,
    key: c.key,
    nameEn: c.name_en,
    nameAr: c.name_ar || c.name_en,
    descEn: c.desc_en,
    descAr: c.desc_ar,
    icon: c.icon,
    tint: c.tint,
    /** The shop picked it (false: it's here because some of its products are in it) */
    chosen: c.chosen,
    /** Not shown in the app */
    hidden: c.hidden,
    /** Cleany switched it off: not shown in the app */
    cleanyOff: !c.is_active,
    /** Its products in the app (on, approved, not hidden; a product's sizes once); `allProducts`: every one */
    products: c.products,
    allProducts: c.all_products,
    subcategories: subs.filter((s) => s.category_key === c.key && (!forApp || (s.is_active && s.products > 0))).map(presentSub),
  }));
}

export const storeCategoriesBody = z.object({
  /** The shop's categories in its order: every category its products are in, plus the ones it chose (Cleany's list's keys) */
  categories: z.array(z.object({ key: z.string().trim().min(1).max(60), hidden: z.boolean().default(false) })).max(100),
});

/** Saves the shop's categories and their order (CATEGORY_IN_USE: one its products are in left out); a category left out loses its subcategories */
export async function saveStoreCategories(tx: Queryable, storeKey: string, body: z.infer<typeof storeCategoriesBody>) {
  const keys = body.categories.map((c) => c.key);
  if (new Set(keys).size !== keys.length) throw new AppError("VALIDATION_ERROR", "categories: Each category once");
  const [{ rows: cats }, { rows: current }, { rows: used }] = await Promise.all([
    tx.query<{ key: string; is_active: boolean }>(`SELECT key, is_active FROM shop_categories WHERE key = ANY($1::text[])`, [keys]),
    tx.query<{ category_key: string }>(`SELECT category_key FROM shop_store_categories WHERE store_key = $1`, [storeKey]),
    tx.query<{ category_key: string }>(`SELECT DISTINCT category_key FROM shop_products WHERE store_key = $1 AND deleted_at IS NULL`, [storeKey]),
  ]);
  // A category Cleany switched off can stay where it is (already the shop's, or its products are in it) but can't be added
  const kept = (k: string) => current.some((c) => c.category_key === k) || used.some((u) => u.category_key === k);
  const unknown = keys.filter((k) => !cats.some((c) => c.key === k && (c.is_active || kept(k))));
  if (unknown.length) throw new AppError("SHOP_CATEGORY_NOT_FOUND", `Not one of Cleany's categories: ${unknown.join(", ")}`, 400, { categories: unknown });
  const missing = used.map((u) => u.category_key).filter((k) => !keys.includes(k));
  if (missing.length) throw new AppError("CATEGORY_IN_USE", `Some products are in ${missing.join(", ")}: keep it (it can be hidden)`, 400, { categories: missing });
  await tx.query(`DELETE FROM shop_store_categories WHERE store_key = $1`, [storeKey]);
  for (const [i, c] of body.categories.entries())
    await tx.query(`INSERT INTO shop_store_categories (store_key, category_key, sort_order, is_hidden) VALUES ($1, $2, $3, $4)`, [storeKey, c.key, i, c.hidden]);
  await tx.query(`UPDATE shop_subcategories SET deleted_at = now() WHERE store_key = $1 AND deleted_at IS NULL AND NOT (category_key = ANY($2::text[]))`, [storeKey, keys]);
}

/** Adds the category to the shop's own (at the end) when it isn't there yet: a product or a subcategory put in it */
export async function ensureStoreCategory(q: Queryable, storeKey: string, categoryKey: string) {
  await q.query(
    `INSERT INTO shop_store_categories (store_key, category_key, sort_order)
     SELECT $1, $2, COALESCE(max(sort_order) + 1, 0) FROM shop_store_categories WHERE store_key = $1
     ON CONFLICT DO NOTHING`,
    [storeKey, categoryKey],
  );
}

/** One of Cleany's categories that's on (SHOP_CATEGORY_NOT_FOUND) */
export async function checkCategory(q: Queryable, key: string) {
  const { rows } = await q.query(`SELECT 1 FROM shop_categories WHERE key = $1 AND is_active`, [key]);
  if (!rows.length) throw new AppError("SHOP_CATEGORY_NOT_FOUND", "This category doesn't exist");
}

/** A product's subcategory: one of the shop's, in the product's category (SUBCATEGORY_NOT_FOUND) */
export async function checkProductSubcategory(q: Queryable, storeKey: string, categoryKey: string, id: string | null | undefined) {
  if (!id) return;
  const { rows } = UUID.test(id) ? await q.query<{ store_key: string; category_key: string }>(`SELECT store_key, category_key FROM shop_subcategories WHERE id = $1 AND deleted_at IS NULL`, [id]) : { rows: [] };
  const s = rows[0];
  if (!s || s.store_key !== storeKey || s.category_key !== categoryKey) throw new AppError("SUBCATEGORY_NOT_FOUND", "Choose one of this shop's subcategories in the product's category");
}

/** A subcategory by its id (SUBCATEGORY_NOT_FOUND: none, removed, or not one of `storeKeys` when given) */
export async function subcategoryById(q: Queryable, id: string, storeKeys?: string[]) {
  const { rows } = UUID.test(id) ? await q.query<SubcategoryRow>(`${SUB_SELECT} AND s.id = $1`, [id]) : { rows: [] as SubcategoryRow[] };
  const s = rows[0];
  if (!s || (storeKeys && !storeKeys.includes(s.store_key))) throw new AppError("SUBCATEGORY_NOT_FOUND", "This subcategory doesn't exist");
  return { ...presentSub(s), store: s.store_key };
}

const subFields = {
  nameEn: z.string().trim().min(1, "Write the English name").max(60),
  nameAr: z.string().trim().max(60).default(""),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
  active: z.boolean().default(true),
};
export const subcategoryCreateBody = z.object({ store: z.string().trim().toLowerCase().max(40), category: z.string().trim().min(1).max(60), ...subFields });
export const subcategoryPatchBody = z.object(subFields).partial();

/** Adds a subcategory under one of Cleany's categories (put in the shop's own if it wasn't); returns its id */
export async function createSubcategory(tx: Queryable, b: z.infer<typeof subcategoryCreateBody>) {
  await checkCategory(tx, b.category);
  await ensureStoreCategory(tx, b.store, b.category);
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO shop_subcategories (store_key, category_key, name_en, name_ar, sort_order, is_active) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [b.store, b.category, b.nameEn, b.nameAr, b.sortOrder, b.active],
  );
  return rows[0].id;
}

export async function updateSubcategory(q: Queryable, id: string, b: z.infer<typeof subcategoryPatchBody>) {
  const cols: Array<[string, unknown]> = [
    ["name_en", b.nameEn],
    ["name_ar", b.nameAr],
    ["sort_order", b.sortOrder],
    ["is_active", b.active],
  ];
  const set = cols.filter(([, v]) => v !== undefined);
  if (set.length) await q.query(`UPDATE shop_subcategories SET ${set.map(([c], i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`, [id, ...set.map(([, v]) => v)]);
}

/** Removes a subcategory: its products stay, in the category */
export async function removeSubcategory(tx: Queryable, id: string) {
  await tx.query(`UPDATE shop_subcategories SET deleted_at = now() WHERE id = $1`, [id]);
  await tx.query(`UPDATE shop_products SET subcategory_id = NULL WHERE subcategory_id = $1`, [id]);
}

/** The areas Cleany serves (for a branch's area and zones) */
export async function serviceAreas(q: Queryable) {
  const { rows } = await q.query<{ key: string; name_en: string; name_ar: string }>(`SELECT key, name_en, name_ar FROM service_areas WHERE is_active ORDER BY sort_order, name_en`);
  return rows.map((a) => ({ key: a.key, nameEn: a.name_en, nameAr: a.name_ar }));
}
