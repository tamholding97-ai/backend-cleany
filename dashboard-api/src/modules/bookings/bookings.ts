import { z } from "zod";
import { BOOKING_STATUSES } from "@cleany/rules/statuses";
import { cancelDecisionBody, decideCancellation, loadOrder, type OrderActor } from "@cleany/server/orders";
import { bookingFileFor, fileResponse } from "@cleany/server/booking-files";
import { getPrivate } from "@/lib/storage";
import { audit } from "@/lib/audit";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";

// Operations -> Bookings and Cancellation requests: every company's bookings (Cleany's own company included), to
// oversee them. Each company runs its own orders in its company pages (/company/orders); here Cleany's team sees
// them all, filters and opens them, and (bookings.refund) answers a customer's cancellation request a company
// left waiting. The engine is packages/server/src/orders.ts.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const day = z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional());

/** The same tabs as the companies' Orders: what waits for the company, what's coming, under way today, done */
const TAB_SQL = {
  new: `(b.status IN ('received', 'reviewing', 'visit_approved', 'inspected', 'quote_accepted')
         OR EXISTS (SELECT 1 FROM cancellation_requests cr WHERE cr.booking_id = b.id AND cr.status = 'pending'))`,
  active: `(b.status = 'in_progress' OR (b.status = 'assigned' AND (b.start_at AT TIME ZONE 'Asia/Qatar')::date <= (now() AT TIME ZONE 'Asia/Qatar')::date))`,
  past: `b.status IN ('completed', 'cancelled', 'unable', 'quote_declined')`,
} as const;
const UPCOMING_SQL = `NOT ${TAB_SQL.new} AND NOT ${TAB_SQL.active} AND NOT (${TAB_SQL.past})`;
const TABS = ["all", "new", "upcoming", "active", "past"] as const;
const tabSql = (tab: (typeof TABS)[number]) => (tab === "all" ? "true" : tab === "upcoming" ? UPCOMING_SQL : TAB_SQL[tab]);

const SORT_SQL = {
  newest: "b.created_at DESC",
  oldest: "b.created_at",
  visit: "COALESCE(b.start_at, b.preferred_date::timestamptz, b.created_at), b.created_at",
} as const;

const listQuery = z.object({
  tab: z.preprocess(blank, z.enum(TABS).default("all")),
  status: z.preprocess(blank, z.enum(BOOKING_STATUSES).optional()),
  companyId: z.preprocess(blank, z.string().uuid().optional()),
  /** One customer's (their page in Customers) */
  memberId: z.preprocess(blank, z.string().uuid().optional()),
  category: z.preprocess(blank, z.string().trim().max(60).optional()),
  /** The visit's day (or the chosen day, before the arrival time is set) */
  from: day,
  to: day,
  /** The reference (CLN-40012), the customer's name or phone */
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  sort: z.preprocess(blank, z.enum(["newest", "oldest", "visit"]).default("newest")),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(25)),
});

