import { z } from "zod";
import { canCollectLater, companyCanReject, nowLabel, SHOP_SLOTS, shopOrderTab, windowLabel } from "@cleany/rules/shop";
import { licenceState } from "@cleany/rules/company-roles";
import { licenceBlocks } from "@cleany/rules/documents";
import { assertLicence } from "@cleany/server/documents";
import { hoursOn, qatarDay, qatarTime } from "@cleany/rules/team";
import { bookingFileFor, fileResponse, type BookingFile } from "@cleany/server/booking-files";
import { liveTicket } from "@cleany/server/live";
import {
  acceptShopOrder,
  collectShopPayment,
  cancelShopOrder,
  liveOfRows,
  noticeShopCustomer,
  noticeShopStaff,
  ORDER_COMPANY_SQL,
  ORDER_DUE_SQL,
  presentShopOrder,
  readyShopOrder,
  SHOP_LATE_SQL,
  SHOP_ORDER_SELECT,
  SHOP_SEES,
  shopDeliveryPhotos,
  shopOrderEvents,
  shopOrderItems,
  type ShopOrderRow,
} from "@cleany/server/shop";
import { orderCardPayment, runRefunds } from "@cleany/server/payments";
import { orderReturns, orderReturnSummaries } from "@cleany/server/returns";
import { complaintStates, orderComplaints } from "@cleany/server/shop-complaints";
import { privateFileHeaders } from "@cleany/server/files";
import { decideNoPhoto, noPhotoRequest } from "@cleany/server/shop-no-photo";
import { availabilityInputs, photoOf, staffPhotos, type StaffPhoto } from "@cleany/server/team";
import type { AuthUser } from "@/modules/auth/auth.types";
import { env } from "@/config/env";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { payments } from "@/lib/payments";
import { getPrivate } from "@/lib/storage";
import { parseBody, parseQuery, route } from "@/middleware/route";

// The Shop's orders of the company's own shops (C170: Cleany's company runs Cleany's shop, a partner its shop, e.g.
// Lulu), in the Team app (its owners and managers; NO_SHOP for a company without a shop). An order is only ever seen by
// the company that runs its shop: new orders wait to be accepted (or rejected with a reason: the stock goes back, anything paid is refunded),
// then each delivery is given to one of its team members, who sign in to the Team app with their employee ID. An
// order coming with the customer's visit goes with the visit's team. The shared steps are in
// packages/server/src/shop.ts; the rules in @cleany/rules/shop.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const UUID = /^[0-9a-f-]{36}$/i;
const notFound = () => new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
const shopOnly = { shopOnly: true } as const;

/** Mart step 5: the branches a login covers (a branch manager's, an orders login's), or null: every branch */
const branchScope = (user: AuthUser) => (user.branchIds.length ? user.branchIds : null);

/** One of the company's own orders, of the login's branches (SHOP_ORDER_NOT_FOUND for another company's or branch's) */
async function ownOrder(id: string, user: AuthUser) {
  const r = UUID.test(id)
    ? await queryOne<{ id: string }>(
        `SELECT o.id FROM shop_orders o JOIN shop_stores ss ON ss.key = o.store_key WHERE o.id = $1 AND ${ORDER_COMPANY_SQL} = $2 AND ${SHOP_SEES} AND ($3::uuid[] IS NULL OR o.branch_id = ANY($3))`,
        [id, user.companyId, branchScope(user)],
      )
    : null;
  if (!r) throw notFound();
  return r.id;
}

