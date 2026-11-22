import { z } from "zod";
import {
  arrivalProblem,
  bookingPolicy,
  CANCEL_FEE_PCT,
  CANCEL_FREE_HOURS,
  canOrder,
  customerNotice,
  finalQuoteTotal,
  FINAL_QUOTE_DAYS,
  FINAL_QUOTE_MAX,
  formatArrival,
  orderTab,
  ORDER_MOVES,
  ORDER_TABS,
  RESCHEDULE_HOURS,
  SITE_VISIT_FEE,
  SITE_VISIT_MINUTES,
  START_OPENS_MINUTES,
  staffNotice,
  visitStart,
  workHours,
  type OrderMove,
  type OrderTab,
  type StaffNoticeKind,
} from "@cleany/rules/orders";
import { PARTNER_KIT } from "@cleany/rules/kits";
import { readBooking, type WindowKey } from "@cleany/rules/settings";
import { CANCEL_REASON_NAMES, DECLINE_REASON_NAMES, DECLINE_REASONS, REVIEW_TAGS } from "@cleany/rules/values";
import type { BookingStatus } from "@cleany/rules/statuses";
import { addDays, availableMembers, dayKey, dayWindows, openHours, qatarDay, qatarTime } from "@cleany/rules/team";
import type { Queryable } from "./db";
import { AppError } from "./errors";
import { availabilityInputs } from "./team";
import { workHoursOf } from "./work-hours";
import { addJobPhotos, listBookingFiles, type BookingFile } from "./booking-files";

// The order engine (BUILD-PLAN.md: Bookings), shared by the Companies API (each company runs its own orders in its
// company dashboard: Cleany's own company and the partners alike) and, to oversee them, the Dashboard API. The rules
// are @cleany/rules/orders. Every step writes the booking's timeline and tells the customer (their app's bell).

export interface OrderActor {
  type: "company_user" | "staff" | "admin" | "system";
  id: string | null;
  name: string;
}

interface OrderRow {
  id: string;
  ref: string;
  company_id: string;
  company_en: string;
  company_ar: string;
  member_id: string | null;
  source: string;
  lang: "en" | "ar";
  customer_type: string;
  contact_name: string;
  contact_phone: string;
  contact_email: string | null;
  business_name: string | null;
  vat_number: string | null;
  category_key: string;
  category_en: string;
  category_ar: string;
  pricing: "estimate" | "quote";
  answers: Record<string, unknown>;
  instructions: string | null;
  address: Record<string, unknown>;
  area_key: string | null;
  area_en: string | null;
  area_ar: string | null;
  booking_type: "immediate" | "scheduled";
  preferred_date: string | null;
  time_window: WindowKey | null;
  alt_date: string | null;
  start_at: Date | null;
  end_at: Date | null;
  time_confirmed_at: Date | null;
  workers: number | null;
  hours: string | null;
  materials: boolean;
  status: BookingStatus;
  status_at: Date;
  on_the_way_at: Date | null;
  arrived_at: Date | null;
  started_at: Date | null;
  completed_at: Date | null;
  cancel_reason: string | null;
  subtotal: string | null;
  discount_kind: string | null;
  discount_amount: string;
  vat_amount: string;
  total: string | null;
  payment_method: string | null;
  payment_status: string;
  fee_pct: string | null;
  fee_amount: string | null;
  rescheduled_count: number;
  terms_version: number | null;
  cancelled_at: Date | null;
  created_at: Date;
}

const ORDER_SELECT = `
  SELECT b.id, b.ref, b.company_id, co.name_en AS company_en, co.name_ar AS company_ar, b.member_id, b.source, b.lang, b.customer_type,
         b.contact_name, b.contact_phone, b.contact_email, b.business_name, b.vat_number, b.category_key, c.name_en AS category_en, c.name_ar AS category_ar,
         b.pricing, b.answers, b.instructions, b.address, b.area_key, ar.name_en AS area_en, ar.name_ar AS area_ar, b.booking_type,
         to_char(b.preferred_date, 'YYYY-MM-DD') AS preferred_date, b.time_window, to_char(b.alt_date, 'YYYY-MM-DD') AS alt_date,
         b.start_at, b.end_at, b.time_confirmed_at, b.workers, b.hours, b.materials, b.status, b.status_at, b.on_the_way_at, b.arrived_at,
         b.started_at, b.completed_at, b.cancel_reason, b.subtotal, b.discount_kind, b.discount_amount, b.vat_amount, b.total,
         b.payment_method, b.payment_status, b.fee_pct, b.fee_amount, b.rescheduled_count, b.terms_version, b.cancelled_at, b.created_at
    FROM bookings b
    JOIN companies co ON co.id = b.company_id
    JOIN service_categories c ON c.key = b.category_key
    LEFT JOIN service_areas ar ON ar.key = b.area_key`;

const num = (v: string | null) => (v === null ? null : Number(v));