// GET /api/v1/bookings?tab=all|new|upcoming|active|past&status&companyId&memberId&category&from&to&q&sort=newest|oldest|visit&page&pageSize
//   -> { items, total, page, pageSize, counts: { all, new, upcoming, active, past } }
export const listRoute = route(
  async ({ req }) => {
    const q = parseQuery(req, listQuery);
    const like = q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    // The filters, without the tab (the tabs' counts use them too)
    const where = `($1::text IS NULL OR b.status = $1)
       AND ($2::uuid IS NULL OR b.company_id = $2)
       AND ($3::text IS NULL OR b.category_key = $3)
       AND ($4::date IS NULL OR COALESCE((b.start_at AT TIME ZONE 'Asia/Qatar')::date, b.preferred_date) >= $4::date)
       AND ($5::date IS NULL OR COALESCE((b.start_at AT TIME ZONE 'Asia/Qatar')::date, b.preferred_date) <= $5::date)
       AND ($6::text IS NULL OR b.ref ILIKE $6 OR b.contact_name ILIKE $6 OR b.contact_phone ILIKE $6)
       AND ($7::uuid IS NULL OR b.member_id = $7)`;
    const values = [q.status ?? null, q.companyId ?? null, q.category ?? null, q.from ?? null, q.to ?? null, like, q.memberId ?? null];
    const [rows, counts] = await Promise.all([
      queryRows<{
        id: string;
        ref: string;
        status: string;
        pricing: string;
        company_id: string;
        company_kind: string;
        company_en: string;
        company_ar: string;
        category_key: string;
        category_en: string;
        category_ar: string;
        contact_name: string;
        contact_phone: string;
        area_en: string | null;
        area_ar: string | null;
        preferred_date: string | null;
        time_window: string | null;
        start_at: Date | null;
        total: string | null;
        payment_method: string | null;
        payment_status: string;
        source: string;
        created_at: Date;
        cancel_pending: boolean;
      }>(
        `SELECT b.id, b.ref, b.status, b.pricing, b.company_id, co.kind AS company_kind, COALESCE(NULLIF(co.name_en, ''), co.legal_name) AS company_en,
                co.name_ar AS company_ar, b.category_key, c.name_en AS category_en, c.name_ar AS category_ar, b.contact_name, b.contact_phone,
                ar.name_en AS area_en, ar.name_ar AS area_ar, to_char(b.preferred_date, 'YYYY-MM-DD') AS preferred_date, b.time_window, b.start_at,
                b.total, b.payment_method, b.payment_status, b.source, b.created_at,
                EXISTS (SELECT 1 FROM cancellation_requests cr WHERE cr.booking_id = b.id AND cr.status = 'pending') AS cancel_pending
           FROM bookings b
           JOIN companies co ON co.id = b.company_id
           JOIN service_categories c ON c.key = b.category_key
           LEFT JOIN service_areas ar ON ar.key = b.area_key
          WHERE ${where} AND ${tabSql(q.tab)}
          ORDER BY ${SORT_SQL[q.sort]}
          LIMIT $8 OFFSET $9`,
        [...values, q.pageSize, (q.page - 1) * q.pageSize],
      ),
      queryOne<Record<(typeof TABS)[number], string>>(
        `SELECT count(*) AS all,
                count(*) FILTER (WHERE ${TAB_SQL.new}) AS new,
                count(*) FILTER (WHERE ${UPCOMING_SQL}) AS upcoming,
                count(*) FILTER (WHERE ${TAB_SQL.active}) AS active,
                count(*) FILTER (WHERE ${TAB_SQL.past}) AS past
           FROM bookings b WHERE ${where}`,
        values,
      ),
    ]);
    const n = Object.fromEntries(TABS.map((t) => [t, Number(counts?.[t] ?? 0)])) as Record<(typeof TABS)[number], number>;
    return ok({
      items: rows.map((r) => ({
        id: r.id,
        ref: r.ref,
        status: r.status,
        pricing: r.pricing,
        company: { id: r.company_id, cleany: r.company_kind === "cleany", nameEn: r.company_en, nameAr: r.company_ar },
        category: { key: r.category_key, nameEn: r.category_en, nameAr: r.category_ar },
        customer: { name: r.contact_name, phone: r.contact_phone },
        area: r.area_en ? { nameEn: r.area_en, nameAr: r.area_ar } : null,
        preferredDate: r.preferred_date,
        timeWindow: r.time_window,
        startAt: r.start_at?.toISOString() ?? null,
        total: r.total === null ? null : Number(r.total),
        paymentMethod: r.payment_method,
        paymentStatus: r.payment_status,
        source: r.source,
        cancelPending: r.cancel_pending,
        createdAt: r.created_at.toISOString(),
      })),
      total: n[q.tab],
      page: q.page,
      pageSize: q.pageSize,
      counts: n,
    });
  },
  { permission: "bookings.view" },
);

// GET /api/v1/bookings/filters -> { companies, categories } (the filters' choices)
export const filtersRoute = route(
  async () => {
    const [companies, categories] = await Promise.all([
      queryRows<{ id: string; kind: string; name_en: string; name_ar: string }>(
        `SELECT id, kind, COALESCE(NULLIF(name_en, ''), legal_name) AS name_en, name_ar FROM companies
          WHERE deleted_at IS NULL AND (kind = 'cleany' OR EXISTS (SELECT 1 FROM bookings b WHERE b.company_id = companies.id))
          ORDER BY (kind = 'cleany') DESC, name_en`,
      ),
      queryRows<{ key: string; name_en: string; name_ar: string }>(`SELECT key, name_en, name_ar FROM service_categories ORDER BY sort_order, name_en`),
    ]);
    return ok({
      companies: companies.map((c) => ({ id: c.id, cleany: c.kind === "cleany", nameEn: c.name_en, nameAr: c.name_ar })),
      categories: categories.map((c) => ({ key: c.key, nameEn: c.name_en, nameAr: c.name_ar })),
    });
  },
  { permission: "bookings.view" },
);

