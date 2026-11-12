import { nextDayWindow, paymentOnCancel, readShopSettings, shopNotice, trackOrder, windowLabel, type ShopSettings } from "@cleany/rules/shop";
import { addDays, qatarDay } from "@cleany/rules/team";
import type { Queryable } from "./db";
import { AppError } from "./errors";

// Cleany Shop's orders, shared by the App API (the customer's orders, cancelling until packed) and the Dashboard API
// (Cleany Shop -> Shop orders). The rules are @cleany/rules/shop.

export async function shopSettings(q: Queryable): Promise<ShopSettings> {
  const { rows } = await q.query<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'shop'`);
  return readShopSettings(rows[0]?.value ?? null);
}

/** The Shop's on/off switch (Customer app -> Home & pop-up; missing counts as on) */
export async function shopOpen(q: Queryable) {
  const { rows } = await q.query<{ on: boolean | null }>(`SELECT (value->'shop'->>'enabled')::boolean AS on FROM platform_settings WHERE key = 'app_home'`);
  return rows[0]?.on !== false;
}

/** Orders per window from `from` to `to` ("2026-11-20|w14" -> n), for the windows' capacity */
export async function takenWindows(q: Queryable, from: string, to: string) {
  const { rows } = await q.query<{ day: string; slot: string; n: string }>(
    `SELECT to_char(delivery_day, 'YYYY-MM-DD') AS day, delivery_slot AS slot, count(*) AS n FROM shop_orders
      WHERE status <> 'cancelled' AND delivery_slot IS NOT NULL AND delivery_day BETWEEN $1::date AND $2::date GROUP BY 1, 2`,
    [from, to],
  );
  return new Map(rows.map((r) => [`${r.day}|${r.slot}`, Number(r.n)]));
}

/** Changes a product's stock (never below 0: OUT_OF_STOCK) and writes why; returns the new stock */
export async function moveStock(q: Queryable, productId: string, change: number, reason: "order" | "cancel" | "count" | "received" | "damaged", by: { orderId?: string | null; note?: string | null; userId?: string | null } = {}) {
  const { rows } = await q.query<{ stock: number }>(`UPDATE shop_products SET stock = stock + $2 WHERE id = $1 AND stock + $2 >= 0 RETURNING stock`, [productId, change]);
  if (!rows[0]) throw new AppError("OUT_OF_STOCK", "Not enough in stock");
  await q.query(`INSERT INTO shop_stock_moves (product_id, change, stock_after, reason, order_id, note, user_id) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
    productId,
    change,
    rows[0].stock,
    reason,
    by.orderId ?? null,
    by.note ?? null,
    by.userId ?? null,
  ]);
  return rows[0].stock;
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
  driver_id: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  driver_plate: string | null;
  cancel_reason: string | null;
  cancelled_by: string | null;
  packed_at: Date | null;
  out_at: Date | null;
  delivered_at: Date | null;
  cancelled_at: Date | null;
  created_at: Date;
  items: number;
}

export const SHOP_ORDER_SELECT = `
  SELECT o.id, o.ref, o.member_id, m.name AS member_name, m.phone AS member_phone, m.email AS member_email, o.status, o.delivery_type,
         to_char(o.delivery_day, 'YYYY-MM-DD') AS delivery_day, o.delivery_slot, o.booking_id, b.ref AS booking_ref, b.status AS booking_status,
         b.start_at AS visit_start, o.address, o.area_key, ar.name_en AS area_en, ar.name_ar AS area_ar, o.contact_phone, o.notes, o.subtotal, o.fee, o.total,
         o.pay_method, o.payment_status, o.driver_id, d.name AS driver_name, d.phone AS driver_phone, d.van_plate AS driver_plate, o.cancel_reason,
         o.cancelled_by, o.packed_at, o.out_at, o.delivered_at, o.cancelled_at, o.created_at,
         (SELECT COALESCE(sum(i.qty), 0)::int FROM shop_order_items i WHERE i.order_id = o.id) AS items
    FROM shop_orders o
    JOIN members m ON m.id = o.member_id
    LEFT JOIN bookings b ON b.id = o.booking_id
    LEFT JOIN service_areas ar ON ar.key = o.area_key
    LEFT JOIN shop_drivers d ON d.id = o.driver_id`;