/** Booking form & rates: hours, times of day, VAT… */
async function bookingSettings(q: Queryable) {
  return readBooking((await q.query<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'booking'`)).rows[0]?.value ?? null);
}

/** The customer's time of day with its hours ("afternoon", 12:00–16:00), or null (immediate, or none) */
const windowOf = (settings: ReturnType<typeof readBooking>, key: string | null) => {
  const w = key ? settings.windows.find((x) => x.k === key) : null;
  return w ? { key: w.k, from: w.from, to: w.to } : null;
};
const iso = (d: Date | null) => (d ? d.toISOString() : null);

async function lockOrder(q: Queryable, companyId: string, id: string) {
  const row = /^[0-9a-f-]{36}$/i.test(id)
    ? (await q.query<OrderRow>(`${ORDER_SELECT} WHERE b.id = $1 AND b.company_id = $2 FOR UPDATE OF b`, [id, companyId])).rows[0]
    : null;
  if (!row) throw new AppError("ORDER_NOT_FOUND", "This order doesn't exist");
  return row;
}

const wrongStep = () => new AppError("WRONG_STEP", "This step isn't open for this order now");

/** A line in the booking's timeline */
async function addEvent(q: Queryable, bookingId: string, actor: OrderActor, kind: string, extra: { status?: BookingStatus | null; note?: string | null; data?: Record<string, unknown> } = {}) {
  await q.query(
    `INSERT INTO booking_events (booking_id, kind, status, actor_type, actor_id, note, data) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [bookingId, kind, extra.status ?? null, actor.type, actor.id, extra.note ?? null, JSON.stringify({ ...(extra.data ?? {}), by: actor.name })],
  );
}

/** The customer's notification (their app's bell), when the booking is a signed-in customer's */
async function notifyCustomer(q: Queryable, o: OrderRow, kind: string, when?: Date | null) {
  if (!o.member_id) return;
  const n = customerNotice(kind, {
    ref: o.ref,
    company: { en: o.company_en, ar: o.company_ar || o.company_en },
    when: when ? { en: formatArrival(when, "en"), ar: formatArrival(when, "ar") } : undefined,
  });
  await q.query(
    `INSERT INTO notifications (member_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [o.member_id, n.kind, n.title.en, n.title.ar, n.body.en, n.body.ar, JSON.stringify({ bookingId: o.id, ref: o.ref })],
  );
}

/** The status, and other columns (extra: "col = $3, …" with its values after the id and the status) */
/** The team members on the job now (not taken off it) */
async function teamIdsOf(q: Queryable, bookingId: string) {
  return (await q.query<{ staff_id: string }>(`SELECT staff_id FROM booking_assignments WHERE booking_id = $1 AND removed_at IS NULL`, [bookingId])).rows.map((r) => r.staff_id);
}

/** The technician of the booking's site visit still to do or done (none when there's no visit) */
async function visitTechOf(q: Queryable, bookingId: string, statuses = ["scheduled", "done"]) {
  return (
    await q.query<{ staff_id: string }>(`SELECT staff_id FROM booking_site_visits WHERE booking_id = $1 AND status = ANY($2::text[]) AND staff_id IS NOT NULL ORDER BY start_at DESC LIMIT 1`, [bookingId, statuses])
  ).rows.map((r) => r.staff_id);
}

/** Team members' notices in the Team app (their bell): `data` has the booking's id and reference (and the time) */
async function noticeStaff(q: Queryable, o: OrderRow, staffIds: string[], kind: StaffNoticeKind, when?: Date | null) {
  const ids = [...new Set(staffIds)];
  if (!ids.length) return;
  const n = staffNotice(kind, { ref: o.ref, when: when ? { en: formatArrival(when, "en"), ar: formatArrival(when, "ar") } : undefined });
  await q.query(
    `INSERT INTO staff_notices (staff_id, company_id, kind, title_en, title_ar, body_en, body_ar, data)
     SELECT unnest($1::uuid[]), $2, $3, $4, $5, $6, $7, $8`,
    [ids, o.company_id, kind, n.title.en, n.title.ar, n.body.en, n.body.ar, JSON.stringify({ bookingId: o.id, ref: o.ref, ...(when ? { start: when.toISOString() } : {}) })],
  );
}

async function setStatus(q: Queryable, id: string, status: BookingStatus, extra = "", values: unknown[] = []) {
  await q.query(`UPDATE bookings SET status = $2, status_at = now()${extra ? `, ${extra}` : ""} WHERE id = $1`, [id, status, ...values]);
}

// ---------------------------------------------------------------- the order fee (a partner's, from its category wallet)

/** Takes a partner's order fee from the booking's category wallet (the agreement's commission of the total) */
export async function takeOrderFee(q: Queryable, bookingId: string) {
  const { rows } = await q.query<{ company_id: string; kind: string; commission_pct: string; total: string | null; category_key: string; ref: string }>(
    `SELECT b.company_id, co.kind, co.commission_pct, b.total, b.category_key, b.ref FROM bookings b JOIN companies co ON co.id = b.company_id WHERE b.id = $1`,
    [bookingId],
  );
  const b = rows[0];
  if (!b || b.kind !== "partner" || !b.total || Number(b.total) <= 0 || Number(b.commission_pct) <= 0) return null;
  const pct = Number(b.commission_pct);
  const fee = Math.round(Number(b.total) * pct) / 100;
  if (fee <= 0) return null;
  await q.query(
    `INSERT INTO wallet_tx (company_id, ref, kind, method, amount, status, booking_id, order_total, pct, category_key, note, created_by_type)
     VALUES ($1, 'TX-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('wallet_tx_ref_seq')::text, 5, '0'),
             'order_fee', 'wallet', $2, 'successful', $3, $4, $5, $6, $7, 'system')`,
    [b.company_id, -fee, bookingId, b.total, pct, b.category_key, `Order fee · ${b.ref}`],
  );
  await q.query(`UPDATE bookings SET fee_pct = $2, fee_amount = $3 WHERE id = $1`, [bookingId, pct, fee]);
  return fee;
}

/** Gives the order fee back to its wallet (the order couldn't be done, or was cancelled free) */
async function refundOrderFee(q: Queryable, bookingId: string) {
  const { rows } = await q.query<{ id: string; company_id: string; amount: string; category_key: string | null; ref: string }>(
    `SELECT t.id, t.company_id, t.amount, t.category_key, b.ref FROM wallet_tx t JOIN bookings b ON b.id = t.booking_id
      WHERE t.booking_id = $1 AND t.kind = 'order_fee' AND t.status = 'successful'
        AND NOT EXISTS (SELECT 1 FROM wallet_tx r WHERE r.refund_of = t.id)`,
    [bookingId],
  );
  for (const t of rows) {
    await q.query(
      `INSERT INTO wallet_tx (company_id, ref, kind, method, amount, status, booking_id, refund_of, category_key, note, created_by_type)
       VALUES ($1, 'TX-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('wallet_tx_ref_seq')::text, 5, '0'),
               'refund', 'wallet', $2, 'successful', $3, $4, $5, $6, 'system')`,
      [t.company_id, -Number(t.amount), bookingId, t.id, t.category_key, `Order fee back · ${t.ref}`],
    );
  }
}

// ---------------------------------------------------------------- the list

const blankToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);
export const ordersQuery = z.object({
  tab: z.enum(ORDER_TABS).default("new"),
  /** The reference, the customer's name or phone */
  q: z.string().trim().max(100).optional(),
  category: z.preprocess(blankToUndefined, z.string().trim().max(60).optional()),
  /** The visit's day from / to (YYYY-MM-DD) */
  from: z.preprocess(blankToUndefined, z.string().regex(/^d{4}-d{2}-d{2}$/).optional()),
  to: z.preprocess(blankToUndefined, z.string().regex(/^d{4}-d{2}-d{2}$/).optional()),
  /** visit (soonest first; the default, latest first in Past) · newest (sent) · oldest · total */
  sort: z.preprocess(blankToUndefined, z.enum(["visit", "newest", "oldest", "total"]).default("visit")),
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(10_000).default(1)),
  pageSize: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(100).default(50)),
});

/** The tabs in SQL, as orderTab() (@cleany/rules/orders) puts them: a pending cancellation request is New */
const CANCEL_PENDING = `EXISTS (SELECT 1 FROM cancellation_requests cr WHERE cr.booking_id = b.id AND cr.status = 'pending')`;
const ORDER_TAB_SQL = `CASE
  WHEN ${CANCEL_PENDING} OR b.status IN ('received', 'reviewing', 'visit_approved', 'inspected', 'quote_accepted') THEN 'new'
  WHEN b.status IN ('completed', 'cancelled', 'unable', 'quote_declined') THEN 'past'
  WHEN b.status = 'in_progress' OR (b.status = 'assigned' AND b.start_at IS NOT NULL AND (b.start_at AT TIME ZONE 'Asia/Qatar')::date <= (now() AT TIME ZONE 'Asia/Qatar')::date) THEN 'active'
  ELSE 'upcoming' END`;
const VISIT_AT = "COALESCE(b.start_at, b.preferred_date::timestamptz, b.created_at)";

/** The company's orders in a tab, a page at a time (soonest visit first; Past latest first), and each tab's count */
export async function listOrders(q: Queryable, companyId: string, query: z.infer<typeof ordersQuery>) {
  const like = query.q ? `%${query.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
  const where = `b.company_id = $1 AND ($2::text IS NULL OR b.ref ILIKE $2 OR b.contact_name ILIKE $2 OR b.contact_phone ILIKE $2)
                 AND ($3::text IS NULL OR b.category_key = $3)
                 AND ($4::date IS NULL OR (${VISIT_AT} AT TIME ZONE 'Asia/Qatar')::date >= $4::date)
                 AND ($5::date IS NULL OR (${VISIT_AT} AT TIME ZONE 'Asia/Qatar')::date <= $5::date)`;
  const values = [companyId, like, query.category ?? null, query.from ?? null, query.to ?? null];
  const order = {
    visit: query.tab === "past" ? `${VISIT_AT} DESC` : VISIT_AT,
    newest: "b.created_at DESC",
    oldest: "b.created_at",
    total: "b.total DESC NULLS LAST",
  }[query.sort];
  const [counted, page, settings] = await Promise.all([
    q.query<{ tab: OrderTab; n: string; completed: string; to_assign: string }>(
      `SELECT ${ORDER_TAB_SQL} AS tab, count(*) AS n, count(*) FILTER (WHERE b.status = 'completed') AS completed,
              count(*) FILTER (WHERE b.status = 'confirmed') AS to_assign
         FROM bookings b WHERE ${where} GROUP BY 1`,
      values,
    ),
    q.query<OrderRow & { team: string[]; visit_at: Date | null; cancel_pending: boolean; moved_from: { date: string | null; window: string | null; start: string | null } | null }>(
      `${ORDER_SELECT.replace(
        "b.payment_method, b.payment_status",
        `b.payment_method, b.payment_status,
         ARRAY(SELECT s.name FROM booking_assignments a JOIN company_staff s ON s.id = a.staff_id WHERE a.booking_id = b.id AND a.removed_at IS NULL ORDER BY s.name) AS team,
         (SELECT v.start_at FROM booking_site_visits v WHERE v.booking_id = b.id AND v.status IN ('scheduled', 'done') ORDER BY v.start_at DESC LIMIT 1) AS visit_at,
         ${CANCEL_PENDING} AS cancel_pending,
         (SELECT e.data->'from' FROM booking_events e WHERE e.booking_id = b.id AND e.kind = 'booking.rescheduled' ORDER BY e.created_at DESC LIMIT 1) AS moved_from`,
      )}
        WHERE ${where} AND (${ORDER_TAB_SQL}) = $6
        ORDER BY ${order}, b.created_at DESC LIMIT $7 OFFSET $8`,
      [...values, query.tab, query.pageSize, (query.page - 1) * query.pageSize],
    ),
    bookingSettings(q),
  ]);
  const counts = Object.fromEntries(ORDER_TABS.map((t) => [t, Number(counted.rows.find((c) => c.tab === t)?.n ?? 0)])) as Record<OrderTab, number>;
  const sum = (k: "n" | "completed" | "to_assign") => counted.rows.reduce((n, r) => n + Number(r[k]), 0);
  const list = page.rows;
  return {
    counts: {
      ...counts,
      /** Home's totals: every order, the completed ones, and those waiting for the company (the New tab and the
       *  accepted ones still without a team) */
      total: sum("n"),
      completed: sum("completed"),
      waiting: counts.new + sum("to_assign"),
    },
    total: counts[query.tab],
    page: query.page,
    pageSize: query.pageSize,
    pages: Math.max(1, Math.ceil(counts[query.tab] / query.pageSize)),
    orders: list.map((r) => ({
      id: r.id,
      ref: r.ref,
      status: r.status,
      cancelPending: r.cancel_pending,
      category: { key: r.category_key, nameEn: r.category_en, nameAr: r.category_ar },
      customer: r.contact_name,
      area: r.area_en ? { nameEn: r.area_en, nameAr: r.area_ar } : null,
      preferredDate: r.preferred_date,
      timeWindow: r.time_window,
      /** The customer's time of day with its hours */
      window: windowOf(settings, r.time_window),
      immediate: r.booking_type === "immediate",
      startAt: iso(r.start_at),
      endAt: iso(r.end_at),
      /** A quoted request: its site visit's time (booked or done), else null */
      visitAt: iso(r.visit_at),
      workers: r.workers,
      hours: num(r.hours),
      total: num(r.total),
      paymentStatus: r.payment_status,
      team: r.team,
      /** How many times the customer moved it, and where it was before the last move (its day, time of day and arrival time if it had one) */
      rescheduled: r.rescheduled_count,
      movedFrom: r.moved_from ? { date: r.moved_from.date ?? null, window: r.moved_from.window ?? null, start: r.moved_from.start ?? null } : null,
      createdAt: iso(r.created_at),
    })),
  };
}

// ---------------------------------------------------------------- one order

/** An order as the company sees it: everything about it, its timeline, and the steps open now */
export async function loadOrder(q: Queryable, companyId: string, id: string) {
  const o = /^[0-9a-f-]{36}$/i.test(id) ? (await q.query<OrderRow>(`${ORDER_SELECT} WHERE b.id = $1 AND b.company_id = $2`, [id, companyId])).rows[0] : null;
  if (!o) throw new AppError("ORDER_NOT_FOUND", "This order doesn't exist");
  const [lines, team, events, payments] = await Promise.all([
    q.query<{ id: string; type_key: string; name_en: string; name_ar: string; hours: string | null; rate: string | null; amount: string | null }>(
      `SELECT id, type_key, name_en, name_ar, hours, rate, amount FROM booking_lines WHERE booking_id = $1 ORDER BY sort_order`,
      [o.id],
    ),
    q.query<{ id: string; name: string; name_ar: string; phone: string | null; job_title: string; job_title_ar: string }>(
      `SELECT s.id, s.name, s.name_ar, s.phone, s.job_title, s.job_title_ar FROM booking_assignments a JOIN company_staff s ON s.id = a.staff_id
        WHERE a.booking_id = $1 AND a.removed_at IS NULL ORDER BY s.name`,
      [o.id],
    ),
    q.query<{ id: string; kind: string; status: string | null; actor_type: string; note: string | null; data: Record<string, unknown>; created_at: Date }>(
      `SELECT id::text, kind, status, actor_type, note, data, created_at FROM booking_events WHERE booking_id = $1 ORDER BY created_at DESC, id DESC`,
      [o.id],
    ),
    q.query<{ id: string; kind: string; method: string; amount: string; status: string; created_at: Date }>(
      `SELECT id, kind, method, amount, status, created_at FROM booking_payments WHERE booking_id = $1 ORDER BY created_at`,
      [o.id],
    ),
  ]);
  // A quoted request's quotations (the live ones, and the earlier replaced) and its site visit; the customer's photos and
  // videos, and the inspection's photos
  const [files, inspectionPhotos, finishPhotos, settings, shop] = await Promise.all([
    listBookingFiles(q, o.id),
    listBookingFiles(q, o.id, "inspection_photo"),
    listBookingFiles(q, o.id, "finish_photo"),
    bookingSettings(q),
    // Cleany Shop orders the customer asked to come with this visit (Cleany's own visits): the team brings them
    q.query<{ id: string; ref: string; status: string; items: number; total: string; pay_method: string; payment_status: string; picked_up_at: Date | null }>(
      `SELECT o.id, o.ref, o.status, (SELECT COALESCE(sum(i.qty), 0)::int FROM shop_order_items i WHERE i.order_id = o.id) AS items, o.total,
              o.pay_method, o.payment_status, o.picked_up_at
         FROM shop_orders o WHERE o.booking_id = $1 AND o.delivery_type = 'visit' AND o.status <> 'cancelled' ORDER BY o.created_at`,
      [o.id],
    ),
  ]);
  const [quotes, visits] = await Promise.all([
    q.query<QuoteRow>(`SELECT ${QUOTE_COLUMNS} FROM booking_quotes WHERE booking_id = $1 ORDER BY sent_at DESC`, [o.id]),
    q.query<{ id: string; start_at: Date; end_at: Date; status: string; staff_id: string | null; staff: string | null; findings: string | null; issue: string | null; inspected_at: Date | null }>(
      `SELECT v.id, v.start_at, v.end_at, v.status, v.staff_id, s.name AS staff, v.findings, v.issue_en AS issue, v.inspected_at
         FROM booking_site_visits v LEFT JOIN company_staff s ON s.id = v.staff_id
        WHERE v.booking_id = $1 AND v.status <> 'cancelled' ORDER BY v.start_at DESC LIMIT 1`,
      [o.id],
    ),
  ]);
  const visit = visits.rows[0];
  const cancel = (
    await q.query<{ id: string; reason: string; note: string | null; fee_pct: string; fee_amount: string; status: string; decided_at: Date | null; decision_note: string | null; created_at: Date }>(
      `SELECT id, reason, note, fee_pct, fee_amount, status, decided_at, decision_note, created_at FROM cancellation_requests WHERE booking_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [o.id],
    )
  ).rows[0];
  const cancelPending = cancel?.status === "pending";
  // The checklist: the visit's services, each ticked when done, or skipped with the reason
  const checklist = events.rows.find((e) => e.kind === "checklist")?.data as { done?: string[]; skipped?: Array<{ id: string; reason: string }> } | undefined;
  const skipped = new Map((checklist?.skipped ?? []).map((x) => [x.id, x.reason]));
  // Once finished, every service not skipped is done (whether or not the team ticked it)
  const ticked = new Set(o.status === "completed" ? lines.rows.map((l) => l.id).filter((id) => !skipped.has(id)) : (checklist?.done ?? []));
  // What the team collected so far, against the total (less: the rest is still owed)
  const collected = Math.round(payments.rows.filter((p) => p.kind === "charge" && p.status === "succeeded").reduce((n, p) => n + Number(p.amount), 0) * 100) / 100;
  const can = Object.fromEntries((Object.keys(ORDER_MOVES) as OrderMove[]).map((m) => [m, canOrder(m, o.status)])) as Record<OrderMove, boolean>;
  // A quoted request: its own steps, then the work once the final quotation is accepted
  if (o.pricing === "quote") can.accept = o.status === "quote_accepted";
  else for (const m of ["scheduleVisit", "inspect", "sendFinal", "approveVisit", "declineVisit", "acceptFinal", "declineFinal"] as OrderMove[]) can[m] = false;
  // The customer's decisions are made in the app
  for (const m of ["approveVisit", "declineVisit", "acceptFinal", "declineFinal"] as OrderMove[]) can[m] = false;
  can.onTheWay = can.onTheWay && team.rows.length > 0 && !o.on_the_way_at;
  can.arrive = can.arrive && Boolean(o.on_the_way_at) && !o.arrived_at;
  // Start opens an hour before the arrival time (startOpensAt)
  can.start = can.start && team.rows.length > 0 && (!o.start_at || Date.now() >= o.start_at.getTime() - START_OPENS_MINUTES * 60_000);
  // A quoted request's site visit is booked once (scheduleVisit), then moved with the same endpoint (moveVisit)
  const moveVisit = can.scheduleVisit && o.status === "visit_scheduled";
  if (o.status === "visit_scheduled") can.scheduleVisit = false;
  can.collect = can.collect && ["cash", "card_on_site", null].includes(o.payment_method as string | null) && (o.payment_status === "due" || o.payment_status === "outstanding");
  return {
    order: {
      id: o.id,
      ref: o.ref,
      status: o.status,
      statusAt: iso(o.status_at),
      tab: orderTab(o.status, o.start_at, new Date(), cancelPending),
      source: o.source,
      pricing: o.pricing,
      category: { key: o.category_key, nameEn: o.category_en, nameAr: o.category_ar },
      customer: {
        type: o.customer_type,
        name: o.contact_name,
        phone: o.contact_phone,
        email: o.contact_email,
        business: o.business_name,
        taxNumber: o.vat_number,
        signedIn: Boolean(o.member_id),
      },
      address: o.address,
      area: o.area_en ? { key: o.area_key, nameEn: o.area_en, nameAr: o.area_ar } : null,
      instructions: o.instructions,
      answers: o.answers,
      immediate: o.booking_type === "immediate",
      preferredDate: o.preferred_date,
      timeWindow: o.time_window,
      /** The customer's time of day with its hours: { key, from, to } */
      window: windowOf(settings, o.time_window),
      altDate: o.alt_date,
      startAt: iso(o.start_at),
      endAt: iso(o.end_at),
      /** When the Team app shows Start: an hour before the arrival time (the API doesn't refuse an earlier start) */
      startOpensAt: o.start_at ? new Date(o.start_at.getTime() - START_OPENS_MINUTES * 60_000).toISOString() : null,
      timeConfirmedAt: iso(o.time_confirmed_at),
      workers: o.workers,
      hours: num(o.hours),
      materials: o.materials,
      onTheWayAt: iso(o.on_the_way_at),
      arrivedAt: iso(o.arrived_at),
      startedAt: iso(o.started_at),
      completedAt: iso(o.completed_at),
      cancelReason: o.cancel_reason,
      cancelledAt: iso(o.cancelled_at),
      /** How many times the customer moved it */
      rescheduled: o.rescheduled_count,
      /** The Terms version the customer accepted when booking (null: before it was kept) */
      termsVersion: o.terms_version,
      money: {
        /** An estimate's parts, so they add up: services (the lines' amounts) + materials = subtotal; subtotal − discount + vat = total.
         *  Null for a request priced by quotation (its final quotation has the parts) */
        services: o.pricing === "estimate" && o.subtotal !== null ? Math.round(lines.rows.reduce((n, l) => n + Number(l.amount ?? 0), 0) * 100) / 100 : null,
        materials:
          o.pricing === "estimate" && o.subtotal !== null ? Math.max(0, Math.round((Number(o.subtotal) - lines.rows.reduce((n, l) => n + Number(l.amount ?? 0), 0)) * 100) / 100) : null,
        subtotal: num(o.subtotal),
        discountKind: o.discount_kind,
        discount: Number(o.discount_amount),
        vat: Number(o.vat_amount),
        total: num(o.total),
        paymentMethod: o.payment_method,
        paymentStatus: o.payment_status,
        /** Collected on site so far (cash or card); with `total`: "collected X of Y" */
        collected,
        /** total − collected: what's still owed (above 0), or collected beyond the total (below 0); null without a total */
        balance: o.total === null ? null : Math.round((Number(o.total) - collected) * 100) / 100,
        feePct: num(o.fee_pct),
        fee: num(o.fee_amount),
      },
      createdAt: iso(o.created_at),
    },
    /** A quoted request: the initial and the final quotation now in play (each null until sent) */
    quotes: {
      initial: presentQuote(quotes.rows.find((r) => r.kind === "initial" && r.status !== "replaced") ?? null),
      final: presentQuote(quotes.rows.find((r) => r.kind === "final" && r.status !== "replaced") ?? null),
    },
    /** The customer's cancellation request: the one waiting for the company's decision, or the last one decided */
    cancellation: cancel
      ? {
          id: cancel.id,
          reason: cancel.reason,
          /** The reason in words, both languages (a new reason shows without an app update) */
          reasonName: (({ en, ar }) => ({ en, ar }))(CANCEL_REASON_NAMES.find((x) => x.key === cancel.reason) ?? { en: cancel.reason, ar: cancel.reason }),
          note: cancel.note, feePct: Number(cancel.fee_pct), fee: Number(cancel.fee_amount), status: cancel.status, decidedAt: iso(cancel.decided_at), decisionNote: cancel.decision_note, createdAt: iso(cancel.created_at) }
      : null,
    siteVisit: visit
      ? {
          id: visit.id,
          start: iso(visit.start_at),
          end: iso(visit.end_at),
          status: visit.status,
          staffId: visit.staff_id,
          staff: visit.staff,
          issue: visit.issue,
          findings: visit.findings,
          inspectedAt: iso(visit.inspected_at),
          /** The inspection's photos (each API adds the address to fetch one) */
          photos: inspectionPhotos,
        }
      : null,
    /** A quoted request: what the final quotation adds and how long it lasts (the quotation screen's preview) */
    quoteRules: o.pricing === "quote" ? { vatRate: settings.vatRate, validDays: FINAL_QUOTE_DAYS, visitMinutes: SITE_VISIT_MINUTES } : null,
    /** The customer's photos and videos (each API adds the address to fetch one) */
    files,
    /** The team's photos of the finished work */
    finishPhotos,
    /** Cleany Shop orders coming with this visit: the team brings them and hands them over (the Team app's delivery steps) */
    shopOrders: shop.rows.map((r) => ({
      id: r.id,
      ref: r.ref,
      status: r.status,
      itemCount: r.items,
      total: Number(r.total),
      payment: { method: r.pay_method, status: r.payment_status },
      pickedUp: Boolean(r.picked_up_at),
    })),
    lines: lines.rows.map((l) => ({
      id: l.id,
      typeKey: l.type_key,
      nameEn: l.name_en,
      nameAr: l.name_ar,
      hours: num(l.hours),
      rate: num(l.rate),
      amount: num(l.amount),
      done: ticked.has(l.id),
      /** The checklist: done · skipped (with skipReason) · todo */
      state: ticked.has(l.id) ? "done" : skipped.has(l.id) ? "skipped" : "todo",
      skipReason: skipped.get(l.id) ?? null,
    })),
    team: team.rows.map((s) => ({ id: s.id, name: s.name, nameAr: s.name_ar, phone: s.phone, jobTitle: s.job_title, jobTitleAr: s.job_title_ar })),
    payments: payments.rows.map((p) => ({ id: p.id, kind: p.kind, method: p.method, amount: Number(p.amount), status: p.status, createdAt: iso(p.created_at) })),
    events: events.rows.map((e) => ({ id: e.id, kind: e.kind, status: e.status, actorType: e.actor_type, by: (e.data?.by as string) ?? null, note: e.note, data: e.data, createdAt: iso(e.created_at) })),
    can: { ...can, moveVisit, decideCancel: cancelPending },
  };
}

// ---------------------------------------------------------------- the steps

/** A step sent again once it is already done (a retry, a second tap): answered with the order as it is, not WRONG_STEP */
function alreadyDone(move: OrderMove, o: OrderRow) {
  const at = (...statuses: string[]) => statuses.includes(o.status);
  if (move === "accept") return Boolean(o.time_confirmed_at) && at("confirmed", "assigned", "in_progress", "completed");
  if (move === "onTheWay") return Boolean(o.on_the_way_at) && at("assigned", "in_progress", "completed");
  if (move === "arrive") return Boolean(o.arrived_at) && at("assigned", "in_progress", "completed");
  if (move === "start") return at("in_progress", "completed");
  if (move === "finish") return at("completed");
  return false;
}

/** The steps that take team members' time: one at a time per company (as new bookings and moves are), so two at once can't both take someone */
const STAFFING: readonly OrderMove[] = ["accept", "assign", "scheduleVisit"];

/**
 * One step: lock the order, check the step is open, do it, write the timeline. Sent again once done: the order as it
 * is, unless `same` says the repeat asks for something else (an accept at another time: ALREADY_ACCEPTED)
 */
async function step<T>(q: Queryable, companyId: string, id: string, move: OrderMove, fn: (o: OrderRow) => Promise<T>, same?: (o: OrderRow) => void): Promise<T | undefined> {
  const o = await lockOrder(q, companyId, id);
  if (!canOrder(move, o.status)) {
    if (alreadyDone(move, o)) {
      same?.(o);
      return undefined;
    }
    throw wrongStep();
  }
  if (STAFFING.includes(move)) await q.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [companyId]);
  // A quoted request: its own steps first; the work is booked once the final quotation is accepted
  if (move === "accept" && o.pricing === "quote" && o.status !== "quote_accepted") throw wrongStep();
  if (["scheduleVisit", "inspect", "sendFinal"].includes(move) && o.pricing !== "quote") throw wrongStep();
  return fn(o);
}

export const acceptBody = z.object({ start: z.string().datetime({ offset: true }) });

/** Accept: the exact arrival time, inside the customer's time of day (or on the alternative day) */
export async function acceptOrder(q: Queryable, companyId: string, id: string, actor: OrderActor, body: z.infer<typeof acceptBody>) {
  return step(q, companyId, id, "accept", async (o) => {
    const start = new Date(body.start);
    const hours = Number(o.hours ?? 2);
    const day = qatarDay(start);
    // Quoted work: from the day after the site visit
    const visit =
      o.pricing === "quote"
        ? (
            await q.query<{ day: string }>(
              `SELECT to_char((start_at AT TIME ZONE 'Asia/Qatar')::date + 1, 'YYYY-MM-DD') AS day FROM booking_site_visits
                WHERE booking_id = $1 AND status = 'done' ORDER BY start_at DESC LIMIT 1`,
              [o.id],
            )
          ).rows[0]
        : null;
    const [settings, closed, workHours] = await Promise.all([
      q.query<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'booking'`),
      q.query<{ day: string }>(`SELECT to_char(day, 'YYYY-MM-DD') AS day FROM service_closed_days WHERE day = $1::date`, [day]),
      workHoursOf(q, companyId),
    ]);
    const problem = arrivalProblem(start, {
      window: o.time_window,
      preferredDate: o.preferred_date,
      altDate: o.alt_date,
      immediate: o.booking_type === "immediate",
      quotedFrom: o.pricing === "quote" ? (visit?.day ?? qatarDay(new Date())) : null,
      hours,
      settings: readBooking(settings.rows[0]?.value ?? null),
      closedDays: closed.rows.map((r) => r.day),
      workHours,
      now: new Date(),
    });
    if (problem) throw new AppError(problem === "past" ? "TIME_PAST" : problem === "closed" ? "TIME_CLOSED" : "TIME_OUTSIDE_WINDOW", "Choose an arrival time inside the customer's time of day and your hours");
    const end = new Date(start.getTime() + Math.round(hours * 60) * 60_000);
    // A team must be free for it (trained, on shift), counting the other work waiting
    const inputs = await availabilityInputs(q, companyId, new Date(start.getTime() - 86_400_000), new Date(end.getTime() + 86_400_000), o.id);
    const types = (await q.query<{ type_key: string }>(`SELECT type_key FROM booking_lines WHERE booking_id = $1`, [o.id])).rows.map((r) => r.type_key);
    const gap = 30 * 60_000;
    const held = inputs.holds.filter((h) => h.start.getTime() < end.getTime() + gap && h.end.getTime() > start.getTime() - gap).reduce((n, h) => n + h.workers, 0);
    if (availableMembers(inputs.members, inputs.busy, { start, end, types }).length < (o.workers ?? 1) + held) throw new AppError("NO_TEAM_FREE", "No trained team is free for the whole visit then");
    await setStatus(q, o.id, "confirmed", "start_at = $3, end_at = $4, time_confirmed_at = now()", [start, end]);
    await addEvent(q, o.id, actor, "status", { status: "confirmed", data: { start: start.toISOString(), end: end.toISOString() } });
    await notifyCustomer(q, o, "booking_confirmed", start);
  }, (o) => {
    // Accepted already: the same time is a retry; another one is a change (move the booking for that)
    if (o.start_at && o.start_at.getTime() !== new Date(body.start).getTime())
      throw new AppError("ALREADY_ACCEPTED", `Already accepted for ${o.start_at.toISOString()}: move the booking to change the time`);
  });
}