async function companyOf(id: string) {
  const row = /^[0-9a-f-]{36}$/i.test(id)
    ? await queryOne<{ company_id: string; kind: string; name_en: string; name_ar: string; ref: string }>(
        `SELECT b.company_id, co.kind, COALESCE(NULLIF(co.name_en, ''), co.legal_name) AS name_en, co.name_ar, co.ref
           FROM bookings b JOIN companies co ON co.id = b.company_id WHERE b.id = $1`,
        [id],
      )
    : null;
  if (!row) throw new AppError("BOOKING_NOT_FOUND", "This booking doesn't exist");
  return row;
}

/** One booking as Cleany's team sees it: everything the company sees, its company, and its cancellation request */
async function loadBooking(id: string) {
  const c = await companyOf(id);
  const o = await loadOrder(db, c.company_id, id);
  const url = <T extends { id: string }>(f: T) => ({ ...f, url: `/api/v1/bookings/${o.order.id}/files/${f.id}` });
  return {
    ...o,
    files: o.files.map(url),
    finishPhotos: o.finishPhotos.map(url),
    siteVisit: o.siteVisit ? { ...o.siteVisit, photos: o.siteVisit.photos.map(url) } : null,
    company: { id: c.company_id, cleany: c.kind === "cleany", nameEn: c.name_en, nameAr: c.name_ar, ref: c.ref },
  };
}

// GET /api/v1/bookings/:id -> { order, company, quotes, siteVisit, cancellation, files, lines, team, payments, events }
export const detailRoute = route<{ id: string }>(async ({ params }) => ok(await loadBooking(params.id)), { permission: "bookings.view" });

// GET /api/v1/bookings/:id/files/:fileId -> the customer's photo (WebP) or video sent with the request
export const fileRoute = route<{ id: string; fileId: string }>(
  async ({ params }) => {
    const c = await companyOf(params.id);
    const file = await bookingFileFor(db, params.id, params.fileId);
    const body = await getPrivate(file.storage_key);
    if (!body || !c) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
    return fileResponse(file, body);
  },
  { permission: "bookings.view" },
);

// ---------------------------------------------------------------- cancellation requests

const cancellationsQuery = z.object({
  status: z.preprocess(blank, z.enum(["pending", "accepted", "declined", "lapsed", "all"]).default("pending")),
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(25)),
});

