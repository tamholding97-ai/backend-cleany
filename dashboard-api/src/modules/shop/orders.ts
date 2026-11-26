import { z } from "zod";
import { paymentOnDeliver, SHOP_NEXT, shopNotice, SLOT_IDS, teamCanCancel, type ShopOrderStatus } from "@cleany/rules/shop";
import { bookingFileFor, fileResponse } from "@cleany/server/booking-files";
import { liveTicket } from "@cleany/server/live";
import { orderCardPayment, runRefunds } from "@cleany/server/payments";
import { orderReturns, orderReturnSummaries } from "@cleany/server/returns";
import { decideNoPhoto, noPhotoRequest } from "@cleany/server/shop-no-photo";
import {
  acceptShopOrder,
  cancelShopOrder,
  liveOfRows,
  noticeShopStaff,
  presentShopOrder,
  SHOP_ORDER_SELECT,
  SHOP_SEES,
  shopDeliveryPhotos,
  shopOrderEvents,
  shopOrderItems,
  type ShopOrderRow,
} from "@cleany/server/shop";
import { env } from "@/config/env";
import { audit } from "@/lib/audit";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { payments } from "@/lib/payments";
import { ok } from "@/lib/response";
import { getPrivate } from "@/lib/storage";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { notifyMember } from "@/modules/notifications/notifications.service";

// Cleany Shop -> Shop orders (shopOrders.manage): by delivery day and window, each moved on one step at a time
// (accepted → packed → out for delivery with a driver → delivered, cash or card collected), or cancelled with the stock
// back and an online payment refunded. Orders coming with a visit show the visit, so the team takes them. Cleany's own
// company runs the same orders in the Team app (it accepts them and gives each delivery to a team member: `staff`).
// The customer is told when it's accepted, on its way and delivered (the app's bell, push and email; Mart step 4: not
// when it's ready). Every shop's orders are here (C170: `store` filters them); a partner shop's company runs its own in
// its dashboard and the Team app (accept or reject, ready for pickup, its driver; the driver's steps, the delivery
// photo, a failed delivery), and the order's `stage`, `stages`, `failed`, `proof` and `live` show where it is.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const UUID = /^[0-9a-f-]{36}$/i;

const TAB_SQL = {
  to_accept: "o.status = 'placed'",
  to_pack: "o.status = 'confirmed'",
  to_send: "o.status = 'packed'",
  out: "o.status = 'out_for_delivery'",
  delivered: "o.status = 'delivered'",
  cancelled: "o.status = 'cancelled'",
  all: "true",
} as const;

const listQuery = z.object({
  tab: z.preprocess(blank, z.enum(["to_accept", "to_pack", "to_send", "out", "delivered", "cancelled", "all"]).default("to_accept")),
  /** One shop's orders ("lulu"); none: every shop's */
  store: z.preprocess(blank, z.string().trim().toLowerCase().max(40).optional()),
  /** The delivery day ("2026-11-20") and window */
  day: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  slot: z.preprocess(blank, z.enum([...SLOT_IDS, "visit"]).optional()),
  /** CS-2026-0141, the customer's name, phone or email */
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  memberId: z.preprocess(blank, z.string().uuid().optional()),
  /** online · card_on_delivery · cash */
  payMethod: z.preprocess(blank, z.enum(["online", "card_on_delivery", "cash"]).optional()),
  /** Placed from / to (YYYY-MM-DD, Qatar time) */
  from: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  to: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  /** delivery (soonest first; the default for waiting work, newest for done) · newest · oldest · total */
  sort: z.preprocess(blank, z.enum(["delivery", "newest", "oldest", "total"]).optional()),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(20)),
});