// ---------------------------------------------------------------- the times to offer (the Team app's pickers)

export const slotsQuery = z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "day: YYYY-MM-DD").optional() });

const SLOT_MINUTES = 30;

/** Every half hour from `from` until before `to`, on the Qatar day */
const halfHours = (day: string, from: string, to: string) => {
  const out: Date[] = [];
  for (let t = qatarTime(day, from).getTime(); t < qatarTime(day, to).getTime(); t += SLOT_MINUTES * 60_000) out.push(new Date(t));
  return out;
};

async function closedOn(q: Queryable, day: string) {
  return (await q.query(`SELECT 1 FROM service_closed_days WHERE day = $1::date`, [day])).rows.length ? [day] : [];
}

/**
 * The arrival times to offer when accepting: every half hour inside the customer's time of day on their day or
 * alternative day (immediate: today and tomorrow, any time open; quoted work: the customer's day first, from the day
 * after the site visit, in their time of day), each `free` when a trained team is free for the whole visit then, else `reason`: past · closed ·
 * outside_window · no_team (the shifts can't make the team then) · full (they're busy). POST /accept with a free one.
 */
export async function acceptSlots(q: Queryable, companyId: string, id: string, query: z.infer<typeof slotsQuery>) {
  const o = (await q.query<OrderRow>(`${ORDER_SELECT} WHERE b.id = $1 AND b.company_id = $2`, [id, companyId])).rows[0];
  if (!o) throw new AppError("ORDER_NOT_FOUND", "This order doesn't exist");
  if (!canOrder("accept", o.status) || (o.pricing === "quote" && o.status !== "quote_accepted")) throw wrongStep();
  const now = new Date();
  const today = qatarDay(now);
  const visitDay =
    o.pricing === "quote"
      ? (
          await q.query<{ day: string }>(
            `SELECT to_char((start_at AT TIME ZONE 'Asia/Qatar')::date + 1, 'YYYY-MM-DD') AS day FROM booking_site_visits
              WHERE booking_id = $1 AND status = 'done' ORDER BY start_at DESC LIMIT 1`,
            [o.id],
          )
        ).rows[0]?.day
      : null;
  const quotedFrom = o.pricing === "quote" ? (visitDay && visitDay > today ? visitDay : today) : null;
  // Quoted work: the customer's day and alternative day first (from the day after the site visit), then the next 14 days
  const days = quotedFrom
    ? [...new Set([...([o.preferred_date, o.alt_date].filter((d) => d && d >= quotedFrom) as string[]), ...Array.from({ length: 14 }, (_, i) => addDays(quotedFrom, i))])]
    : o.booking_type === "immediate"
      ? [today, addDays(today, 1)]
      : ([o.preferred_date, o.alt_date].filter(Boolean) as string[]);
  const day = query.day ?? days.find((d) => d >= today) ?? days[0];
  const [settings, workHours] = await Promise.all([bookingSettings(q), workHoursOf(q, companyId)]);
  // The customer's time of day (quoted work too); immediate: any time open
  const window = o.booking_type === "immediate" ? null : windowOf(settings, o.time_window);
  const hours = Number(o.hours ?? 2);
  const needed = o.workers ?? 1;
  const open = day ? openHours(settings.hours[dayKey(day)], workHours, day) : null;
  const from = window?.from ?? open?.[0];
  const to = window?.to ?? open?.[1];
  if (!day || !from || !to) return { days, day: day ?? null, window, hours, needed, slots: [] };
  const closedDays = await closedOn(q, day);
  const starts = halfHours(day, from, to);
  const inputs = await availabilityInputs(q, companyId, new Date(starts[0].getTime() - 86_400_000), new Date(starts[starts.length - 1].getTime() + 2 * 86_400_000), o.id);
  const types = (await q.query<{ type_key: string }>(`SELECT type_key FROM booking_lines WHERE booking_id = $1`, [o.id])).rows.map((r) => r.type_key);
  const gap = 30 * 60_000;
  const slots = starts.map((start) => {
    const problem = arrivalProblem(start, {
      window: o.time_window,
      preferredDate: o.preferred_date,
      altDate: o.alt_date,
      immediate: o.booking_type === "immediate",
      quotedFrom,
      hours,
      settings,
      closedDays,
      workHours,
      now,
    });
    if (problem) return { start: start.toISOString(), free: false, reason: problem };
    const end = new Date(start.getTime() + Math.round(hours * 60) * 60_000);
    const held = inputs.holds.filter((h) => h.start.getTime() < end.getTime() + gap && h.end.getTime() > start.getTime() - gap).reduce((n, h) => n + h.workers, 0);
    const free = availableMembers(inputs.members, inputs.busy, { start, end, types }).length >= needed + held;
    const staffed = availableMembers(inputs.members, [], { start, end, types }).length >= needed;
    return { start: start.toISOString(), free, reason: free ? null : staffed ? "full" : "no_team" };
  });
  return { days, day, window, hours, needed, slots };
}