const iso = (d: Date | null) => d?.toISOString() ?? null;

/** An order as both sides show it (names in both languages; the App API picks the customer's) */
export function presentShopOrder(r: ShopOrderRow, now = new Date()) {
  return {
    id: r.id,
    ref: r.ref,
    status: r.status,
    delivery: {
      type: r.delivery_type,
      day: r.delivery_day,
      slot: r.delivery_slot,
      label: windowLabel(r.delivery_day, r.delivery_slot),
      visit: r.booking_id ? { id: r.booking_id, ref: r.booking_ref, status: r.booking_status, startAt: iso(r.visit_start) } : null,
    },
    address: { ...r.address, area: r.area_key ? { key: r.area_key, nameEn: r.area_en, nameAr: r.area_ar } : null },
    contactPhone: r.contact_phone,
    notes: r.notes,
    itemCount: r.items,
    subtotal: Number(r.subtotal),
    fee: Number(r.fee),
    total: Number(r.total),
    payment: { method: r.pay_method, status: r.payment_status },
    driver: r.driver_id ? { id: r.driver_id, name: r.driver_name, phone: r.driver_phone, plate: r.driver_plate } : null,
    tracking: trackOrder({ status: r.status, deliveryType: r.delivery_type, day: r.delivery_day, slot: r.delivery_slot, outAt: r.out_at, deliveredAt: r.delivered_at, visitStart: r.visit_start }, now),
    cancel: r.cancelled_at ? { at: iso(r.cancelled_at), by: r.cancelled_by, reason: r.cancel_reason } : null,
    times: { placed: iso(r.created_at), packed: iso(r.packed_at), out: iso(r.out_at), delivered: iso(r.delivered_at), cancelled: iso(r.cancelled_at) },
    customer: { id: r.member_id, name: r.member_name, phone: r.member_phone, email: r.member_email },
    createdAt: r.created_at.toISOString(),
  };
}

export async function shopOrderItems(q: Queryable, orderIds: string[]) {
  const { rows } = await q.query<{ order_id: string; product_id: string; name_en: string; name_ar: string; size_en: string; size_ar: string; price: string; qty: number; total: string }>(
    `SELECT order_id, product_id, name_en, name_ar, size_en, size_ar, price, qty, total FROM shop_order_items WHERE order_id = ANY($1::uuid[]) ORDER BY name_en`,
    [orderIds],
  );
  const out = new Map<string, Array<{ productId: string; nameEn: string; nameAr: string; sizeEn: string; sizeAr: string; price: number; qty: number; total: number }>>();
  for (const r of rows) {
    const list = out.get(r.order_id) ?? [];
    list.push({ productId: r.product_id, nameEn: r.name_en, nameAr: r.name_ar, sizeEn: r.size_en, sizeAr: r.size_ar, price: Number(r.price), qty: r.qty, total: Number(r.total) });
    out.set(r.order_id, list);
  }
  return out;
}

export async function shopOrderEvents(q: Queryable, orderId: string) {
  const { rows } = await q.query<{ id: string; kind: string; status: string | null; note: string | null; actor_type: string; actor_name: string | null; created_at: Date }>(
    `SELECT e.id, e.kind, e.status, e.note, e.actor_type, u.name AS actor_name, e.created_at FROM shop_order_events e
       LEFT JOIN users u ON e.actor_type = 'admin' AND u.id = e.actor_id
      WHERE e.order_id = $1 ORDER BY e.created_at, e.id`,
    [orderId],
  );
  return rows.map((e) => ({ id: e.id, kind: e.kind, status: e.status, note: e.note, by: { type: e.actor_type, name: e.actor_name }, at: e.created_at.toISOString() }));
}