// The Team app's tabs (new · current · past) and, Mart step 4, the company dashboard's finer ones inside current:
// preparing (accepted), ready (for pickup, a failed delivery back at the shop too) and out (picked up or on the way).
// After delivery 8: late, the ones running late (10 minutes past the latest time the customer was given), whichever step
const TABS = ["new", "preparing", "ready", "out", "current", "past", "late"] as const;
type Tab = (typeof TABS)[number];
const TAB_SQL: Record<Tab, string> = {
  new: "o.status = 'placed'",
  preparing: "o.status = 'confirmed'",
  ready: "(o.status = 'packed' AND o.picked_up_at IS NULL)",
  out: "(o.status = 'out_for_delivery' OR (o.status = 'packed' AND o.picked_up_at IS NOT NULL))",
  current: "o.status IN ('confirmed', 'packed', 'out_for_delivery')",
  past: "o.status IN ('delivered', 'cancelled')",
  late: SHOP_LATE_SQL,
};
// New: the oldest first (first come, first accepted); under way: the soonest delivery first; past: the latest first
const SOONEST = "o.delivery_day, o.delivery_slot NULLS FIRST, o.created_at";
const ORDER_SQL: Record<Tab, string> = {
  new: "o.created_at",
  preparing: SOONEST,
  ready: SOONEST,
  out: SOONEST,
  current: SOONEST,
  past: "COALESCE(o.delivered_at, o.cancelled_at, o.created_at) DESC",
  // The most late first (the earliest time given to the customer)
  late: `${ORDER_DUE_SQL}, o.created_at`,
};

const listQuery = z.object({
  tab: z.preprocess(blank, z.enum(TABS).default("new")),
  /** CS-2026-0141, the customer's name or phone */
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  /** The delivery day (YYYY-MM-DD) */
  day: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  /** Only this shop's orders (a company with several shops) */
  store: z.preprocess(blank, z.string().trim().toLowerCase().max(40).optional()),
  /** Only the orders going out from this branch (Mart; its id) */
  branch: z.preprocess(blank, z.string().uuid().optional()),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(50).default(20)),
});

type Logos = Map<string, { small: string | null; medium: string | null; large: string | null }>;
/** The shops' logos (WebP: small, medium, large) */
const logosOf = (rows: Array<{ store_id: string }>): Promise<Logos> => photosOf("shop_store", "logo", [...new Set(rows.map((r) => r.store_id))]);

type ReturnsOf = Awaited<ReturnType<typeof orderReturnSummaries>>;

/** The driver's photo's address on this API (after delivery 8) */
const driverPhoto = (photos: Map<string, StaffPhoto> | undefined, staffId: string) => photoOf(photos?.get(staffId), `/api/v1/team/${staffId}/driver/photo`);

/**
 * An order in the lists: who, where, when, how much, and who delivers it (`driver`: the team member; after delivery 8
 * with its `photo`, from `photos`)
 */
function row(r: ShopOrderRow, storeLogos: Logos, returnsOf?: ReturnsOf, photos?: Map<string, StaffPhoto>) {
  const o = presentShopOrder(r);
  const returned = returnsOf?.get(r.id);
  return {
    id: o.id,
    ref: o.ref,
    /** The shop the items come from */
    store: { id: o.store.key, nameEn: o.store.nameEn, nameAr: o.store.nameAr, logo: storeLogos.get(o.store.uuid) ?? null },
    /** The branch it goes out from (Mart; null: the shop has no branches) */
    branch: o.branch,
    status: o.status,
    /** Mart step 4: the finer step (new · accepted · ready · driver_assigned · picked_up · on_the_way · arrived · with_team · delivered · failed · rejected · cancelled) */
    stage: o.stage,
    tab: shopOrderTab(o.status),
    /** The last failed delivery (null: none) */
    failed: o.failed,
    // The number to call for this order: the one the customer gave for it, or their own
    customer: { name: o.customer.name, phone: o.contactPhone || o.customer.phone },
    area: o.address.area,
    delivery: o.delivery,
    itemCount: o.itemCount,
    total: o.total,
    payment: o.payment,
    // After delivery 8: its photo ({ url, updatedAt }: GET it with the same token; null: none)
    driver: o.staff ? { ...o.staff, photo: driverPhoto(photos, o.staff.id) } : null,
    /** Mart delivery 7: none · requested (a return under way: `open`) · partial (some of it refunded) · returned */
    returns: returned ? { state: returned.state, open: returned.open, refunded: returned.refunded } : { state: "none", open: null, refunded: 0 },
    /** After delivery 8: running late (10 minutes past the latest time the customer was given): { minutes, toldAt }; null: not late */
    late: o.late,
    /** After delivery 8: its driver's request to deliver it without the photo (pending: waiting for you · approved · refused · withdrawn; null: none) */
    noPhoto: o.noPhoto,
    createdAt: o.createdAt,
  };
}