/**
 * The site visit's times to offer: every half hour inside the customer's time of day (any time open when immediate)
 * on their day and alternative day (once those have passed: the next 7 days), each with how many technicians are
 * trained for the request's services and free for the 45 minutes (`technicians`), `free` when one is, else `reason`:
 * past · closed · no_team · full. GET /orders/{id}/visit-candidates?start= says who, then POST /site-visit.
 */
export async function visitSlots(q: Queryable, companyId: string, id: string, query: z.infer<typeof slotsQuery>) {
  const o = (await q.query<OrderRow>(`${ORDER_SELECT} WHERE b.id = $1 AND b.company_id = $2`, [id, companyId])).rows[0];
  if (!o) throw new AppError("ORDER_NOT_FOUND", "This order doesn't exist");
  if (o.pricing !== "quote" || !canOrder("scheduleVisit", o.status)) throw wrongStep();
  const now = new Date();
  const today = qatarDay(now);
  const asked = o.booking_type === "immediate" ? [today, addDays(today, 1)] : ([o.preferred_date, o.alt_date].filter((d) => d && d >= today) as string[]);
  const days = asked.length ? asked : Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const day = query.day ?? days[0];
  const [settings, workHours] = await Promise.all([bookingSettings(q), workHoursOf(q, companyId)]);
  const window = o.booking_type === "immediate" ? null : windowOf(settings, o.time_window);
  const open = openHours(settings.hours[dayKey(day)], workHours, day);
  const from = window?.from ?? open?.[0];
  const to = window?.to ?? open?.[1];
  if (!from || !to) return { days, day, window, minutes: SITE_VISIT_MINUTES, slots: [] };
  const closed = (await closedOn(q, day)).length > 0;
  const starts = halfHours(day, from, to);
  const inputs = await availabilityInputs(q, companyId, new Date(starts[0].getTime() - 86_400_000), new Date(starts[starts.length - 1].getTime() + 86_400_000), o.id);
  const types = (await q.query<{ type_key: string }>(`SELECT type_key FROM booking_lines WHERE booking_id = $1`, [o.id])).rows.map((r) => r.type_key);
  const slots = starts.map((start) => {
    const end = new Date(start.getTime() + SITE_VISIT_MINUTES * 60_000);
    const reasonOf = () => {
      if (start.getTime() < now.getTime()) return "past";
      if (closed || !open || start < qatarTime(day, open[0]) || end > qatarTime(day, open[1])) return "closed";
      return null;
    };
    const why = reasonOf();
    if (why) return { start: start.toISOString(), free: false, technicians: 0, reason: why };
    const technicians = availableMembers(inputs.members, inputs.busy, { start, end, types }).length;
    const staffed = availableMembers(inputs.members, [], { start, end, types }).length > 0;
    return { start: start.toISOString(), free: technicians > 0, technicians, reason: technicians > 0 ? null : staffed ? "full" : "no_team" };
  });
  return { days, day, window, minutes: SITE_VISIT_MINUTES, slots };
}

/** Who can do it: trained for every service, on shift and free for the whole visit (this order's own team included) */
export async function orderCandidates(q: Queryable, companyId: string, id: string) {
  const o = (await q.query<OrderRow>(`${ORDER_SELECT} WHERE b.id = $1 AND b.company_id = $2`, [id, companyId])).rows[0];
  if (!o) throw new AppError("ORDER_NOT_FOUND", "This order doesn't exist");
  if (!o.start_at || !o.end_at) return { members: [], needed: o.workers ?? 1 };
  const types = (await q.query<{ type_key: string }>(`SELECT type_key FROM booking_lines WHERE booking_id = $1`, [o.id])).rows.map((r) => r.type_key);
  const inputs = await availabilityInputs(q, companyId, new Date(o.start_at.getTime() - 86_400_000), new Date(o.end_at.getTime() + 86_400_000), o.id);
  const free = new Set(availableMembers(inputs.members, inputs.busy, { start: o.start_at, end: o.end_at, types }).map((m) => m.id));
  const staff = await q.query<{ id: string; name: string; name_ar: string; job_title: string; job_title_ar: string; skills: string[]; login_id: string | null }>(
    `SELECT id, name, name_ar, job_title, job_title_ar, skills, login_id FROM company_staff WHERE company_id = $1 AND status = 'active' ORDER BY name`,
    [companyId],
  );
  return {
    needed: o.workers ?? 1,
    members: staff.rows.map((s) => ({
      id: s.id,
      /** The Team app ID (E1001), for the admin's search; null until a login is given */
      employeeId: s.login_id,
      name: s.name,
      nameAr: s.name_ar,
      jobTitle: s.job_title,
      jobTitleAr: s.job_title_ar,
      free: free.has(s.id),
      // Why not, when not: not trained for every service, or not on shift / busy then
      reason: free.has(s.id) ? null : types.every((t) => s.skills.includes(t)) ? "busy" : "not_trained",
    })),
  };
}

export const assignBody = z.object({ staffIds: z.array(z.string().uuid()).min(1).max(20) });

/** Assign (or change) the team: as many as the visit needs, each free and trained */
export async function assignOrder(q: Queryable, companyId: string, id: string, actor: OrderActor, body: z.infer<typeof assignBody>) {
  return step(q, companyId, id, "assign", async (o) => {
    const ids = [...new Set(body.staffIds)];
    if (o.on_the_way_at) throw new AppError("TEAM_ON_THE_WAY", "The team is already on its way");
    if (ids.length !== (o.workers ?? 1)) throw new AppError("TEAM_SIZE", `Choose ${o.workers ?? 1} team members`);
    const c = await orderCandidates(q, companyId, id);
    if (!ids.every((s) => c.members.find((m) => m.id === s)?.free)) throw new AppError("MEMBER_NOT_FREE", "One of them isn't free or trained for this visit");
    const before = await teamIdsOf(q, o.id);
    await q.query(`UPDATE booking_assignments SET removed_at = now() WHERE booking_id = $1 AND removed_at IS NULL AND NOT (staff_id = ANY($2::uuid[]))`, [o.id, ids]);
    for (const s of ids) {
      await q.query(
        `INSERT INTO booking_assignments (booking_id, staff_id, assigned_by_type, assigned_by) VALUES ($1, $2, $3, $4)
         ON CONFLICT (booking_id, staff_id) DO UPDATE SET removed_at = NULL, assigned_at = now(), assigned_by_type = $3, assigned_by = $4`,
        [o.id, s, actor.type, actor.id],
      );
    }
    const first = o.status === "confirmed";
    await setStatus(q, o.id, "assigned");
    await addEvent(q, o.id, actor, first ? "team.assigned" : "team.changed", { status: "assigned", data: { staff: c.members.filter((m) => ids.includes(m.id)).map((m) => m.name) } });
    if (first) await notifyCustomer(q, o, "team_assigned");
    await noticeStaff(q, o, ids.filter((s) => !before.includes(s)), "job_assigned", o.start_at);
    await noticeStaff(q, o, before.filter((s) => !ids.includes(s)), "job_removed");
  });
}

