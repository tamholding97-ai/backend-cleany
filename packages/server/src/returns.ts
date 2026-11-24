import {
  canEscalate,
  customerCanCancelReturn,
  escalateUntil,
  orderReturnState,
  RETURN_BLOCK_CODE,
  RETURN_BLOCK_TEXT,
  RETURN_REASON_TEXT,
  RETURN_STATUS_TEXT,
  restockByDefault,
  returnCheck,
  returnHistory,
  returnCompanyNotice,
  returnFeeBack,
  returnNeedsPhoto,
  returnNotice,
  returnRefund,
  returnShare,
  returnStaffNotice,
  shopCanCollect,
  shopCanDecide,
  wholeOrder,
  type ReturnCompanyKind,
  type ReturnCustomerKind,
  type ReturnReason,
  type ReturnStaffKind,
  type ReturnStatus,
} from "@cleany/rules/returns";
import { round2 } from "@cleany/rules/money";
import { FAIL_REASON_TEXT, type FailReason } from "@cleany/rules/shop";
import { addJobPhotos, listBookingFiles } from "./booking-files";
import type { Queryable } from "./db";
import { assertLicence } from "./documents";
import { AppError } from "./errors";
import { debitCardReturn } from "./settlement";
import { CLEANY_COMPANY_SQL, moveStock, queueRefund, shopSettings, TX_REF } from "./shop";

// Cleany Mart's returns and refunds (delivery 7, part 1), shared by the App API (the customer asks, takes a rejected
// one to Cleany, cancels), the Companies API (the shop accepts or rejects, gives it to a driver or marks it refunded;
// the driver collects it and gives the money back, or marks the pickup failed) and the Dashboard API (Cleany's team
// decides the ones taken to it). The rules are @cleany/rules/returns; each step runs inside the caller's transaction
// and tells who needs to know (the customer's bell, the company's, the driver's).

const notFound = () => new AppError("RETURN_NOT_FOUND", "This return doesn't exist");
const moved = (message = "This return has moved on. Refresh to see where it stands.") => new AppError("RETURN_STEP", message);
const iso = (d: Date | null) => d?.toISOString() ?? null;

export type ReturnActor =
  | { type: "customer"; id: string }
  | { type: "company"; id: string }
  | { type: "staff"; id: string }
  | { type: "admin"; id: string };
const eventActor = (a: ReturnActor) => (a.type === "company" ? "company_user" : a.type);

// ---------------------------------------------------------------- reading

export interface ReturnRow {
  id: string;
  ref: string;
  order_id: string;
  order_ref: string;
  member_id: string;
  member_name: string;
  member_phone: string | null;
  status: string;
  reason: string;
  note: string;
  items_amount: string;
  fee_amount: string;
  refund_amount: string;
  refund_method: string;
  decided_at: Date | null;
  decided_by_name: string | null;
  reject_reason: string | null;
  escalated_at: Date | null;
  escalation_note: string | null;
  cleany_decision: string | null;
  cleany_note: string | null;
  cleany_by_name: string | null;
  cleany_at: Date | null;
  staff_id: string | null;
  staff_name: string | null;
  staff_name_ar: string | null;
  staff_phone: string | null;
  assigned_at: Date | null;
  failed_at: Date | null;
  fail_reason: string | null;
  fail_note: string | null;
  fail_count: number;
  refunded_at: Date | null;
  refunded_by_type: string | null;
  refunded_by_name: string | null;
  fee_back: string;
  cancelled_at: Date | null;
  created_at: Date;
  updated_at: Date;
  item_count: number;
  photo_count: number;
  /** Its order: the shop, the company that runs it, the branch, where it went */
  store_key: string;
  store_id: string;
  store_en: string;
  store_ar: string;
  company_id: string | null;
  branch_id: string | null;
  branch_en: string | null;
  branch_ar: string | null;
  address: Record<string, string | null>;
  area_key: string | null;
  area_en: string | null;
  area_ar: string | null;
  contact_phone: string | null;
  delivered_at: Date | null;
  order_total: string;
}

export const RETURN_SELECT = `
  SELECT r.id, r.ref, r.order_id, o.ref AS order_ref, r.member_id, m.name AS member_name, m.phone AS member_phone, r.status, r.reason, r.note,
         r.items_amount, r.fee_amount, r.refund_amount, r.refund_method, r.decided_at, du.name AS decided_by_name, r.reject_reason,
         r.escalated_at, r.escalation_note, r.cleany_decision, r.cleany_note, cu.name AS cleany_by_name, r.cleany_at,
         r.staff_id, st.name AS staff_name, st.name_ar AS staff_name_ar, st.phone AS staff_phone, r.assigned_at,
         r.failed_at, r.fail_reason, r.fail_note, r.fail_count, r.refunded_at, r.refunded_by_type, COALESCE(rs.name, ru.name) AS refunded_by_name,
         r.fee_back, r.cancelled_at, r.created_at, r.updated_at,
         (SELECT COALESCE(sum(i.qty), 0)::int FROM shop_return_items i WHERE i.return_id = r.id) AS item_count,
         (SELECT count(*)::int FROM attachments f WHERE f.owner_type = 'shop_return' AND f.owner_id = r.id AND f.purpose = 'return_photo' AND f.status = 'active') AS photo_count,
         o.store_key, ss.id AS store_id, ss.name_en AS store_en, ss.name_ar AS store_ar, COALESCE(ss.company_id, ${CLEANY_COMPANY_SQL}) AS company_id,
         o.branch_id, br.name_en AS branch_en, br.name_ar AS branch_ar, o.address, o.area_key, ar.name_en AS area_en, ar.name_ar AS area_ar,
         o.contact_phone, o.delivered_at, o.total AS order_total
    FROM shop_returns r
    JOIN shop_orders o ON o.id = r.order_id
    JOIN shop_stores ss ON ss.key = o.store_key
    JOIN members m ON m.id = r.member_id
    LEFT JOIN company_users du ON du.id = r.decided_by
    LEFT JOIN users cu ON cu.id = r.cleany_by
    LEFT JOIN company_staff st ON st.id = r.staff_id
    LEFT JOIN company_staff rs ON r.refunded_by_type = 'staff' AND rs.id = r.refunded_by
    LEFT JOIN company_users ru ON r.refunded_by_type = 'company_user' AND ru.id = r.refunded_by
    LEFT JOIN shop_branches br ON br.id = o.branch_id
    LEFT JOIN service_areas ar ON ar.key = o.area_key`;