// GET /api/v1/shop/orders?tab=new|preparing|ready|out|current|past|late&q&day&store&branch&page&pageSize -> { orders, counts: { new, preparing, ready, out, current, past, late }, total, page, pageSize, pages }
export const listRoute = route(
  async ({ req, user }) => {
    const q = parseQuery(req, listQuery);
    const like = q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    // Mart step 5: a login kept to some branches sees their orders only ($6)
    // Mart delivery 8: never an order waiting for (or cancelled before) its card payment
    const where = `${ORDER_COMPANY_SQL} = $3 AND ${SHOP_SEES} AND ($4::text IS NULL OR o.store_key = $4) AND ($5::uuid IS NULL OR o.branch_id = $5) AND ($6::uuid[] IS NULL OR o.branch_id = ANY($6))
      AND ($1::text IS NULL OR o.ref ILIKE $1 OR m.name ILIKE $1 OR m.phone ILIKE $1 OR o.contact_phone ILIKE $1) AND ($2::date IS NULL OR o.delivery_day = $2::date)`;
    const values = [like, q.day ?? null, user.companyId, q.store ?? null, q.branch ?? null, branchScope(user)];
    const [rows, counts] = await Promise.all([
      queryRows<ShopOrderRow>(`${SHOP_ORDER_SELECT} WHERE ${where} AND ${TAB_SQL[q.tab]} ORDER BY ${ORDER_SQL[q.tab]} LIMIT $7 OFFSET $8`, [...values, q.pageSize, (q.page - 1) * q.pageSize]),
      queryOne<Record<Tab, number>>(
        `SELECT ${TABS.map((t) => `count(*) FILTER (WHERE ${TAB_SQL[t]})::int AS ${t}`).join(", ")}
           FROM shop_orders o JOIN shop_stores ss ON ss.key = o.store_key JOIN members m ON m.id = o.member_id WHERE ${where}`,
        values,
      ),
    ]);
    const n = Object.fromEntries(TABS.map((k) => [k, counts?.[k] ?? 0])) as Record<Tab, number>;
    const [logos, returnsOf, complaints, photos] = await Promise.all([
      logosOf(rows),
      orderReturnSummaries(db, rows.map((r) => r.id)),
      complaintStates(db, rows.map((r) => r.id)),
      staffPhotos(db, rows.map((r) => r.staff_id)),
    ]);
    return ok({
      // After delivery 8: `complaint`: a customer's complaint about it (open · in_review: one under way; resolved; null: none)
      orders: rows.map((r) => ({ ...row(r, logos, returnsOf, photos), complaint: complaints.get(r.id) ?? null })),
      counts: n, total: n[q.tab], page: q.page, pageSize: q.pageSize, pages: Math.max(1, Math.ceil(n[q.tab] / q.pageSize)) });
  },
  { ...shopOnly, empty: { orders: [], counts: { new: 0, preparing: 0, ready: 0, out: 0, current: 0, past: 0, late: 0 }, total: 0, page: 1, pageSize: 20, pages: 1 } },
);

/** The products' photos (WebP: small, medium, large) */
export const productPhotos = (ids: string[]) => photosOf("shop_product", "photo", ids);

