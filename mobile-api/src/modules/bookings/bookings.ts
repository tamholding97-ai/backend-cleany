import { createHash, randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { customerNotice } from "@cleany/rules/orders";
import { WINDOW_KEYS } from "@cleany/rules/settings";
import { BOOKING_STATUSES } from "@cleany/rules/statuses";
import { addDays, dayWindows, isDay, nextFreeTimes, qatarDay, qatarTime } from "@cleany/rules/team";
import { cancelRequestBody, customerBooking, customerDecision, customerPolicy, customerReceipt, requestCancellation, rescheduleBody, rescheduleBooking, reviewBody, reviewBooking, takeOrderFee } from "@cleany/server/orders";
import { receiptHtml } from "./receipt-html";
import { availabilityInputs } from "@cleany/server/team";
import { bilingualMail, type MailLang } from "@cleany/server/mail-layout";
import { env } from "@/config/env";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { sendMail } from "@/lib/mailer";
import { AppError, Errors } from "@/lib/errors";
import { hitRateLimit } from "@/lib/rate-limit";
import { created, ok } from "@/lib/response";
import { authenticate } from "@/middleware/auth.middleware";
import { parseBody, parseQuery, publicRoute, route } from "@/middleware/route";
import { optionalText, paged, pageQuery } from "@/utils/paging";
import { estimateFor, estimateInput } from "@/modules/catalog/catalog";
import { savedAddress } from "@/modules/addresses/addresses";

// A booking request from the booking form (the app, and the website without an account): priced on the server like
// the estimate, checked against the company's free times of day (a team trained for every service, on shift and
// free, inside its working hours), then sent to the company, which accepts it at an exact arrival time in its
// company dashboard (packages/server/src/orders.ts). A partner's order fee is taken from the category's wallet now.

const text = (max: number) => z.string().trim().max(max);

const addressBody = z.object({
  area: text(60).min(1, "Choose the area"),
  zone: text(20).default(""),
  street: text(120).default(""),
  building: text(60).default(""),
  unit: text(60).default(""),
  mapLink: z.union([z.literal(""), z.string().trim().url().max(500)]).default(""),
  notes: text(500).default(""),
});

const bookingBody = estimateInput.omit({ date: true, window: true }).extend({
  schedule: z.discriminatedUnion("type", [
    z.object({ type: z.literal("immediate") }),
    z.object({
      type: z.literal("scheduled"),
      date: z.string().refine(isDay, "Use YYYY-MM-DD"),
      window: z.enum(WINDOW_KEYS),
      altDate: z.string().refine(isDay, "Use YYYY-MM-DD").optional(),
    }),
  ]),
  contact: z.object({
    type: z.enum(["individual", "business"]).default("individual"),
    name: text(100).min(1, "Enter your name"),
    phone: text(30)
      .transform((v) => v.replace(/[^\d+]/g, ""))
      .refine((v) => /^\+?\d{7,15}$/.test(v), "Invalid phone number"),
    email: z.union([z.literal(""), z.string().trim().email().max(200)]).default(""),
    business: text(160).default(""),
    vat: text(40).default(""),
  }),
  /** The address, or (signed in) `addressId`: one of the customer's saved addresses */
  address: addressBody.optional(),
  addressId: z.string().uuid().optional(),
  instructions: text(1000).default(""),
  /** Online payment comes with the card gateway (Go live) */
  payment: z.enum(["cash", "card_on_site"]).default("cash"),
  /** The same key sent twice makes one booking (a double tap, a retry) */
  idempotencyKey: text(100).optional(),
});

const memberIfSignedIn = async (req: NextRequest) => (req.headers.get("authorization") ? authenticate(req) : null);

// POST /api/v1/bookings { …the estimate's fields, schedule, contact, address, instructions, payment, idempotencyKey }
//   -> 201 { id, ref, status, pricing, total, preferredDate, timeWindow, trackingToken (without an account) }
//   SLOT_TAKEN: no team free then (choose another time of day) · NO_TIME_FREE: nothing free today or tomorrow (Immediate)
export const createRoute = publicRoute(async ({ req, ip, locale }) => {
  if (hitRateLimit(`booking:${ip}`, 20, 60 * 60_000)) throw Errors.tooManyAttempts();
  const input = await parseBody(req, bookingBody);
  const member = await memberIfSignedIn(req);
  if (member && input.idempotencyKey) {
    const again = await queryOne<{ id: string; ref: string; status: string; pricing: string; total: string | null; preferred_date: string; time_window: string }>(
      `SELECT id, ref, status, pricing, total, to_char(preferred_date, 'YYYY-MM-DD') AS preferred_date, time_window FROM bookings WHERE member_id = $1 AND idempotency_key = $2`,
      [member.id, input.idempotencyKey],
    );
    if (again) return created({ id: again.id, ref: again.ref, status: again.status, pricing: again.pricing, total: again.total === null ? null : Number(again.total), preferredDate: again.preferred_date, timeWindow: again.time_window, trackingToken: null });
  }

  // A saved address (signed in), or the one typed in
  if (input.addressId) {
    if (!member) throw Errors.authRequired();
    input.address = addressBody.parse(await savedAddress(member.id, input.addressId));
  }
  if (!input.address) throw new AppError("ADDRESS_REQUIRED", "Choose a saved address or enter one");
  const address = input.address;
  const area = await queryOne<{ key: string }>(`SELECT key FROM service_areas WHERE key = $1 AND is_active`, [address.area]);
  if (!area) throw new AppError("AREA_NOT_FOUND", "Choose one of the areas Cleany serves");
  const scheduled = input.schedule.type === "scheduled" ? input.schedule : null;
  const priced = await estimateFor({ ...input, date: scheduled?.date ?? null, window: scheduled?.window ?? null }, member?.id ?? null);
  const { company, rows, result, booking } = priced;
  const served = await queryOne<{ ok: boolean }>(`SELECT (kind = 'cleany' OR $2 = ANY(areas)) AS ok FROM companies WHERE id = $1`, [company.id, area.key]);
  if (!served?.ok) throw new AppError("AREA_NOT_SERVED", "This company doesn't work in that area");

  // When: a free time of day (the whole visit, a trained team), within the booking window
  const now = new Date();
  const today = qatarDay(now);
  const last = addDays(today, booking.daysAhead);
  if (scheduled && (scheduled.date < today || scheduled.date > last)) throw new AppError("DATE_OUT_OF_RANGE", `Choose a day from today to ${booking.daysAhead} days ahead`);
  if (scheduled?.altDate && (scheduled.altDate === scheduled.date || scheduled.altDate < today || scheduled.altDate > last)) throw new AppError("ALT_DATE_INVALID", "Choose another day as the alternative");
  const types = rows.map((r) => r.key);
  const need = { types, hours: result.hours || 2, teamSize: result.workers || 1 };

  const out = await withTransaction(async (tx) => {
    // One booking at a time per company, so two customers can't take the last free team
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [company.id]);
    let day = scheduled?.date ?? today;
    let window: (typeof WINDOW_KEYS)[number] | null = scheduled?.window ?? null;
    if (result.pricing === "estimate") {
      const closed = await queryRows<{ day: string }>(`SELECT to_char(day, 'YYYY-MM-DD') AS day FROM service_closed_days WHERE day BETWEEN $1::date AND $2::date`, [today, addDays(today, 2)], tx);
      const inputs = await availabilityInputs(tx, company.id, qatarTime(today, "00:00"), qatarTime(addDays(scheduled?.date ?? today, 3), "00:00"));
      const base = { settings: booking, closedDays: closed.map((c) => c.day), ...inputs, need, now };
      if (scheduled) {
        const w = dayWindows({ ...base, day }).find((x) => x.k === window);
        if (!w?.ok) throw new AppError("SLOT_TAKEN", "No team is free for this time of day any more: choose another");
      } else {
        // Immediate: the earliest free time of day, today or tomorrow
        const first = nextFreeTimes({ ...base, fromDay: today, days: 2, limit: 1 })[0];
        if (!first) throw new AppError("NO_TIME_FREE", "Nothing is free today or tomorrow: choose a day");
        day = first.day;
        window = first.k;
      }
    }

    const tracking = member ? null : randomBytes(24).toString("base64url");
    const row = await queryOne<{ id: string; ref: string }>(
      `INSERT INTO bookings (company_id, member_id, source, lang, customer_type, contact_name, contact_phone, contact_email, business_name, vat_number,
                             category_key, pricing, answers, instructions, address, area_key, booking_type, preferred_date, time_window, alt_date,
                             workers, hours, materials, estimate, subtotal, discount_kind, discount_amount, vat_amount, total, payment_method,
                             tracking_token_hash, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32)
       RETURNING id, ref`,
      [
        company.id,
        member?.id ?? null,
        req.headers.get("x-client-platform") ? "app" : "website",
        locale === "ar" ? "ar" : "en",
        input.contact.type,
        input.contact.name,
        input.contact.phone,
        input.contact.email || null,
        input.contact.type === "business" ? input.contact.business || null : null,
        input.contact.type === "business" ? input.contact.vat || null : null,
        input.category,
        result.pricing,
        JSON.stringify({ rooms: input.rooms, bathrooms: input.bathrooms, size: input.size, workers: input.workers, hours: input.hours, materials: input.materials, wantsQuote: input.wantsQuote }),
        input.instructions || null,
        JSON.stringify({ zone: address.zone, street: address.street, building: address.building, unit: address.unit, mapLink: address.mapLink, notes: address.notes }),
        area.key,
        scheduled ? "scheduled" : "immediate",
        day,
        window,
        scheduled?.altDate ?? null,
        result.workers || null,
        result.hours || null,
        input.materials === "company",
        JSON.stringify(result),
        result.pricing === "estimate" ? result.services + result.materials : null,
        result.discount?.kind ?? null,
        result.discount?.amount ?? 0,
        result.vat,
        result.pricing === "estimate" ? result.total : null,
        input.payment,
        tracking ? createHash("sha256").update(tracking).digest("hex") : null,
        member ? input.idempotencyKey ?? null : null,
      ],
      tx,
    );
    const id = row!.id;
    const names = new Map(rows.map((r) => [r.key, r]));
    // One line per service asked for (a quoted request's have no price yet): the team must be trained for each
    for (const [i, k] of types.entries()) {
      const l = result.lines.find((x) => x.k === k);
      await tx.query(
        `INSERT INTO booking_lines (booking_id, type_key, name_en, name_ar, hours, rate, amount, sort_order) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, k, names.get(k)?.name_en ?? k, names.get(k)?.name_ar ?? "", l?.h || null, l?.rate ?? null, result.pricing === "estimate" && l ? l.amount : null, i],
      );
    }
    await tx.query(`INSERT INTO booking_events (booking_id, kind, status, actor_type, actor_id) VALUES ($1, 'status', 'received', 'customer', $2)`, [id, member?.id ?? null]);
    // A partner's order fee, from the category's wallet (a quotation's when the customer accepts the final one)
    if (result.pricing === "estimate") await takeOrderFee(tx, id);
    // The company's bell
    await tx.query(
      `INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, 'order_new', $2, $3, $4, $5, $6)`,
      [company.id, "New order", "طلب جديد", `${row!.ref}: accept it at an exact arrival time.`, `${row!.ref}: اقبله وحدّد موعد الوصول.`, JSON.stringify({ bookingId: id })],
    );
    if (member) {
      const n = customerNotice("booking_received", { ref: row!.ref, company: { en: company.name_en, ar: company.name_ar || company.name_en } });
      await tx.query(`INSERT INTO notifications (member_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
        member.id,
        n.kind,
        n.title.en,
        n.title.ar,
        n.body.en,
        n.body.ar,
        JSON.stringify({ bookingId: id, ref: row!.ref }),
      ]);
    }
    return { id, ref: row!.ref, day, window, tracking };
  });

  void emailNewOrder(company.id, out.id, out.ref).catch((error) => console.error("[mobile-api] new order email", error));

  return created({
    id: out.id,
    ref: out.ref,
    status: "received",
    pricing: result.pricing,
    total: result.pricing === "estimate" ? result.total : null,
    preferredDate: out.day,
    timeWindow: out.window,
    /** Without an account: the private link's token (the website keeps it to show the booking) */
    trackingToken: out.tracking,
  });
});