/** Photos taken at a step, and where the calling API keeps private files */
export type StepPhotos = { files: { name: string; body: Buffer }[]; putPrivate: (key: string, body: Buffer) => Promise<unknown> } | null;

/** On the way, arrived, start, finish (with up to 4 photos of the work) */
export async function moveOrder(q: Queryable, companyId: string, id: string, actor: OrderActor, move: "onTheWay" | "arrive" | "start" | "finish", photos: StepPhotos = null) {
  return step(q, companyId, id, move, async (o) => {
    const team = (await q.query(`SELECT 1 FROM booking_assignments WHERE booking_id = $1 AND removed_at IS NULL LIMIT 1`, [o.id])).rows.length;
    if (!team && move !== "finish") throw new AppError("NO_TEAM", "Assign the team first");
    if (move === "onTheWay") {
      if (o.on_the_way_at) throw wrongStep();
      await q.query(`UPDATE bookings SET on_the_way_at = now() WHERE id = $1`, [o.id]);
      await addEvent(q, o.id, actor, "team.on_the_way");
      await notifyCustomer(q, o, "team_on_the_way");
    } else if (move === "arrive") {
      if (!o.on_the_way_at || o.arrived_at) throw wrongStep();
      await q.query(`UPDATE bookings SET arrived_at = now() WHERE id = $1`, [o.id]);
      await addEvent(q, o.id, actor, "team.arrived");
    } else if (move === "start") {
      await setStatus(q, o.id, "in_progress", "started_at = now(), arrived_at = COALESCE(arrived_at, now())");
      await addEvent(q, o.id, actor, "status", { status: "in_progress" });
      await notifyCustomer(q, o, "visit_started");
    } else {
      // Finishing: up to 4 photos of the work done (optional)
      if (photos?.files.length) await addJobPhotos(q, o.id, "finish_photo", photos.files, photos.putPrivate);
      await setStatus(q, o.id, "completed", "completed_at = now()");
      await addEvent(q, o.id, actor, "status", { status: "completed", data: photos?.files.length ? { photos: photos.files.length } : {} });
      await notifyCustomer(q, o, "visit_completed");
    }
  });
}

export const checklistBody = z.object({
  /** The services done (their line ids) */
  done: z.array(z.string().uuid()).max(20),
  /** The services left undone, each with why (the customer sees it) */
  skipped: z.array(z.object({ id: z.string().uuid(), reason: z.string().trim().min(1).max(200) })).max(20).default([]),
});

/** The checklist: the visit's services, ticked as each is done, or skipped with the reason */
export async function checklistOrder(q: Queryable, companyId: string, id: string, actor: OrderActor, body: z.infer<typeof checklistBody>) {
  return step(q, companyId, id, "checklist", async (o) => {
    const lines = (await q.query<{ id: string }>(`SELECT id FROM booking_lines WHERE booking_id = $1`, [o.id])).rows.map((r) => r.id);
    const done = [...new Set(body.done)].filter((d) => lines.includes(d));
    const skipped = body.skipped.filter((x, i, all) => lines.includes(x.id) && !done.includes(x.id) && all.findIndex((y) => y.id === x.id) === i);
    await addEvent(q, o.id, actor, "checklist", { data: { done, skipped, of: lines.length } });
  });
}

export const collectBody = z.object({
  method: z.enum(["cash", "card_on_site"]),
  amount: z.coerce.number().positive().max(1_000_000),
  note: z.string().trim().max(500).optional(),
});

/** What the team collected so far (successful cash and card charges) */
async function collectedOf(q: Queryable, bookingId: string) {
  return Number((await q.query<{ n: string }>(`SELECT COALESCE(sum(amount), 0) AS n FROM booking_payments WHERE booking_id = $1 AND kind = 'charge' AND status = 'succeeded'`, [bookingId])).rows[0].n);
}

/**
 * Cash or card taken by the team on site. Any amount up to what's owed is kept as taken (decided 14 November): less than
 * the total, the rest stays owed (payment `outstanding`: the order shows "collected X of Y", the customer's booking
 * `due`) and can be collected later the same way; all of it, it's `collected`. More than what's owed answers
 * AMOUNT_TOO_HIGH (15 November: no change or tips through the app).
 */
export async function collectPayment(q: Queryable, companyId: string, id: string, actor: OrderActor, body: z.infer<typeof collectBody>) {
  return step(q, companyId, id, "collect", async (o) => {
    if (o.payment_status !== "due" && o.payment_status !== "outstanding") throw new AppError("ALREADY_PAID", "The payment is already recorded");
    if (o.payment_method === "online" || o.payment_method === "pay_link") throw new AppError("PAID_ONLINE", "This booking is paid online");
    if (o.total !== null) {
      const owed = Math.round((Number(o.total) - (await collectedOf(q, o.id))) * 100) / 100;
      if (body.amount > owed + 0.005) throw new AppError("AMOUNT_TOO_HIGH", `Collect up to QAR ${owed}: what's still owed`);
    }
    await q.query(
      `INSERT INTO booking_payments (booking_id, kind, method, amount, status, recorded_by_type, recorded_by, note) VALUES ($1, 'charge', $2, $3, 'succeeded', $4, $5, $6)`,
      [o.id, body.method, body.amount, actor.type, actor.id, body.note || null],
    );
    const total = Number(o.total ?? 0);
    const collected = await collectedOf(q, o.id);
    const short = Math.round((total - collected) * 100) / 100;
    await q.query(`UPDATE bookings SET payment_status = $2, payment_method = $3 WHERE id = $1`, [o.id, short > 0 ? "outstanding" : "collected", body.method]);
    await addEvent(q, o.id, actor, "payment.collected", { data: { method: body.method, amount: body.amount, collected, total, ...(short !== 0 ? { difference: -short } : {}) } });
  });
}

/** Why it can't be done: optional (decided 14 November), shown to the customer */
export const unableBody = z.object({ reason: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().max(500).optional()) });

/** Unable to do it: the customer is told (with the reason, when given), the order fee goes back to the wallet */
export async function unableOrder(q: Queryable, companyId: string, id: string, actor: OrderActor, body: z.infer<typeof unableBody>) {
  return step(q, companyId, id, "unable", async (o) => {
    await noticeStaff(q, o, [...(await teamIdsOf(q, o.id)), ...(await visitTechOf(q, o.id, ["scheduled"]))], "job_cancelled");
    await q.query(`UPDATE booking_assignments SET removed_at = now() WHERE booking_id = $1 AND removed_at IS NULL`, [o.id]);
    await setStatus(q, o.id, "unable", "cancel_reason = $3, payment_status = CASE WHEN payment_status = 'due' THEN 'void' ELSE payment_status END", [body.reason || null]);
    await refundOrderFee(q, o.id);
    await addEvent(q, o.id, actor, "status", { status: "unable", note: body.reason || null });
    await notifyCustomer(q, o, "booking_unable");
  });
}

/** The Qatar day's start and end of the visit, for the timeline and lists */
export const visitTimes = (start: Date | null, end: Date | null) => (start && end ? { day: qatarDay(start), start: start.toISOString(), end: end.toISOString() } : null);
export { qatarTime };

// ---------------------------------------------------------------- quotations and the site visit

interface QuoteRow {
  id: string;
  kind: "initial" | "final";
  amount: string;
  min_amount: string | null;
  max_amount: string | null;
  issue_en: string | null;
  work: Array<{ en: string; ar?: string }>;
  materials: Array<{ name: { en: string; ar?: string }; qty: number; price: number; amount: number }>;
  parts: string;
  labour: string;
  duration_value: string | null;
  duration_unit: "hours" | "days" | null;
  note: string | null;
  visit_minutes: number | null;
  valid_until: Date | null;
  status: string;
  sent_at: Date;
  decided_at: Date | null;
  decline_reason: string | null;
  decline_reason_key: string | null;
}

const QUOTE_COLUMNS = `id, kind, amount, min_amount, max_amount, issue_en, work, materials, parts, labour, duration_value, duration_unit, note,
  visit_minutes, valid_until, status, sent_at, decided_at, decline_reason, decline_reason_key`;

function presentQuote(r: QuoteRow | null) {
  if (!r) return null;
  // The money, worked out from what was sent: subtotal (parts + labour) + vat = total (= amount)
  const total = Number(r.amount);
  const net = Math.round((Number(r.parts) + Number(r.labour)) * 100) / 100;
  const subtotal = net > 0 ? net : total;
  const vat = Math.round((total - subtotal) * 100) / 100;
  return {
    id: r.id,
    kind: r.kind,
    /** The total, VAT included (the same as `total`) */
    amount: total,
    subtotal,
    vat,
    /** A percent (5 = 5 %), the rate the quotation was worked out with */
    vatRate: subtotal > 0 ? Math.round((vat / subtotal) * 10_000) / 100 : 0,
    total,
    min: num(r.min_amount),
    max: num(r.max_amount),
    issue: r.issue_en,
    work: r.work.map((w) => w.en),
    materials: r.materials.map((m) => ({ name: m.name.en, nameAr: m.name.ar || m.name.en, qty: m.qty, price: m.price, amount: m.amount })),
    /** A number: the materials' total (each one in `materials`) */
    parts: Number(r.parts),
    labour: Number(r.labour),
    duration: r.duration_value && r.duration_unit ? { value: Number(r.duration_value), unit: r.duration_unit } : null,
    note: r.note,
    visitMinutes: r.visit_minutes,
    validUntil: iso(r.valid_until),
    expired: r.kind === "final" && r.status === "sent" && Boolean(r.valid_until && r.valid_until < new Date()),
    status: r.status,
    sentAt: iso(r.sent_at),
    decidedAt: iso(r.decided_at),
    /** Declined: the customer's words, and which of the reasons (price · time · other_co · not_needed · other) */
    declineReason: r.decline_reason,
    declineReasonKey: r.decline_reason_key,
    /** The reason in words, both languages (a new reason shows without an app update) */
    declineReasonName: r.decline_reason_key ? (({ en, ar }) => ({ en, ar }))(DECLINE_REASON_NAMES.find((x) => x.key === r.decline_reason_key) ?? { en: r.decline_reason_key, ar: r.decline_reason_key }) : null,
  };
}