/** Pictures of one kind (a product's photo, a shop's logo), by owner */
export async function photosOf(ownerType: string, purpose: string, ids: string[]) {
  const out = new Map<string, { small: string | null; medium: string | null; large: string | null }>();
  if (!ids.length) return out;
  const base = env().MEDIA_BASE_URL.replace(/\/$/, "");
  const rows = await queryRows<{ owner_id: string; variants: Record<string, { key: string }> }>(
    `SELECT DISTINCT ON (owner_id) owner_id, variants FROM attachments
      WHERE owner_type = $2 AND purpose = $3 AND owner_id = ANY($1::uuid[]) AND status = 'active' AND storage <> 'private_local'
      ORDER BY owner_id, sort_order, created_at`,
    [ids, ownerType, purpose],
  );
  for (const r of rows) {
    const url = (name: string) => (r.variants[name] ? `${base}/${r.variants[name].key}` : null);
    out.set(r.owner_id, { small: url("small"), medium: url("medium"), large: url("large") });
  }
  return out;
}

/** A driver can be given (or changed) once it's accepted, until they pick it up; not for an order coming with a visit */
const canAssign = (o: { status: string; delivery: { type: string }; times: { pickedUp: string | null } }) =>
  o.delivery.type !== "visit" && (o.status === "confirmed" || o.status === "packed") && !o.times.pickedUp;

/** The order with its items, the address, the timeline and what can be done now */
async function detail(id: string, user: AuthUser) {
  const r = UUID.test(id)
    ? await queryOne<ShopOrderRow>(`${SHOP_ORDER_SELECT} WHERE o.id = $1 AND ${ORDER_COMPANY_SQL} = $2 AND ${SHOP_SEES} AND ($3::uuid[] IS NULL OR o.branch_id = ANY($3))`, [id, user.companyId, branchScope(user)])
    : null;
  if (!r) throw notFound();
  const logos = await logosOf([r]);
  const [items, events, delivered, live, returnsOf, returns, card, asked, driverPhotos] = await Promise.all([
    shopOrderItems(db, [r.id]),
    shopOrderEvents(db, r.id),
    shopDeliveryPhotos(db, r.id),
    liveOfRows(db, [r]),
    orderReturnSummaries(db, [r.id]),
    orderReturns(db, r.id),
    orderCardPayment(db, r.id),
    noPhotoRequest(db, r),
    staffPhotos(db, [r.staff_id]),
  ]);
  const list = items.get(r.id) ?? [];
  const [photos, complaints] = await Promise.all([
    productPhotos(list.map((i) => i.productId)),
    orderComplaints(db, r.id, (request, photo) => `/api/v1/shop/orders/${r.id}/complaints/${request}/photos/${photo}`),
  ]);
  const o = presentShopOrder(r);
  const base = row(r, logos, returnsOf, driverPhotos);
  return {
    ...base,
    customer: { ...base.customer, email: o.customer.email },
    address: o.address,
    notes: o.notes,
    items: list.map((i) => ({ ...i, photo: photos.get(i.productId) ?? null })),
    /** Mart delivery 8: paid by card: { provider, ref, amount, paidAt, refunded, refunds: [{ amount, reason, status, ref, returnId, at }] }; null: not by card */
    card,
    subtotal: o.subtotal,
    fee: o.fee,
    total: o.total,
    times: o.times,
    /** Mart step 4: the timeline by stage (labels in both languages) */
    stages: o.stages,
    cancel: o.cancel,
    /** Cleany's order fee taken from the wallet when it was accepted (a partner's shop; null: none) */
    orderFee: o.orderFee,
    /** The photos the driver (or the visit's team) took when it was delivered */
    deliveryPhotos: delivered.map((f: BookingFile) => ({ ...f, url: `/api/v1/shop/orders/${r.id}/files/${f.id}` })),
    /** Where the delivery photo was taken and how far from the address's pin (metres); null: not known */
    proof: o.proof,
    /** Where its driver is now, while it's under way (null: not under way, or no position in the last 10 minutes) */
    live: live.get(r.id) ?? null,
    events,
    /** Mart delivery 7: its return state and its returns, newest first (`list`; each: GET /shop/returns/{id}) */
    returns: { ...base.returns, list: returns },
    /**
     * After delivery 8: its driver's request to deliver it without the photo, this attempt's (null: none): `status`,
     * `reason`, `reasonText`, `note`, `driver`, `askedAt`, `decidedAt`, `decidedBy { type: shop · cleany, name }`, `decisionNote`
     */
    photoException: asked,
    /**
     * After delivery 8: the customer's complaints about it (Help & Support), newest first, read-only: Cleany's team
     * answers them. Each: `ref`, `type { key, name }`, `status` (open · in_review · resolved), `resolution`, `description`,
     * `photos` (GET each `url` with the same token), `messages` (the customer's and Cleany's, and the status changes)
     */
    complaints,
    can: {
      accept: o.status === "placed",
      reject: companyCanReject(o.status, Boolean(o.times.pickedUp)),
      /** Ready for pickup (POST …/ready) */
      ready: o.status === "confirmed",
      assign: canAssign(o),
      collect: canCollectLater(o),
      /** After delivery 8: approve or refuse delivering it without the photo (POST …/no-photo) */
      decideNoPhoto: asked?.status === "pending",
    },
  };
}