const listQuery = z.object({
  /** upcoming · active (today's or under way) · past (the app's Bookings tabs) */
  tab: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["upcoming", "active", "past"]).optional()),
  status: z.preprocess((v) => (v === "" ? undefined : v), z.enum(BOOKING_STATUSES).optional()),
  category: optionalText(60),
  /** The reference (CLN-40002) */
  q: optionalText(40),
  /** newest (sent) · oldest · date (the visit's day, soonest first) */
  sort: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["newest", "oldest", "date"]).default("newest")),
  ...pageQuery,
});

/** The tabs as conditions (an assigned visit today is Active; its day comes from the arrival time or the chosen day) */
const TAB_SQL = {
  upcoming: `b.status NOT IN ('in_progress', 'completed', 'cancelled', 'unable', 'quote_declined')
             AND NOT (b.status = 'assigned' AND COALESCE((b.start_at AT TIME ZONE 'Asia/Qatar')::date, b.preferred_date) <= (now() AT TIME ZONE 'Asia/Qatar')::date)`,
  active: `(b.status = 'in_progress' OR (b.status = 'assigned' AND COALESCE((b.start_at AT TIME ZONE 'Asia/Qatar')::date, b.preferred_date) <= (now() AT TIME ZONE 'Asia/Qatar')::date))`,
  past: `b.status IN ('completed', 'cancelled', 'unable', 'quote_declined')`,
} as const;
const SORT_SQL = {
  newest: "b.created_at DESC",
  oldest: "b.created_at",
  date: "COALESCE(b.start_at, b.preferred_date::timestamptz, b.created_at), b.created_at",
} as const;