/** The company's bell, for the customer's decisions */
async function noticeCompany(q: Queryable, o: OrderRow, kind: string, title: { en: string; ar: string }, body: { en: string; ar: string }) {
  await q.query(`INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
    o.company_id,
    kind,
    title.en,
    title.ar,
    `${o.ref}: ${body.en}`,
    `${o.ref}: ${body.ar}`,
    JSON.stringify({ bookingId: o.id }),
  ]);
}

const money = z.coerce.number().min(0).max(1_000_000);

/** Who can do the site visit at `start`: on shift and free for its 45 minutes, trained for the request's services */
export async function visitCandidates(q: Queryable, companyId: string, id: string, startIso: string) {
  const o = (await q.query<OrderRow>(`${ORDER_SELECT} WHERE b.id = $1 AND b.company_id = $2`, [id, companyId])).rows[0];
  if (!o) throw new AppError("ORDER_NOT_FOUND", "This order doesn't exist");
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) throw new AppError("VALIDATION_ERROR", "start: a time");
  const end = new Date(start.getTime() + SITE_VISIT_MINUTES * 60_000);
  const types = (await q.query<{ type_key: string }>(`SELECT type_key FROM booking_lines WHERE booking_id = $1`, [o.id])).rows.map((r) => r.type_key);
  const inputs = await availabilityInputs(q, companyId, new Date(start.getTime() - 86_400_000), new Date(end.getTime() + 86_400_000), o.id);
  const free = new Set(availableMembers(inputs.members, inputs.busy, { start, end, types }).map((m) => m.id));
  const staff = await q.query<{ id: string; name: string; name_ar: string; job_title: string; job_title_ar: string; skills: string[]; login_id: string | null }>(
    `SELECT id, name, name_ar, job_title, job_title_ar, skills, login_id FROM company_staff WHERE company_id = $1 AND status = 'active' ORDER BY name`,
    [companyId],
  );
  return {
    start: start.toISOString(),
    end: end.toISOString(),
    members: staff.rows.map((s) => ({ id: s.id, employeeId: s.login_id, name: s.name, nameAr: s.name_ar, jobTitle: s.job_title, jobTitleAr: s.job_title_ar, free: free.has(s.id), reason: free.has(s.id) ? null : types.every((t) => s.skills.includes(t)) ? "busy" : "not_trained" })),
  };
}

export const siteVisitBody = z.object({ start: z.string().datetime({ offset: true }), staffId: z.string().uuid() });

/** Schedule (or move) the free site visit with a technician free then: → visit_scheduled; the customer is told */
export async function scheduleSiteVisit(q: Queryable, companyId: string, id: string, actor: OrderActor, body: z.infer<typeof siteVisitBody>) {
  return step(q, companyId, id, "scheduleVisit", async (o) => {
    const start = new Date(body.start);
    if (start.getTime() < Date.now()) throw new AppError("TIME_PAST", "That time has passed");
    const c = await visitCandidates(q, companyId, id, body.start);
    if (!c.members.find((m) => m.id === body.staffId)?.free) throw new AppError("MEMBER_NOT_FREE", "This technician isn't free or trained for it then");
    const moved = o.status === "visit_scheduled";
    const [was] = await visitTechOf(q, o.id, ["scheduled"]);
    await q.query(`UPDATE booking_site_visits SET status = 'moved' WHERE booking_id = $1 AND status = 'scheduled'`, [o.id]);
    await q.query(
      `INSERT INTO booking_site_visits (booking_id, start_at, end_at, staff_id, status, created_by_type, created_by) VALUES ($1, $2, $3, $4, 'scheduled', $5, $6)`,
      [o.id, start, new Date(c.end), body.staffId, actor.type, actor.id],
    );
    await setStatus(q, o.id, "visit_scheduled");
    await addEvent(q, o.id, actor, moved ? "visit.moved" : "visit.scheduled", { status: "visit_scheduled", data: { start: start.toISOString(), staff: c.members.find((m) => m.id === body.staffId)?.name } });
    await notifyCustomer(q, o, "visit_scheduled", start);
    if (was === body.staffId) await noticeStaff(q, o, [body.staffId], "visit_moved", start);
    else {
      await noticeStaff(q, o, [body.staffId], "visit_assigned", start);
      if (was) await noticeStaff(q, o, [was], "job_removed");
    }
  });
}

export const inspectionBody = z.object({
  issue: z.string().trim().min(1, "What was found").max(1000),
  findings: z.string().trim().max(4000).optional(),
});

/**
 * The inspection's report (what was found, the notes, up to 4 photos): visit_scheduled → inspected. `photos` are
 * saved with it (putPrivate: the calling API's private storage).
 */
export async function recordInspection(
  q: Queryable,
  companyId: string,
  id: string,
  actor: OrderActor,
  body: z.infer<typeof inspectionBody>,
  photos: { files: { name: string; body: Buffer }[]; putPrivate: (key: string, body: Buffer) => Promise<unknown> } | null = null,
) {
  return step(q, companyId, id, "inspect", async (o) => {
    const v = await q.query(
      `UPDATE booking_site_visits SET status = 'done', inspected_at = now(), issue_en = $2, findings = $3 WHERE booking_id = $1 AND status = 'scheduled' RETURNING id`,
      [o.id, body.issue, body.findings || null],
    );
    if (!v.rowCount) throw wrongStep();
    if (photos?.files.length) await addJobPhotos(q, o.id, "inspection_photo", photos.files, photos.putPrivate);
    await setStatus(q, o.id, "inspected");
    await addEvent(q, o.id, actor, "visit.inspected", { status: "inspected", note: body.issue });
    await notifyCustomer(q, o, "inspection_done");
  });
}

export const finalQuoteBody = z.object({
  issue: z.string().trim().min(1, "The issue found").max(1000),
  work: z.array(z.string().trim().min(1).max(300)).min(1, "The work to do, line by line").max(30),
  materials: z.array(z.object({ name: z.string().trim().min(1).max(120), qty: z.coerce.number().positive().max(10_000), price: money })).max(40).default([]),
  labour: money,
  /** Whole hours or days (decided 15 November); quantities may have decimals (2.5 m of pipe) */
  duration: z.object({ value: z.coerce.number().int("Whole hours or days").min(1).max(365), unit: z.enum(["hours", "days"]) }),
  note: z.string().trim().max(2000).optional(),
});

/** VAT in percent (Booking form & rates) */
async function vatRateOf(q: Queryable) {
  return (await bookingSettings(q)).vatRate;
}

/** The final quotation, after the inspection (valid 3 days; a new one replaces it): inspected → quote_sent */
export async function sendFinalQuote(q: Queryable, companyId: string, id: string, actor: OrderActor, body: z.infer<typeof finalQuoteBody>) {
  return step(q, companyId, id, "sendFinal", async (o) => {
    const t = finalQuoteTotal({ materials: body.materials, labour: body.labour, vatRate: await vatRateOf(q) });
    if (t.total <= 0) throw new AppError("QUOTE_EMPTY", "The quotation adds up to nothing");
    if (t.total > FINAL_QUOTE_MAX) throw new AppError("QUOTE_TOO_HIGH", "A quotation can be up to QAR 1,000,000");
    await q.query(`UPDATE booking_quotes SET status = 'replaced' WHERE booking_id = $1 AND kind = 'final' AND status = 'sent'`, [o.id]);
    await q.query(
      `INSERT INTO booking_quotes (booking_id, kind, amount, issue_en, work, materials, parts, labour, duration_value, duration_unit, note, valid_until, sent_by_type, sent_by)
       VALUES ($1, 'final', $2, $3, $4, $5, $6, $7, $8, $9, $10, now() + make_interval(days => $11), $12, $13)`,
      [
        o.id,
        t.total,
        body.issue,
        JSON.stringify(body.work.map((w) => ({ en: w }))),
        JSON.stringify(body.materials.map((m) => ({ name: { en: m.name }, qty: m.qty, price: m.price, amount: Math.round(m.qty * m.price * 100) / 100 }))),
        t.parts,
        t.labour,
        body.duration.value,
        body.duration.unit,
        body.note || null,
        FINAL_QUOTE_DAYS,
        actor.type,
        actor.id,
      ],
    );
    await setStatus(q, o.id, "quote_sent");
    await addEvent(q, o.id, actor, "quote.final_sent", { status: "quote_sent", data: { total: t.total } });
    await notifyCustomer(q, o, "final_quote");
  });
}

/**
 * The customer's decision (the app, or the website's private link): approve or decline the site visit, accept or
 * decline the final quotation. Accepting it sets the booking's price and takes a partner's order fee; the company then
 * books the work. `who`: the signed-in customer, or the booking's private link (its token's hash).
 */
export async function customerDecision(
  q: Queryable,
  bookingId: string,
  who: { memberId: string | null; tokenHash: string | null },
  move: "approveVisit" | "declineVisit" | "acceptFinal" | "declineFinal",
  reason?: string,
  reasonKey?: (typeof DECLINE_REASONS)[number],
) {
  const o = /^[0-9a-f-]{36}$/i.test(bookingId)
    ? (
        await q.query<OrderRow>(
          `${ORDER_SELECT} WHERE b.id = $1 AND ((b.member_id IS NOT NULL AND b.member_id = $2) OR (b.tracking_token_hash IS NOT NULL AND b.tracking_token_hash = $3)) FOR UPDATE OF b`,
          [bookingId, who.memberId, who.tokenHash],
        )
      ).rows[0]
    : null;
  if (!o) throw new AppError("BOOKING_NOT_FOUND", "This booking doesn't exist");
  if (!canOrder(move, o.status)) throw wrongStep();
  const actor: OrderActor = { type: "system", id: who.memberId, name: "Customer" };
  const customer = async (kind: string, status: BookingStatus | null, note?: string | null, data: Record<string, unknown> = {}) =>
    q.query(`INSERT INTO booking_events (booking_id, kind, status, actor_type, actor_id, note, data) VALUES ($1, $2, $3, 'customer', $4, $5, $6)`, [
      o.id,
      kind,
      status,
      who.memberId,
      note ?? null,
      JSON.stringify(data),
    ]);

  if (move === "approveVisit" || move === "declineVisit") {
    const approve = move === "approveVisit";
    await q.query(`UPDATE booking_quotes SET status = $2, decided_at = now(), decline_reason = $3, decline_reason_key = $4 WHERE booking_id = $1 AND kind = 'initial' AND status = 'sent'`, [
      o.id,
      approve ? "approved" : "declined",
      approve ? null : reason || null,
      approve ? null : (reasonKey ?? null),
    ]);
    await setStatus(q, o.id, approve ? "visit_approved" : "quote_declined");
    await customer(approve ? "visit.approved" : "visit.declined", approve ? "visit_approved" : "quote_declined", reason, approve ? {} : { reasonKey: reasonKey ?? null });
    await noticeCompany(
      q,
      o,
      approve ? "visit_approved" : "visit_declined",
      approve ? { en: "Site visit approved", ar: "تمت الموافقة على زيارة الموقع" } : { en: "Site visit declined", ar: "رُفضت زيارة الموقع" },
      approve ? { en: "schedule the site visit with a free technician.", ar: "جدول زيارة الموقع مع فني متاح." } : { en: "the customer declined; the request is closed.", ar: "رفض العميل، وأُغلق الطلب." },
    );
  } else {
    const quote = (await q.query<QuoteRow>(`SELECT ${QUOTE_COLUMNS} FROM booking_quotes WHERE booking_id = $1 AND kind = 'final' AND status = 'sent' FOR UPDATE`, [o.id])).rows[0];
    if (!quote) throw wrongStep();
    const accept = move === "acceptFinal";
    if (accept && quote.valid_until && quote.valid_until < new Date()) {
      await q.query(`UPDATE booking_quotes SET status = 'expired' WHERE id = $1`, [quote.id]);
      throw new AppError("QUOTE_EXPIRED", "This quotation has expired: ask the company for a new one");
    }
    await q.query(`UPDATE booking_quotes SET status = $2, decided_at = now(), decline_reason = $3, decline_reason_key = $4 WHERE id = $1`, [
      quote.id,
      accept ? "accepted" : "declined",
      accept ? null : reason || null,
      accept ? null : (reasonKey ?? null),
    ]);
    if (accept) {
      const settings = readBooking((await q.query<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'booking'`)).rows[0]?.value ?? null);
      const t = finalQuoteTotal({ materials: quote.materials, labour: Number(quote.labour), vatRate: settings.vatRate });
      const hours = quote.duration_value && quote.duration_unit ? workHours({ value: Number(quote.duration_value), unit: quote.duration_unit }) : null;
      await setStatus(q, o.id, "quote_accepted", "subtotal = $3, vat_amount = $4, total = $5, hours = COALESCE($6, hours), workers = COALESCE(workers, 1)", [t.net, t.vat, t.total, hours]);
      await takeOrderFee(q, o.id);
    } else {
      await setStatus(q, o.id, "quote_declined", "payment_status = 'void'");
    }
    await customer(accept ? "quote.accepted" : "quote.declined", accept ? "quote_accepted" : "quote_declined", reason, { total: Number(quote.amount), ...(accept ? {} : { reasonKey: reasonKey ?? null }) });
    await noticeStaff(q, o, await visitTechOf(q, o.id, ["done"]), accept ? "quote_accepted" : "quote_declined");
    await noticeCompany(
      q,
      o,
      accept ? "quote_accepted" : "quote_declined",
      accept ? { en: "Quotation accepted", ar: "تم قبول عرض السعر" } : { en: "Quotation declined", ar: "رُفض عرض السعر" },
      accept ? { en: "book the work at an arrival time.", ar: "حدّد موعد تنفيذ العمل." } : { en: "the customer declined; the request is closed.", ar: "رفض العميل، وأُغلق الطلب." },
    );
  }
  void actor;
  return { id: o.id, ref: o.ref };
}