// GET /api/v1/shop/orders/:id -> the order (items with photos, the address, the timeline `events`, `can`)
export const detailRoute = route<{ id: string }>(async ({ params, user }) => ok(await detail(params.id, user)), shopOnly);

// POST /api/v1/shop/orders/:id/accept -> the order (confirmed; the customer is told) · WRONG_STEP once it isn't new
export const acceptRoute = route<{ id: string }>(async ({ params, user }) => {
  await ownOrder(params.id, user);
  await withTransaction((tx) => acceptShopOrder(tx, params.id, { type: "company", id: user.id }));
  return ok(await detail(params.id, user));
}, shopOnly);

export const noPhotoBody = z
  .object({
    decision: z.enum(["approve", "refuse"]),
    /** The driver reads it (needed to refuse) */
    note: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().trim().max(500).optional()),
  })
  .refine((b) => b.decision !== "refuse" || Boolean(b.note), { message: "Write why", path: ["note"] });

// POST /api/v1/shop/orders/:id/no-photo { decision: approve|refuse, note? } -> the order (after delivery 8: its driver
// can't take the delivery photo; approved, they may deliver it without one; refused (with why), they take it or mark the
// delivery failed; the driver is told; the same decision sent twice: as it is) · NO_PHOTO_NOT_ASKED (nothing waiting)
export const noPhotoRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, noPhotoBody);
  await ownOrder(params.id, user);
  await withTransaction((tx) => decideNoPhoto(tx, { type: "company", id: user.id }, params.id, { decision: b.decision, note: b.note ?? null }));
  return ok(await detail(params.id, user));
}, shopOnly);

export const rejectBody = z.object({
  /** Shown to the customer with the cancellation */
  reason: z.string().trim().min(1, "Write why").max(500),
});

// POST /api/v1/shop/orders/:id/ready -> the order (ready for pickup: packed; the customer isn't told) · WRONG_STEP before
// it's accepted, or once cancelled
export const readyRoute = route<{ id: string }>(async ({ params, user }) => {
  await ownOrder(params.id, user);
  await withTransaction((tx) => readyShopOrder(tx, params.id, { type: "company", id: user.id }));
  return ok(await detail(params.id, user));
}, shopOnly);

// POST /api/v1/shop/orders/:id/reject { reason } -> the order (cancelled: the stock goes back, anything paid is refunded,
// the customer is told why) · TOO_LATE once its driver picked it up (a ready order can still be rejected)
export const rejectRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, rejectBody);
  await ownOrder(params.id, user);
  const c = await withTransaction(async (tx) => {
    const c = await cancelShopOrder(tx, params.id, { type: "company", id: user.id }, b.reason);
    await noticeShopCustomer(tx, c.memberId, "shop_cancelled", { ref: c.ref, refund: c.refund, reason: b.reason }, c.id);
    return c;
  });
  // Mart delivery 8: paid by card, the money goes back to the card now (else the job tries again)
  await runRefunds(db, payments(), [c.refundId]);
  return ok(await detail(params.id, user));
}, shopOnly);