// GET /api/v1/bookings?tab=&status=&category=&q=&sort=newest|oldest|date&page=&pageSize= (signed in)
//   -> { items: [{ id, ref, status, pricing, categoryKey, preferredDate, timeWindow, startAt, total, company }], total, page, pageSize, pages }
export const listRoute = route(
  async ({ req, member }) => {
    const q = parseQuery(req, listQuery);
    // Each filter applies when given ($2 status, $3 category, $4 reference); the tab is one of the fixed conditions
    const where = `b.member_id = $1 AND ($2::text IS NULL OR b.status = $2) AND ($3::text IS NULL OR b.category_key = $3)
      AND ($4::text IS NULL OR b.ref ILIKE $4)${q.tab ? ` AND (${TAB_SQL[q.tab]})` : ""}`;
    const values = [member.id, q.status ?? null, q.category ?? null, q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null];
    const [rows, count] = await Promise.all([
      queryRows<{ id: string; ref: string; status: string; pricing: string; category_key: string; preferred_date: string | null; time_window: string | null; start_at: Date | null; total: string | null; company: string }>(
        `SELECT b.id, b.ref, b.status, b.pricing, b.category_key, to_char(b.preferred_date, 'YYYY-MM-DD') AS preferred_date, b.time_window, b.start_at, b.total, co.name_en AS company
           FROM bookings b JOIN companies co ON co.id = b.company_id
          WHERE ${where}
          ORDER BY ${SORT_SQL[q.sort]} LIMIT $5 OFFSET $6`,
        [...values, q.pageSize, (q.page - 1) * q.pageSize],
        db,
      ),
      queryOne<{ n: number }>(
        `SELECT count(*)::int AS n FROM bookings b WHERE ${where}`,
        values,
        db,
      ),
    ]);
    return ok(
      paged(
        rows.map((r) => ({ id: r.id, ref: r.ref, status: r.status, pricing: r.pricing, categoryKey: r.category_key, preferredDate: r.preferred_date, timeWindow: r.time_window, startAt: r.start_at?.toISOString() ?? null, total: r.total === null ? null : Number(r.total), company: r.company })),
        count?.n ?? 0,
        q.page,
        q.pageSize,
      ),
    );
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 20, pages: 1 } },
);