/** A booking as its customer sees it (the app, or the website's private link): where it stands, its quotations, its visit */
export async function customerBooking(q: Queryable, bookingId: string, who: { memberId: string | null; tokenHash: string | null }) {
  const row = /^[0-9a-f-]{36}$/i.test(bookingId)
    ? (
        await q.query<{ company_id: string }>(
          `SELECT company_id FROM bookings WHERE id = $1 AND ((member_id IS NOT NULL AND member_id = $2) OR (tracking_token_hash IS NOT NULL AND tracking_token_hash = $3))`,
          [bookingId, who.memberId, who.tokenHash],
        )
      ).rows[0]
    : null;
  if (!row) throw new AppError("BOOKING_NOT_FOUND", "This booking doesn't exist");
  const d = await loadOrder(q, row.company_id, bookingId);
  const review = (
    await q.query<{ id: string; rating: number; tags: string[]; comment: string | null; status: string; reply: string | null; created_at: Date }>(
      `SELECT id, rating, tags, comment, status, reply, created_at FROM reviews WHERE booking_id = $1`,
      [bookingId],
    )
  ).rows[0];
  const company = (await q.query<{ id: string; kind: string; name_en: string; name_ar: string }>(`SELECT id, kind, name_en, name_ar FROM companies WHERE id = $1`, [row.company_id])).rows[0];
  const completedAt = d.order.completedAt ? Date.parse(d.order.completedAt) : null;
  // What the customer still owes: a visit done and not paid, or a late cancellation's fee (paid in cash for now;
  // online with the card gateway)
  const paid = d.order.money.collected;
  const owed =
    (d.order.money.paymentStatus === "due" || d.order.money.paymentStatus === "outstanding") && d.order.status === "completed" && (d.order.money.total ?? 0) > paid
      ? { amount: Math.round(((d.order.money.total ?? 0) - paid) * 100) / 100, reason: "outstanding" as const }
      : d.order.money.paymentStatus === "due" && d.order.status === "cancelled" && (d.cancellation?.fee ?? 0) > 0
        ? { amount: d.cancellation!.fee, reason: "late_fee" as const }
        : null;
  // What the customer reads: no internal notes, no order fee, the team by name and role only (no personal phones)
  return {
    /** status: published · pending_moderation (a comment with a link waits for Cleany) · hidden */
    review: review ? { id: review.id, rating: review.rating, tags: review.tags, comment: review.comment, status: review.status, reply: review.reply, createdAt: iso(review.created_at) } : null,
    booking: { ...d.order, money: { ...d.order.money, feePct: undefined, fee: undefined }, customer: undefined, tab: undefined },
    company: { id: company.id, kind: company.kind, nameEn: company.name_en, nameAr: company.name_ar },
    lines: d.lines,
    payments: d.payments,
    team: d.team.map((m) => ({ id: m.id, name: m.name, nameAr: m.nameAr, jobTitle: m.jobTitle })),
    /** A quotation booking's site visit fee, QAR (0 = free: "Free inspection"); null on a priced booking (C160) */
    policy: { siteVisitFee: d.order.pricing === "quote" ? SITE_VISIT_FEE : null },
    /** final.basis: site_visit (priced after the site visit) · review (priced from the request) */
    quotes: { ...d.quotes, final: d.quotes.final ? { ...d.quotes.final, basis: d.siteVisit?.status === "done" ? "site_visit" : "review" } : null },
    siteVisit: d.siteVisit
      ? { start: d.siteVisit.start, end: d.siteVisit.end, status: d.siteVisit.status, technician: d.siteVisit.staff, issue: d.siteVisit.issue, findings: d.siteVisit.findings, photos: d.siteVisit.photos }
      : null,
    /** The customer's cancellation request: waiting for the company, or decided (fee: what a late cancellation costs) */
    cancellation: d.cancellation
      ? {
          id: d.cancellation.id,
          reason: d.cancellation.reason,
          note: d.cancellation.note,
          fee: d.cancellation.fee,
          feePct: d.cancellation.feePct,
          /** No fee (asked more than 24 h before) */
          free: d.cancellation.fee === 0,
          /** What goes back to the customer if it's accepted: paid so far less the fee */
          refund: Math.max(0, Math.round((paid - d.cancellation.fee) * 100) / 100),
          status: d.cancellation.status,
          createdAt: d.cancellation.createdAt,
          decidedAt: d.cancellation.decidedAt,
          /** The company's words with its decision (why it declined), or null */
          companyNote: d.cancellation.decisionNote,
        }
      : null,
    /** The photos and videos sent with the request (`url` added by the API) */
    files: d.files,
    /** The team's photos of the finished work (`url` added by the API) */
    finishPhotos: d.finishPhotos,
    /** What the customer still owes, or null (expiresAt: a payment link's, with the card gateway) */
    due: owed ? { ...owed, expiresAt: null } : null,
    /** Until when the visit can be rated (REVIEW_DAYS after it ended), or null */
    reviewUntil: completedAt ? new Date(completedAt + REVIEW_DAYS * 86_400_000).toISOString() : null,
    events: d.events.filter((e) => !["checklist"].includes(e.kind)).map((e) => ({ kind: e.kind, status: e.status, note: e.kind.startsWith("cancel") || e.status === "unable" ? e.note : null, createdAt: e.createdAt })),
    can: {
      approveVisit: canOrder("approveVisit", d.order.status),
      declineVisit: canOrder("declineVisit", d.order.status),
      acceptFinal: canOrder("acceptFinal", d.order.status) && !d.quotes.final?.expired,
      declineFinal: canOrder("declineFinal", d.order.status),
      /** Rate the visit: once it's completed, once, within REVIEW_DAYS */
      review: !review && d.order.status === "completed" && Boolean(d.order.completedAt) && Date.now() - Date.parse(d.order.completedAt!) < REVIEW_DAYS * 86_400_000,
      /** The receipt (GET /bookings/:id/receipt): a completed visit, or anything paid */
      receipt: d.order.status === "completed" || d.payments.some((p) => p.kind === "charge" && p.status === "succeeded"),
    },
  };
}

// ---------------------------------------------------------------- the customer's rating, and the receipt

/** How long after the visit it can be rated */
export const REVIEW_DAYS = 30;

export const reviewBody = z.object({
  rating: z.number().int().min(1).max(5),
  /** Keys from GET /app/config › values.reviewTags (punctual · thorough · …) */
  tags: z.array(z.enum(REVIEW_TAGS)).max(6).default([]),
  comment: z.string().trim().max(1000).optional(),
});

/** The customer rates a completed visit, once. A comment with a link waits for Cleany's moderation. */
export async function reviewBooking(q: Queryable, bookingId: string, who: { memberId: string | null; tokenHash: string | null }, body: z.infer<typeof reviewBody>) {
  const view = await customerBooking(q, bookingId, who);
  if (view.review) throw new AppError("ALREADY_REVIEWED", "You've already rated this visit");
  if (!view.can.review) throw new AppError("CANNOT_REVIEW", "Only a completed visit can be rated, within 30 days");
  const o = (await q.query<OrderRow>(`${ORDER_SELECT} WHERE b.id = $1 FOR UPDATE OF b`, [bookingId])).rows[0];
  const comment = body.comment || null;
  const withLink = Boolean(comment && /(https?:\/\/|www\.|\.[a-z]{2,}\/)/i.test(comment));
  await q.query(
    `INSERT INTO reviews (booking_id, company_id, member_id, rating, tags, comment, status) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [o.id, o.company_id, o.member_id, body.rating, [...new Set(body.tags)], comment, withLink ? "pending_moderation" : "published"],
  );
  await q.query(`INSERT INTO booking_events (booking_id, kind, actor_type, actor_id, data) VALUES ($1, 'review.added', 'customer', $2, $3)`, [
    o.id,
    who.memberId,
    JSON.stringify({ rating: body.rating }),
  ]);
  await noticeCompany(q, o, "review_added", { en: "New rating", ar: "تقييم جديد" }, { en: `the customer rated the visit ${body.rating}/5.`, ar: `قيّم العميل الزيارة ${body.rating}/5.` });
}

/** The receipt of a booking, as its customer sees it (the app's and the website's printable receipt) */
export async function customerReceipt(q: Queryable, bookingId: string, who: { memberId: string | null; tokenHash: string | null }) {
  const view = await customerBooking(q, bookingId, who);
  if (!view.can.receipt) throw new AppError("NO_RECEIPT_YET", "The receipt is ready once the visit is completed or paid");
  const [extra, moves] = await Promise.all([
    q
      .query<{
        name_en: string;
        name_ar: string;
        cr_number: string | null;
        company_address: string | null;
        company_city: string | null;
        company_phone: string | null;
        contact_name: string;
        contact_phone: string;
        business_name: string;
        vat_number_customer: string | null;
      }>(
        `SELECT COALESCE(NULLIF(c.name_en, ''), c.legal_name) AS name_en, c.name_ar, c.cr_number, c.address AS company_address, c.city AS company_city,
                c.contact_phone AS company_phone, b.contact_name, b.contact_phone, b.business_name, b.vat_number AS vat_number_customer
           FROM bookings b JOIN companies c ON c.id = b.company_id WHERE b.id = $1`,
        [bookingId],
      )
      .then((r) => r.rows[0]),
    // The money that moved, with who took it (the team member, or the company's office)
    q
      .query<{ id: string; kind: string; method: string; amount: string; status: string; provider_ref: string | null; staff_name: string | null; created_at: Date }>(
        `SELECT p.id, p.kind, p.method, p.amount, p.status, p.provider_ref, st.name AS staff_name, p.created_at
           FROM booking_payments p LEFT JOIN company_staff st ON st.id = p.collected_by_staff
          WHERE p.booking_id = $1 AND p.status = 'succeeded' ORDER BY p.created_at`,
        [bookingId],
      )
      .then((r) => r.rows),
  ]);
  const b = view.booking;
  const paid = view.payments.filter((p) => p.kind === "charge" && p.status === "succeeded").reduce((sum, p) => sum + p.amount, 0);
  const total = b.money.total ?? 0;
  const move = (p: (typeof moves)[number]) => ({
    id: p.id,
    kind: p.kind,
    method: p.method,
    amount: Number(p.amount),
    at: iso(p.created_at),
    /** Who took it: the team member's name, else the company */
    collectedBy: p.staff_name ?? (p.method === "cash" || p.method === "card_on_site" ? "company" : null),
    /** With the card gateway: the card and the transaction */
    card: null,
    txn: p.provider_ref,
  });
  return {
    number: b.ref,
    issuedAt: b.completedAt ?? new Date().toISOString(),
    company: {
      nameEn: extra.name_en,
      nameAr: extra.name_ar || extra.name_en,
      crNumber: extra.cr_number,
      // The city only when the address doesn't name it already (C151: not "Lusail, Qatar, Lusail")
      // The city by its name, not its key ("Doha", not "doha")
      address: (() => {
        const city = extra.company_city ? (PARTNER_KIT.cities.find((c) => c.k === extra.company_city)?.en ?? extra.company_city) : null;
        return [extra.company_address, city && !(extra.company_address ?? "").toLowerCase().includes(city.toLowerCase()) ? city : null].filter(Boolean).join(", ") || null;
      })(),
      phone: extra.company_phone || null,
      /** Qatar has no VAT today (vatRate 0): no VAT number yet */
      vatNumber: null,
    },
    customer: { name: extra.contact_name, phone: extra.contact_phone, business: extra.business_name || null, vatNumber: extra.vat_number_customer || null },
    address: b.address,
    area: b.area,
    visit: { start: b.startAt, end: b.endAt ?? null, completedAt: b.completedAt },
    category: b.category,
    lines: view.lines.map((l) => ({ nameEn: l.nameEn, nameAr: l.nameAr, hours: l.hours, amount: l.amount })),
    money: { subtotal: b.money.subtotal, discount: b.money.discount, vat: b.money.vat, total, currency: "QAR" },
    payments: moves.filter((p) => p.kind !== "refund").map(move),
    refunds: moves.filter((p) => p.kind === "refund").map(move),
    paid: Math.round(paid * 100) / 100,
    due: Math.max(0, Math.round((total - paid) * 100) / 100),
  };
}

// ---------------------------------------------------------------- rescheduling and cancelling

type Who = { memberId: string | null; tokenHash: string | null };

/** The customer's booking (theirs, or the one the private link opens), locked */
async function lockCustomerBooking(q: Queryable, bookingId: string, who: Who) {
  const o = /^[0-9a-f-]{36}$/i.test(bookingId)
    ? (
        await q.query<OrderRow & { company_kind: "cleany" | "partner" }>(
          `${ORDER_SELECT.replace("co.name_ar AS company_ar,", "co.name_ar AS company_ar, co.kind AS company_kind,")}
            WHERE b.id = $1 AND ((b.member_id IS NOT NULL AND b.member_id = $2) OR (b.tracking_token_hash IS NOT NULL AND b.tracking_token_hash = $3)) FOR UPDATE OF b`,
          [bookingId, who.memberId, who.tokenHash],
        )
      ).rows[0]
    : null;
  if (!o) throw new AppError("BOOKING_NOT_FOUND", "This booking doesn't exist");
  return o;
}

async function policyOf(q: Queryable, o: OrderRow & { company_kind: "cleany" | "partner" }) {
  const settings = readBooking((await q.query<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'booking'`)).rows[0]?.value ?? null);
  const pending = (await q.query(`SELECT 1 FROM cancellation_requests WHERE booking_id = $1 AND status = 'pending'`, [o.id])).rows.length > 0;
  return bookingPolicy({
    status: o.status,
    pricing: o.pricing,
    companyKind: o.company_kind,
    start: visitStart({ startAt: o.start_at, preferredDate: o.preferred_date, timeWindow: o.time_window }, settings.windows),
    onTheWay: Boolean(o.on_the_way_at),
    total: num(o.total),
    cancelPending: pending,
    now: new Date(),
  });
}