/**
 * When the order goes out, for giving it to someone: its delivery window, or (delivered now, Mart step 3) from now until
 * the end of the arrival time it was given. VISIT_DELIVERY: the visit's team brings it.
 */
async function deliveryOf(id: string, user: AuthUser) {
  await ownOrder(id, user);
  const r = UUID.test(id)
    ? await queryOne<{ id: string; status: string; delivery_type: string; day: string; slot: string | null; staff_id: string | null; branch_id: string | null; created_at: Date; eta_min: number | null; eta_max: number | null }>(
        `SELECT id, status, delivery_type, to_char(delivery_day, 'YYYY-MM-DD') AS day, delivery_slot AS slot, staff_id, branch_id, created_at, eta_min, eta_max FROM shop_orders WHERE id = $1`,
        [id],
      )
    : null;
  if (!r) throw notFound();
  if (r.delivery_type === "now") {
    const start = new Date();
    const due = new Date(r.created_at.getTime() + (r.eta_max ?? 60) * 60_000);
    const end = new Date(Math.max(due.getTime(), start.getTime() + 30 * 60_000));
    return { ...r, start, end, label: nowLabel(r.eta_min, r.eta_max) };
  }
  const slot = SHOP_SLOTS.find((s) => s.id === r.slot);
  if (r.delivery_type === "visit" || !slot) throw new AppError("VISIT_DELIVERY", "This order comes with the customer's visit: the visit's team brings it");
  return { ...r, start: qatarTime(r.day, slot.from), end: qatarTime(r.day, slot.to), label: windowLabel(r.day, r.slot) };
}

/** A time as Qatar's clock shows it ("14:30") */
const qatarClock = (d: Date) => new Date(d.getTime() + 3 * 3600_000).toISOString().slice(11, 16);