// GET /api/v1/cancellations?status=pending|accepted|declined|lapsed|all&q&page&pageSize
//   -> { items, total, page, pageSize, counts: { pending, accepted, declined, lapsed } } (pending: the visit soonest first)
export const cancellationsRoute = route(
  async ({ req }) => {
    const q = parseQuery(req, cancellationsQuery);
    const like = q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const filter = `($1::text = 'all' OR r.status = $1) AND ($2::text IS NULL OR b.ref ILIKE $2 OR b.contact_name ILIKE $2 OR b.contact_phone ILIKE $2)`;
    const [rows, counts] = await Promise.all([
      queryRows<{
        id: string;
        booking_id: string;
        ref: string;
        booking_status: string;
        company_id: string;
        company_en: string;
        company_ar: string;
        contact_name: string;
        contact_phone: string;
        reason: string;
        note: string | null;
        fee_pct: string;
        fee_amount: string;
        total: string | null;
        status: string;
        start_at: Date | null;
        preferred_date: string | null;
        decided_at: Date | null;
        decided_by_type: string | null;
        decision_note: string | null;
        created_at: Date;
      }>(
        `SELECT r.id, r.booking_id, b.ref, b.status AS booking_status, b.company_id, COALESCE(NULLIF(co.name_en, ''), co.legal_name) AS company_en, co.name_ar AS company_ar,
                b.contact_name, b.contact_phone, r.reason, r.note, r.fee_pct, r.fee_amount, b.total, r.status, b.start_at,
                to_char(b.preferred_date, 'YYYY-MM-DD') AS preferred_date, r.decided_at, r.decided_by_type, r.decision_note, r.created_at
           FROM cancellation_requests r JOIN bookings b ON b.id = r.booking_id JOIN companies co ON co.id = b.company_id
          WHERE ${filter}
          ORDER BY CASE WHEN r.status = 'pending' THEN COALESCE(b.start_at, b.preferred_date::timestamptz) END, r.created_at DESC
          LIMIT $3 OFFSET $4`,
        [q.status, like, q.pageSize, (q.page - 1) * q.pageSize],
      ),
      queryOne<{ pending: string; accepted: string; declined: string; lapsed: string; all: string }>(
        `SELECT count(*) FILTER (WHERE r.status = 'pending') AS pending, count(*) FILTER (WHERE r.status = 'accepted') AS accepted,
                count(*) FILTER (WHERE r.status = 'declined') AS declined, count(*) FILTER (WHERE r.status = 'lapsed') AS lapsed, count(*) AS all
           FROM cancellation_requests r JOIN bookings b ON b.id = r.booking_id
          WHERE ($1::text IS NULL OR b.ref ILIKE $1 OR b.contact_name ILIKE $1 OR b.contact_phone ILIKE $1)`,
        [like],
      ),
    ]);
    const n = { pending: Number(counts?.pending ?? 0), accepted: Number(counts?.accepted ?? 0), declined: Number(counts?.declined ?? 0), lapsed: Number(counts?.lapsed ?? 0), all: Number(counts?.all ?? 0) };
    return ok({
      items: rows.map((r) => ({
        id: r.id,
        bookingId: r.booking_id,
        ref: r.ref,
        bookingStatus: r.booking_status,
        company: { id: r.company_id, nameEn: r.company_en, nameAr: r.company_ar },
        customer: { name: r.contact_name, phone: r.contact_phone },
        reason: r.reason,
        note: r.note,
        feePct: Number(r.fee_pct),
        fee: Number(r.fee_amount),
        total: r.total === null ? null : Number(r.total),
        status: r.status,
        visit: r.start_at?.toISOString() ?? r.preferred_date,
        decidedAt: r.decided_at?.toISOString() ?? null,
        decidedBy: r.decided_by_type,
        decisionNote: r.decision_note,
        createdAt: r.created_at.toISOString(),
      })),
      total: n[q.status],
      page: q.page,
      pageSize: q.pageSize,
      counts: n,
    });
  },
  { permission: "bookings.view" },
);

// POST /api/v1/cancellations/:id/decision { decision: accept | decline, note? } -> the booking (bookings.refund: answered
// for a company that left it waiting; the customer and the company are told)
export const decideRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, cancelDecisionBody);
    const r = /^[0-9a-f-]{36}$/i.test(params.id)
      ? await queryOne<{ booking_id: string; company_id: string; ref: string }>(
          `SELECT r.booking_id, b.company_id, b.ref FROM cancellation_requests r JOIN bookings b ON b.id = r.booking_id WHERE r.id = $1`,
          [params.id],
        )
      : null;
    if (!r) throw new AppError("NO_CANCEL_REQUEST", "There's no cancellation request waiting");
    const actor: OrderActor = { type: "admin", id: user.id, name: (user.name || user.email).slice(0, 120) };
    await withTransaction(async (q) => {
      await decideCancellation(q, r.company_id, r.booking_id, actor, body);
      await q.query(`INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, 'cancel_decided_by_cleany', $2, $3, $4, $5, $6)`, [
        r.company_id,
        "Cancellation answered by Cleany",
        "ردّت كليني على طلب الإلغاء",
        `${r.ref}: Cleany's team ${body.decision === "accept" ? "accepted" : "declined"} the customer's cancellation request.`,
        `${r.ref}: ${body.decision === "accept" ? "قبل" : "رفض"} فريق كليني طلب الإلغاء من العميل.`,
        JSON.stringify({ bookingId: r.booking_id }),
      ]);
    });
    await audit(req, user.id, { action: `booking.cancel_${body.decision}`, entityType: "booking", entityId: r.booking_id, summary: `${r.ref}: cancellation ${body.decision === "accept" ? "accepted" : "declined"}${body.note ? ` (${body.note})` : ""}` });
    return ok(await loadBooking(r.booking_id));
  },
  { permission: "bookings.refund" },
);
