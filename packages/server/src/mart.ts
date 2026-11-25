import { driveMinutes, mapsOn } from "./maps";
import { z } from "zod";
import { boundsOf, inBoundary, readBoundary, type AreaBoundary } from "@cleany/rules/areas";
import { CLEANY_STORE, distanceKm, inQatar, qatarPhone, storeHours, type LargeOrderRule, type StoreReadyCheck } from "@cleany/rules/shop";
import { annexInForce } from "./agreement-parts";
import type { Queryable } from "./db";
import { AppError } from "./errors";
import { SHOP_SEES } from "./shop";

// Cleany Mart, step 1 (docs/mart/README.md), shared by the Companies API (a partner's company dashboard -> Shop: its
// own shops) and the Dashboard API (Cleany Shop -> Shops: any shop):
// - what a shop needs before Cleany makes it active (its company onboarded, a branch, a product in stock, a logo);
// - its branches: where it delivers from. A branch delivers to its delivery zones (areas; none: every area) and, with
//   a radius, within so many km of its map pin (Mart step 3). An order goes out from the branch that delivers there,
//   is open, is nearest and has everything in stock; a shop without branches delivers everywhere;
// - its categories (Mart step 3: its own, made by its company, in its order, some switched off; Cleany's team can
//   hide one from the app) and its own subcategories under them.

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
  const { rows } = await q.query<{ cleany: boolean; company: boolean; branch: boolean; products: boolean; logo: boolean; annex: boolean }>(
    `SELECT s.company_id IS NULL AS cleany,
            EXISTS (SELECT 1 FROM companies k WHERE k.id = s.company_id AND k.deleted_at IS NULL AND k.partner_status = 'active' AND k.account_status = 'active') AS company,
            EXISTS (SELECT 1 FROM shop_branches b WHERE b.store_key = s.key AND b.deleted_at IS NULL AND b.is_active) AS branch,
            EXISTS (SELECT 1 FROM shop_products p WHERE p.store_key = s.key AND ${productShown("p")} AND p.stock > 0) AS products,
            EXISTS (SELECT 1 FROM attachments a WHERE a.owner_type = 'shop_store' AND a.owner_id = s.id AND a.purpose = 'logo' AND a.status = 'active') AS logo,
            ${annexInForce("s")} AS annex
       FROM shop_stores s WHERE s.key = $1 AND s.deleted_at IS NULL`,
    [key],
  );
  const r = rows[0];
  if (!r) throw new AppError("STORE_NOT_FOUND", "This shop doesn't exist");
  const checks: Record<StoreReadyCheck, boolean | null> = r.cleany
    ? { company: null, branch: null, products: r.products, logo: null, annex: null }
    : { company: r.company, branch: r.branch, products: r.products, logo: r.logo, annex: r.annex };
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
  radius_km: string | null;
  opens_at: string | null;
  closes_at: string | null;
  prep_minutes: number;
  large_from_items: number | null;
  large_extra_minutes: number | null;
  is_main: boolean;
  sort_order: number;
  is_active: boolean;
  open_orders: number;
  orders: number;
  created_at: Date;
  updated_at: Date;
}

const BRANCH_SELECT = `SELECT b.id, b.store_key, b.name_en, b.name_ar, b.area_key, b.address, b.lat, b.lng, b.phone, b.zones, b.radius_km,
         to_char(b.opens_at, 'HH24:MI') AS opens_at, to_char(b.closes_at, 'HH24:MI') AS closes_at, b.prep_minutes, b.large_from_items, b.large_extra_minutes,
         b.is_main, b.sort_order, b.is_active,
         (SELECT count(*)::int FROM shop_orders o WHERE o.branch_id = b.id AND o.status NOT IN ('delivered', 'cancelled') AND ${SHOP_SEES}) AS open_orders,
         (SELECT count(*)::int FROM shop_orders o WHERE o.branch_id = b.id AND ${SHOP_SEES}) AS orders, b.created_at, b.updated_at
    FROM shop_branches b WHERE b.deleted_at IS NULL`;
const BRANCH_ORDER = "b.is_main DESC, b.sort_order, b.name_en";