// GET /api/v1/shop/orders/:id/candidates -> { window: { day, slot, label }, members: [{ id, name, nameAr, jobTitle, phone,
// onShift, jobs, deliveries, appLogin, current, assignable, driver: { isDriver, available, servesBranch, vehicle, licence, photo } }] }
// (anyone active can be chosen but a driver whose licence has expired: assignable false, listed last; the hints say who
// suits: the shop's drivers first, Mart step 5)
export const candidatesRoute = route<{ id: string }>(
  async ({ params, user }) => {
    const o = await deliveryOf(params.id, user);
    const { start, end } = o;
    const from = qatarClock(start);
    const to = qatarClock(end);
    const [inputs, staff, deliveries] = await Promise.all([
      availabilityInputs(db, user.companyId, start, end),
      queryRows<{ id: string; name: string; name_ar: string; job_title: string; job_title_ar: string; phone: string | null; app: boolean; login_id: string | null; is_driver: boolean; available: boolean; driver_branch_ids: string[]; vehicle: string | null; licence_expiry: string | null }>(
        `SELECT id, name, name_ar, job_title, job_title_ar, phone, login_id, (login_enabled AND login_id IS NOT NULL) AS app,
                is_driver, available, driver_branch_ids, vehicle, to_char(licence_expiry, 'YYYY-MM-DD') AS licence_expiry
           FROM company_staff WHERE company_id = $1 AND status = 'active' ORDER BY name`,
        [user.companyId],
      ),
      // Their other deliveries at that time: the same window, or (delivered now) every one they have under way
      queryRows<{ staff_id: string; n: number }>(
        `SELECT staff_id, count(*)::int AS n FROM shop_orders
          WHERE staff_id IS NOT NULL AND id <> $1 AND status IN ('confirmed', 'packed', 'out_for_delivery')
            AND (($4::text = 'now' AND delivery_type = 'now') OR (delivery_day = $2::date AND delivery_slot = $3))
          GROUP BY staff_id`,
        [o.id, o.day, o.slot, o.delivery_type],
      ),
    ]);
    const members = new Map(inputs.members.map((m) => [m.id, m]));
    const taken = new Map(deliveries.map((d) => [d.staff_id, d.n]));
    const photos = await staffPhotos(db, staff.filter((s) => s.is_driver).map((s) => s.id));
    const today = qatarDay(new Date());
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
        onShift: Boolean(hours && hours.from < to && hours.to > from),
        // Their jobs and site visits during the window, and the deliveries they already have in it
        jobs: inputs.busy.filter((b) => b.staffId === s.id && b.start < end && b.end > start).length,
        deliveries: taken.get(s.id) ?? 0,
        // Can sign in to the Team app (to see the delivery there)
        appLogin: s.app,
        current: s.id === o.staff_id,
        // Delivery 7: false for a driver whose licence has expired (LICENCE_EXPIRED: shown, greyed out)
        assignable: !licenceBlocks(s, today),
        // Mart step 5: one of the shop's drivers, available now, delivering from the order's branch (none: every one), its licence
        driver: {
          isDriver: s.is_driver,
          available: s.is_driver && s.available,
          servesBranch: s.is_driver && (!s.driver_branch_ids?.length || !o.branch_id || s.driver_branch_ids.includes(o.branch_id)),
          vehicle: s.is_driver ? s.vehicle : null,
          licence: s.is_driver ? licenceState(s.licence_expiry, today) : null,
          /** After delivery 8: a driver's photo ({ url, updatedAt }; null: none, or not a driver) */
          photo: s.is_driver ? driverPhoto(photos, s.id) : null,
        },
      };
    });
    const suits = (m: (typeof list)[number]) => Number(m.driver.available && m.driver.servesBranch) * 2 + Number(m.driver.isDriver);
    list.sort((a, b) => Number(b.assignable) - Number(a.assignable) || suits(b) - suits(a) || Number(b.onShift) - Number(a.onShift) || a.jobs - b.jobs || a.deliveries - b.deliveries || a.name.localeCompare(b.name));
    return ok({ window: { day: o.day, slot: o.slot, label: o.label, from: start.toISOString(), to: end.toISOString() }, members: list });
  },
  { ...shopOnly, empty: { window: null, members: [] } },
);

export const assignBody = z.object({ staffId: z.string().uuid() });

// POST /api/v1/shop/orders/:id/assign { staffId } -> the order (the team member is told in the Team app; one it was
// taken from too) · WRONG_STEP (not accepted yet, or picked up already) · VISIT_DELIVERY · STAFF_NOT_FOUND ·
// LICENCE_EXPIRED (a driver whose licence has expired: details.expiredOn)
export const assignRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, assignBody);
  await deliveryOf(params.id, user);
  await withTransaction(async (tx) => {
    const { rows } = await tx.query<{ id: string; ref: string; status: string; day: string; slot: string | null; type: string; staff_id: string | null; picked_up_at: Date | null }>(
      `SELECT id, ref, status, to_char(delivery_day, 'YYYY-MM-DD') AS day, delivery_slot AS slot, delivery_type AS type, staff_id, picked_up_at FROM shop_orders WHERE id = $1 FOR UPDATE`,
      [params.id],
    );
    const o = rows[0];
    if (!o) throw notFound();
    if (o.status === "placed") throw new AppError("WRONG_STEP", "Accept the order first");
    if ((o.status !== "confirmed" && o.status !== "packed") || o.picked_up_at) throw new AppError("WRONG_STEP", "Its driver has it already: the driver can't change now");
    const s = await queryOne<{ id: string; name: string; is_driver: boolean; licence_expiry: string | null }>(
      `SELECT id, name, is_driver, to_char(licence_expiry, 'YYYY-MM-DD') AS licence_expiry FROM company_staff WHERE id = $1 AND company_id = $2 AND status = 'active'`,
      [b.staffId, user.companyId],
      tx,
    );
    if (!s) throw new AppError("STAFF_NOT_FOUND", "This team member doesn't exist");
    if (o.staff_id === s.id) return;
    // Delivery 7: not a driver whose licence has expired
    assertLicence(s);
    await tx.query(`UPDATE shop_orders SET staff_id = $2, assigned_at = now() WHERE id = $1`, [o.id, s.id]);
    await tx.query(`INSERT INTO shop_order_events (order_id, kind, note, actor_type, actor_id) VALUES ($1, 'driver', $2, 'company_user', $3)`, [o.id, s.name, user.id]);
    await noticeShopStaff(tx, s.id, "delivery_assigned", o);
    if (o.staff_id) await noticeShopStaff(tx, o.staff_id, "delivery_removed", o);
  });
  return ok(await detail(params.id, user));
}, shopOnly);