// ---------------------------------------------------------------- one booking, and the customer's decisions

/**
 * Whose booking: the signed-in customer's, or (the website, without an account) the one its private link opens: the
 * token as `X-Booking-Token` (or ?token=)
 */
async function bookingOwner(req: NextRequest) {
  const member = await memberIfSignedIn(req);
  const token = req.headers.get("x-booking-token") ?? req.nextUrl.searchParams.get("token");
  if (!member && !token) throw Errors.authRequired();
  return { memberId: member?.id ?? null, tokenHash: token ? createHash("sha256").update(token).digest("hex") : null };
}

// GET /api/v1/bookings/:id -> { booking, company, lines, team, quotes: { initial, final }, siteVisit, events, can }
export const detailRoute = publicRoute<{ id: string }>(async ({ req, params }) => ok(await customerBooking(db, params.id, await bookingOwner(req))));

const decisionBody = z.object({ reason: text(500).optional() });

/** A decision in a transaction, answering the booking as it is now */
const decide = (move: "approveVisit" | "declineVisit" | "acceptFinal" | "declineFinal") =>
  publicRoute<{ id: string }>(async ({ req, params }) => {
    const who = await bookingOwner(req);
    const text = await req.text();
    const body = decisionBody.parse(text ? JSON.parse(text) : {});
    await withTransaction((tx) => customerDecision(tx, params.id, who, move, body.reason));
    return ok(await customerBooking(db, params.id, who));
  });

// POST /api/v1/bookings/:id/visit/approve · /visit/decline { reason? } -> the booking (the free site visit, after the initial quotation)
export const approveVisitRoute = decide("approveVisit");
export const declineVisitRoute = decide("declineVisit");
// POST /api/v1/bookings/:id/quote/accept · /quote/decline { reason? } -> the booking (the final quotation, within its 3 days)
export const acceptQuoteRoute = decide("acceptFinal");
export const declineQuoteRoute = decide("declineFinal");

// GET /api/v1/bookings/:id/policy -> { reschedule: { allowed, reason, until }, cancel: { allowed, reason, feePct, fee, freeUntil } }
export const policyRoute = publicRoute<{ id: string }>(async ({ req, params }) => ok(await customerPolicy(db, params.id, await bookingOwner(req))));

