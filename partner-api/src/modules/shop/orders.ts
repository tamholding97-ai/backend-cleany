import { z } from "zod";
import { canCollectLater, companyCanReject, SHOP_ORDER_TABS, SHOP_SLOTS, shopOrderTab, windowLabel, type ShopOrderTab } from "@cleany/rules/shop";
import { hoursOn, qatarTime } from "@cleany/rules/team";
import { bookingFileFor, fileResponse, type BookingFile } from "@cleany/server/booking-files";
import {
  acceptShopOrder,
  collectShopPayment,
  cancelShopOrder,
  noticeShopCustomer,
  noticeShopStaff,
  presentShopOrder,
  SHOP_ORDER_SELECT,
  shopDeliveryPhotos,
  shopOrderEvents,
  shopOrderItems,
  type ShopOrderRow,
} from "@cleany/server/shop";
import { availabilityInputs } from "@cleany/server/team";
import { env } from "@/config/env";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { getPrivate } from "@/lib/storage";
import { parseBody, parseQuery, route } from "@/middleware/route";

// Cleany Shop's orders, run by Cleany's own company in the Team app (its owners and managers; CLEANY_ONLY for a
// partner): new orders wait to be accepted (or rejected with a reason: the stock goes back, anything paid is refunded),
// then each delivery is given to one of its team members, who sign in to the Team app with their employee ID. An
// order coming with the customer's visit goes with the visit's team. The shared steps are in
// packages/server/src/shop.ts; the rules in @cleany/rules/shop.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const UUID = /^[0-9a-f-]{36}$/i;
const notFound = () => new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
const cleanyOnly = { cleanyOnly: true } as const;

const TAB_SQL: Record<ShopOrderTab, string> = {
  new: "o.status = 'placed'",
  current: "o.status IN ('confirmed', 'packed', 'out_for_delivery')",
  past: "o.status IN ('delivered', 'cancelled')",
};
// New: the oldest first (first come, first accepted); current: the soonest delivery first; past: the latest first
const ORDER_SQL: Record<ShopOrderTab, string> = {
  new: "o.created_at",
  current: "o.delivery_day, o.delivery_slot NULLS FIRST, o.created_at",
  past: "COALESCE(o.delivered_at, o.cancelled_at, o.created_at) DESC",
};

const listQuery = z.object({
  tab: z.preprocess(blank, z.enum(SHOP_ORDER_TABS).default("new")),
  /** CS-2026-0141, the customer's name or phone */
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  /** The delivery day (YYYY-MM-DD) */
  day: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(50).default(20)),
});

/** An order in the lists: who, where, when, how much, and who delivers it (`driver`: the team member) */
function row(r: ShopOrderRow) {
  const o = presentShopOrder(r);
  return {
    id: o.id,
    ref: o.ref,
    status: o.status,
    tab: shopOrderTab(o.status),
    // The number to call for this order: the one the customer gave for it, or their own
    customer: { name: o.customer.name, phone: o.contactPhone || o.customer.phone },
    area: o.address.area,
    delivery: o.delivery,
    itemCount: o.itemCount,
    total: o.total,
    payment: o.payment,
    driver: o.staff,
    createdAt: o.createdAt,
  };
}