export const paymentBody = z.object({ method: z.enum(["cash", "card_on_delivery"]).default("cash") });

// POST /api/v1/shop/orders/:id/payment { method? } -> the order (the money of an order delivered without it, P54) · NOT_DUE
export const paymentRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, paymentBody);
  await ownOrder(params.id, user);
  await withTransaction((tx) => collectShopPayment(tx, params.id, { type: "company", id: user.id }, b.method));
  return ok(await detail(params.id, user));
}, shopOnly);

// GET /api/v1/shop/orders/:id/files/:fileId -> a photo taken when it was delivered
export const fileRoute = route<{ id: string; fileId: string }>(async ({ params, user }) => {
  await ownOrder(params.id, user);
  const file = await bookingFileFor(db, params.id, params.fileId, "shop_order");
  const body = await getPrivate(file.storage_key);
  if (!body) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
  return fileResponse(file, body);
}, shopOnly);

// GET /api/v1/shop/orders/:id/complaints/:requestId/photos/:photoId?size=small -> a photo of a complaint about the order
// (after delivery 8: the customer's, with their request or a reply; WebP, small: its 400 px copy) · FILE_NOT_FOUND
export const complaintPhotoRoute = route<{ id: string; requestId: string; photoId: string }>(async ({ req, params, user }) => {
  await ownOrder(params.id, user);
  const p =
    UUID.test(params.requestId) && UUID.test(params.photoId)
      ? await queryOne<{ storage_key: string; original_name: string; variants: Record<string, { key: string }> | null }>(
          `SELECT a.storage_key, a.original_name, a.variants FROM attachments a JOIN support_requests s ON s.id = a.owner_id
            WHERE a.id = $1 AND a.owner_type = 'support_request' AND a.owner_id = $2 AND s.shop_order_id = $3 AND a.status = 'active'`,
          [params.photoId, params.requestId, params.id],
        )
      : null;
  const small = new URL(req.url).searchParams.get("size") === "small";
  const key = p ? (small && p.variants?.small?.key) || p.storage_key : null;
  const body = key ? await getPrivate(key) : null;
  if (!p || !body) throw new AppError("FILE_NOT_FOUND", "This photo doesn't exist");
  return new Response(new Uint8Array(body), { headers: privateFileHeaders("image/webp", p.original_name, body.length) });
}, shopOnly);

// GET /api/v1/shop/live -> { url, path, ticket, expiresIn, rooms, events }: a ticket for the live service (Mart step 4),
// to hear every change of the company's shops' orders (`order`) and where their drivers are (`position`); a login kept to
// some branches (Mart step 5) hears those branches only · LIVE_OFF
export const liveRoute = route(
  async ({ user }) => {
    const scope = branchScope(user);
    const rooms = scope ? scope.map((b) => `branch:${b}` as const) : [`company:${user.companyId}` as const];
    return ok(await liveTicket({ secret: env().LIVE_SECRET, url: env().LIVE_URL }, rooms, `company_user:${user.id}`));
  },
  {
  ...shopOnly,
  empty: null,
});
