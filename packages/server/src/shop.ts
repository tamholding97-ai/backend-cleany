import { staffNotice, type StaffNoticeKind } from "@cleany/rules/orders";
import {
  buyGetText,
  companyCanReject,
  customerCanCancel,
  deliverySteps,
  distanceKm,
  FAIL_REASON_TEXT,
  liveArrival,
  liveArrivalFromDrive,
  orderStage,
  orderStages,
  POSITION_FRESH_MINUTES,
  type FailReason,
  nextDayWindow,
  paymentOnCancel,
  paymentOnDeliver,
  readShopSettings,
  shopNotice,
  shopWindow,
  teamCanCancel,
  trackOrder,
  windowLabel,
  deliveryLabel,
  canCollectLater,
  CLEANY_STORE,
  storeHours,
  clockText,
  SHOP_LATE_AFTER_MINUTES,
  SHOP_SLOTS,
  shopOrderDue,
  shopOrderLate,
  type ShopSettings,
  type StoreStatus,
} from "@cleany/rules/shop";
import { orderFee } from "@cleany/rules/money";
import { addDays, qatarDay } from "@cleany/rules/team";
import { addJobPhotos, listBookingFiles } from "./booking-files";
import { driverMinutes } from "./maps";
import type { Queryable } from "./db";
import { AppError } from "./errors";
import { creditCardSale } from "./settlement";

// Cleany Shop's orders, shared by the App API (the customer's orders, cancelling until packed), the Companies API
// (Cleany's own company accepts them in the Team app and gives each delivery to a team member) and the Dashboard API
// (Cleany Shop -> Shop orders). The rules are @cleany/rules/shop.

/** A shop's delivery settings: Cleany's in platform_settings 'shop' (the dashboard's Delivery page), a partner shop's on its row */
export async function shopSettings(q: Queryable, store: string = CLEANY_STORE): Promise<ShopSettings> {
  const { rows } =
    store === CLEANY_STORE
      ? await q.query<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'shop'`)
      : await q.query<{ value: unknown }>(`SELECT settings AS value FROM shop_stores WHERE key = $1`, [store]);
  return readShopSettings(rows[0]?.value ?? null);
}

// ---------------------------------------------------------------- the shops (C170)

export interface StoreRow {
  id: string;
  key: string;
  company_id: string | null;
  /** The company that runs it (Cleany's own for its shop) */
  run_by: string | null;
  company_en: string | null;
  company_ar: string | null;
  name_en: string;
  name_ar: string;
  tagline_en: string;
  tagline_ar: string;
  promo_en: string;
  promo_ar: string;
  tags_en: string[];
  tags_ar: string[];
  eta_min: number | null;
  eta_max: number | null;
  min_order: string;
  commission_pct: string;
  opens_at: string | null;
  closes_at: string | null;
  settings: unknown;
  sort_order: number;
  /** setup · active · suspended · closed (Cleany sets it, Mart step 1) */
  status: StoreStatus;
  status_reason: string;
  status_at: Date | null;
  /** Its new products wait for Cleany's review before they show (Mart step 2) */
  review_products: boolean;
  /** A big brand: in the Mart page's "Big brands" row (Mart step 3) */
  big_brand: boolean;
  /** In the app: active, and its company onboarded and active (storeLive) */
  live: boolean;
  created_at: Date;
  updated_at: Date;
}

/** Cleany's own company, for SQL (a shop without a company is Cleany's) */
export const CLEANY_COMPANY_SQL = `(SELECT id FROM companies WHERE kind = 'cleany' AND deleted_at IS NULL LIMIT 1)`;

/**
 * A shop is in the app (SQL over a shop_stores row `a`): active, not removed, and its company onboarded and active
 * (Cleany's own shop: active). A shop that isn't takes no new orders; its open ones go on.
 */
export const storeLive = (a: string) =>
  `(${a}.status = 'active' AND ${a}.deleted_at IS NULL AND (${a}.company_id IS NULL OR EXISTS (SELECT 1 FROM companies lk WHERE lk.id = ${a}.company_id AND lk.deleted_at IS NULL AND lk.partner_status = 'active' AND lk.account_status = 'active')))`;

export const STORE_SELECT = `SELECT s.id, s.key, s.company_id, COALESCE(s.company_id, ${CLEANY_COMPANY_SQL}) AS run_by, co.name_en AS company_en, co.name_ar AS company_ar,
         s.name_en, s.name_ar, s.tagline_en, s.tagline_ar, s.promo_en, s.promo_ar, s.tags_en, s.tags_ar, s.eta_min, s.eta_max, s.min_order, s.commission_pct,
         to_char(s.opens_at, 'HH24:MI') AS opens_at, to_char(s.closes_at, 'HH24:MI') AS closes_at, s.settings, s.sort_order, s.status, s.status_reason, s.status_at, s.review_products, s.big_brand, ${storeLive("s")} AS live, s.created_at, s.updated_at
    FROM shop_stores s LEFT JOIN companies co ON co.id = COALESCE(s.company_id, ${CLEANY_COMPANY_SQL})
   WHERE s.deleted_at IS NULL`;

/** The company running an order's shop, in SQL over SHOP_ORDER_SELECT (`ss`: the order's shop) */
export const ORDER_COMPANY_SQL = `COALESCE(ss.company_id, ${CLEANY_COMPANY_SQL})`;

/**
 * Mart delivery 8: the orders a shop sees (the company's and Cleany's team's lists, counts and reports): not those
 * waiting for a card payment, nor those cancelled before it came (`o`: shop_orders)
 */
export const SHOP_SEES = `NOT (o.pay_method = 'online' AND o.payment_status IN ('pending', 'void'))`;

/**
 * A refund to the card for an order paid by card (inside a transaction): done after it by `runRefunds` (at once when
 * the API has the gateway, else by the job). null: the order wasn't paid by card.
 */
export async function queueRefund(tx: Queryable, v: { orderId: string; amount: number; reason: "cancelled" | "return"; returnId?: string | null }) {
  if (!(v.amount > 0)) return null;
  const { rows } = await tx.query<{ id: string }>(`SELECT id FROM shop_payments WHERE order_id = $1 AND status = 'paid'`, [v.orderId]);
  if (!rows[0]) return null;
  const { rows: made } = await tx.query<{ id: string }>(
    `INSERT INTO shop_refunds (payment_id, order_id, return_id, amount, reason) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [rows[0].id, v.orderId, v.returnId ?? null, v.amount, v.reason],
  );
  return made[0].id;
}

/** The shops a company runs (Cleany's own company: Cleany's shop; removed ones left out) */
export async function companyStores(q: Queryable, companyId: string) {
  const { rows } = await q.query<{ id: string; key: string; name_en: string; name_ar: string; status: StoreStatus; live: boolean }>(
    `SELECT s.id, s.key, s.name_en, s.name_ar, s.status, ${storeLive("s")} AS live FROM shop_stores s
      WHERE s.deleted_at IS NULL AND COALESCE(s.company_id, ${CLEANY_COMPANY_SQL}) = $1 ORDER BY s.sort_order, s.name_en`,
    [companyId],
  );
  return rows;
}

/** A shop by its key (null when there's none, or it's removed) */
export async function storeByKey(q: Queryable, key: string) {
  const { rows } = await q.query<StoreRow>(`${STORE_SELECT} AND s.key = $1`, [key]);
  return rows[0] ?? null;
}

/** A shop by its key: STORE_NOT_FOUND when there's none, or (`listed`) it isn't in the app (storeLive) */
export async function storeOrThrow(q: Queryable, key: string, listed = true) {
  const s = await storeByKey(q, key);
  if (!s || (listed && !s.live)) throw new AppError("STORE_NOT_FOUND", "This shop doesn't exist");
  return s;
}

/** Whether it takes orders now (the Shop switch, the shop in the app, and its hours), with its next opening or closing */
export function storeNow(s: Pick<StoreRow, "live" | "opens_at" | "closes_at">, shopOn: boolean, now = new Date()) {
  return storeHours({ active: shopOn && s.live, opensAt: s.opens_at, closesAt: s.closes_at, now });
}

/** The shop on a product, an order or a cart, short ({ key, name both languages }); the photos are added by each API */
export const storeBrief = (s: { id: string; key: string; name_en: string; name_ar: string }) => ({ uuid: s.id, key: s.key, nameEn: s.name_en, nameAr: s.name_ar || s.name_en });

/** The Shop's on/off switch (Customer app -> Home & pop-up; missing counts as on) */
export async function shopOpen(q: Queryable) {
  const { rows } = await q.query<{ on: boolean | null }>(`SELECT (value->'shop'->>'enabled')::boolean AS on FROM platform_settings WHERE key = 'app_home'`);
  return rows[0]?.on !== false;
}

/** Orders per window from `from` to `to` ("2026-11-20|w14" -> n), for the windows' capacity */
export async function takenWindows(q: Queryable, from: string, to: string, store: string = CLEANY_STORE) {
  const { rows } = await q.query<{ day: string; slot: string; n: string }>(
    `SELECT to_char(delivery_day, 'YYYY-MM-DD') AS day, delivery_slot AS slot, count(*) AS n FROM shop_orders
      WHERE status <> 'cancelled' AND delivery_slot IS NOT NULL AND delivery_day BETWEEN $1::date AND $2::date AND store_key = $3 GROUP BY 1, 2`,
    [from, to, store],
  );
  return new Map(rows.map((r) => [`${r.day}|${r.slot}`, Number(r.n)]));
}