// GET /api/v1/shop/orders?tab=to_accept|to_pack|to_send|out|delivered|cancelled|all&day&slot=w10|w14|w18|visit&q&memberId&payMethod&from&to&sort=delivery|newest|oldest|total&page&pageSize -> { items, total, page, pageSize, counts }
export const listRoute = route(
  async ({ req }) => {
    const q = parseQuery(req, listQuery);
    const like = q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const where = `($1::date IS NULL OR o.delivery_day = $1) AND ($2::text IS NULL OR ($2 = 'visit' AND o.delivery_type = 'visit') OR o.delivery_slot = $2)
                   AND ($3::text IS NULL OR o.ref ILIKE $3 OR m.name ILIKE $3 OR m.phone ILIKE $3 OR m.email ILIKE $3) AND ($4::uuid IS NULL OR o.member_id = $4)
                   AND ($5::text IS NULL OR o.pay_method = $5)
                   AND ($6::date IS NULL OR (o.created_at AT TIME ZONE 'Asia/Qatar')::date >= $6::date)
                   AND ($7::date IS NULL OR (o.created_at AT TIME ZONE 'Asia/Qatar')::date <= $7::date)
                   AND ($10::text IS NULL OR o.store_key = $10)
                   AND ${SHOP_SEES}`;
    const values = [q.day ?? null, q.slot ?? null, like, q.memberId ?? null, q.payMethod ?? null, q.from ?? null, q.to ?? null];
    const store = q.store ?? null;
    // Waiting work: soonest delivery first; done: newest first
    const sort = q.sort ?? (["delivered", "cancelled", "all"].includes(q.tab) ? "newest" : "delivery");
    const order = { delivery: "o.delivery_day, o.delivery_slot NULLS FIRST, o.created_at", newest: "o.created_at DESC", oldest: "o.created_at", total: "o.total DESC, o.created_at DESC" }[sort];
    const [rows, counts] = await Promise.all([
      queryRows<ShopOrderRow>(`${SHOP_ORDER_SELECT} WHERE ${where} AND ${TAB_SQL[q.tab]} ORDER BY ${order} LIMIT $8 OFFSET $9`, [...values, q.pageSize, (q.page - 1) * q.pageSize, store]),
      queryOne<Record<keyof typeof TAB_SQL, string>>(
        `SELECT ${Object.entries(TAB_SQL).map(([k, s]) => `count(*) FILTER (WHERE ${s}) AS ${k}`).join(", ")} FROM shop_orders o JOIN members m ON m.id = o.member_id
          WHERE ${where.replaceAll("$10", "$8")}`,
        [...values, store],
      ),
    ]);
    const n = Object.fromEntries(Object.keys(TAB_SQL).map((k) => [k, Number(counts?.[k as keyof typeof TAB_SQL] ?? 0)])) as Record<keyof typeof TAB_SQL, number>;
    // Mart delivery 7: each order's return state (none · requested · partial · returned)
    const returnsOf = await orderReturnSummaries(db, rows.map((r) => r.id));
    return ok({ items: rows.map((r) => ({ ...presentShopOrder(r), returnState: returnsOf.get(r.id)?.state ?? "none" })), total: n[q.tab], page: q.page, pageSize: q.pageSize, counts: n });
  },
  { permission: "shopOrders.manage" },
);

async function load(id: string) {
  // Mart delivery 8: like the shop, not an order waiting for (or cancelled before) its card payment
  const r = UUID.test(id) ? await queryOne<ShopOrderRow>(`${SHOP_ORDER_SELECT} WHERE o.id = $1 AND ${SHOP_SEES}`, [id]) : null;
  if (!r) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  const [items, events, photos, live, returnsOf, returns, card, asked] = await Promise.all([
    shopOrderItems(db, [r.id]),
    shopOrderEvents(db, r.id),
    shopDeliveryPhotos(db, r.id),
    liveOfRows(db, [r]),
    orderReturnSummaries(db, [r.id]),
    orderReturns(db, r.id),
    orderCardPayment(db, r.id),
    noPhotoRequest(db, r),
  ]);
  const o = presentShopOrder(r);
  const returned = returnsOf.get(r.id);
  return {
    ...o,
    /** Mart delivery 7: none · requested (one under way: `open`) · partial · returned, the money given back, and its returns (`list`, newest first) */
    returns: { state: returned?.state ?? "none", open: returned?.open ?? null, refunded: returned?.refunded ?? 0, list: returns },
    /** Where its driver is now, while it's under way (the Team app; null otherwise) */
    live: live.get(r.id) ?? null,
    items: items.get(r.id) ?? [],
    /** Mart delivery 8: paid by card: { provider, ref, amount, paidAt, refunded, refunds }; null: not by card */
    card,
    // The photos taken when it was delivered (the Team app)
    deliveryPhotos: photos.map((f) => ({ ...f, url: `/api/v1/shop/orders/${r.id}/files/${f.id}` })),
    events,
    next: SHOP_NEXT[o.status as ShopOrderStatus] ?? null,
    canCancel: teamCanCancel(o.status),
    /**
     * After delivery 8: its driver's request to deliver it without the photo, this attempt's (null: none), and whether
     * Cleany's team can decide it now (`canDecideNoPhoto`: waiting; POST …/no-photo)
     */
    photoException: asked,
    canDecideNoPhoto: asked?.status === "pending",
  };
}