async function areaNames(q: Queryable) {
  const { rows } = await q.query<{ key: string; name_en: string; name_ar: string; is_active: boolean }>(`SELECT key, name_en, name_ar, is_active FROM service_areas`);
  return new Map(rows.map((a) => [a.key, a]));
}

/** A branch's large orders' rule (after delivery 8), from its row */
const largeRule = (r: { large_from_items: number | null; large_extra_minutes: number | null }): LargeOrderRule | null =>
  r.large_from_items !== null && r.large_extra_minutes !== null ? { fromItems: r.large_from_items, extraMinutes: r.large_extra_minutes } : null;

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
    /** It delivers within this many km of its map pin (null: no limit) */
    radiusKm: r.radius_km === null ? null : Number(r.radius_km),
    /** Its hours each day, Qatar time ("08:00"; both null: all day) */
    opensAt: r.opens_at,
    closesAt: r.closes_at,
    openNow: r.is_active && storeHours({ active: true, opensAt: r.opens_at, closesAt: r.closes_at, now }).open,
    /** Minutes to get an order ready */
    prepMinutes: r.prep_minutes,
    /** After delivery 8: a large order (from `fromItems` items in the basket) takes `extraMinutes` more to get ready; null: no rule */
    largeOrder: largeRule(r),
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
  /** It delivers within this many km of its map pin (needs the pin); null: no limit */
  radiusKm: z.number().min(0.5).max(100).nullable().default(null),
  opensAt: time.nullable().default(null),
  closesAt: time.nullable().default(null),
  prepMinutes: z.number().int().min(0).max(1440).default(20),
  /** After delivery 8: from `fromItems` items in the basket (2 to 1000), `extraMinutes` more to get it ready (5 to 240); null: none */
  largeOrder: z.object({ fromItems: z.number().int().min(2).max(1000), extraMinutes: z.number().int().min(5).max(240) }).nullable().default(null),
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
  if (v.radiusKm !== null && !v.location) throw new AppError("VALIDATION_ERROR", "location: Set the branch's map pin for its delivery radius");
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
    `INSERT INTO shop_branches (store_key, name_en, name_ar, area_key, address, lat, lng, phone, zones, opens_at, closes_at, prep_minutes, is_main, sort_order, is_active, radius_km,
                                large_from_items, large_extra_minutes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING id`,
    [
      storeKey, v.nameEn, v.nameAr, v.area, v.address, v.location?.lat ?? null, v.location?.lng ?? null, v.phone, v.zones, v.opensAt, v.closesAt, v.prepMinutes, main,
      v.sortOrder, v.active, v.radiusKm, v.largeOrder?.fromItems ?? null, v.largeOrder?.extraMinutes ?? null,
    ],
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
    radiusKm: body.radiusKm === undefined ? cur.radiusKm : body.radiusKm,
    opensAt: body.opensAt === undefined ? cur.opensAt : body.opensAt,
    closesAt: body.closesAt === undefined ? cur.closesAt : body.closesAt,
    prepMinutes: body.prepMinutes ?? cur.prepMinutes,
    largeOrder: body.largeOrder === undefined ? cur.largeOrder : body.largeOrder,
    main: body.main ?? cur.main,
    sortOrder: body.sortOrder ?? cur.sortOrder,
    active: body.active ?? cur.active,
  });
  await tx.query(`SELECT pg_advisory_xact_lock(hashtext('shop_branches:' || $1))`, [cur.store]);
  if (v.main && !cur.main) await tx.query(`UPDATE shop_branches SET is_main = false WHERE store_key = $1 AND is_main`, [cur.store]);
  await tx.query(
    `UPDATE shop_branches SET name_en = $2, name_ar = $3, area_key = $4, address = $5, lat = $6, lng = $7, phone = $8, zones = $9, opens_at = $10, closes_at = $11,
            prep_minutes = $12, is_main = $13, sort_order = $14, is_active = $15, radius_km = $16, large_from_items = $17, large_extra_minutes = $18 WHERE id = $1`,
    [
      cur.id, v.nameEn, v.nameAr, v.area, v.address, v.location?.lat ?? null, v.location?.lng ?? null, v.phone, v.zones, v.opensAt, v.closesAt, v.prepMinutes, v.main,
      v.sortOrder, v.active, v.radiusKm, v.largeOrder?.fromItems ?? null, v.largeOrder?.extraMinutes ?? null,
    ],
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

// ---------------------------------------------------------------- the branch that serves a place (Mart step 3)

/** Where the customer is: the area and the map pin (either may be unknown) */
export interface Spot {
  area: string | null;
  lat: number | null;
  lng: number | null;
}
export const NOWHERE: Spot = { area: null, lat: null, lng: null };

/**
 * A place made whole from the areas' outlines (dashboard → Areas): a pin without an area gets the area it's in; an area
 * without a pin gets its middle (for the distance, the arrival time and the fee). No outlines: as it is.
 */
export async function completeSpot(q: Queryable, spot: Spot): Promise<Spot> {
  if (spot.area !== null && spot.lat !== null) return spot;
  const { rows } = await q.query<{ key: string; boundary: unknown }>(`SELECT key, boundary FROM service_areas WHERE is_active AND boundary IS NOT NULL ORDER BY sort_order, key`);
  const areas = rows.flatMap((r) => {
    try {
      const b = readBoundary(r.boundary);
      return b ? [{ key: r.key, boundary: b as AreaBoundary }] : [];
    } catch {
      return [];
    }
  });
  if (spot.lat !== null && spot.lng !== null) {
    const lat = spot.lat;
    const lng = spot.lng;
    return { ...spot, area: areas.find((a) => inBoundary(a.boundary, lat, lng))?.key ?? null };
  }
  const mine = spot.area ? areas.find((a) => a.key === spot.area) : undefined;
  return mine ? { ...spot, ...boundsOf(mine.boundary).center } : spot;
}

interface CoverRow {
  id: string;
  store_key: string;
  name_en: string;
  name_ar: string;
  zones: string[];
  lat: string | null;
  lng: string | null;
  radius_km: string | null;
  opens_at: string | null;
  closes_at: string | null;
  prep_minutes: number;
  large_from_items: number | null;
  large_extra_minutes: number | null;
}

/** A shop's branch that delivers to a place: how far it is and whether it's open now */
export interface Serving {
  id: string;
  store: string;
  nameEn: string;
  nameAr: string;
  /** km between the branch's pin and the place's (null: either has none) */
  distanceKm: number | null;
  openNow: boolean;
  /** Its next opening (closed) or closing (open), as storeHours gives them; `hasHours`: false, open all day */
  opensAt: string | null;
  closesAt: string | null;
  hasHours: boolean;
  prepMinutes: number;
  /** After delivery 8: its large orders' extra preparation time (null: none) */
  largeOrder: LargeOrderRule | null;
  /** 25 November 2026: the drive to the place now, with traffic (Google Maps); null: not set up, no pins, or no answer */
  driveMinutes: number | null;
}

/** The chosen branches' drive to the place (Google Maps, in parallel; each keeps null when it can't be known) */
async function withDrive<T extends Serving | null>(branch: T, rows: CoverRow[], spot: Spot): Promise<T> {
  if (!branch || !mapsOn() || spot.lat === null || spot.lng === null) return branch;
  const b = rows.find((r) => r.id === branch.id);
  if (!b || b.lat === null || b.lng === null) return branch;
  return { ...branch, driveMinutes: await driveMinutes({ lat: Number(b.lat), lng: Number(b.lng) }, { lat: spot.lat, lng: spot.lng }) };
}

async function activeBranches(q: Queryable, storeKeys: string[]) {
  const { rows } = await q.query<CoverRow>(
    `SELECT b.id, b.store_key, b.name_en, b.name_ar, b.zones, b.lat, b.lng, b.radius_km, to_char(b.opens_at, 'HH24:MI') AS opens_at,
            to_char(b.closes_at, 'HH24:MI') AS closes_at, b.prep_minutes, b.large_from_items, b.large_extra_minutes
       FROM shop_branches b WHERE b.store_key = ANY($1::text[]) AND b.deleted_at IS NULL AND b.is_active ORDER BY ${BRANCH_ORDER}`,
    [storeKeys],
  );
  return rows;
}

/**
 * The branches that deliver to a place, best first: open now, then the nearest, then the main one and the shop's
 * order. A branch delivers there when the place's area is one of its zones (none: every area) and, with a radius, the
 * place's pin is within it. What isn't known about the place (its area, its pin) doesn't count against a branch.
 */
function rankBranches(rows: CoverRow[], spot: Spot, now: Date): Serving[] {
  return rows
    .map((b) => {
      const km = b.lat !== null && b.lng !== null && spot.lat !== null && spot.lng !== null ? distanceKm({ lat: Number(b.lat), lng: Number(b.lng) }, { lat: spot.lat, lng: spot.lng }) : null;
      return { b, km, hours: storeHours({ active: true, opensAt: b.opens_at, closesAt: b.closes_at, now }) };
    })
    .filter(({ b, km }) => !(b.zones.length && spot.area !== null && !b.zones.includes(spot.area)) && !(b.radius_km !== null && km !== null && km > Number(b.radius_km)))
    .sort((x, y) => Number(y.hours.open) - Number(x.hours.open) || (x.km ?? Infinity) - (y.km ?? Infinity) || 0)
    .map(({ b, km, hours }) => ({
      id: b.id,
      store: b.store_key,
      nameEn: b.name_en,
      nameAr: b.name_ar || b.name_en,
      distanceKm: km,
      openNow: hours.open,
      opensAt: hours.opensAt,
      closesAt: hours.closesAt,
      hasHours: b.opens_at !== null,
      prepMinutes: b.prep_minutes,
      largeOrder: largeRule(b),
      driveMinutes: null as number | null,
    }));
}

/**
 * Each shop's branch for a place: `branch` (the best one that delivers there; null: the shop has no branches, it
 * delivers everywhere, or none delivers there) and `delivers` (false: it has branches and none delivers there)
 */
export async function servingBranches(q: Queryable, storeKeys: string[], spot: Spot, now = new Date()) {
  const rows = storeKeys.length ? await activeBranches(q, storeKeys) : [];
  const out = new Map<string, { branch: Serving | null; delivers: boolean }>();
  await Promise.all(
    storeKeys.map(async (key) => {
      const mine = rows.filter((b) => b.store_key === key);
      const best = mine.length ? (rankBranches(mine, spot, now)[0] ?? null) : null;
      out.set(key, { branch: await withDrive(best, mine, spot), delivers: !mine.length || best !== null });
    }),
  );
  // In the shops' order (the map was filled as each drive came back)
  return new Map(storeKeys.map((k) => [k, out.get(k)!]));
}

/**
 * The branch an order goes out from, with its stock (Mart steps 2 and 3): of the branches that deliver to the place
 * (best first: open, nearest), the first that has every item in stock. `{ id: null }`: the shop has no branches.
 * `{ short }`: none has everything (what the best of them has left of each item short). NOT_DELIVERED_HERE: none
 * delivers there.
 */
export async function pickBranch(q: Queryable, storeKey: string, spot: Spot, items: Array<{ id: string; qty: number }>, now = new Date()) {
  const rows = await activeBranches(q, [storeKey]);
  if (!rows.length) return { id: null as string | null, branch: null as Serving | null, short: [] as Array<{ id: string; left: number }> };
  const ranked = rankBranches(rows, spot, now);
  if (!ranked.length) throw new AppError("NOT_DELIVERED_HERE", "This shop doesn't deliver to this address");
  const { rows: stock } = await q.query<{ branch_id: string; product_id: string; stock: number }>(
    `SELECT branch_id, product_id, stock FROM shop_branch_stock WHERE branch_id = ANY($1::uuid[]) AND product_id = ANY($2::uuid[])`,
    [ranked.map((b) => b.id), items.map((i) => i.id)],
  );
  const left = (branch: string, product: string) => stock.find((s) => s.branch_id === branch && s.product_id === product)?.stock ?? 0;
  const ready = ranked.find((b) => items.every((i) => left(b.id, i.id) >= i.qty));
  if (ready) return { id: ready.id as string | null, branch: (await withDrive(ready, rows, spot)) as Serving | null, short: [] as Array<{ id: string; left: number }> };
  const first = ranked[0];
  return { id: null as string | null, branch: (await withDrive(first, rows, spot)) as Serving | null, short: items.filter((i) => left(first.id, i.id) < i.qty).map((i) => ({ id: i.id, left: left(first.id, i.id) })) };
}

// ---------------------------------------------------------------- the shop's categories and subcategories

// Mart step 3: each shop's own categories (its company makes them; Cleany's team keeps Cleany's own shop's, can change
// any shop's and hide one from the app with a note). A product's category is one of its shop's, by its key.

interface CategoryRow {
  id: string;
  store_key: string;
  key: string;
  name_en: string;
  name_ar: string;
  desc_en: string;
  desc_ar: string;
  icon: string;
  tint: string;
  sort_order: number;
  is_active: boolean;
  cleany_hidden: boolean;
  hidden_note: string;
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

const CATEGORY_SELECT = `SELECT c.id, c.store_key, c.key, c.name_en, c.name_ar, c.desc_en, c.desc_ar, c.icon, c.tint, c.sort_order, c.is_active, c.cleany_hidden, c.hidden_note,
         (SELECT count(DISTINCT COALESCE(p.group_id, p.id))::int FROM shop_products p WHERE p.store_key = c.store_key AND p.category_key = c.key AND ${productShown("p")}) AS products,
         (SELECT count(*)::int FROM shop_products p WHERE p.store_key = c.store_key AND p.category_key = c.key AND p.deleted_at IS NULL) AS all_products
    FROM shop_categories c WHERE c.deleted_at IS NULL`;
const SUB_SELECT = `SELECT s.id, s.store_key, s.category_key, s.name_en, s.name_ar, s.sort_order, s.is_active,
         (SELECT count(DISTINCT COALESCE(p.group_id, p.id))::int FROM shop_products p WHERE p.subcategory_id = s.id AND ${productShown("p")}) AS products
    FROM shop_subcategories s WHERE s.deleted_at IS NULL`;

/** A category the customer app shows (SQL over a shop_categories row `c`): not removed, on, not hidden by Cleany */
export const categoryShown = (c: string) => `(${c}.deleted_at IS NULL AND ${c}.is_active AND NOT ${c}.cleany_hidden)`;

const presentSub = (s: SubcategoryRow) => ({ id: s.id, category: s.category_key, nameEn: s.name_en, nameAr: s.name_ar || s.name_en, sortOrder: s.sort_order, active: s.is_active, products: s.products });
export type Subcategory = ReturnType<typeof presentSub>;

const presentCategory = (c: CategoryRow, subs: SubcategoryRow[]) => ({
  id: c.id,
  store: c.store_key,
  /** Its id in the shop: a product's `category`, the app's `category=` */
  key: c.key,
  nameEn: c.name_en,
  /** Empty: none (the app shows the English name) */
  nameAr: c.name_ar,
  descEn: c.desc_en,
  descAr: c.desc_ar,
  /** The app's tile: its icon and colour (and its photo) */
  icon: c.icon,
  tint: c.tint,
  sortOrder: c.sort_order,
  /** The shop's switch: off, it and its products are out of the app */
  active: c.is_active,
  /** Hidden from the app by Cleany's team (it and its products), and why */
  cleanyHidden: c.cleany_hidden,
  hiddenNote: c.hidden_note || null,
  /** Its products in the app (on, approved, not hidden; a product's sizes once); `allProducts`: every one */
  products: c.products,
  allProducts: c.all_products,
  subcategories: subs.filter((s) => s.category_key === c.key).map(presentSub),
});
export type Category = ReturnType<typeof presentCategory>;

/**
 * A shop's categories in its order, each with its subcategories. `forApp`: what the customer app shows (on, not hidden
 * by Cleany, with products in the app: Cleany's shop shows its empty ones too, as before; subcategories that are on,
 * with products in the app).
 */
export async function storeCategories(q: Queryable, storeKey: string, forApp = false) {
  const [{ rows }, { rows: subs }] = await Promise.all([
    q.query<CategoryRow>(`${CATEGORY_SELECT} AND c.store_key = $1 ORDER BY c.sort_order, c.name_en`, [storeKey]),
    q.query<SubcategoryRow>(`${SUB_SELECT} AND s.store_key = $1 ORDER BY s.sort_order, s.name_en`, [storeKey]),
  ]);
  const shown = forApp ? rows.filter((c) => c.is_active && !c.cleany_hidden && (storeKey === CLEANY_STORE || c.products > 0)) : rows;
  return shown.map((c) => presentCategory(c, forApp ? subs.filter((s) => s.is_active && s.products > 0) : subs));
}

/**
 * One category: by its id, or by its key in the shop `keyOf` (the Dashboard API's older calls name Cleany's shop's by
 * key). SHOP_CATEGORY_NOT_FOUND: none, removed, or not one of `storeKeys` when given.
 */
export async function categoryById(q: Queryable, ref: string, opts: { storeKeys?: string[]; keyOf?: string } = {}) {
  const { rows } = UUID.test(ref)
    ? await q.query<CategoryRow>(`${CATEGORY_SELECT} AND c.id = $1`, [ref])
    : opts.keyOf
      ? await q.query<CategoryRow>(`${CATEGORY_SELECT} AND c.store_key = $1 AND c.key = $2`, [opts.keyOf, ref])
      : { rows: [] as CategoryRow[] };
  const c = rows[0];
  if (!c || (opts.storeKeys && !opts.storeKeys.includes(c.store_key))) throw new AppError("SHOP_CATEGORY_NOT_FOUND", "This category doesn't exist");
  const { rows: subs } = await q.query<SubcategoryRow>(`${SUB_SELECT} AND s.store_key = $1 AND s.category_key = $2 ORDER BY s.sort_order, s.name_en`, [c.store_key, c.key]);
  return presentCategory(c, subs);
}

const icon = z.string().trim().regex(/^[a-z][a-z0-9-]{0,39}$/, "An icon name (letters and dashes)");
const tint = z.string().trim().toLowerCase().regex(/^#[0-9a-f]{6}$/, "A colour like #80612f");
const categoryFields = {
  nameEn: z.string().trim().min(1, "Write the English name").max(60),
  nameAr: z.string().trim().max(60).default(""),
  descEn: z.string().trim().max(300).default(""),
  descAr: z.string().trim().max(300).default(""),
  icon: icon.default("bag"),
  tint: tint.default("#80612f"),
  active: z.boolean().default(true),
};
export const categoryCreateBody = z.object({
  /** The shop (the Dashboard API: none, Cleany's; the Companies API: none, the company's first) */
  store: z.preprocess(blank, z.string().trim().toLowerCase().max(40).optional()),
  /** Its id in the shop (lower-case letters, digits and _); none: made from the English name */
  key: z.preprocess(blank, z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{1,59}$/, "Lower-case letters, digits and _, starting with a letter").optional()),
  ...categoryFields,
  /** Its place in the shop's order; none: the last */
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});
export const categoryPatchBody = z.object({ ...categoryFields, sortOrder: z.number().int().min(0).max(10_000) }).partial();
export const categoryOrderBody = z.object({
  store: z.preprocess(blank, z.string().trim().toLowerCase().max(40).optional()),
  /** Every one of the shop's categories (their ids), in the new order */
  ids: z.array(z.string().uuid()).min(1).max(200),
});

/** A key for a new category: from its English name, not used in the shop before (a removed one's neither) */
async function newCategoryKey(q: Queryable, storeKey: string, nameEn: string) {
  let base = nameEn.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50);
  if (!/^[a-z]/.test(base)) base = base ? `c_${base}`.slice(0, 50) : "category";
  base = base.padEnd(2, "_");
  const { rows } = await q.query<{ key: string }>(`SELECT key FROM shop_categories WHERE store_key = $1`, [storeKey]);
  const taken = new Set(rows.map((r) => r.key));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}_${i}`)) return `${base}_${i}`;
}

/** Adds a category to a shop (CATEGORY_KEY_TAKEN: the key given is the shop's already); returns its id */
export async function createCategory(tx: Queryable, storeKey: string, b: z.infer<typeof categoryCreateBody>) {
  await tx.query(`SELECT pg_advisory_xact_lock(hashtext('shop_categories:' || $1))`, [storeKey]);
  if (b.key) {
    const { rows } = await tx.query(`SELECT 1 FROM shop_categories WHERE store_key = $1 AND key = $2`, [storeKey, b.key]);
    if (rows.length) throw new AppError("CATEGORY_KEY_TAKEN", "Another of this shop's categories has this id");
  }
  const key = b.key ?? (await newCategoryKey(tx, storeKey, b.nameEn));
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO shop_categories (store_key, key, name_en, name_ar, desc_en, desc_ar, icon, tint, is_active, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10, (SELECT COALESCE(max(sort_order), 0) + 1 FROM shop_categories WHERE store_key = $1 AND deleted_at IS NULL)))
     RETURNING id`,
    [storeKey, key, b.nameEn, b.nameAr, b.descEn, b.descAr, b.icon, b.tint, b.active, b.sortOrder ?? null],
  );
  return rows[0].id;
}