export type StockReason = "order" | "cancel" | "count" | "received" | "damaged" | "transfer" | "import" | "return";
export interface StockBy {
  orderId?: string | null;
  note?: string | null;
  userId?: string | null;
  companyUserId?: string | null;
  /** The branch whose stock changes (a shop with branches; none: an order's branch, else the shop's main one) */
  branchId?: string | null;
}

/** The branch a product's stock change is in: none for a shop without branches; an order's own (if it's still there), else the main one */
async function stockBranch(q: Queryable, productId: string, by: StockBy) {
  if (by.branchId) return by.branchId;
  const { rows } = await q.query<{ branch_id: string | null }>(
    `SELECT COALESCE(
              (SELECT o.branch_id FROM shop_orders o JOIN shop_branches ob ON ob.id = o.branch_id AND ob.deleted_at IS NULL WHERE o.id = $2),
              (SELECT b.id FROM shop_branches b JOIN shop_products p ON p.store_key = b.store_key
                WHERE p.id = $1 AND b.deleted_at IS NULL ORDER BY b.is_main DESC, b.is_active DESC, b.sort_order, b.name_en LIMIT 1)
            ) AS branch_id`,
    [productId, by.orderId ?? null],
  );
  return rows[0]?.branch_id ?? null;
}

/**
 * Changes a product's stock (never below 0: OUT_OF_STOCK) and writes why; returns the product's new stock. A shop with
 * branches keeps each branch's stock (Mart step 2): the change is the branch's, and the product's stock is the total.
 * Going down to its low-stock line (or out) tells the shop's company.
 */