// POST /api/v1/bookings/:id/reschedule { date, window, altDate? } -> the booking (back to received: the company accepts it again)
export const rescheduleRoute = publicRoute<{ id: string }>(async ({ req, params }) => {
  const who = await bookingOwner(req);
  const body = await parseBody(req, rescheduleBody);
  await withTransaction((tx) => rescheduleBooking(tx, params.id, who, body));
  return ok(await customerBooking(db, params.id, who));
});

// POST /api/v1/bookings/:id/cancel-request { reason, note? } -> the booking (a partner's: the company accepts or declines)
export const cancelRequestRoute = publicRoute<{ id: string }>(async ({ req, params }) => {
  const who = await bookingOwner(req);
  const body = await parseBody(req, cancelRequestBody);
  await withTransaction((tx) => requestCancellation(tx, params.id, who, body));
  return ok(await customerBooking(db, params.id, who));
});

/** The company's owners hear of a new order by email too (after it is saved; a failure is only logged) */
async function emailNewOrder(companyId: string, bookingId: string, ref: string) {
  const to = await queryRows<{ email: string; lang: MailLang }>(
    `SELECT email, lang FROM company_users WHERE company_id = $1 AND role = 'owner' AND status = 'active'`,
    [companyId],
  );
  const base = env().DASHBOARD_URL.replace(/\/$/, "");
  await Promise.all(
    to.map((r) =>
      sendMail(
        bilingualMail(
          `New order ${ref} · طلب جديد ${ref}`,
          r.email,
          {
            en: { title: `New order ${ref}`, lines: ["A customer booked your service on Cleany: accept it at an exact arrival time."], link: { href: `${base}/en/company/orders/${bookingId}`, label: "Open the order" } },
            ar: { title: `طلب جديد ${ref}`, lines: ["حجز عميل خدمتكم على كليني: اقبلوا الطلب وحدّدوا موعد الوصول."], link: { href: `${base}/ar/company/orders/${bookingId}`, label: "فتح الطلب" } },
          },
          r.lang,
        ),
      ),
    ),
  );
}

// POST /api/v1/bookings/:id/review { rating 1–5, tags?, comment? } -> the booking (rated: once, a completed visit, within 30 days)
export const reviewRoute = publicRoute<{ id: string }>(async ({ req, params }) => {
  const who = await bookingOwner(req);
  const body = await parseBody(req, reviewBody);
  await withTransaction((tx) => reviewBooking(tx, params.id, who, body));
  return ok(await customerBooking(db, params.id, who));
});

// GET /api/v1/bookings/:id/receipt -> { number, issuedAt, company, customer, address, visit, lines, money, payments, paid, due }
//   ?format=html: the printable receipt (English and Arabic)
export const receiptRoute = publicRoute<{ id: string }>(async ({ req, params }) => {
  const receipt = await customerReceipt(db, params.id, await bookingOwner(req));
  if (req.nextUrl.searchParams.get("format") === "html") return new Response(receiptHtml(receipt), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } });
  return ok(receipt);
});

const paymentsQuery = z.object({ ...pageQuery });

// GET /api/v1/payments?page&pageSize (signed in) -> { items: [{ id, bookingId, ref, kind, method, amount, status, createdAt }], total, page, pageSize, pages }
export const paymentsRoute = route(
  async ({ req, member }) => {
    const q = parseQuery(req, paymentsQuery);
    const [rows, count] = await Promise.all([
      queryRows<{ id: string; booking_id: string; ref: string; kind: string; method: string; amount: string; status: string; created_at: Date }>(
        `SELECT p.id, p.booking_id, b.ref, p.kind, p.method, p.amount, p.status, p.created_at
           FROM booking_payments p JOIN bookings b ON b.id = p.booking_id
          WHERE b.member_id = $1 ORDER BY p.created_at DESC LIMIT $2 OFFSET $3`,
        [member.id, q.pageSize, (q.page - 1) * q.pageSize],
      ),
      queryOne<{ n: string }>(`SELECT count(*) AS n FROM booking_payments p JOIN bookings b ON b.id = p.booking_id WHERE b.member_id = $1`, [member.id]),
    ]);
    return ok(
      paged(
        rows.map((r) => ({ id: r.id, bookingId: r.booking_id, ref: r.ref, kind: r.kind, method: r.method, amount: Number(r.amount), status: r.status, createdAt: r.created_at.toISOString() })),
        Number(count?.n ?? 0),
        q.page,
        q.pageSize,
      ),
    );
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 20, pages: 1 } },
);