// GET /api/v1/shop/orders/:id/files/:fileId -> a photo taken when it was delivered
export const fileRoute = route<{ id: string; fileId: string }>(
  async ({ params }) => {
    if (!UUID.test(params.id)) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
    const file = await bookingFileFor(db, params.id, params.fileId, "shop_order");
    const body = await getPrivate(file.storage_key);
    if (!body) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
    return fileResponse(file, body);
  },
  { permission: "shopOrders.manage" },
);

// GET /api/v1/shop/orders/:id -> the order with its items, timeline (`events`), the next step (`next`: confirmed is
// accepting it) and `canCancel`; `staff`: the team member delivering it (given in the Team app); `deliveryPhotos`
export const detailRoute = route<{ id: string }>(async ({ params }) => ok(await load(params.id)), { permission: "shopOrders.manage" });

const statusBody = z.object({
  /** confirmed: accepting a new order */
  status: z.enum(["confirmed", "packed", "out_for_delivery", "delivered"]),
  /** Out for delivery: who takes it (not for an order coming with a visit, nor one with its team member) */
  driverId: z.string().uuid().optional(),
  /** Delivered, paid on delivery: false when the money couldn't be collected */
  collected: z.boolean().default(true),
  note: z.string().trim().max(500).default(""),
});

const tell = async (memberId: string, kind: Parameters<typeof shopNotice>[0], v: Parameters<typeof shopNotice>[1], data: { shopOrderId: string; ref: string }) => {
  const n = shopNotice(kind, v);
  await notifyMember(memberId, kind, { titleEn: n.title.en, titleAr: n.title.ar, bodyEn: n.body.en, bodyAr: n.body.ar, data }).catch((error) => console.error("[dashboard-api] shop notice", error));
};

// POST /api/v1/shop/orders/:id/status { status: confirmed|packed|out_for_delivery|delivered, driverId?, collected?, note? } -> the order
//   WRONG_STEP: not the next step · DRIVER_REQUIRED · DRIVER_NOT_FOUND
export const statusRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, statusBody);
    const cur = await load(params.id);
    if (SHOP_NEXT[cur.status as ShopOrderStatus] !== b.status) throw new AppError("WRONG_STEP", "This isn't the order's next step. Refresh to see where it stands.");
    const visit = cur.delivery.type === "visit";
    if (b.status === "out_for_delivery" && !visit) {
      if (!b.driverId && !cur.staff) throw new AppError("DRIVER_REQUIRED", "Choose the driver");
      if (b.driverId && !(await queryOne(`SELECT 1 FROM shop_drivers WHERE id = $1 AND is_active AND deleted_at IS NULL`, [b.driverId]))) throw new AppError("DRIVER_NOT_FOUND", "This driver doesn't exist");
    }
    await withTransaction(async (tx) => {
      if (b.status === "confirmed") {
        if ((await acceptShopOrder(tx, cur.id, { type: "admin", id: user.id }, false)).already) throw new AppError("WRONG_STEP", "This order has just changed. Refresh to see where it stands.");
        return;
      }
      const locked = await tx.query<{ status: string; payment_status: string }>(`SELECT status, payment_status FROM shop_orders WHERE id = $1 FOR UPDATE`, [cur.id]);
      if (locked.rows[0]?.status !== cur.status) throw new AppError("WRONG_STEP", "This order has just changed. Refresh to see where it stands.");
      if (b.status === "packed") await tx.query(`UPDATE shop_orders SET status = 'packed', packed_at = now() WHERE id = $1`, [cur.id]);
      if (b.status === "out_for_delivery") {
        await tx.query(`UPDATE shop_orders SET status = 'out_for_delivery', out_at = now(), driver_id = $2 WHERE id = $1`, [cur.id, visit ? null : (b.driverId ?? null)]);
        // 26 November 2026: a driver who is one of Cleany's team members (Delivery & drivers → Team member) gets it in the
        // Team app too, as when the company gives it to them: on their My jobs, picked up, with the usual notice
        const linked = !visit && b.driverId ? (await tx.query<{ staff_id: string | null }>(`SELECT staff_id FROM shop_drivers WHERE id = $1`, [b.driverId])).rows[0]?.staff_id : null;
        if (linked && linked !== cur.staff?.id) {
          const o = (await tx.query<{ id: string; ref: string; day: string; slot: string | null; type: string; staff_id: string | null }>(
            `UPDATE shop_orders SET staff_id = $2, assigned_at = now(), picked_up_at = COALESCE(picked_up_at, now()) WHERE id = $1
             RETURNING id, ref, to_char(delivery_day, 'YYYY-MM-DD') AS day, delivery_slot AS slot, delivery_type AS type, staff_id`,
            [cur.id, linked],
          )).rows[0];
          await noticeShopStaff(tx, linked, "delivery_assigned", o);
          if (cur.staff?.id) await noticeShopStaff(tx, cur.staff.id, "delivery_removed", o);
        }
      }
      if (b.status === "delivered") {
        const pay = b.collected ? paymentOnDeliver(locked.rows[0].payment_status) : locked.rows[0].payment_status;
        await tx.query(`UPDATE shop_orders SET status = 'delivered', delivered_at = now(), payment_status = $2 WHERE id = $1`, [cur.id, pay]);
        if (pay !== locked.rows[0].payment_status) await tx.query(`INSERT INTO shop_order_events (order_id, kind, status, actor_type, actor_id) VALUES ($1, 'payment', $2, 'admin', $3)`, [cur.id, pay, user.id]);
      }
      await tx.query(`INSERT INTO shop_order_events (order_id, kind, status, note, actor_type, actor_id) VALUES ($1, 'status', $2, $3, 'admin', $4)`, [cur.id, b.status, b.note || null, user.id]);
    });
    const data = { shopOrderId: cur.id, ref: cur.ref };
    // Mart step 4: told when it's accepted, on its way and delivered (not when it's ready)
    const kind = ({ confirmed: "shop_accepted", packed: null, out_for_delivery: "shop_out", delivered: "shop_delivered" } as const)[b.status];
    if (kind) await tell(cur.customer.id, kind, { ref: cur.ref, visit }, data);
    await audit(req, user.id, { action: "shop_order.status", entityType: "shop_order", entityId: cur.id, summary: `${cur.ref} → ${b.status}${b.status === "delivered" && !b.collected ? " (not collected)" : ""}` });
    return ok(await load(cur.id));
  },
  { permission: "shopOrders.manage" },
);