/**
 * Cancels an order inside a transaction: the stock goes back, an online payment is refunded (on delivery: void), and
 * the timeline says who and why. The customer may until it's packed (TOO_LATE), Cleany's team until it's delivered.
 */
export async function cancelShopOrder(tx: Queryable, id: string, by: { type: "customer" | "admin" | "system"; id: string | null; memberId?: string }, reason: string | null) {
  const { rows } = await tx.query<{ id: string; ref: string; member_id: string; status: string; payment_status: string; pay_method: string }>(
    `SELECT id, ref, member_id, status, payment_status, pay_method FROM shop_orders WHERE id = $1 ${by.memberId ? "AND member_id = $2" : ""} FOR UPDATE`,
    by.memberId ? [id, by.memberId] : [id],
  );
  const o = rows[0];
  if (!o) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  const allowed = by.type === "customer" ? o.status === "confirmed" : ["confirmed", "packed", "out_for_delivery"].includes(o.status);
  if (!allowed) throw new AppError("TOO_LATE", o.status === "cancelled" ? "This order is already cancelled" : by.type === "customer" ? "It's packed already, so it can't be cancelled" : "A delivered order can't be cancelled");
  const items = await tx.query<{ product_id: string; qty: number }>(`SELECT product_id, qty FROM shop_order_items WHERE order_id = $1`, [o.id]);
  for (const i of items.rows) await moveStock(tx, i.product_id, i.qty, "cancel", { orderId: o.id, userId: by.type === "admin" ? by.id : null });
  const payment = paymentOnCancel(o.payment_status);
  await tx.query(`UPDATE shop_orders SET status = 'cancelled', payment_status = $2, cancelled_at = now(), cancelled_by = $3, cancel_reason = $4 WHERE id = $1`, [o.id, payment, by.type, reason]);
  await tx.query(`INSERT INTO shop_order_events (order_id, kind, status, note, actor_type, actor_id) VALUES ($1, 'status', 'cancelled', $2, $3, $4)`, [o.id, reason, by.type, by.id]);
  if (payment !== o.payment_status) await tx.query(`INSERT INTO shop_order_events (order_id, kind, status, actor_type, actor_id) VALUES ($1, 'payment', $2, $3, $4)`, [o.id, payment, by.type, by.id]);
  return { id: o.id, ref: o.ref, memberId: o.member_id, refund: payment === "refunded" };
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
  const { rows } = await tx.query<{ id: string; ref: string; member_id: string }>(
    `SELECT o.id, o.ref, o.member_id FROM shop_orders o LEFT JOIN bookings b ON b.id = o.booking_id
      WHERE o.delivery_type = 'visit' AND o.status NOT IN ('delivered', 'cancelled') AND (b.id IS NULL OR b.status IN ('cancelled', 'unable'))
      FOR UPDATE OF o`,
  );
  if (!rows.length) return { moved: 0 };
  const settings = await shopSettings(tx);
  const today = qatarDay(now);
  let moved = 0;
  for (const o of rows) {
    const taken = await takenWindows(tx, today, addDays(today, 14));
    const to = nextDayWindow({ now, settings: { ...settings, capacity: 0 }, taken, after: today });
    if (!to) continue;
    await tx.query(`UPDATE shop_orders SET delivery_type = 'window', delivery_day = $2, delivery_slot = $3 WHERE id = $1`, [o.id, to.day, to.slot]);
    const when = windowLabel(to.day, to.slot);
    await tx.query(`INSERT INTO shop_order_events (order_id, kind, note, actor_type) VALUES ($1, 'moved', $2, 'system')`, [o.id, `The visit was cancelled: ${when.en}`]);
    const n = shopNotice("shop_moved", { ref: o.ref, when });
    await tx.query(`INSERT INTO notifications (member_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
      o.member_id,
      n.kind,
      n.title.en,
      n.title.ar,
      n.body.en,
      n.body.ar,
      JSON.stringify({ shopOrderId: o.id, ref: o.ref }),
    ]);
    moved++;
  }
  return { moved };
}