/** The company that runs the return's shop ($n: the company's id) */
export const RETURN_COMPANY_SQL = `COALESCE(ss.company_id, ${CLEANY_COMPANY_SQL})`;

/** A return as every side shows it (names and texts in both languages; each API picks and leaves out what it needs) */
export function presentReturn(r: ReturnRow, now = new Date()) {
  const reason = r.reason as ReturnReason;
  const status = r.status as ReturnStatus;
  const fail = r.fail_reason as FailReason | null;
  const until = escalateUntil({ status: r.status, cleanyDecision: r.cleany_decision, decidedAt: r.decided_at });
  return {
    id: r.id,
    ref: r.ref,
    /** requested · accepted · rejected · escalated (with Cleany) · refunded · cancelled */
    status,
    statusText: RETURN_STATUS_TEXT[status],
    order: { id: r.order_id, ref: r.order_ref, total: Number(r.order_total), deliveredAt: iso(r.delivered_at) },
    /** damaged · wrong_item · missing · expired, and the customer's words */
    reason,
    reasonText: RETURN_REASON_TEXT[reason],
    note: r.note || null,
    itemCount: r.item_count,
    photoCount: r.photo_count,
    /** The money back: the items, the delivery fee (the whole order came back) and how (cash for now) */
    refund: { items: Number(r.items_amount), deliveryFee: Number(r.fee_amount), total: Number(r.refund_amount), method: r.refund_method },
    /** The shop's decision: accepted, or rejected with why (null: not yet) */
    shopDecision: r.decided_at ? { accepted: r.reject_reason === null, reason: r.reject_reason, at: iso(r.decided_at), by: r.decided_by_name } : null,
    /** Taken to Cleany after the shop rejected it, and Cleany's decision (final) */
    cleany: r.escalated_at
      ? { escalatedAt: iso(r.escalated_at), note: r.escalation_note, decision: r.cleany_decision, decisionNote: r.cleany_note, decidedAt: iso(r.cleany_at), by: r.cleany_by_name }
      : null,
    /** Until when the customer can take the shop's rejection to Cleany (null: it can't) */
    escalateUntil: until,
    canEscalate: canEscalate({ status: r.status, cleanyDecision: r.cleany_decision, decidedAt: r.decided_at }, now),
    /** Who collects it (one of the shop's team members), since when */
    driver: r.staff_id ? { id: r.staff_id, name: r.staff_name, nameAr: r.staff_name_ar || null, phone: r.staff_phone, assignedAt: iso(r.assigned_at) } : null,
    /** The last failed pickup (back with the shop to give again): why, the driver's words, how many times */
    failed: r.failed_at ? { at: iso(r.failed_at), reason: fail, reasonText: fail ? FAIL_REASON_TEXT[fail] : null, note: r.fail_note, count: r.fail_count } : null,
    /** Refunded: when, by whom (staff: the driver who collected it; company_user: the shop) and Cleany's fee given back to the shop */
    refunded: r.refunded_at ? { at: iso(r.refunded_at), byType: r.refunded_by_type, by: r.refunded_by_name, feeBack: Number(r.fee_back) } : null,
    customer: { id: r.member_id, name: r.member_name, phone: r.contact_phone || r.member_phone },
    store: { uuid: r.store_id, key: r.store_key, nameEn: r.store_en, nameAr: r.store_ar || r.store_en, companyId: r.company_id },
    branch: r.branch_id ? { id: r.branch_id, nameEn: r.branch_en, nameAr: r.branch_ar || r.branch_en } : null,
    address: { ...r.address, area: r.area_key ? { key: r.area_key, nameEn: r.area_en, nameAr: r.area_ar } : null },
    times: {
      requested: r.created_at.toISOString(),
      decided: iso(r.decided_at),
      escalated: iso(r.escalated_at),
      cleanyDecided: iso(r.cleany_at),
      assigned: iso(r.assigned_at),
      failed: iso(r.failed_at),
      refunded: iso(r.refunded_at),
      cancelled: iso(r.cancelled_at),
    },
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}
export type PresentedReturn = ReturnType<typeof presentReturn>;

export type ReturnItem = { productId: string; nameEn: string; nameAr: string; sizeEn: string; sizeAr: string; price: number; qty: number; total: number; restock: boolean };

/** The returns' items, by return */
export async function returnItems(q: Queryable, returnIds: string[]) {
  const { rows } = await q.query<{ return_id: string; product_id: string; name_en: string; name_ar: string; size_en: string; size_ar: string; price: string; qty: number; total: string; restock: boolean }>(
    `SELECT return_id, product_id, name_en, name_ar, size_en, size_ar, price, qty, total, restock FROM shop_return_items WHERE return_id = ANY($1::uuid[]) ORDER BY name_en`,
    [returnIds],
  );
  const out = new Map<string, ReturnItem[]>();
  for (const r of rows) {
    const list = out.get(r.return_id) ?? [];
    list.push({ productId: r.product_id, nameEn: r.name_en, nameAr: r.name_ar || r.name_en, sizeEn: r.size_en, sizeAr: r.size_ar || r.size_en, price: Number(r.price), qty: r.qty, total: Number(r.total), restock: r.restock });
    out.set(r.return_id, list);
  }
  return out;
}

/** The customer's photos of the problem (private: each API serves them to who may see them) */
export const returnPhotos = (q: Queryable, returnId: string) => listBookingFiles(q, returnId, "return_photo", "shop_return");

/** Items counted as returned or on their way back: a return under way or refunded, or one Cleany refused (final) */
const TAKEN = `(r.status IN ('requested', 'accepted', 'escalated', 'refunded') OR r.cleany_decision = 'rejected')`;

/** An order's items with how many were refunded, how many are taken (refunded, under way or refused by Cleany) and how many can still be returned */
export async function orderReturnLines(q: Queryable, orderId: string, exceptReturnId: string | null = null) {
  const { rows } = await q.query<{ product_id: string; name_en: string; name_ar: string; size_en: string; size_ar: string; price: string; qty: number; total: string; taken: number; refunded: number }>(
    `SELECT i.product_id, i.name_en, i.name_ar, i.size_en, i.size_ar, i.price, i.qty, i.total,
            COALESCE((SELECT sum(ri.qty) FROM shop_return_items ri JOIN shop_returns r ON r.id = ri.return_id
                       WHERE r.order_id = i.order_id AND ri.product_id = i.product_id AND ${TAKEN} AND r.id IS DISTINCT FROM $2::uuid), 0)::int AS taken,
            COALESCE((SELECT sum(ri.qty) FROM shop_return_items ri JOIN shop_returns r ON r.id = ri.return_id
                       WHERE r.order_id = i.order_id AND ri.product_id = i.product_id AND r.status = 'refunded'), 0)::int AS refunded
       FROM shop_order_items i WHERE i.order_id = $1 ORDER BY i.name_en`,
    [orderId, exceptReturnId],
  );
  return rows.map((r) => ({
    productId: r.product_id,
    nameEn: r.name_en,
    nameAr: r.name_ar || r.name_en,
    sizeEn: r.size_en,
    sizeAr: r.size_ar || r.size_en,
    price: Number(r.price),
    qty: r.qty,
    /** What the line cost (with a Buy X get Y, less than price × qty) and its units in returns already */
    lineTotal: Number(r.total),
    taken: r.taken,
    refunded: r.refunded,
    left: Math.max(0, r.qty - r.taken),
  }));
}

/** Each order's returns at a glance: its return state, the one under way and how much was refunded */
export async function orderReturnSummaries(q: Queryable, orderIds: string[]) {
  const { rows } = await q.query<{ order_id: string; ordered: number; refunded_qty: number; refunded: string; open_id: string | null; open_ref: string | null; open_status: string | null; count: number }>(
    `SELECT o.id AS order_id,
            (SELECT COALESCE(sum(i.qty), 0)::int FROM shop_order_items i WHERE i.order_id = o.id) AS ordered,
            COALESCE((SELECT sum(ri.qty) FROM shop_return_items ri JOIN shop_returns r ON r.id = ri.return_id WHERE r.order_id = o.id AND r.status = 'refunded'), 0)::int AS refunded_qty,
            COALESCE((SELECT sum(r.refund_amount) FROM shop_returns r WHERE r.order_id = o.id AND r.status = 'refunded'), 0) AS refunded,
            op.id AS open_id, op.ref AS open_ref, op.status AS open_status,
            (SELECT count(*)::int FROM shop_returns r WHERE r.order_id = o.id) AS count
       FROM shop_orders o
       LEFT JOIN shop_returns op ON op.order_id = o.id AND op.status IN ('requested', 'accepted', 'escalated')
      WHERE o.id = ANY($1::uuid[])`,
    [orderIds],
  );
  return new Map(
    rows.map((r) => [
      r.order_id,
      {
        /** none · requested (one under way) · partial (some of it refunded) · returned (all of it refunded) */
        state: orderReturnState({ open: Boolean(r.open_id), refundedQty: r.refunded_qty, orderedQty: r.ordered }),
        /** The return under way (null: none) */
        open: r.open_id ? { id: r.open_id, ref: r.open_ref, status: r.open_status } : null,
        /** Money given back on its returns so far */
        refunded: Number(r.refunded),
        count: r.count,
      },
    ]),
  );
}

/**
 * Can the customer ask for a return of this order now (`until`: the last moment; `why` and its words when not), and
 * what's left to return
 */
export async function returnChance(
  q: Queryable,
  o: { id: string; store_key: string; status: string; payment_status: string; delivered_at: Date | null },
  now = new Date(),
) {
  const [settings, lines, open] = await Promise.all([
    shopSettings(q, o.store_key),
    orderReturnLines(q, o.id),
    q.query(`SELECT 1 FROM shop_returns WHERE order_id = $1 AND status IN ('requested', 'accepted', 'escalated')`, [o.id]),
  ]);
  const check = returnCheck(
    { status: o.status, paymentStatus: o.payment_status, deliveredAt: o.delivered_at, returnDays: settings.returnDays, openReturn: open.rows.length > 0, itemsLeft: lines.reduce((s, l) => s + l.left, 0) },
    now,
  );
  return { check, lines, returnDays: settings.returnDays };
}

/**
 * Several orders' chances of a return at once (the lists): delivered ones only (the others aren't in the map), with
 * their shop's return days
 */
export async function returnChances(q: Queryable, orders: Array<{ id: string; store_key: string; status: string; payment_status: string; delivered_at: Date | null }>, now = new Date()) {
  const delivered = orders.filter((o) => o.status === "delivered");
  const out = new Map<string, { check: ReturnType<typeof returnCheck>; returnDays: number }>();
  if (!delivered.length) return out;
  const stores = [...new Set(delivered.map((o) => o.store_key))];
  const settings = new Map(await Promise.all(stores.map(async (s) => [s, await shopSettings(q, s)] as const)));
  const { rows } = await q.query<{ order_id: string; left: number; open: boolean }>(
    `SELECT o.id AS order_id,
            COALESCE((SELECT sum(GREATEST(i.qty - COALESCE((SELECT sum(ri.qty) FROM shop_return_items ri JOIN shop_returns r ON r.id = ri.return_id
                                                             WHERE r.order_id = i.order_id AND ri.product_id = i.product_id AND ${TAKEN}), 0), 0))
                        FROM shop_order_items i WHERE i.order_id = o.id), 0)::int AS left,
            EXISTS (SELECT 1 FROM shop_returns r WHERE r.order_id = o.id AND r.status IN ('requested', 'accepted', 'escalated')) AS open
       FROM shop_orders o WHERE o.id = ANY($1::uuid[])`,
    [delivered.map((o) => o.id)],
  );
  const facts = new Map(rows.map((r) => [r.order_id, r]));
  for (const o of delivered) {
    const returnDays = settings.get(o.store_key)?.returnDays ?? 0;
    const f = facts.get(o.id);
    out.set(o.id, {
      returnDays,
      check: returnCheck({ status: o.status, paymentStatus: o.payment_status, deliveredAt: o.delivered_at, returnDays, openReturn: Boolean(f?.open), itemsLeft: f?.left ?? 0 }, now),
    });
  }
  return out;
}

/**
 * A return with its items, the customer's photos (`fileUrl`: where the API serves each) and its timeline (labels in
 * both languages), for the shop's and Cleany's screens
 */
export async function returnDetail(q: Queryable, r: ReturnRow, fileUrl: (fileId: string) => string, now = new Date()) {
  const [items, photos] = await Promise.all([returnItems(q, [r.id]), returnPhotos(q, r.id)]);
  const p = presentReturn(r, now);
  return {
    ...p,
    items: items.get(r.id) ?? [],
    /** The customer's photos of the problem (private: load each `url` signed in) */
    photos: photos.map((f) => ({ ...f, url: fileUrl(f.id) })),
    /** What happened, oldest first: requested, accepted or rejected, sent to Cleany and its decision, the pickup, refunded or cancelled */
    history: returnHistory({ times: p.times, shopAccepted: p.shopDecision?.accepted ?? null, cleanyDecision: p.cleany?.decision ?? null }),
  };
}

/** An order's returns, newest first, in brief (its screens) */
export async function orderReturns(q: Queryable, orderId: string, now = new Date()) {
  const { rows } = await q.query<ReturnRow>(`${RETURN_SELECT} WHERE r.order_id = $1 ORDER BY r.created_at DESC`, [orderId]);
  return rows.map((r) => {
    const p = presentReturn(r, now);
    return { id: p.id, ref: p.ref, status: p.status, statusText: p.statusText, reason: p.reason, reasonText: p.reasonText, itemCount: p.itemCount, refund: p.refund, createdAt: p.createdAt };
  });
}

// ---------------------------------------------------------------- telling who needs to know

type Brief = { id: string; ref: string; order_id: string; order_ref: string; member_id: string; refund_amount: string | number; reason: string };

/** The customer's bell (push; email: the shop group), opening the return */
async function tellCustomer(q: Queryable, r: Brief, kind: ReturnCustomerKind, v: { accepted?: boolean; reason?: string | null; why?: { en: string; ar: string } } = {}) {
  const n = returnNotice(kind, { ref: r.ref, order: r.order_ref, amount: Number(r.refund_amount), missing: r.reason === "missing", ...v });
  const { rows } = await q.query<{ key: string; name_en: string; name_ar: string }>(
    `SELECT s.key, s.name_en, s.name_ar FROM shop_orders o JOIN shop_stores s ON s.key = o.store_key WHERE o.id = $1`,
    [r.order_id],
  );
  const store = rows[0] ? { id: rows[0].key, nameEn: rows[0].name_en, nameAr: rows[0].name_ar || rows[0].name_en } : null;
  await q.query(`INSERT INTO notifications (member_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
    r.member_id,
    n.kind,
    n.title.en,
    n.title.ar,
    n.body.en,
    n.body.ar,
    JSON.stringify({ shopReturnId: r.id, shopOrderId: r.order_id, ref: r.ref, order: r.order_ref, store }),
  ]);
}

/** The bell of the company that runs the return's shop (its dashboard and the Team app's owners and managers) */
async function tellCompany(q: Queryable, r: Brief, kind: ReturnCompanyKind, v: { accepted?: boolean; why?: { en: string; ar: string } } = {}) {
  const n = returnCompanyNotice(kind, { ref: r.ref, order: r.order_ref, amount: Number(r.refund_amount), reason: r.reason, ...v });
  await q.query(
    `INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data)
     SELECT COALESCE(s.company_id, ${CLEANY_COMPANY_SQL}), $2, $3, $4, $5, $6, $7 FROM shop_orders o JOIN shop_stores s ON s.key = o.store_key WHERE o.id = $1`,
    [r.order_id, n.kind, n.title.en, n.title.ar, n.body.en, n.body.ar, JSON.stringify({ shopReturnId: r.id, shopOrderId: r.order_id, ref: r.ref, order: r.order_ref })],
  );
}

/** A driver's notice in the Team app */
async function tellStaff(q: Queryable, staffId: string, r: Brief, kind: ReturnStaffKind) {
  const n = returnStaffNotice(kind, { ref: r.ref, amount: Number(r.refund_amount), missing: r.reason === "missing" });
  await q.query(
    `INSERT INTO staff_notices (staff_id, company_id, kind, title_en, title_ar, body_en, body_ar, data)
     SELECT s.id, s.company_id, $2, $3, $4, $5, $6, $7 FROM company_staff s WHERE s.id = $1`,
    [staffId, n.kind, n.title.en, n.title.ar, n.body.en, n.body.ar, JSON.stringify({ shopReturnId: r.id, shopOrderId: r.order_id, ref: r.ref, order: r.order_ref })],
  );
}

/** A step of the return on its order's timeline (kind 'return'; status: the step) */
async function event(q: Queryable, r: { id: string; order_id: string }, step: string, note: string | null, by: ReturnActor | { type: "system"; id: null }) {
  await q.query(`INSERT INTO shop_order_events (order_id, kind, status, note, actor_type, actor_id, return_id) VALUES ($1, 'return', $2, $3, $4, $5, $6)`, [
    r.order_id,
    step,
    note,
    by.type === "system" ? "system" : eventActor(by),
    by.id,
    r.id,
  ]);
}

// ---------------------------------------------------------------- the steps

/** The return, locked for a step (`where`: the caller's limit on whose it is, $2 onwards) */
async function lock(q: Queryable, id: string, where = "", values: unknown[] = []) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound();
  const { rows } = await q.query<Brief & { status: string; staff_id: string | null; decided_at: Date | null; cleany_decision: string | null; fee_amount: string; items_amount: string; refund_method: string }>(
    `SELECT r.id, r.ref, r.order_id, o.ref AS order_ref, r.member_id, r.refund_amount, r.reason, r.status, r.staff_id, r.decided_at, r.cleany_decision, r.fee_amount, r.items_amount,
            r.refund_method
       FROM shop_returns r JOIN shop_orders o ON o.id = r.order_id JOIN shop_stores ss ON ss.key = o.store_key
      WHERE r.id = $1 ${where} FOR UPDATE OF r`,
    [id, ...values],
  );
  if (!rows[0]) throw notFound();
  return rows[0];
}

/** The shop's choice of what goes back in stock when it's refunded (the products sent; none sent: as it was) */
async function setRestock(q: Queryable, returnId: string, restock: string[] | undefined) {
  if (!restock) return;
  await q.query(`UPDATE shop_return_items SET restock = product_id = ANY($2::uuid[]) WHERE return_id = $1`, [returnId, restock]);
}

export interface NewReturn {
  orderId: string;
  memberId: string;
  reason: ReturnReason;
  note: string;
  /** What comes back: each product once, how many */
  items: Array<{ productId: string; qty: number }>;
  photos: { name: string; body: Buffer }[];
  putPrivate: (key: string, body: Buffer) => Promise<unknown>;
}

/**
 * The customer asks for a return (inside a transaction): within the shop's return days of a delivered, paid order,
 * nothing else of it under way, the items and quantities left, a photo unless it's missing. The company is told.
 * SHOP_ORDER_NOT_FOUND · RETURN_NOT_DELIVERED · RETURN_NOT_PAID · RETURNS_OFF · RETURN_TOO_LATE · RETURN_OPEN ·
 * RETURN_NOTHING_LEFT · RETURN_ITEMS (an item that isn't in the order, or more than is left) · RETURN_PHOTO_REQUIRED ·
 * TOO_MANY_PHOTOS · FILE_TOO_LARGE · FILE_NOT_ALLOWED
 */
export async function createReturn(tx: Queryable, v: NewReturn, now = new Date()) {
  const { rows } = await tx.query<{ id: string; ref: string; store_key: string; status: string; payment_status: string; pay_method: string; delivered_at: Date | null; fee: string }>(
    `SELECT id, ref, store_key, status, payment_status, pay_method, delivered_at, fee FROM shop_orders WHERE id = $1 AND member_id = $2 FOR UPDATE`,
    [v.orderId, v.memberId],
  );
  const o = rows[0];
  if (!o) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  const { check, lines } = await returnChance(tx, o, now);
  if (!check.ok) throw new AppError(RETURN_BLOCK_CODE[check.why], RETURN_BLOCK_TEXT[check.why].en, 400, { until: check.until });
  // Each product once (the same one sent twice adds up)
  const wanted = new Map<string, number>();
  for (const i of v.items) wanted.set(i.productId, (wanted.get(i.productId) ?? 0) + i.qty);
  if (!wanted.size) throw new AppError("RETURN_ITEMS", "Choose what to return");
  const chosen = [];
  for (const [productId, qty] of wanted) {
    const line = lines.find((l) => l.productId === productId);
    if (!line) throw new AppError("RETURN_ITEMS", "An item you chose isn't in this order", 400, { productId });
    if (qty < 1 || qty > line.left) throw new AppError("RETURN_ITEMS", line.left ? `Up to ${line.left} of ${line.nameEn} can be returned` : `${line.nameEn} can't be returned again`, 400, { productId, left: line.left });
    // What these units cost (Mart delivery 7 part 5): the line's paid total shared among its units (Buy 1 get 1 at QAR
    // 10: QAR 5 each), its returns never more than it cost
    const total = returnShare({ total: line.lineTotal, qty: line.qty }, line.taken, qty);
    chosen.push({ ...line, qty, price: round2(total / qty), total });
  }
  if (returnNeedsPhoto(v.reason) && !v.photos.length) throw new AppError("RETURN_PHOTO_REQUIRED", "Add a photo of the problem");
  // The delivery fee comes back too when this brings the whole order back
  const ordered = new Map(lines.map((l) => [l.productId, l.qty]));
  const back = new Map(lines.map((l) => [l.productId, l.refunded + (wanted.get(l.productId) ?? 0)]));
  const money = returnRefund({ items: chosen, deliveryFee: Number(o.fee), wholeOrder: wholeOrder(ordered, back) });
  const { rows: made } = await tx.query<{ id: string; ref: string }>(
    `INSERT INTO shop_returns (order_id, member_id, reason, note, items_amount, fee_amount, refund_amount, refund_method)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, ref`,
    // Mart delivery 8: paid by card, the money goes back to the card (else in cash, by the driver or the shop)
    [o.id, v.memberId, v.reason, v.note, money.items, money.fee, money.total, o.pay_method === "online" ? "card" : "cash"],
  );
  const r = made[0];
  for (const i of chosen)
    await tx.query(
      `INSERT INTO shop_return_items (return_id, product_id, name_en, name_ar, size_en, size_ar, price, qty, total, restock) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [r.id, i.productId, i.nameEn, i.nameAr, i.sizeEn, i.sizeAr, i.price, i.qty, i.total, restockByDefault(v.reason)],
    );
  if (v.photos.length) await addJobPhotos(tx, r.id, "return_photo", v.photos, v.putPrivate, "shop_return");
  const brief: Brief = { id: r.id, ref: r.ref, order_id: o.id, order_ref: o.ref, member_id: v.memberId, refund_amount: money.total, reason: v.reason };
  await event(tx, brief, "requested", `${r.ref}: ${RETURN_REASON_TEXT[v.reason].en}`, { type: "customer", id: v.memberId });
  await tellCompany(tx, brief, "shop_return_new");
  return { id: r.id, ref: r.ref };
}

/**
 * The shop decides a new return (inside a transaction): accepted (`restock`: the products that go back in stock when it's
 * refunded) or rejected with why (the customer reads it and can take it to Cleany within 3 days). The customer is told.
 * RETURN_STEP once it isn't new any more.
 */
export async function shopDecideReturn(tx: Queryable, id: string, by: { id: string }, d: { accept: boolean; reason?: string | null; restock?: string[] }, scope: { companyId: string; branchIds: string[] | null }) {
  const r = await lock(tx, id, `AND ${RETURN_COMPANY_SQL} = $2 AND ($3::uuid[] IS NULL OR o.branch_id = ANY($3))`, [scope.companyId, scope.branchIds]);
  if (!shopCanDecide(r.status)) throw moved(r.status === "cancelled" ? "The customer cancelled this return" : "This return has been decided already");
  if (d.accept) {
    await tx.query(`UPDATE shop_returns SET status = 'accepted', decided_at = now(), decided_by = $2 WHERE id = $1`, [r.id, by.id]);
    await setRestock(tx, r.id, d.restock);
    await event(tx, r, "accepted", r.ref, { type: "company", id: by.id });
    await tellCustomer(tx, r, "shop_return_accepted");
  } else {
    const reason = (d.reason ?? "").trim();
    if (!reason) throw new AppError("VALIDATION_ERROR", "Write why", 400, { field: "reason" });
    await tx.query(`UPDATE shop_returns SET status = 'rejected', decided_at = now(), decided_by = $2, reject_reason = $3 WHERE id = $1`, [r.id, by.id, reason]);
    await event(tx, r, "rejected", `${r.ref}: ${reason}`, { type: "company", id: by.id });
    await tellCustomer(tx, r, "shop_return_rejected", { reason });
  }
  return { id: r.id, ref: r.ref };
}

/**
 * The customer takes the shop's rejection to Cleany (inside a transaction), within 3 days; its items must still be free
 * (not returned since). The company is told; Cleany's team decides. RETURN_STEP (not rejected by the shop, or Cleany
 * decided) · ESCALATE_TOO_LATE · RETURN_OPEN (another return of the order is under way) · RETURN_ITEMS
 */
export async function escalateReturn(tx: Queryable, id: string, memberId: string, note: string | null, now = new Date()) {
  const r = await lock(tx, id, `AND r.member_id = $2`, [memberId]);
  if (r.status !== "rejected" || r.cleany_decision) throw moved("Only a return the shop didn't accept can be taken to Cleany");
  if (!canEscalate({ status: r.status, cleanyDecision: r.cleany_decision, decidedAt: r.decided_at }, now))
    throw new AppError("ESCALATE_TOO_LATE", "The days to ask Cleany to review it have passed");
  const other = await tx.query(`SELECT 1 FROM shop_returns WHERE order_id = $1 AND id <> $2 AND status IN ('requested', 'accepted', 'escalated')`, [r.order_id, r.id]);
  if (other.rows.length) throw new AppError(RETURN_BLOCK_CODE.open_return, RETURN_BLOCK_TEXT.open_return.en);
  const lines = await orderReturnLines(tx, r.order_id, r.id);
  const items = (await returnItems(tx, [r.id])).get(r.id) ?? [];
  for (const i of items) {
    const left = lines.find((l) => l.productId === i.productId)?.left ?? 0;
    if (i.qty > left) throw new AppError("RETURN_ITEMS", `${i.nameEn} has been returned since`, 400, { productId: i.productId, left });
  }
  await tx.query(`UPDATE shop_returns SET status = 'escalated', escalated_at = now(), escalation_note = $2 WHERE id = $1`, [r.id, note]);
  await event(tx, r, "escalated", note ? `${r.ref}: ${note}` : r.ref, { type: "customer", id: memberId });
  await tellCompany(tx, r, "shop_return_escalated");
  return { id: r.id, ref: r.ref };
}

/**
 * Cleany's team decides a return taken to it (inside a transaction; final): accepted (the shop collects it and gives
 * the money back) or rejected with a note for the customer. The customer and the company are told. RETURN_STEP once
 * it isn't with Cleany any more.
 */
export async function cleanyDecideReturn(tx: Queryable, id: string, adminId: string, d: { accept: boolean; note: string | null }) {
  const r = await lock(tx, id);
  if (r.status !== "escalated") throw moved(r.status === "cancelled" ? "The customer cancelled this return" : "This return isn't waiting for Cleany's decision");
  const note = d.note?.trim() || null;
  if (!d.accept && !note) throw new AppError("VALIDATION_ERROR", "Write why, for the customer", 400, { field: "note" });
  await tx.query(`UPDATE shop_returns SET status = $2, cleany_decision = $3, cleany_note = $4, cleany_by = $5, cleany_at = now() WHERE id = $1`, [
    r.id,
    d.accept ? "accepted" : "rejected",
    d.accept ? "accepted" : "rejected",
    note,
    adminId,
  ]);
  await event(tx, r, d.accept ? "cleany_accepted" : "cleany_rejected", note ? `${r.ref}: ${note}` : r.ref, { type: "admin", id: adminId });
  await tellCustomer(tx, r, "shop_return_decided", { accepted: d.accept, reason: note });
  await tellCompany(tx, r, "shop_return_decided", { accepted: d.accept });
  return { id: r.id, ref: r.ref };
}

/**
 * The customer cancels their return (inside a transaction): until it's decided, while it's with Cleany, or accepted
 * before a driver has it. The company is told. RETURN_STEP otherwise.
 */
export async function cancelReturn(tx: Queryable, id: string, memberId: string) {
  const r = await lock(tx, id, `AND r.member_id = $2`, [memberId]);
  if (r.status === "cancelled") return { id: r.id, ref: r.ref, already: true };
  if (!customerCanCancelReturn(r.status, Boolean(r.staff_id)))
    throw moved(r.status === "accepted" ? "A driver is on the way to collect it: contact the shop" : "This return can't be cancelled now");
  await tx.query(`UPDATE shop_returns SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [r.id]);
  await event(tx, r, "cancelled", r.ref, { type: "customer", id: memberId });
  await tellCompany(tx, r, "shop_return_cancelled");
  return { id: r.id, ref: r.ref, already: false };
}