const cancelBody = z.object({ reason: z.string().trim().min(1, "Write why").max(500) });

const noPhotoBody = z
  .object({
    decision: z.enum(["approve", "refuse"]),
    /** The driver reads it (needed to refuse) */
    note: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().trim().max(500).optional()),
  })
  .refine((b) => b.decision !== "refuse" || Boolean(b.note), { message: "Write why", path: ["note"] });

// POST /api/v1/shop/orders/:id/no-photo { decision: approve|refuse, note? } -> the order (after delivery 8: Cleany's team
// decides its driver's request to deliver it without the photo, as the shop can; the driver is told) · NO_PHOTO_NOT_ASKED
export const noPhotoRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, noPhotoBody);
    if (!UUID.test(params.id) || !(await queryOne(`SELECT 1 FROM shop_orders o WHERE o.id = $1 AND ${SHOP_SEES}`, [params.id]))) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
    await withTransaction((tx) => decideNoPhoto(tx, { type: "admin", id: user.id }, params.id, { decision: b.decision, note: b.note ?? null }));
    const o = await load(params.id);
    await audit(req, user.id, { action: `shop_order.no_photo_${b.decision}`, entityType: "shop_order", entityId: o.id, summary: [o.ref, b.note].filter(Boolean).join(": ") });
    return ok(o);
  },
  { permission: "shopOrders.manage" },
);

// POST /api/v1/shop/orders/:id/cancel { reason } -> the order (stock back; an online payment refunded) · TOO_LATE once delivered
export const cancelRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, cancelBody);
    if (!UUID.test(params.id)) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
    const c = await withTransaction((tx) => cancelShopOrder(tx, params.id, { type: "admin", id: user.id }, b.reason));
    // Mart delivery 8: paid by card, the money goes back to the card now (else the job tries again)
    await runRefunds(db, payments(), [c.refundId]);
    await tell(c.memberId, "shop_cancelled", { ref: c.ref, refund: c.refund }, { shopOrderId: c.id, ref: c.ref });
    await audit(req, user.id, { action: "shop_order.cancel", entityType: "shop_order", entityId: c.id, summary: `${c.ref}: ${b.reason}` });
    return ok(await load(c.id));
  },
  { permission: "shopOrders.manage" },
);

// GET /api/v1/shop/live -> { url, path, ticket, expiresIn, rooms, events }: a ticket for the live service (Mart step 4), to
// hear every shop order change (`order`) and where the drivers of the deliveries under way are (`position`) · LIVE_OFF
export const liveRoute = route(async ({ user }) => ok(await liveTicket({ secret: env().LIVE_SECRET, url: env().LIVE_URL }, ["cleany"], `admin:${user.id}`)), {
  permission: "shopOrders.manage",
});