export async function moveStock(q: Queryable, productId: string, change: number, reason: StockReason, by: StockBy = {}) {
  const branchId = await stockBranch(q, productId, by);
  if (branchId) {
    await q.query(`INSERT INTO shop_branch_stock (product_id, branch_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [productId, branchId]);
    const { rows: b } = await q.query(`UPDATE shop_branch_stock SET stock = stock + $3 WHERE product_id = $1 AND branch_id = $2 AND stock + $3 >= 0 RETURNING stock`, [productId, branchId, change]);
    if (!b[0]) throw new AppError("OUT_OF_STOCK", "Not enough in stock at this branch");
  }
  const { rows } = await q.query<{ stock: number; low_stock: number; name_en: string; name_ar: string; store_key: string }>(
    `UPDATE shop_products SET stock = stock + $2 WHERE id = $1 AND stock + $2 >= 0 RETURNING stock, low_stock, name_en, name_ar, store_key`,
    [productId, change],
  );
  const p = rows[0];
  if (!p) throw new AppError("OUT_OF_STOCK", "Not enough in stock");
  await q.query(
    `INSERT INTO shop_stock_moves (product_id, change, stock_after, reason, order_id, note, user_id, company_user_id, branch_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [productId, change, p.stock, reason, by.orderId ?? null, by.note ?? null, by.userId ?? null, by.companyUserId ?? null, branchId],
  );
  if (change < 0 && p.stock - change > p.low_stock && p.stock <= p.low_stock) await noticeLowStock(q, productId, p, branchId);
  return p.stock;
}

/**
 * The shop's company told a product is running low or out (its bell; Cleany's own shop: Cleany's company). After delivery
 * 8, `branchId`: the branch whose stock change made it low (its branch logins get the email: @cleany/rules/shop-emails).
 */
async function noticeLowStock(q: Queryable, productId: string, p: { stock: number; name_en: string; name_ar: string; store_key: string }, branchId: string | null) {
  const out = p.stock === 0;
  const name = { en: p.name_en, ar: p.name_ar || p.name_en };
  await q.query(
    `INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data)
     SELECT COALESCE(s.company_id, ${CLEANY_COMPANY_SQL}), 'shop_low_stock', $2, $3, $4, $5, $6 FROM shop_stores s WHERE s.key = $1`,
    [
      p.store_key,
      out ? "Out of stock" : "Running low",
      out ? "نفد المخزون" : "المخزون منخفض",
      out ? `${name.en} is out of stock.` : `${name.en}: ${p.stock} left.`,
      out ? `نفد ${name.ar} من المخزون.` : `${name.ar}: بقي ${p.stock}.`,
      JSON.stringify({ productId, store: p.store_key, stock: p.stock, branchId }),
    ],
  );
}

/**
 * A stock change from the dashboards (count: the number on the shelf now · received: added · damaged: taken out), at
 * one branch (a shop with branches; none: its main one), worked out from the stock as it is under a lock, so two at
 * once can't both count from the same number (NO_CHANGE · OUT_OF_STOCK · BRANCH_NOT_FOUND); returns the new stock
 */
export async function adjustStock(tx: Queryable, productId: string, reason: "count" | "received" | "damaged", qty: number, by: StockBy = {}) {
  if (by.branchId) {
    const { rows: ok } = await tx.query(
      `SELECT 1 FROM shop_branches b JOIN shop_products p ON p.store_key = b.store_key WHERE p.id = $1 AND b.id = $2 AND b.deleted_at IS NULL`,
      [productId, by.branchId],
    );
    if (!ok.length) throw new AppError("BRANCH_NOT_FOUND", "This branch isn't the product's shop's");
  }
  const branchId = await stockBranch(tx, productId, { branchId: by.branchId });
  let stock: number;
  if (branchId) {
    await tx.query(`INSERT INTO shop_branch_stock (product_id, branch_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [productId, branchId]);
    const { rows } = await tx.query<{ stock: number }>(`SELECT stock FROM shop_branch_stock WHERE product_id = $1 AND branch_id = $2 FOR UPDATE`, [productId, branchId]);
    stock = rows[0]?.stock ?? 0;
  } else {
    const { rows } = await tx.query<{ stock: number }>(`SELECT stock FROM shop_products WHERE id = $1 FOR UPDATE`, [productId]);
    stock = rows[0]?.stock ?? 0;
  }
  const change = reason === "count" ? qty - stock : reason === "received" ? qty : -qty;
  if (change === 0) throw new AppError("NO_CHANGE", "The stock is already that");
  if (stock + change < 0) throw new AppError("OUT_OF_STOCK", `Only ${stock} in stock`);
  return moveStock(tx, productId, change, reason, { ...by, branchId });
}

/** Each branch's stock of these products (a shop with branches): productId -> [{ branch, stock }] in the branches' order */
export async function branchStocks(q: Queryable, productIds: string[]) {
  const out = new Map<string, Array<{ id: string; nameEn: string; nameAr: string; main: boolean; active: boolean; stock: number }>>();
  if (!productIds.length) return out;
  const { rows } = await q.query<{ product_id: string; id: string; name_en: string; name_ar: string; is_main: boolean; is_active: boolean; stock: number }>(
    `SELECT p.id AS product_id, b.id, b.name_en, b.name_ar, b.is_main, b.is_active, COALESCE(s.stock, 0)::int AS stock
       FROM shop_products p JOIN shop_branches b ON b.store_key = p.store_key AND b.deleted_at IS NULL
       LEFT JOIN shop_branch_stock s ON s.product_id = p.id AND s.branch_id = b.id
      WHERE p.id = ANY($1::uuid[]) ORDER BY b.is_main DESC, b.sort_order, b.name_en`,
    [productIds],
  );
  for (const r of rows) {
    const list = out.get(r.product_id) ?? [];
    list.push({ id: r.id, nameEn: r.name_en, nameAr: r.name_ar || r.name_en, main: r.is_main, active: r.is_active, stock: r.stock });
    out.set(r.product_id, list);
  }
  return out;
}

export interface ShopOrderRow {
  id: string;
  ref: string;
  member_id: string;
  member_name: string;
  member_phone: string | null;
  member_email: string | null;
  status: string;
  delivery_type: string;
  delivery_day: string;
  delivery_slot: string | null;
  booking_id: string | null;
  booking_ref: string | null;
  booking_status: string | null;
  visit_start: Date | null;
  address: Record<string, string | null>;
  area_key: string | null;
  area_en: string | null;
  area_ar: string | null;
  contact_phone: string | null;
  notes: string | null;
  subtotal: string;
  fee: string;
  total: string;
  pay_method: string;
  payment_status: string;
  pay_by: Date | null;
  paid_at: Date | null;
  driver_id: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  driver_plate: string | null;
  /** The delivery's team member (Cleany's company, the Team app) */
  staff_id: string | null;
  staff_name: string | null;
  staff_name_ar: string | null;
  staff_phone: string | null;
  accepted_at: Date | null;
  picked_up_at: Date | null;
  cancel_reason: string | null;
  cancelled_by: string | null;
  packed_at: Date | null;
  out_at: Date | null;
  delivered_at: Date | null;
  cancelled_at: Date | null;
  created_at: Date;
  items: number;
  /** Its shop (C170) and the company that runs it */
  store_key: string;
  store_id: string;
  store_en: string;
  store_ar: string;
  company_id: string | null;
  fee_amount: string | null;
  /** The branch it goes out from (Mart step 1; null: a shop without branches) */
  branch_id: string | null;
  branch_en: string | null;
  branch_ar: string | null;
  branch_phone: string | null;
  branch_lat: string | null;
  branch_lng: string | null;
  /** Mart step 3: km from its branch, and the arrival time it was given (minutes from when it was placed) */
  distance_km: string | null;
  eta_min: number | null;
  eta_max: number | null;
  /** Mart step 4: when its driver was given it, the driver at the door, the last failed delivery, the photo's place */
  assigned_at: Date | null;
  arrived_at: Date | null;
  failed_at: Date | null;
  fail_reason: string | null;
  fail_note: string | null;
  fail_count: number;
  failed_by: string | null;
  proof_lat: string | null;
  proof_lng: string | null;
  proof_m: number | null;
  /** After delivery 8: when the customer and the shop were told it's running late (null: not yet, or never late) */
  late_at: Date | null;
  /** After delivery 8: this attempt's request to deliver without the photo (pending · approved · refused · withdrawn; null: none) */
  no_photo: string | null;
  /** The mobile team's C172 and C174: the branch's pin, and its driver's vehicle (car · van · motorbike · bicycle) and plate */
  branch_lat: string | null;
  branch_lng: string | null;
  staff_vehicle: string | null;
  staff_plate: string | null;
}

/** SQL: an order's (alias o) request to deliver without the photo for this attempt (its driver, its fail_count): the latest one's status */
export const NO_PHOTO_SQL = `(SELECT e.status FROM shop_photo_exceptions e WHERE e.order_id = o.id AND e.staff_id = o.staff_id AND e.attempt = o.fail_count
    ORDER BY e.created_at DESC LIMIT 1)`;

export const SHOP_ORDER_SELECT = `
  SELECT o.id, o.ref, o.member_id, m.name AS member_name, m.phone AS member_phone, m.email AS member_email, o.status, o.delivery_type,
         to_char(o.delivery_day, 'YYYY-MM-DD') AS delivery_day, o.delivery_slot, o.booking_id, b.ref AS booking_ref, b.status AS booking_status,
         b.start_at AS visit_start, o.address, o.area_key, ar.name_en AS area_en, ar.name_ar AS area_ar, o.contact_phone, o.notes, o.subtotal, o.fee, o.total,
         o.pay_method, o.payment_status, o.pay_by, o.paid_at, o.driver_id, d.name AS driver_name, d.phone AS driver_phone, d.van_plate AS driver_plate,
         o.staff_id, st.name AS staff_name, st.name_ar AS staff_name_ar, st.phone AS staff_phone, o.accepted_at, o.picked_up_at, o.cancel_reason,
         o.cancelled_by, o.packed_at, o.out_at, o.delivered_at, o.cancelled_at, o.created_at,
         (SELECT COALESCE(sum(i.qty), 0)::int FROM shop_order_items i WHERE i.order_id = o.id) AS items,
         o.store_key, ss.id AS store_id, ss.name_en AS store_en, ss.name_ar AS store_ar, COALESCE(ss.company_id, ${CLEANY_COMPANY_SQL}) AS company_id, o.fee_amount,
         o.branch_id, br.name_en AS branch_en, br.name_ar AS branch_ar, br.phone AS branch_phone, br.lat AS branch_lat, br.lng AS branch_lng, o.distance_km, o.eta_min, o.eta_max,
         o.assigned_at, o.arrived_at, o.failed_at, o.fail_reason, o.fail_note, o.fail_count, o.failed_by, o.proof_lat, o.proof_lng, o.proof_m, o.late_at,
         ${NO_PHOTO_SQL} AS no_photo, br.lat AS branch_lat, br.lng AS branch_lng, st.vehicle AS staff_vehicle, st.plate AS staff_plate
    FROM shop_orders o
    JOIN shop_stores ss ON ss.key = o.store_key
    JOIN members m ON m.id = o.member_id
    LEFT JOIN bookings b ON b.id = o.booking_id
    LEFT JOIN service_areas ar ON ar.key = o.area_key
    LEFT JOIN shop_drivers d ON d.id = o.driver_id
    LEFT JOIN company_staff st ON st.id = o.staff_id
    LEFT JOIN shop_branches br ON br.id = o.branch_id`;

const iso = (d: Date | null) => d?.toISOString() ?? null;

type StageRow = Pick<
  ShopOrderRow,
  "status" | "delivery_type" | "cancelled_by" | "staff_id" | "driver_id" | "created_at" | "accepted_at" | "packed_at" | "assigned_at" | "picked_up_at" | "out_at" | "arrived_at" | "delivered_at" | "failed_at" | "cancelled_at"
>;

/** The order's stage input (Mart step 4) from its row */
export const stageOf = (r: StageRow) => ({
  status: r.status,
  deliveryType: r.delivery_type,
  cancelledBy: r.cancelled_by,
  hasDriver: Boolean(r.staff_id || r.driver_id),
  times: {
    placed: iso(r.created_at),
    accepted: iso(r.accepted_at),
    packed: iso(r.packed_at),
    assigned: iso(r.assigned_at),
    pickedUp: iso(r.picked_up_at),
    out: iso(r.out_at),
    arrived: iso(r.arrived_at),
    delivered: iso(r.delivered_at),
    failed: iso(r.failed_at),
    cancelled: iso(r.cancelled_at),
  },
});

/** An order as both sides show it (names in both languages; the App API picks the customer's) */
export function presentShopOrder(r: ShopOrderRow, now = new Date()) {
  const stage = stageOf(r);
  const reason = r.fail_reason as FailReason | null;
  return {
    id: r.id,
    ref: r.ref,
    status: r.status,
    /**
     * Mart step 4: the finer step (new · accepted · ready · driver_assigned · picked_up · on_the_way · arrived ·
     * with_team · delivered · failed · rejected · cancelled) and the timeline of them (labels in both languages)
     */
    stage: orderStage(stage),
    stages: orderStages(stage),
    /** The last failed delivery (back at the shop, ready for pickup): why, the driver's words, how many times; null: none */
    failed: r.failed_at
      ? { at: iso(r.failed_at), reason, reasonText: reason ? FAIL_REASON_TEXT[reason] : null, note: r.fail_note, count: r.fail_count, byStaffId: r.failed_by }
      : null,
    /** Where the delivery photo was taken (the driver's phone) and how far from the address's pin, in metres; null: not known */
    proof: r.proof_lat !== null && r.proof_lng !== null ? { lat: Number(r.proof_lat), lng: Number(r.proof_lng), distanceM: r.proof_m } : null,
    delivery: {
      /** now (as soon as possible, Mart) · window · standard · visit */
      type: r.delivery_type,
      day: r.delivery_day,
      slot: r.delivery_slot,
      label: deliveryLabel(r.delivery_type, r.delivery_day, r.delivery_slot, { min: r.eta_min, max: r.eta_max }),
      /** Delivered now: the arrival time it was given, in minutes from when it was placed (null: another delivery) */
      eta: r.eta_min !== null && r.eta_max !== null ? { min: r.eta_min, max: r.eta_max } : null,
      /** km from its branch (null: not known) */
      distanceKm: r.distance_km === null ? null : Number(r.distance_km),
      /** The delivery time's hours ("10:00" to "14:00"); null with a visit */
      window: shopWindow(r.delivery_slot),
      visit: r.booking_id ? { id: r.booking_id, ref: r.booking_ref, status: r.booking_status, startAt: iso(r.visit_start) } : null,
    },
    address: { ...r.address, area: r.area_key ? { key: r.area_key, nameEn: r.area_en, nameAr: r.area_ar } : null },
    contactPhone: r.contact_phone,
    notes: r.notes,
    itemCount: r.items,
    subtotal: Number(r.subtotal),
    fee: Number(r.fee),
    total: Number(r.total),
    // Mart delivery 8: paid by card online, `payBy` (waiting for its payment: paid by then, or cancelled) and `paidAt`
    // (other orders as before)
    payment: {
      method: r.pay_method,
      status: r.payment_status,
      ...(r.pay_method === "online" ? { payBy: r.pay_by?.toISOString() ?? null, paidAt: r.paid_at?.toISOString() ?? null } : {}),
    },
    driver: r.driver_id ? { id: r.driver_id, name: r.driver_name, phone: r.driver_phone, plate: r.driver_plate } : null,
    /** The delivery's team member (Cleany's company gives it in the Team app) */
    staff: r.staff_id ? { id: r.staff_id, name: r.staff_name, nameAr: r.staff_name_ar || null, phone: r.staff_phone } : null,
    tracking: trackOrder(
      { status: r.status, deliveryType: r.delivery_type, day: r.delivery_day, slot: r.delivery_slot, outAt: r.out_at, deliveredAt: r.delivered_at, visitStart: r.visit_start, placedAt: r.created_at, etaMax: r.eta_max },
      now,
    ),
    /**
     * After delivery 8: running late, SHOP_LATE_AFTER_MINUTES (10) past the latest time the customer was given and not
     * delivered yet: `minutes` past it, `toldAt` (the customer and the shop were told; null: about to be); null: not late
     */
    late: (() => {
      const l = shopOrderLate({ status: r.status, deliveryType: r.delivery_type, day: r.delivery_day, slot: r.delivery_slot, placedAt: r.created_at, etaMax: r.eta_max }, now);
      return l ? { minutes: l.minutes, toldAt: iso(r.late_at) } : null;
    })(),
    /**
     * After delivery 8: this delivery attempt's request to deliver without the photo: pending (waiting for the shop or
     * Cleany's team) · approved (delivered, or to be, without it) · refused · withdrawn; null: none
     */
    noPhoto: r.no_photo,
    cancel: r.cancelled_at ? { at: iso(r.cancelled_at), by: r.cancelled_by, reason: r.cancel_reason } : null,
    times: {
      placed: iso(r.created_at),
      accepted: iso(r.accepted_at),
      packed: iso(r.packed_at),
      assigned: iso(r.assigned_at),
      pickedUp: iso(r.picked_up_at),
      out: iso(r.out_at),
      arrived: iso(r.arrived_at),
      delivered: iso(r.delivered_at),
      failed: iso(r.failed_at),
      cancelled: iso(r.cancelled_at),
    },
    customer: { id: r.member_id, name: r.member_name, phone: r.member_phone, email: r.member_email },
    /** Its shop; `companyId`: the company that runs it */
    store: { uuid: r.store_id, key: r.store_key, nameEn: r.store_en, nameAr: r.store_ar || r.store_en, companyId: r.company_id },
    /** The shop's branch it goes out from (null: the shop has no branches) */
    branch: r.branch_id
      ? { id: r.branch_id, nameEn: r.branch_en, nameAr: r.branch_ar || r.branch_en, phone: r.branch_phone || null, pin: r.branch_lat !== null && r.branch_lng !== null ? { lat: Number(r.branch_lat), lng: Number(r.branch_lng) } : null }
      : null,
    /** Cleany's order fee taken from the shop's company (a partner's shop, once accepted) */
    orderFee: r.fee_amount === null ? null : Number(r.fee_amount),
    createdAt: r.created_at.toISOString(),
  };
}

export async function shopOrderItems(q: Queryable, orderIds: string[]) {
  const { rows } = await q.query<{
    order_id: string;
    product_id: string;
    category_key: string | null;
    name_en: string;
    name_ar: string;
    size_en: string;
    size_ar: string;
    price: string;
    qty: number;
    total: string;
    free_qty: number;
    offer_buy: number | null;
    offer_get: number | null;
  }>(
    `SELECT i.order_id, i.product_id, p.category_key, i.name_en, i.name_ar, i.size_en, i.size_ar, i.price, i.qty, i.total, i.free_qty, i.offer_buy, i.offer_get
       FROM shop_order_items i LEFT JOIN shop_products p ON p.id = i.product_id WHERE i.order_id = ANY($1::uuid[]) ORDER BY i.name_en`,
    [orderIds],
  );
  type Item = {
    productId: string;
    category: string | null;
    nameEn: string;
    nameAr: string;
    sizeEn: string;
    sizeAr: string;
    price: number;
    qty: number;
    total: number;
    /** Mart delivery 7 part 5: the units free with a Buy X get Y (0: none), and the offer ("Buy 1, get 1 free") */
    free: number;
    offer: { buy: number; get: number; text: { en: string; ar: string } } | null;
  };
  const out = new Map<string, Item[]>();
  for (const r of rows) {
    const list = out.get(r.order_id) ?? [];
    const offer = r.offer_buy && r.offer_get ? { buy: r.offer_buy, get: r.offer_get, text: buyGetText({ buy: r.offer_buy, get: r.offer_get }) } : null;
    list.push({
      productId: r.product_id,
      category: r.category_key,
      nameEn: r.name_en,
      nameAr: r.name_ar,
      sizeEn: r.size_en,
      sizeAr: r.size_ar,
      price: Number(r.price),
      qty: r.qty,
      total: Number(r.total),
      free: r.free_qty,
      offer,
    });
    out.set(r.order_id, list);
  }
  return out;
}

/** The order's timeline; `by.name`: Cleany's admin, the company's login or the team member who did it */
export async function shopOrderEvents(q: Queryable, orderId: string) {
  const { rows } = await q.query<{ id: string; kind: string; status: string | null; note: string | null; actor_type: string; actor_name: string | null; created_at: Date }>(
    `SELECT e.id, e.kind, e.status, e.note, e.actor_type, COALESCE(u.name, cu.name, st.name) AS actor_name, e.created_at FROM shop_order_events e
       LEFT JOIN users u ON e.actor_type = 'admin' AND u.id = e.actor_id
       LEFT JOIN company_users cu ON e.actor_type = 'company_user' AND cu.id = e.actor_id
       LEFT JOIN company_staff st ON e.actor_type = 'staff' AND st.id = e.actor_id
      WHERE e.order_id = $1 ORDER BY e.created_at, e.id`,
    [orderId],
  );
  return rows.map((e) => ({ id: e.id, kind: e.kind, status: e.status, note: e.note, by: { type: e.actor_type, name: e.actor_name }, at: e.created_at.toISOString() }));
}

// ---------------------------------------------------------------- telling Cleany's company and its team

/** Cleany's own company (it runs Cleany's shop's orders in the Team app) */
export async function cleanyCompanyId(q: Queryable) {
  const { rows } = await q.query<{ id: string }>(`SELECT id FROM companies WHERE kind = 'cleany' AND deleted_at IS NULL LIMIT 1`);
  return rows[0]?.id ?? null;
}

/** The company that runs an order's shop */
export async function orderCompanyId(q: Queryable, orderId: string) {
  const { rows } = await q.query<{ id: string | null }>(
    `SELECT COALESCE(s.company_id, ${CLEANY_COMPANY_SQL}) AS id FROM shop_orders o JOIN shop_stores s ON s.key = o.store_key WHERE o.id = $1`,
    [orderId],
  );
  return rows[0]?.id ?? null;
}

// ---------------------------------------------------------------- Cleany's order fee (a partner's shop)

export const TX_REF = `'TX-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('wallet_tx_ref_seq')::text, 5, '0')`;

/** Takes a partner shop's order fee from its company's main wallet when it accepts the order (the shop's share of the products) */
export async function takeShopFee(q: Queryable, orderId: string) {
  const { rows } = await q.query<{ ref: string; subtotal: string; company_id: string | null; kind: string | null; pct: string }>(
    `SELECT o.ref, o.subtotal, s.company_id, co.kind, s.commission_pct AS pct FROM shop_orders o JOIN shop_stores s ON s.key = o.store_key
       LEFT JOIN companies co ON co.id = s.company_id WHERE o.id = $1`,
    [orderId],
  );
  const o = rows[0];
  if (!o || !o.company_id || o.kind !== "partner") return null;
  const pct = Number(o.pct);
  const fee = orderFee(Number(o.subtotal), pct);
  if (fee <= 0) return null;
  const taken = await q.query(`SELECT 1 FROM wallet_tx WHERE shop_order_id = $1 AND kind = 'order_fee' AND status = 'successful'`, [orderId]);
  if (taken.rows.length) return null;
  await q.query(
    `INSERT INTO wallet_tx (company_id, ref, kind, method, amount, status, shop_order_id, order_total, pct, note, created_by_type)
     VALUES ($1, ${TX_REF}, 'order_fee', 'wallet', $2, 'successful', $3, $4, $5, $6, 'system')`,
    [o.company_id, -fee, orderId, o.subtotal, pct, `Order fee · ${o.ref}`],
  );
  await q.query(`UPDATE shop_orders SET fee_pct = $2, fee_amount = $3 WHERE id = $1`, [orderId, pct, fee]);
  return fee;
}

/** Gives a shop order's fee back to the wallet (the order was cancelled or rejected) */
export async function refundShopFee(q: Queryable, orderId: string) {
  const { rows } = await q.query<{ id: string; company_id: string; amount: string; ref: string }>(
    `SELECT t.id, t.company_id, t.amount, o.ref FROM wallet_tx t JOIN shop_orders o ON o.id = t.shop_order_id
      WHERE t.shop_order_id = $1 AND t.kind = 'order_fee' AND t.status = 'successful' AND NOT EXISTS (SELECT 1 FROM wallet_tx r WHERE r.refund_of = t.id)`,
    [orderId],
  );
  for (const t of rows) {
    await q.query(
      `INSERT INTO wallet_tx (company_id, ref, kind, method, amount, status, shop_order_id, refund_of, note, created_by_type)
       VALUES ($1, ${TX_REF}, 'refund', 'wallet', $2, 'successful', $3, $4, $5, 'system')`,
      [t.company_id, -Number(t.amount), orderId, t.id, `Order fee back · ${t.ref}`],
    );
  }
  return rows.length > 0;
}

export type ShopCompanyNoticeKind = "shop_new" | "shop_cancelled" | "shop_moved" | "shop_unpaid" | "shop_failed" | "shop_late" | "shop_no_photo" | "shop_complaint";

/** The bell of the company that runs the order's shop (its dashboard and the Team app) */
export async function noticeShopCompany(q: Queryable, kind: ShopCompanyNoticeKind, o: { id: string; ref: string }, when?: { en: string; ar: string }) {
  const companyId = await orderCompanyId(q, o.id);
  if (!companyId) return;
  const w = when ?? { en: "", ar: "" };
  const text = {
    shop_new: { title: { en: "New shop order", ar: "طلب جديد من المتجر" }, body: { en: `${o.ref}: accept it and choose who delivers it.`, ar: `${o.ref}: اقبله واختر من يوصله.` } },
    shop_cancelled: { title: { en: "Shop order cancelled", ar: "أُلغي طلب من المتجر" }, body: { en: `${o.ref} was cancelled.`, ar: `أُلغي ${o.ref}.` } },
    shop_moved: { title: { en: "Shop order to deliver", ar: "طلب من المتجر لتوصيله" }, body: { en: `${o.ref}: the visit was cancelled, so it goes out ${w.en}. Choose who delivers it.`, ar: `${o.ref}: أُلغيت الزيارة، لذا يُرسَل ${w.ar}. اختر من يوصله.` } },
    shop_unpaid: { title: { en: "Delivered, not paid", ar: "سُلِّم دون دفع" }, body: { en: `${o.ref}: delivered, but the payment wasn't collected.`, ar: `${o.ref}: سُلِّم الطلب، لكن لم يُحصَّل المبلغ.` } },
    // Mart step 4: `when` is why it failed
    shop_failed: {
      title: { en: "Delivery failed", ar: "تعذّر التوصيل" },
      body: { en: `${o.ref}: ${w.en}. It's back with you, ready for pickup: give it to a driver again or reject it.`, ar: `${o.ref}: ${w.ar}. عاد الطلب إليك جاهزًا للاستلام: أسنده إلى سائق مجددًا أو ارفضه.` },
    },
    // After delivery 8: `when` says how late and where it is
    shop_late: { title: { en: "Order running late", ar: "طلب متأخر" }, body: { en: `${o.ref}: ${w.en}.`, ar: `${o.ref}: ${w.ar}.` } },
    // After delivery 8: `when` says who can't take the delivery photo, and why
    shop_no_photo: {
      title: { en: "Delivery without the photo?", ar: "تسليم دون صورة؟" },
      body: { en: `${o.ref}: ${w.en}. Approve delivering it without the photo, or refuse.`, ar: `${o.ref}: ${w.ar}. وافق على تسليمه دون صورة، أو ارفض.` },
    },
    // After delivery 8: `when` is the complaint's type and the start of the customer's words
    shop_complaint: {
      title: { en: "A complaint about an order", ar: "شكوى بشأن طلب" },
      body: {
        en: `${o.ref}: the customer wrote to Cleany (${w.en}). Cleany's team answers it; read it on the order.`,
        ar: `${o.ref}: كتب العميل إلى كليني (${w.ar}). يتولى فريق كليني الرد؛ اطّلع عليها في الطلب.`,
      },
    },
  }[kind];
  await q.query(`INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
    companyId,
    kind,
    text.title.en,
    text.title.ar,
    text.body.en,
    text.body.ar,
    JSON.stringify({ shopOrderId: o.id, ref: o.ref }),
  ]);
}

/** A team member's notice in the Team app, for a delivery (with its day and window) */
export async function noticeShopStaff(
  q: Queryable,
  staffId: string,
  kind: Extract<StaffNoticeKind, "delivery_assigned" | "delivery_removed" | "delivery_cancelled">,
  o: { id: string; ref: string; day: string; slot: string | null; type?: string },
) {
  const when = deliveryLabel(o.type ?? "window", o.day, o.slot);
  const n = staffNotice(kind, { ref: o.ref, when: kind === "delivery_assigned" ? when : undefined });
  await q.query(
    `INSERT INTO staff_notices (staff_id, company_id, kind, title_en, title_ar, body_en, body_ar, data)
     SELECT s.id, s.company_id, $2, $3, $4, $5, $6, $7 FROM company_staff s WHERE s.id = $1`,
    [staffId, kind, n.title.en, n.title.ar, n.body.en, n.body.ar, JSON.stringify({ shopOrderId: o.id, ref: o.ref, day: o.day, slot: o.slot })],
  );
}

/** The customer's bell (push with Firebase) for a step of their order */
export async function noticeShopCustomer(q: Queryable, memberId: string, kind: Parameters<typeof shopNotice>[0], v: Parameters<typeof shopNotice>[1], orderId: string) {
  const n = shopNotice(kind, v);
  // Its shop (C170), for the app to show with the notice
  const { rows: shop } = await q.query<{ key: string; name_en: string; name_ar: string }>(
    `SELECT s.key, s.name_en, s.name_ar FROM shop_orders o JOIN shop_stores s ON s.key = o.store_key WHERE o.id = $1`,
    [orderId],
  );
  const store = shop[0] ? { id: shop[0].key, nameEn: shop[0].name_en, nameAr: shop[0].name_ar || shop[0].name_en } : null;
  await q.query(`INSERT INTO notifications (member_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
    memberId,
    n.kind,
    n.title.en,
    n.title.ar,
    n.body.en,
    n.body.ar,
    JSON.stringify({ shopOrderId: orderId, ref: v.ref, store }),
  ]);
}

// ---------------------------------------------------------------- steps shared by the APIs

export type ShopActor = { type: "customer" | "admin" | "company" | "staff" | "system"; id: string | null };
/** shop_order_events.actor_type of who did it */
export const actorType = (a: ShopActor) => (a.type === "company" ? "company_user" : a.type);

/**
 * Accepts a new order (placed → confirmed) inside a transaction: Cleany's company in the Team app, or Cleany's team in
 * the dashboard. The customer's bell says so (the dashboard tells them itself: `tell: false`). WRONG_STEP once it
 * isn't waiting any more.
 */
export async function acceptShopOrder(tx: Queryable, id: string, by: ShopActor, tell = true) {
  const { rows } = await tx.query<{ id: string; ref: string; member_id: string; status: string }>(`SELECT id, ref, member_id, status FROM shop_orders WHERE id = $1 FOR UPDATE`, [id]);
  const o = rows[0];
  if (!o) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  // Accepted already (a retry, a second tap): nothing to do, the caller answers the order as it is
  if (["confirmed", "packed", "out_for_delivery", "delivered"].includes(o.status)) return { id: o.id, ref: o.ref, memberId: o.member_id, already: true };
  if (o.status !== "placed") throw new AppError("WRONG_STEP", o.status === "cancelled" ? "This order was cancelled" : "This order can't be accepted now");
  await tx.query(`UPDATE shop_orders SET status = 'confirmed', accepted_at = now() WHERE id = $1`, [o.id]);
  // A partner's shop: Cleany's order fee comes from its wallet now
  await takeShopFee(tx, o.id);
  await tx.query(`INSERT INTO shop_order_events (order_id, kind, status, actor_type, actor_id) VALUES ($1, 'status', 'confirmed', $2, $3)`, [o.id, actorType(by), by.id]);
  if (tell) await noticeShopCustomer(tx, o.member_id, "shop_accepted", { ref: o.ref }, o.id);
  return { id: o.id, ref: o.ref, memberId: o.member_id, already: false };
}

/** The photos taken when it was delivered (kept private: each API serves them to who may see them) */
export const shopDeliveryPhotos = (q: Queryable, orderId: string) => listBookingFiles(q, orderId, "delivery_photo", "shop_order");

/**
 * How many delivery photos count for the order's delivery attempt now: the ones taken since its last failed delivery (a
 * photo of an attempt that failed is old evidence, requirements 10B.2: the next attempt needs its own)
 */
export const photoCount = async (q: Queryable, orderId: string) =>
  (
    await q.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM attachments a JOIN shop_orders o ON o.id = a.owner_id
        WHERE a.owner_type = 'shop_order' AND a.owner_id = $1 AND a.purpose = 'delivery_photo' AND a.status = 'active'
          AND (o.failed_at IS NULL OR a.created_at > o.failed_at)`,
      [orderId],
    )
  ).rows[0].n;

/**
 * Ready for pickup (Mart step 4: the shop marks it; confirmed → packed) inside a transaction. The customer isn't told
 * (they are when it's accepted, on its way and delivered). WRONG_STEP before it's accepted, or once cancelled.
 */
export async function readyShopOrder(tx: Queryable, id: string, by: ShopActor) {
  const { rows } = await tx.query<{ id: string; ref: string; status: string }>(`SELECT id, ref, status FROM shop_orders WHERE id = $1 FOR UPDATE`, [id]);
  const o = rows[0];
  if (!o) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  // Ready already, or further on (a second tap): nothing to do
  if (["packed", "out_for_delivery", "delivered"].includes(o.status)) return { id: o.id, ref: o.ref, already: true };
  if (o.status === "placed") throw new AppError("WRONG_STEP", "Accept the order first");
  if (o.status !== "confirmed") throw new AppError("WRONG_STEP", "This order was cancelled");
  await tx.query(`UPDATE shop_orders SET status = 'packed', packed_at = now() WHERE id = $1`, [o.id]);
  await tx.query(`INSERT INTO shop_order_events (order_id, kind, status, actor_type, actor_id) VALUES ($1, 'status', 'packed', $2, $3)`, [o.id, actorType(by), by.id]);
  return { id: o.id, ref: o.ref, already: false };
}

export type DeliveryStep = "pick_up" | "on_the_way" | "arrive" | "photo" | "deliver" | "fail";

/** A pin from a JSON address (null without one) */
const pinOf = (a: Record<string, unknown> | null) => {
  const lat = Number(a?.lat);
  const lng = Number(a?.lng);
  return a && a.lat !== null && a.lat !== undefined && a.lat !== "" && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
};

/** The driver's last position, if it's from the last minutes (the delivery photo's place when the phone sent none) */
async function lastPosition(q: Queryable, staffId: string, withinMinutes: number) {
  const { rows } = await q.query<{ lat: string; lng: string }>(
    `SELECT lat, lng FROM shop_driver_positions WHERE staff_id = $1 AND recorded_at > now() - make_interval(mins => $2) ORDER BY recorded_at DESC LIMIT 1`,
    [staffId, withinMinutes],
  );
  return rows[0] ? { lat: Number(rows[0].lat), lng: Number(rows[0].lng) } : null;
}

// ---------------------------------------------------------------- a delivery without its photo (after delivery 8)

/** This attempt's request to deliver without the photo (pending · approved · refused · withdrawn), or null */
export async function noPhotoNow(q: Queryable, o: { id: string; staff_id: string | null; fail_count: number }) {
  if (!o.staff_id) return null;
  const { rows } = await q.query<{ status: string }>(
    `SELECT status FROM shop_photo_exceptions WHERE order_id = $1 AND staff_id = $2 AND attempt = $3 ORDER BY created_at DESC LIMIT 1`,
    [o.id, o.staff_id, o.fail_count],
  );
  return rows[0]?.status ?? null;
}

/**
 * Ends an order's request waiting for a decision (inside a transaction): the photo was taken, the delivery failed, or the
 * order was cancelled (`why`, the timeline's note). An approval isn't touched: it counts for its own attempt only.
 */
export async function withdrawNoPhoto(q: Queryable, orderId: string, why: "photo" | "failed" | "cancelled", by: ShopActor) {
  const { rowCount } = await q.query(`UPDATE shop_photo_exceptions SET status = 'withdrawn', closed_at = now() WHERE order_id = $1 AND status = 'pending'`, [orderId]);
  if (!rowCount) return;
  await q.query(`INSERT INTO shop_order_events (order_id, kind, status, note, actor_type, actor_id) VALUES ($1, 'no_photo', 'withdrawn', $2, $3, $4)`, [orderId, why, actorType(by), by.id]);
}

/**
 * A delivery's step in a transaction (its driver in the Team app, or the visit's team for an order coming with a visit;
 * WRONG_STEP when it isn't open): picked up (ready then, if the shop didn't mark it), on the way (the customer is told
 * and follows it), arrived at the door, the delivery photo (up to 4, with where the phone was), delivered with the
 * payment (`collected: false` leaves it owed; `method` when the customer paid another way; a driver's delivery needs
 * its photo first: PHOTO_REQUIRED), or failed (Mart step 4: with a reason; it goes back to the shop, ready for pickup,
 * with no driver; the customer and the shop are told).
 */
export async function shopDeliveryStep(
  tx: Queryable,
  id: string,
  by: ShopActor,
  step: DeliveryStep,
  opts: {
    collected?: boolean;
    method?: "cash" | "card_on_delivery";
    photos?: { files: { name: string; body: Buffer }[]; putPrivate: (key: string, body: Buffer) => Promise<unknown> } | null;
    /** Where the driver's phone is now (the delivery photo's place) */
    at?: { lat: number; lng: number } | null;
    fail?: { reason: FailReason; note: string | null };
  } = {},
) {
  const { rows } = await tx.query<{
    id: string;
    ref: string;
    member_id: string;
    status: string;
    delivery_type: string;
    payment_status: string;
    pay_method: string;
    picked_up_at: Date | null;
    arrived_at: Date | null;
    staff_id: string | null;
    fail_count: number;
    address: Record<string, unknown> | null;
  }>(
    `SELECT id, ref, member_id, status, delivery_type, payment_status, pay_method, picked_up_at, arrived_at, staff_id, fail_count, address FROM shop_orders WHERE id = $1 FOR UPDATE`,
    [id],
  );
  const o = rows[0];
  if (!o) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  const photos = await photoCount(tx, o.id);
  // After delivery 8: delivering without the photo, asked for this attempt (approved: no photo needed)
  const noPhoto = await noPhotoNow(tx, o);
  const can = deliverySteps({ status: o.status, deliveryType: o.delivery_type, pickedUp: Boolean(o.picked_up_at), arrived: Boolean(o.arrived_at), photos, noPhoto });
  const wrong = () => new AppError("WRONG_STEP", o.status === "cancelled" ? "This order was cancelled" : o.status === "delivered" ? "This order is delivered already" : "This step isn't open now");
  const event = (kind: string, status: string | null, note: string | null = null) =>
    tx.query(`INSERT INTO shop_order_events (order_id, kind, status, note, actor_type, actor_id) VALUES ($1, $2, $3, $4, $5, $6)`, [o.id, kind, status, note, actorType(by), by.id]);
  const visit = o.delivery_type === "visit";
  // The step done already (a retry, a second tap): nothing to do, the caller answers the order as it is
  const done = {
    pick_up: Boolean(o.picked_up_at) || ["out_for_delivery", "delivered"].includes(o.status),
    on_the_way: ["out_for_delivery", "delivered"].includes(o.status),
    arrive: Boolean(o.arrived_at) || o.status === "delivered",
    photo: false,
    deliver: o.status === "delivered",
    fail: false,
  }[step];
  if (done) return { id: o.id, ref: o.ref };
  // Ready on the way, when the shop didn't mark it
  const pack = async () => {
    if (o.status !== "confirmed") return false;
    await tx.query(`UPDATE shop_orders SET status = 'packed', packed_at = COALESCE(packed_at, now()) WHERE id = $1`, [o.id]);
    await event("status", "packed");
    return true;
  };
  /** The delivery photos, and where the driver's phone was (or its last position) against the address's pin */
  const addPhotos = async () => {
    if (!opts.photos?.files.length) return;
    await addJobPhotos(tx, o.id, "delivery_photo", opts.photos.files, opts.photos.putPrivate, "shop_order");
    if (by.type !== "staff" || !by.id) return;
    const here = opts.at ?? (await lastPosition(tx, by.id, 2));
    if (!here) return;
    const pin = pinOf(o.address);
    await tx.query(`UPDATE shop_orders SET proof_lat = $2, proof_lng = $3, proof_m = $4 WHERE id = $1`, [o.id, here.lat, here.lng, pin ? Math.round(distanceKm(here, pin) * 1000) : null]);
  };
  /** After delivery 8: the photo is up, so a request to deliver without it is withdrawn */
  const photoTaken = async () => {
    if (opts.photos?.files.length) await withdrawNoPhoto(tx, o.id, "photo", by);
  };
  if (step === "pick_up") {
    if (!can.pickUp) throw wrong();
    await pack();
    await tx.query(`UPDATE shop_orders SET picked_up_at = now() WHERE id = $1`, [o.id]);
    await event("picked_up", null);
  } else if (step === "on_the_way") {
    if (!can.onTheWay) throw wrong();
    await pack();
    await tx.query(`UPDATE shop_orders SET status = 'out_for_delivery', out_at = now(), picked_up_at = COALESCE(picked_up_at, now()) WHERE id = $1`, [o.id]);
    await event("status", "out_for_delivery");
    await noticeShopCustomer(tx, o.member_id, "shop_out", { ref: o.ref, visit }, o.id);
  } else if (step === "arrive") {
    if (!can.arrive) throw wrong();
    await tx.query(`UPDATE shop_orders SET arrived_at = now() WHERE id = $1`, [o.id]);
    await event("arrived", null);
  } else if (step === "photo") {
    if (!can.photo) throw wrong();
    if (!opts.photos?.files.length) throw new AppError("PHOTO_REQUIRED", "Send the delivery photo");
    await addPhotos();
    await photoTaken();
  } else if (step === "fail") {
    if (!can.fail || !opts.fail) throw wrong();
    const why = FAIL_REASON_TEXT[opts.fail.reason];
    await tx.query(
      `UPDATE shop_orders SET status = 'packed', packed_at = COALESCE(packed_at, now()), picked_up_at = NULL, out_at = NULL, arrived_at = NULL,
              staff_id = NULL, assigned_at = NULL, failed_at = now(), fail_reason = $2, fail_note = $3, fail_count = fail_count + 1, failed_by = $4
        WHERE id = $1`,
      [o.id, opts.fail.reason, opts.fail.note, by.type === "staff" ? by.id : null],
    );
    await event("failed", "packed", [opts.fail.reason, opts.fail.note].filter(Boolean).join(": "));
    // A request to deliver without the photo ends with the attempt (an approval doesn't carry over to the next one)
    await withdrawNoPhoto(tx, o.id, "failed", by);
    await noticeShopCustomer(tx, o.member_id, "shop_failed", { ref: o.ref, why }, o.id);
    await noticeShopCompany(tx, "shop_failed", o, why);
  } else {
    if (!can.deliver) throw wrong();
    await addPhotos();
    await photoTaken();
    // A driver's delivery: its photo first (the visit's team hands it over without one), unless delivering without it
    // was approved for this attempt (after delivery 8)
    if (by.type === "staff" && !visit && noPhoto !== "approved" && !(await photoCount(tx, o.id))) throw new AppError("PHOTO_REQUIRED", "Take the delivery photo first");
    const onDelivery = o.pay_method !== "online";
    const method = onDelivery && opts.method && opts.method !== o.pay_method ? opts.method : null;
    const pay = opts.collected === false ? o.payment_status : paymentOnDeliver(o.payment_status);
    await tx.query(
      `UPDATE shop_orders SET status = 'delivered', delivered_at = now(), packed_at = COALESCE(packed_at, now()), picked_up_at = COALESCE(picked_up_at, now()),
              payment_status = $2, pay_method = COALESCE($3, pay_method) WHERE id = $1`,
      [o.id, pay, method],
    );
    // The photos and the way it was paid show on the order itself (no note to translate)
    await event("status", "delivered");
    if (pay !== o.payment_status) await event("payment", pay);
    // Mart delivery 8, part 2: paid by card, a partner shop's money goes into its company's wallet
    if (o.pay_method === "online" && pay === "paid") await creditCardSale(tx, o.id);
    await noticeShopCustomer(tx, o.member_id, "shop_delivered", { ref: o.ref, visit }, o.id);
    if (onDelivery && pay === "due") await noticeShopCompany(tx, "shop_unpaid", o);
  }
  return { id: o.id, ref: o.ref };
}

// ---------------------------------------------------------------- the driver's position (Mart step 4)

export interface PositionInput {
  lat: number;
  lng: number;
  /** Degrees from north (0–359) */
  heading?: number | null;
  speedKmh?: number | null;
  accuracyM?: number | null;
  /** When the phone took it (a late one, sent after being offline); now when not given */
  at?: Date | null;
}

/**
 * Where a driver is (the Team app, about every 5 seconds), kept only while they have a delivery under way (picked up
 * until delivered): each such delivery's distance to the address and arrival time, sent to the live service (its
 * customer, its shop, Cleany's team). `tracking: false` when nothing is under way: the app can stop sending.
 */
export async function recordPosition(q: Queryable, staff: { id: string; companyId: string }, p: PositionInput) {
  const { rows } = await q.query<{ id: string; ref: string; member_id: string; branch_id: string | null; address: Record<string, unknown> | null }>(
    `SELECT id, ref, member_id, branch_id, address FROM shop_orders
      WHERE staff_id = $1 AND delivery_type <> 'visit' AND (status = 'out_for_delivery' OR (status = 'packed' AND picked_up_at IS NOT NULL))
      ORDER BY picked_up_at, created_at`,
    [staff.id],
  );
  if (!rows.length) return { tracking: false, orders: [] as Array<{ id: string; ref: string; km: number | null; etaMin: number | null }> };
  const at = p.at ?? new Date();
  await q.query(
    `INSERT INTO shop_driver_positions (staff_id, company_id, order_ids, lat, lng, heading, speed_kmh, accuracy_m, recorded_at) VALUES ($1, $2, $3::uuid[], $4, $5, $6, $7, $8, $9)`,
    [staff.id, staff.companyId, rows.map((r) => r.id), p.lat, p.lng, p.heading ?? null, p.speedKmh ?? null, p.accuracyM ?? null, at],
  );
  const orders = await Promise.all(
    rows.map(async (r) => {
      const pin = pinOf(r.address);
      const km = pin ? distanceKm(p, pin) : null;
      return { id: r.id, ref: r.ref, member: r.member_id, branch: r.branch_id, km, etaMin: pin && km !== null ? await liveMinutes(r.id, p, pin, km) : null };
    }),
  );
  await q.query(`SELECT pg_notify('cleany_live', $1)`, [
    JSON.stringify({ t: "position", staff: staff.id, company: staff.companyId, lat: p.lat, lng: p.lng, heading: p.heading ?? null, speedKmh: p.speedKmh ?? null, at: at.toISOString(), orders }),
  ]);
  return { tracking: true, orders: orders.map(({ member: _member, branch: _branch, ...o }) => o) };
}

/** A driver's minutes to the address: Google Maps with traffic when set up (25 November 2026), else the distance's estimate */
async function liveMinutes(orderId: string, from: { lat: number; lng: number }, to: { lat: number; lng: number }, km: number) {
  const drive = await driverMinutes(orderId, from, to, km);
  return drive === null ? liveArrival(km) : liveArrivalFromDrive(drive);
}

export type LiveDelivery = {
  /** Where the driver is (from their phone), and when it was there */
  position: { lat: number; lng: number; heading: number | null; speedKmh: number | null; at: string };
  /** km to the address and the minutes until it arrives (null without the address's pin) */
  km: number | null;
  etaMin: number | null;
  eta: string | null;
};

/**
 * Each order's driver where they are now, while it's under way (picked up until delivered) and the phone sent a
 * position in the last 10 minutes; orders without one are left out.
 */
export async function liveDeliveries(q: Queryable, orders: Array<{ id: string; status: string; delivery_type: string; staff_id: string | null; picked_up_at: Date | null; address: Record<string, unknown> | null }>) {
  const out = new Map<string, LiveDelivery>();
  const live = orders.filter((o) => o.staff_id && o.delivery_type !== "visit" && (o.status === "out_for_delivery" || (o.status === "packed" && o.picked_up_at)));
  if (!live.length) return out;
  const { rows } = await q.query<{ staff_id: string; lat: string; lng: string; heading: number | null; speed_kmh: string | null; recorded_at: Date }>(
    `SELECT DISTINCT ON (staff_id) staff_id, lat, lng, heading, speed_kmh, recorded_at FROM shop_driver_positions
      WHERE staff_id = ANY($1::uuid[]) AND recorded_at > now() - make_interval(mins => $2) ORDER BY staff_id, recorded_at DESC`,
    [[...new Set(live.map((o) => o.staff_id))], POSITION_FRESH_MINUTES],
  );
  const where = new Map(rows.map((r) => [r.staff_id, r]));
  await Promise.all(
    live.map(async (o) => {
      const p = where.get(o.staff_id!);
      if (!p) return;
      const position = { lat: Number(p.lat), lng: Number(p.lng), heading: p.heading, speedKmh: p.speed_kmh === null ? null : Number(p.speed_kmh), at: p.recorded_at.toISOString() };
      const pin = pinOf(o.address);
      const km = pin ? distanceKm(position, pin) : null;
      const etaMin = pin && km !== null ? await liveMinutes(o.id, position, pin, km) : null;
      out.set(o.id, { position, km, etaMin, eta: etaMin === null ? null : new Date(Date.now() + etaMin * 60_000).toISOString() });
    }),
  );
  return out;
}

// ---------------------------------------------------------------- running late (after delivery 8)

/** SQL: the latest time an order's (alias o) customer was given (as shopOrderDue): a delivery now's range end, or its window's end */
export const ORDER_DUE_SQL = `(CASE WHEN o.delivery_type = 'now' THEN o.created_at + make_interval(mins => COALESCE(o.eta_max, 60))
  ELSE (o.delivery_day + (CASE o.delivery_slot ${SHOP_SLOTS.map((s) => `WHEN '${s.id}' THEN time '${s.to}'`).join(" ")} ELSE time '${SHOP_SLOTS[0].to}' END)) AT TIME ZONE 'Asia/Qatar' END)`;
/** SQL: an order (alias o) running late now (as shopOrderLate): open, not with a visit, SHOP_LATE_AFTER_MINUTES past its due time */
export const SHOP_LATE_SQL = `(o.status IN ('placed', 'confirmed', 'packed', 'out_for_delivery') AND o.delivery_type <> 'visit'
  AND ${ORDER_DUE_SQL} + interval '${SHOP_LATE_AFTER_MINUTES} minutes' <= now())`;

/** Where a late order is, for its shop's notice */
function lateState(o: { status: string; staff_id: string | null; driver_id: string | null; picked_up_at: Date | null }, driver: { en: string; ar: string } | null) {
  const d = driver ?? { en: "its driver", ar: "سائقه" };
  if (o.status === "placed") return { en: "it's still waiting to be accepted", ar: "ما زال بانتظار القبول" };
  if (o.status === "confirmed") return { en: "it's still being prepared", ar: "ما زال قيد التجهيز" };
  if (o.status === "out_for_delivery") return { en: `${d.en} is on the way with it`, ar: `${d.ar} في الطريق به` };
  if (o.picked_up_at) return { en: `${d.en} has picked it up`, ar: `استلمه ${d.ar}` };
  if (o.staff_id || o.driver_id) return { en: `it's ready, waiting for ${d.en}`, ar: `جاهز بانتظار ${d.ar}` };
  return { en: "it's ready for pickup with no driver", ar: "جاهز للاستلام دون سائق" };
}
const arMinutes = (n: number) => `${n} ${n >= 3 && n <= 10 ? "دقائق" : "دقيقة"}`;

/**
 * The job shop-late-orders (inside its transaction): every order that has just started running late is told once to its
 * customer (shop_late: the new arrival time once its driver has it, from the driver's position when there's one) and to
 * its shop's company (shop_late: how late, and where it is). An order more than a day late (the jobs were off) is only
 * marked. -> { told, quiet }
 */
export async function alertLateOrders(tx: Queryable, now = new Date()) {
  const { rows } = await tx.query<{
    id: string;
    ref: string;
    member_id: string;
    status: string;
    delivery_type: string;
    day: string;
    slot: string | null;
    created_at: Date;
    eta_max: number | null;
    out_at: Date | null;
    picked_up_at: Date | null;
    staff_id: string | null;
    driver_id: string | null;
    address: Record<string, unknown> | null;
    driver: string | null;
    driver_ar: string | null;
  }>(
    `SELECT o.id, o.ref, o.member_id, o.status, o.delivery_type, to_char(o.delivery_day, 'YYYY-MM-DD') AS day, o.delivery_slot AS slot, o.created_at,
            o.eta_max, o.out_at, o.picked_up_at, o.staff_id, o.driver_id, o.address, COALESCE(s.name, d.name) AS driver, s.name_ar AS driver_ar
       FROM shop_orders o LEFT JOIN company_staff s ON s.id = o.staff_id LEFT JOIN shop_drivers d ON d.id = o.driver_id
      WHERE o.late_at IS NULL AND ${SHOP_LATE_SQL} AND ${SHOP_SEES}
      ORDER BY o.created_at
      LIMIT 200
      FOR UPDATE OF o SKIP LOCKED`,
  );
  const live = await liveDeliveries(tx, rows);
  let told = 0;
  let quiet = 0;
  for (const o of rows) {
    await tx.query(`UPDATE shop_orders SET late_at = now() WHERE id = $1`, [o.id]);
    const due = shopOrderDue({ deliveryType: o.delivery_type, day: o.day, slot: o.slot, placedAt: o.created_at, etaMax: o.eta_max });
    const minutes = due ? Math.max(SHOP_LATE_AFTER_MINUTES, Math.floor((now.getTime() - due.getTime()) / 60_000)) : SHOP_LATE_AFTER_MINUTES;
    if (minutes > 24 * 60) {
      quiet++;
      continue;
    }
    const driver = o.driver ? { en: o.driver, ar: o.driver_ar || o.driver } : null;
    // The customer: the new arrival time once its driver has it (the driver's position, else the estimate)
    let at: { en: string; ar: string } | undefined;
    if (o.status === "out_for_delivery" || (o.status === "packed" && o.picked_up_at)) {
      const t = trackOrder({ status: o.status, deliveryType: o.delivery_type, day: o.day, slot: o.slot, outAt: o.out_at, deliveredAt: null, placedAt: o.created_at, etaMax: o.eta_max }, now);
      const eta = new Date(live.get(o.id)?.eta ?? (t.phase === "driving" && t.eta ? t.eta : now.getTime() + 15 * 60_000));
      at = { en: clockText(eta, "en"), ar: clockText(eta, "ar") };
    }
    await noticeShopCustomer(tx, o.member_id, "shop_late", { ref: o.ref, at, driver: driver ?? undefined }, o.id);
    const where = lateState(o, driver);
    await noticeShopCompany(tx, "shop_late", o, {
      en: `${minutes} minutes past the time the customer was given: ${where.en}`,
      ar: `متأخر ${arMinutes(minutes)} عن الموعد المعطى للعميل: ${where.ar}`,
    });
    told++;
  }
  return { told, quiet };
}

/** The live delivery of the orders' rows (SHOP_ORDER_SELECT) */
export const liveOfRows = (q: Queryable, rows: ShopOrderRow[]) =>
  liveDeliveries(
    q,
    rows.map((r) => ({ id: r.id, status: r.status, delivery_type: r.delivery_type, staff_id: r.staff_id, picked_up_at: r.picked_up_at, address: r.address })),
  );

/**
 * Cancels an order inside a transaction: the stock goes back, an online payment is refunded (on delivery: void), and
 * the timeline says who and why. The customer may until it's packed, Cleany's company (rejecting it) until it's packed,
 * Cleany's team until it's delivered (TOO_LATE). Its team member and Cleany's company are told (not who did it).
 */
export async function cancelShopOrder(tx: Queryable, id: string, by: ShopActor & { memberId?: string }, reason: string | null) {
  const { rows } = await tx.query<{ id: string; ref: string; member_id: string; status: string; payment_status: string; pay_method: string; staff_id: string | null; delivery_day: string; delivery_slot: string | null; delivery_type: string; picked_up_at: Date | null; total: string }>(
    `SELECT id, ref, member_id, status, payment_status, pay_method, staff_id, to_char(delivery_day, 'YYYY-MM-DD') AS delivery_day, delivery_slot, delivery_type, picked_up_at, total
       FROM shop_orders WHERE id = $1 ${by.memberId ? "AND member_id = $2" : ""} FOR UPDATE`,
    by.memberId ? [id, by.memberId] : [id],
  );
  const o = rows[0];
  if (!o) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  const allowed = by.type === "customer" ? customerCanCancel(o.status) : by.type === "company" ? companyCanReject(o.status, Boolean(o.picked_up_at)) : teamCanCancel(o.status);
  if (o.status === "cancelled") throw new AppError("ALREADY_CANCELLED", "This order is already cancelled");
  if (!allowed)
    throw new AppError(
      "TOO_LATE",
      by.type === "customer"
          ? "It's packed already, so it can't be cancelled"
          : by.type === "company"
            ? "It's picked up already, so it can't be rejected"
            : "A delivered order can't be cancelled",
    );
  const items = await tx.query<{ product_id: string; qty: number }>(`SELECT product_id, qty FROM shop_order_items WHERE order_id = $1`, [o.id]);
  for (const i of items.rows) await moveStock(tx, i.product_id, i.qty, "cancel", { orderId: o.id, userId: by.type === "admin" ? by.id : null });
  const payment = paymentOnCancel(o.payment_status);
  await tx.query(`UPDATE shop_orders SET status = 'cancelled', payment_status = $2, cancelled_at = now(), cancelled_by = $3, cancel_reason = $4 WHERE id = $1`, [
    o.id,
    payment,
    by.type === "staff" ? "company" : by.type,
    reason,
  ]);
  await tx.query(`INSERT INTO shop_order_events (order_id, kind, status, note, actor_type, actor_id) VALUES ($1, 'status', 'cancelled', $2, $3, $4)`, [o.id, reason, actorType(by), by.id]);
  // After delivery 8: a request to deliver it without the photo ends with it
  await withdrawNoPhoto(tx, o.id, "cancelled", by);
  if (payment !== o.payment_status) await tx.query(`INSERT INTO shop_order_events (order_id, kind, status, actor_type, actor_id) VALUES ($1, 'payment', $2, $3, $4)`, [o.id, payment, actorType(by), by.id]);
  // Mart delivery 8: waiting for its card payment, the shop never saw it: nobody else to tell
  if (o.payment_status === "pending") {
    await tx.query(`UPDATE shop_payments SET status = 'cancelled' WHERE order_id = $1 AND status = 'pending'`, [o.id]);
    return { id: o.id, ref: o.ref, memberId: o.member_id, refund: false, refundId: null as string | null };
  }
  // Its order fee goes back to the shop's wallet
  await refundShopFee(tx, o.id);
  // Paid by card: all of it back to the card (sent once this is saved: runRefunds)
  const refundId = payment === "refunded" && o.pay_method === "online" ? await queueRefund(tx, { orderId: o.id, amount: Number(o.total), reason: "cancelled" }) : null;
  if (o.staff_id && !(by.type === "staff" && by.id === o.staff_id)) await noticeShopStaff(tx, o.staff_id, "delivery_cancelled", { id: o.id, ref: o.ref, day: o.delivery_day, slot: o.delivery_slot, type: o.delivery_type });
  if (by.type !== "company") await noticeShopCompany(tx, "shop_cancelled", o);
  return { id: o.id, ref: o.ref, memberId: o.member_id, refund: payment === "refunded", refundId };
}

/**
 * The money of an order delivered without it (P54): recorded later in a transaction, by its team member in the Team app
 * or by Cleany's company. `method`: how the customer paid (cash for now). NOT_DUE when nothing is owed (paid, or not
 * delivered yet: the delivered step takes it then).
 */
export async function collectShopPayment(tx: Queryable, id: string, by: ShopActor, method: "cash" | "card_on_delivery" = "cash") {
  const { rows } = await tx.query<{ id: string; ref: string; status: string; payment_status: string; pay_method: string }>(
    `SELECT id, ref, status, payment_status, pay_method FROM shop_orders WHERE id = $1 FOR UPDATE`,
    [id],
  );
  const o = rows[0];
  if (!o) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  if (!canCollectLater({ status: o.status, payment: { method: o.pay_method, status: o.payment_status } })) throw new AppError("NOT_DUE", "Nothing is owed on this order now");
  await tx.query(`UPDATE shop_orders SET payment_status = 'collected', pay_method = $2 WHERE id = $1`, [o.id, method]);
  await tx.query(`INSERT INTO shop_order_events (order_id, kind, status, actor_type, actor_id) VALUES ($1, 'payment', 'collected', $2, $3)`, [o.id, actorType(by), by.id]);
  return { id: o.id, ref: o.ref };
}

/**
 * Orders coming with a visit (the job "shop-visit-orders"): a rescheduled visit takes its order with it; a cancelled
 * one (or one the company couldn't do) sends it out in the next day's first open window, still free, and the
 * customer is told. Returns how many moved.
 */
export async function followVisits(tx: Queryable, now = new Date()) {
  await tx.query(
    `UPDATE shop_orders o SET delivery_day = (b.start_at AT TIME ZONE 'Asia/Qatar')::date FROM bookings b
      WHERE o.booking_id = b.id AND o.delivery_type = 'visit' AND o.status NOT IN ('delivered', 'cancelled')
        AND b.status NOT IN ('cancelled', 'unable') AND b.start_at IS NOT NULL AND o.delivery_day <> (b.start_at AT TIME ZONE 'Asia/Qatar')::date`,
  );
  const { rows } = await tx.query<{ id: string; ref: string; member_id: string; store_key: string }>(
    `SELECT o.id, o.ref, o.member_id, o.store_key FROM shop_orders o LEFT JOIN bookings b ON b.id = o.booking_id
      WHERE o.delivery_type = 'visit' AND o.status NOT IN ('delivered', 'cancelled') AND (b.id IS NULL OR b.status IN ('cancelled', 'unable'))
      FOR UPDATE OF o`,
  );
  if (!rows.length) return { moved: 0 };
  const today = qatarDay(now);
  let moved = 0;
  for (const o of rows) {
    const settings = await shopSettings(tx, o.store_key);
    const taken = await takenWindows(tx, today, addDays(today, 14), o.store_key);
    const to = nextDayWindow({ now, settings: { ...settings, capacity: 0 }, taken, after: today });
    if (!to) continue;
    await tx.query(`UPDATE shop_orders SET delivery_type = 'window', delivery_day = $2, delivery_slot = $3 WHERE id = $1`, [o.id, to.day, to.slot]);
    const when = windowLabel(to.day, to.slot);
    await tx.query(`INSERT INTO shop_order_events (order_id, kind, note, actor_type) VALUES ($1, 'moved', $2, 'system')`, [o.id, `The visit was cancelled: ${when.en}`]);
    await noticeShopCustomer(tx, o.member_id, "shop_moved", { ref: o.ref, when }, o.id);
    // It needs a driver now (the visit's team was bringing it)
    await noticeShopCompany(tx, "shop_moved", o, when);
    moved++;
  }
  return { moved };
}