/**
 * The shop gives an accepted return to one of its team members to collect (inside a transaction; `restock` as when it
 * accepts). The member is told in the Team app, and one it was taken from. RETURN_STEP · STAFF_NOT_FOUND
 */
export async function assignReturn(tx: Queryable, id: string, by: { id: string }, staffId: string, scope: { companyId: string; branchIds: string[] | null }, restock?: string[]) {
  const r = await lock(tx, id, `AND ${RETURN_COMPANY_SQL} = $2 AND ($3::uuid[] IS NULL OR o.branch_id = ANY($3))`, [scope.companyId, scope.branchIds]);
  if (!shopCanCollect(r.status)) throw moved(r.status === "requested" ? "Accept the return first" : undefined);
  const { rows } = await tx.query<{ id: string; name: string; is_driver: boolean; licence_expiry: string | null }>(
    `SELECT id, name, is_driver, to_char(licence_expiry, 'YYYY-MM-DD') AS licence_expiry FROM company_staff WHERE id = $1 AND company_id = $2 AND status = 'active'`,
    [staffId, scope.companyId],
  );
  const s = rows[0];
  if (!s) throw new AppError("STAFF_NOT_FOUND", "This team member doesn't exist");
  await setRestock(tx, r.id, restock);
  if (r.staff_id === s.id) return { id: r.id, ref: r.ref };
  // Delivery 7: not a driver whose licence has expired (LICENCE_EXPIRED)
  assertLicence(s);
  await tx.query(`UPDATE shop_returns SET staff_id = $2, assigned_at = now() WHERE id = $1`, [r.id, s.id]);
  await event(tx, r, "assigned", `${r.ref} · ${s.name}`, { type: "company", id: by.id });
  await tellStaff(tx, s.id, r, "return_assigned");
  if (r.staff_id) await tellStaff(tx, r.staff_id, r, "return_removed");
  return { id: r.id, ref: r.ref };
}