/** Changes a category (Cleany's team: `cleanyHidden` and its `hiddenNote` too) */
export async function updateCategory(q: Queryable, id: string, b: z.infer<typeof categoryPatchBody> & { cleanyHidden?: boolean; hiddenNote?: string }) {
  const cols: Array<[string, unknown]> = [
    ["name_en", b.nameEn],
    ["name_ar", b.nameAr],
    ["desc_en", b.descEn],
    ["desc_ar", b.descAr],
    ["icon", b.icon],
    ["tint", b.tint],
    ["sort_order", b.sortOrder],
    ["is_active", b.active],
    ["cleany_hidden", b.cleanyHidden],
    ["hidden_note", b.hiddenNote],
  ];
  const set = cols.filter(([, v]) => v !== undefined);
  if (set.length) await q.query(`UPDATE shop_categories SET ${set.map(([c], i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`, [id, ...set.map(([, v]) => v)]);
}

/** Removes a category with no products in it (CATEGORY_IN_USE: move them to another one first, or switch it off); its subcategories go too */
export async function removeCategory(tx: Queryable, c: Category) {
  const { rows } = await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM shop_products WHERE store_key = $1 AND category_key = $2 AND deleted_at IS NULL`, [c.store, c.key]);
  const n = rows[0]?.n ?? 0;
  if (n > 0) throw new AppError("CATEGORY_IN_USE", `${n} product${n === 1 ? " is" : "s are"} in this category: move ${n === 1 ? "it" : "them"} to another one first, or switch it off`, 400, { products: n });
  await tx.query(`UPDATE shop_categories SET deleted_at = now(), is_active = false WHERE id = $1`, [c.id]);
  await tx.query(`UPDATE shop_subcategories SET deleted_at = now() WHERE store_key = $1 AND category_key = $2 AND deleted_at IS NULL`, [c.store, c.key]);
}

/** Puts a shop's categories in this order (VALIDATION_ERROR: not each of its categories once) */
export async function orderCategories(tx: Queryable, storeKey: string, ids: string[]) {
  const { rows } = await tx.query<{ id: string }>(`SELECT id FROM shop_categories WHERE store_key = $1 AND deleted_at IS NULL`, [storeKey]);
  const mine = new Set(rows.map((r) => r.id));
  if (new Set(ids).size !== ids.length || ids.length !== mine.size || ids.some((id) => !mine.has(id))) throw new AppError("VALIDATION_ERROR", "ids: Each of the shop's categories once");
  for (const [i, id] of ids.entries()) await tx.query(`UPDATE shop_categories SET sort_order = $2 WHERE id = $1`, [id, i + 1]);
}

/** One of the shop's categories (SHOP_CATEGORY_NOT_FOUND); a product can go in one that's switched off */
export async function checkCategory(q: Queryable, storeKey: string, key: string) {
  const { rows } = await q.query(`SELECT 1 FROM shop_categories WHERE store_key = $1 AND key = $2 AND deleted_at IS NULL`, [storeKey, key]);
  if (!rows.length) throw new AppError("SHOP_CATEGORY_NOT_FOUND", "Choose one of this shop's categories");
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

/** Adds a subcategory under one of the shop's categories (SHOP_CATEGORY_NOT_FOUND); returns its id */
export async function createSubcategory(tx: Queryable, b: z.infer<typeof subcategoryCreateBody>) {
  await checkCategory(tx, b.store, b.category);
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