// GET /api/v1/shop/orders?tab=new|current|past&q&day&page&pageSize -> { orders, counts: { new, current, past }, total, page, pageSize, pages }
export const listRoute = route(
  async ({ req }) => {
    const q = parseQuery(req, listQuery);
    const like = q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const where = `($1::text IS NULL OR o.ref ILIKE $1 OR m.name ILIKE $1 OR m.phone ILIKE $1 OR o.contact_phone ILIKE $1) AND ($2::date IS NULL OR o.delivery_day = $2::date)`;
    const values = [like, q.day ?? null];
    const [rows, counts] = await Promise.all([
      queryRows<ShopOrderRow>(`${SHOP_ORDER_SELECT} WHERE ${where} AND ${TAB_SQL[q.tab]} ORDER BY ${ORDER_SQL[q.tab]} LIMIT $3 OFFSET $4`, [...values, q.pageSize, (q.page - 1) * q.pageSize]),
      queryOne<Record<ShopOrderTab, number>>(
        `SELECT ${SHOP_ORDER_TABS.map((t) => `count(*) FILTER (WHERE ${TAB_SQL[t]})::int AS ${t}`).join(", ")} FROM shop_orders o JOIN members m ON m.id = o.member_id WHERE ${where}`,
        values,
      ),
    ]);
    const n = { new: counts?.new ?? 0, current: counts?.current ?? 0, past: counts?.past ?? 0 };
    return ok({ orders: rows.map(row), counts: n, total: n[q.tab], page: q.page, pageSize: q.pageSize, pages: Math.max(1, Math.ceil(n[q.tab] / q.pageSize)) });
  },
  { ...cleanyOnly, empty: { orders: [], counts: { new: 0, current: 0, past: 0 }, total: 0, page: 1, pageSize: 20, pages: 1 } },
);

/** The products' photos (WebP: small, medium, large) */
export async function productPhotos(ids: string[]) {
  const out = new Map<string, { small: string | null; medium: string | null; large: string | null }>();
  if (!ids.length) return out;
  const base = env().MEDIA_BASE_URL.replace(/\/$/, "");
  const rows = await queryRows<{ owner_id: string; variants: Record<string, { key: string }> }>(
    `SELECT DISTINCT ON (owner_id) owner_id, variants FROM attachments
      WHERE owner_type = 'shop_product' AND purpose = 'photo' AND owner_id = ANY($1::uuid[]) AND status = 'active' AND storage <> 'private_local'
      ORDER BY owner_id, sort_order, created_at`,
    [ids],
  );
  for (const r of rows) {
    const url = (name: string) => (r.variants[name] ? `${base}/${r.variants[name].key}` : null);
    out.set(r.owner_id, { small: url("small"), medium: url("medium"), large: url("large") });
  }
  return out;
}

const canAssign = (o: { status: string; delivery: { type: string } }) => o.delivery.type !== "visit" && (o.status === "confirmed" || o.status === "packed");

/** The order with its items, the address, the timeline and what can be done now */
async function detail(id: string) {
  const r = UUID.test(id) ? await queryOne<ShopOrderRow>(`${SHOP_ORDER_SELECT} WHERE o.id = $1`, [id]) : null;
  if (!r) throw notFound();
  const [items, events, delivered] = await Promise.all([shopOrderItems(db, [r.id]), shopOrderEvents(db, r.id), shopDeliveryPhotos(db, r.id)]);
  const list = items.get(r.id) ?? [];
  const photos = await productPhotos(list.map((i) => i.productId));
  const o = presentShopOrder(r);
  const base = row(r);
  return {
    ...base,
    customer: { ...base.customer, email: o.customer.email },
    address: o.address,
    notes: o.notes,
    items: list.map((i) => ({ ...i, photo: photos.get(i.productId) ?? null })),
    subtotal: o.subtotal,
    fee: o.fee,
    total: o.total,
    times: o.times,
    cancel: o.cancel,
    /** The photos the driver (or the visit's team) took when it was delivered */
    deliveryPhotos: delivered.map((f: BookingFile) => ({ ...f, url: `/api/v1/shop/orders/${r.id}/files/${f.id}` })),
    events,
    can: { accept: o.status === "placed", reject: companyCanReject(o.status), assign: canAssign(o), collect: canCollectLater(o) },
  };
}

// GET /api/v1/shop/orders/:id -> the order (items with photos, the address, the timeline `events`, `can`)
export const detailRoute = route<{ id: string }>(async ({ params }) => ok(await detail(params.id)), cleanyOnly);