/**
 * The driver couldn't collect it (inside a transaction): it goes back to the shop with no driver, to give again or mark
 * refunded. The company and the customer are told. RETURN_NOT_FOUND (not theirs) · RETURN_STEP
 */
export async function failReturnPickup(tx: Queryable, id: string, staffId: string, fail: { reason: FailReason; note: string | null }) {
  const r = await lock(tx, id, `AND r.staff_id = $2`, [staffId]);
  if (r.status !== "accepted") throw moved();
  await tx.query(`UPDATE shop_returns SET staff_id = NULL, assigned_at = NULL, failed_at = now(), fail_reason = $2, fail_note = $3, fail_count = fail_count + 1 WHERE id = $1`, [
    r.id,
    fail.reason,
    fail.note,
  ]);
  const why = FAIL_REASON_TEXT[fail.reason];
  await event(tx, r, "failed", [r.ref, why.en, fail.note].filter(Boolean).join(": "), { type: "staff", id: staffId });
  await tellCompany(tx, r, "shop_return_failed", { why: { en: why.en.toLowerCase(), ar: why.ar } });
  await tellCustomer(tx, r, "shop_return_failed", { why: { en: why.en.toLowerCase(), ar: why.ar } });
  return { id: r.id, ref: r.ref };
}

/**
 * Refunded (inside a transaction): the driver collected it and gave the money back, or the shop marks it so itself
 * (`restock` as when it accepts). The chosen items go back in stock, Cleany's order fee on the items goes back to the
 * shop's wallet, and the customer is told. RETURN_NOT_FOUND (not the driver's) · RETURN_STEP
 */