/**
 * What the customer can do now: move it (until when, at least RESCHEDULE_HOURS before) and ask to cancel it (free until
 * CANCEL_FREE_HOURS before, then CANCEL_FEE_PCT of the total; refund: what would go back of what's been paid)
 */
export async function customerPolicy(q: Queryable, bookingId: string, who: Who) {
  const o = await lockCustomerBooking(q, bookingId, who);
  const p = await policyOf(q, o);
  const paid = await collectedOf(q, o.id);
  return {
    reschedule: { ...p.reschedule, minHours: RESCHEDULE_HOURS },
    cancel: { ...p.cancel, freeCancelHours: CANCEL_FREE_HOURS, lateFeePct: CANCEL_FEE_PCT, paid, refund: Math.max(0, Math.round((paid - p.cancel.fee) * 100) / 100) },
  };
}

export const rescheduleBody = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
  window: z.enum(["morning", "afternoon", "evening"]),
  altDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** The customer moves the visit: a free time of day again, the price kept, the company confirms the arrival again */
export async function rescheduleBooking(q: Queryable, bookingId: string, who: Who, body: z.infer<typeof rescheduleBody>) {
  const o = await lockCustomerBooking(q, bookingId, who);
  const policy = await policyOf(q, o);
  if (!policy.reschedule.allowed) throw new AppError(policy.reschedule.reason === "too_late" ? "TOO_LATE_TO_MOVE" : policy.reschedule.reason === "cancel_pending" ? "CANCEL_PENDING" : "WRONG_STEP", "This visit can't be moved now");
  const settings = readBooking((await q.query<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'booking'`)).rows[0]?.value ?? null);
  const now = new Date();
  const today = qatarDay(now);
  if (body.date < today || body.date > addDays(today, settings.daysAhead)) throw new AppError("DATE_OUT_OF_RANGE", "Choose a day within the booking window");
  // The new time of day must be free (this booking's own team and hold left out)
  await q.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [o.company_id]);
  const types = (await q.query<{ type_key: string }>(`SELECT type_key FROM booking_lines WHERE booking_id = $1`, [o.id])).rows.map((r) => r.type_key);
  const closed = (await q.query<{ day: string }>(`SELECT to_char(day, 'YYYY-MM-DD') AS day FROM service_closed_days WHERE day = $1::date`, [body.date])).rows.map((r) => r.day);
  const inputs = await availabilityInputs(q, o.company_id, qatarTime(body.date, "00:00"), qatarTime(addDays(body.date, 1), "00:00"), o.id);
  const w = dayWindows({ day: body.date, settings, closedDays: closed, ...inputs, need: { types, hours: Number(o.hours ?? 2), teamSize: o.workers ?? 1 }, now }).find((x) => x.k === body.window);
  if (!w?.ok) throw new AppError("SLOT_TAKEN", "No team is free for that time of day: choose another");
  await noticeStaff(q, o, await teamIdsOf(q, o.id), "job_moved");
  await q.query(`UPDATE booking_assignments SET removed_at = now() WHERE booking_id = $1 AND removed_at IS NULL`, [o.id]);
  await setStatus(
    q,
    o.id,
    "received",
    "booking_type = 'scheduled', preferred_date = $3, time_window = $4, alt_date = $5, start_at = NULL, end_at = NULL, time_confirmed_at = NULL, reminded_at = NULL, rescheduled_count = rescheduled_count + 1",
    [body.date, body.window, body.altDate && body.altDate !== body.date ? body.altDate : null],
  );
  await q.query(`INSERT INTO booking_events (booking_id, kind, status, actor_type, actor_id, data) VALUES ($1, 'booking.rescheduled', 'received', 'customer', $2, $3)`, [
    o.id,
    who.memberId,
    JSON.stringify({ from: { date: o.preferred_date, window: o.time_window, start: iso(o.start_at) }, to: body }),
  ]);
  await noticeCompany(q, o, "order_rescheduled", { en: "Order moved", ar: "تم تغيير موعد الطلب" }, { en: "the customer moved it: accept it again at an arrival time.", ar: "غيّر العميل الموعد: اقبله مجددًا بموعد وصول." });
  await notifyCustomer(q, o, "booking_rescheduled");
  return { id: o.id };
}

export const cancelRequestBody = z.object({
  reason: z.enum(["plans", "mistake", "time", "price", "other"]),
  note: z.string().trim().max(500).optional(),
});

/** The customer asks the company to cancel (a partner's booking): free until 24 h before, 50 % after, fixed now */
export async function requestCancellation(q: Queryable, bookingId: string, who: Who, body: z.infer<typeof cancelRequestBody>) {
  const o = await lockCustomerBooking(q, bookingId, who);
  const policy = await policyOf(q, o);
  if (!policy.cancel.allowed) throw new AppError(policy.cancel.reason === "cleany" ? "CANNOT_CANCEL" : policy.cancel.reason === "pending" ? "CANCEL_PENDING" : "WRONG_STEP", "This booking can't be cancelled now");
  await q.query(`INSERT INTO cancellation_requests (booking_id, reason, note, fee_pct, fee_amount) VALUES ($1, $2, $3, $4, $5)`, [o.id, body.reason, body.note || null, policy.cancel.feePct, policy.cancel.fee]);
  await q.query(`INSERT INTO booking_events (booking_id, kind, actor_type, actor_id, note, data) VALUES ($1, 'cancel.requested', 'customer', $2, $3, $4)`, [
    o.id,
    who.memberId,
    body.note || null,
    JSON.stringify({ reason: body.reason, feePct: policy.cancel.feePct, fee: policy.cancel.fee }),
  ]);
  await noticeCompany(q, o, "cancel_requested", { en: "Cancellation request", ar: "طلب إلغاء" }, { en: "the customer asks to cancel: accept or decline it.", ar: "يطلب العميل الإلغاء: اقبل الطلب أو ارفضه." });
  return { id: o.id, feePct: policy.cancel.feePct, fee: policy.cancel.fee };
}

export const cancelDecisionBody = z.object({ decision: z.enum(["accept", "decline"]), note: z.string().trim().max(500).optional() });

/** The company accepts (cancelled; the order fee back; a late request's fee due) or declines a cancellation request */
export async function decideCancellation(q: Queryable, companyId: string, id: string, actor: OrderActor, body: z.infer<typeof cancelDecisionBody>) {
  const o = await lockOrder(q, companyId, id);
  const r = (await q.query<{ id: string; fee_amount: string; fee_pct: string; reason: string | null }>(`SELECT id, fee_amount, fee_pct, reason FROM cancellation_requests WHERE booking_id = $1 AND status = 'pending' FOR UPDATE`, [o.id])).rows[0];
  if (!r) throw new AppError("NO_CANCEL_REQUEST", "There's no cancellation request waiting");
  const accept = body.decision === "accept";
  await q.query(`UPDATE cancellation_requests SET status = $2, decided_at = now(), decided_by_type = $3, decided_by = $4, decision_note = $5 WHERE id = $1`, [r.id, accept ? "accepted" : "declined", actor.type, actor.id, body.note || null]);
  if (accept) {
    const fee = Number(r.fee_amount);
    await noticeStaff(q, o, await teamIdsOf(q, o.id), "job_cancelled");
    await q.query(`UPDATE booking_assignments SET removed_at = now() WHERE booking_id = $1 AND removed_at IS NULL`, [o.id]);
    await setStatus(q, o.id, "cancelled", "cancelled_at = now(), cancel_reason = $3, payment_status = CASE WHEN $4::numeric > 0 THEN 'due' ELSE 'void' END", [r.reason || "other", fee]);
    await refundOrderFee(q, o.id);
  }
  // The booking keeps the customer's reason (C150); the company's note is the request's `decision_note` (cancellation.companyNote)
  await addEvent(q, o.id, actor, accept ? "cancel.accepted" : "cancel.declined", { status: accept ? "cancelled" : null, note: body.note || null, data: { fee: Number(r.fee_amount) } });
  await notifyCustomer(q, o, accept ? "cancel_accepted" : "cancel_declined");
}

// ---------------------------------------------------------------- background jobs (the Dashboard API runs them)

/** A cancellation request still waiting when the visit starts lapses (declined by itself); the visit goes ahead */
export async function lapseCancellations(q: Queryable) {
  const { rows } = await q.query<{ booking_id: string }>(
    `UPDATE cancellation_requests r SET status = 'lapsed', decided_at = now(), decided_by_type = 'system'
       FROM bookings b
      WHERE r.booking_id = b.id AND r.status = 'pending' AND b.start_at IS NOT NULL AND b.start_at <= now()
      RETURNING r.booking_id`,
  );
  for (const r of rows) await q.query(`INSERT INTO booking_events (booking_id, kind, actor_type) VALUES ($1, 'cancel.lapsed', 'system')`, [r.booking_id]);
  return { lapsed: rows.length };
}

/** The customer's reminder the day before a confirmed visit (once) */
export async function remindVisits(q: Queryable) {
  const { rows } = await q.query<OrderRow>(
    `${ORDER_SELECT}
      WHERE b.status IN ('confirmed', 'assigned') AND b.reminded_at IS NULL AND b.start_at BETWEEN now() + interval '20 hours' AND now() + interval '26 hours'
      LIMIT 500`,
  );
  for (const o of rows) {
    await q.query(`UPDATE bookings SET reminded_at = now() WHERE id = $1`, [o.id]);
    await notifyCustomer(q, o, "visit_reminder", o.start_at);
  }
  return { reminded: rows.length };
}

/** Final quotations past their 3 days: expired (the company can send a new one) */
export async function expireQuotes(q: Queryable) {
  const { rows } = await q.query<{ booking_id: string }>(`UPDATE booking_quotes SET status = 'expired' WHERE kind = 'final' AND status = 'sent' AND valid_until < now() RETURNING booking_id`);
  for (const r of rows) {
    const o = (await q.query<OrderRow>(`${ORDER_SELECT} WHERE b.id = $1`, [r.booking_id])).rows[0];
    if (!o) continue;
    await q.query(`INSERT INTO booking_events (booking_id, kind, actor_type) VALUES ($1, 'quote.expired', 'system')`, [o.id]);
    await notifyCustomer(q, o, "quote_expired");
  }
  return { expired: rows.length };
}