// POST /api/v1/shop/orders/:id/accept -> the order (confirmed; the customer is told) · WRONG_STEP once it isn't new
export const acceptRoute = route<{ id: string }>(async ({ params, user }) => {
  if (!UUID.test(params.id)) throw notFound();
  await withTransaction((tx) => acceptShopOrder(tx, params.id, { type: "company", id: user.id }));
  return ok(await detail(params.id));
}, cleanyOnly);

export const rejectBody = z.object({
  /** Shown to the customer with the cancellation */
  reason: z.string().trim().min(1, "Write why").max(500),
});

// POST /api/v1/shop/orders/:id/reject { reason } -> the order (cancelled: the stock goes back, anything paid is refunded,
// the customer is told why) · TOO_LATE once it's picked up
export const rejectRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, rejectBody);
  if (!UUID.test(params.id)) throw notFound();
  await withTransaction(async (tx) => {
    const c = await cancelShopOrder(tx, params.id, { type: "company", id: user.id }, b.reason);
    await noticeShopCustomer(tx, c.memberId, "shop_cancelled", { ref: c.ref, refund: c.refund, reason: b.reason }, c.id);
  });
  return ok(await detail(params.id));
}, cleanyOnly);

/** The order's delivery window, for giving it to someone (VISIT_DELIVERY: the visit's team brings it) */
async function deliveryOf(id: string) {
  const r = UUID.test(id)
    ? await queryOne<{ id: string; status: string; delivery_type: string; day: string; slot: string | null; staff_id: string | null }>(
        `SELECT id, status, delivery_type, to_char(delivery_day, 'YYYY-MM-DD') AS day, delivery_slot AS slot, staff_id FROM shop_orders WHERE id = $1`,
        [id],
      )
    : null;
  if (!r) throw notFound();
  const slot = SHOP_SLOTS.find((s) => s.id === r.slot);
  if (r.delivery_type === "visit" || !slot) throw new AppError("VISIT_DELIVERY", "This order comes with the customer's visit: the visit's team brings it");
  return { ...r, window: slot };
}

// GET /api/v1/shop/orders/:id/candidates -> { window: { day, slot, label }, members: [{ id, name, nameAr, jobTitle, phone,
// onShift, jobs, deliveries, appLogin, current }] } (anyone active can be chosen; the hints say who suits)
export const candidatesRoute = route<{ id: string }>(
  async ({ params, user }) => {
    const o = await deliveryOf(params.id);
    const start = qatarTime(o.day, o.window.from);
    const end = qatarTime(o.day, o.window.to);
    const [inputs, staff, deliveries] = await Promise.all([
      availabilityInputs(db, user.companyId, start, end),
      queryRows<{ id: string; name: string; name_ar: string; job_title: string; job_title_ar: string; phone: string | null; app: boolean; login_id: string | null }>(
        `SELECT id, name, name_ar, job_title, job_title_ar, phone, login_id, (login_enabled AND login_id IS NOT NULL) AS app FROM company_staff WHERE company_id = $1 AND status = 'active' ORDER BY name`,
        [user.companyId],
      ),
      queryRows<{ staff_id: string; n: number }>(
        `SELECT staff_id, count(*)::int AS n FROM shop_orders
          WHERE staff_id IS NOT NULL AND id <> $1 AND delivery_day = $2::date AND delivery_slot = $3 AND status IN ('confirmed', 'packed', 'out_for_delivery')
          GROUP BY staff_id`,
        [o.id, o.day, o.slot],
      ),
    ]);
    const members = new Map(inputs.members.map((m) => [m.id, m]));
    const taken = new Map(deliveries.map((d) => [d.staff_id, d.n]));
    const list = staff.map((s) => {
      const m = members.get(s.id);
      const hours = m ? hoursOn(m, o.day) : null;
      return {
        id: s.id,
        /** The Team app ID (E1001), for the driver search; null until a login is given */
        employeeId: s.login_id,
        name: s.name,
        nameAr: s.name_ar || null,
        jobTitle: s.job_title || null,
        jobTitleAr: s.job_title_ar || null,
        phone: s.phone,
        // Works that day at some time of the window
        onShift: Boolean(hours && hours.from < o.window.to && hours.to > o.window.from),
        // Their jobs and site visits during the window, and the deliveries they already have in it
        jobs: inputs.busy.filter((b) => b.staffId === s.id && b.start < end && b.end > start).length,
        deliveries: taken.get(s.id) ?? 0,
        // Can sign in to the Team app (to see the delivery there)
        appLogin: s.app,
        current: s.id === o.staff_id,
      };
    });
    list.sort((a, b) => Number(b.onShift) - Number(a.onShift) || a.jobs - b.jobs || a.deliveries - b.deliveries || a.name.localeCompare(b.name));
    return ok({ window: { day: o.day, slot: o.slot, label: windowLabel(o.day, o.slot) }, members: list });
  },
  { ...cleanyOnly, empty: { window: null, members: [] } },
);