export async function refundReturn(
  tx: Queryable,
  id: string,
  by: { type: "staff"; id: string } | { type: "company"; id: string; companyId: string; branchIds: string[] | null },
  restock?: string[],
) {
  const r =
    by.type === "staff"
      ? await lock(tx, id, `AND r.staff_id = $2`, [by.id])
      : await lock(tx, id, `AND ${RETURN_COMPANY_SQL} = $2 AND ($3::uuid[] IS NULL OR o.branch_id = ANY($3))`, [by.companyId, by.branchIds]);
  if (r.status === "refunded") return { id: r.id, ref: r.ref, already: true, refundId: null as string | null };
  if (!shopCanCollect(r.status)) throw moved(r.status === "requested" ? "Accept the return first" : undefined);
  if (by.type === "company") await setRestock(tx, r.id, restock);
  const items = (await returnItems(tx, [r.id])).get(r.id) ?? [];
  // Cleany's order fee on these items back to the shop's wallet (the rest of it when the whole order is back)
  const { rows: orders } = await tx.query<{ subtotal: string; fee_amount: string | null; given: string }>(
    `SELECT o.subtotal, o.fee_amount, COALESCE((SELECT sum(x.fee_back) FROM shop_returns x WHERE x.order_id = o.id AND x.status = 'refunded'), 0) AS given
       FROM shop_orders o WHERE o.id = $1`,
    [r.order_id],
  );
  const lines = await orderReturnLines(tx, r.order_id);
  const ordered = new Map(lines.map((l) => [l.productId, l.qty]));
  const back = new Map(lines.map((l) => [l.productId, l.refunded + (items.find((i) => i.productId === l.productId)?.qty ?? 0)]));
  const whole = wholeOrder(ordered, back);
  const o = orders[0];
  const feeBack = returnFeeBack({ orderFee: o.fee_amount === null ? null : Number(o.fee_amount), subtotal: Number(o.subtotal), itemsAmount: Number(r.items_amount), givenBack: Number(o.given), wholeOrder: whole });
  if (feeBack > 0) {
    const { rows: fee } = await tx.query<{ id: string; company_id: string }>(`SELECT id, company_id FROM wallet_tx WHERE shop_order_id = $1 AND kind = 'order_fee' AND status = 'successful'`, [r.order_id]);
    if (fee[0])
      await tx.query(
        `INSERT INTO wallet_tx (company_id, ref, kind, method, amount, status, shop_order_id, shop_return_id, refund_of, note, created_by_type)
         VALUES ($1, ${TX_REF}, 'refund', 'wallet', $2, 'successful', $3, $4, $5, $6, 'system')`,
        [fee[0].company_id, feeBack, r.order_id, r.id, fee[0].id, `Order fee back · ${r.ref} (${r.order_ref})`],
      );
  }
  for (const i of items.filter((x) => x.restock))
    await moveStock(tx, i.productId, i.qty, "return", { orderId: r.order_id, note: r.ref, companyUserId: by.type === "company" ? by.id : null });
  await tx.query(`UPDATE shop_returns SET status = 'refunded', refunded_at = now(), refunded_by_type = $2, refunded_by = $3, fee_back = $4 WHERE id = $1`, [
    r.id,
    by.type === "staff" ? "staff" : "company_user",
    by.id,
    feeBack,
  ]);
  await event(tx, r, "refunded", `${r.ref} · QAR ${Number(r.refund_amount).toFixed(2)}`, by.type === "staff" ? { type: "staff", id: by.id } : { type: "company", id: by.id });
  // Mart delivery 8: paid by card, the money goes back to the card (sent once this is saved: runRefunds)
  const refundId = r.refund_method === "card" ? await queueRefund(tx, { orderId: r.order_id, amount: Number(r.refund_amount), reason: "return", returnId: r.id }) : null;
  // ... and out of the shop's wallet, where the order's card money went (part 2)
  if (r.refund_method === "card") await debitCardReturn(tx, { orderId: r.order_id, returnId: r.id, amount: Number(r.refund_amount), note: `Return ${r.ref} refunded to the card` });
  await tellCustomer(tx, r, "shop_return_refunded");
  return { id: r.id, ref: r.ref, already: false, feeBack, whole, refundId };
}