export const assignBody = z.object({ staffId: z.string().uuid() });

// POST /api/v1/shop/orders/:id/assign { staffId } -> the order (the team member is told in the Team app; one it was
// taken from too) · WRONG_STEP (not accepted yet, or on its way) · VISIT_DELIVERY · STAFF_NOT_FOUND
export const assignRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, assignBody);
  await deliveryOf(params.id);
  await withTransaction(async (tx) => {
    const { rows } = await tx.query<{ id: string; ref: string; status: string; day: string; slot: string | null; staff_id: string | null }>(
      `SELECT id, ref, status, to_char(delivery_day, 'YYYY-MM-DD') AS day, delivery_slot AS slot, staff_id FROM shop_orders WHERE id = $1 FOR UPDATE`,
      [params.id],
    );
    const o = rows[0];
    if (!o) throw notFound();
    if (o.status === "placed") throw new AppError("WRONG_STEP", "Accept the order first");
    if (o.status !== "confirmed" && o.status !== "packed") throw new AppError("WRONG_STEP", "It's on its way or done: its driver can't change now");
    const s = await queryOne<{ id: string; name: string }>(`SELECT id, name FROM company_staff WHERE id = $1 AND company_id = $2 AND status = 'active'`, [b.staffId, user.companyId], tx);
    if (!s) throw new AppError("STAFF_NOT_FOUND", "This team member doesn't exist");
    if (o.staff_id === s.id) return;
    await tx.query(`UPDATE shop_orders SET staff_id = $2 WHERE id = $1`, [o.id, s.id]);
    await tx.query(`INSERT INTO shop_order_events (order_id, kind, note, actor_type, actor_id) VALUES ($1, 'driver', $2, 'company_user', $3)`, [o.id, s.name, user.id]);
    await noticeShopStaff(tx, s.id, "delivery_assigned", o);
    if (o.staff_id) await noticeShopStaff(tx, o.staff_id, "delivery_removed", o);
  });
  return ok(await detail(params.id));
}, cleanyOnly);

export const paymentBody = z.object({ method: z.enum(["cash", "card_on_delivery"]).default("cash") });

// POST /api/v1/shop/orders/:id/payment { method? } -> the order (the money of an order delivered without it, P54) · NOT_DUE
export const paymentRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, paymentBody);
  if (!UUID.test(params.id)) throw notFound();
  await withTransaction((tx) => collectShopPayment(tx, params.id, { type: "company", id: user.id }, b.method));
  return ok(await detail(params.id));
}, cleanyOnly);

// GET /api/v1/shop/orders/:id/files/:fileId -> a photo taken when it was delivered
export const fileRoute = route<{ id: string; fileId: string }>(async ({ params }) => {
  if (!UUID.test(params.id)) throw notFound();
  const file = await bookingFileFor(db, params.id, params.fileId, "shop_order");
  const body = await getPrivate(file.storage_key);
  if (!body) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
  return fileResponse(file, body);
}, cleanyOnly);
