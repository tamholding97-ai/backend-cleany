import { createHash, randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { customerNotice } from "@cleany/rules/orders";
import { WINDOW_KEYS } from "@cleany/rules/settings";
import { BOOKING_STATUSES } from "@cleany/rules/statuses";
import { addDays, dayWindows, isDay, nextFreeTimes, qatarDay, qatarTime } from "@cleany/rules/team";
import { cancelRequestBody, customerBooking, customerDecision, customerPolicy, customerReceipt, requestCancellation, rescheduleBody, rescheduleBooking, reviewBody, reviewBooking, takeOrderFee } from "@cleany/server/orders";
import { receiptHtml } from "./receipt-html";
import { addBookingFiles, bookingFileFor, BOOKING_FILE_LIMITS, canAddBookingFiles, fileResponse } from "@cleany/server/booking-files";
import { getPrivate, putPrivate } from "@/lib/storage";
import { availabilityInputs, photoOf, staffPhotoFile, staffPhotos } from "@cleany/server/team";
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
import { PROPERTY_TYPES, savedAddress } from "@/modules/addresses/addresses";
import { BOOKING_KIT } from "@cleany/rules/kits";
import { hasValidSignature, signedPath } from "@/lib/signed-url";
import { CANCEL_REASON_NAMES, DECLINE_REASONS } from "@cleany/rules/values";

// A booking request from the booking form (the app, and the website without an account): priced on the server like
// the estimate, checked against the company's free times of day (a team trained for every service, on shift and
// free, inside its working hours), then sent to the company, which accepts it at an exact arrival time in its
// company dashboard (packages/server/src/orders.ts). A partner's order fee is taken from the category's wallet now.

const text = (max: number) => z.string().trim().max(max);

const addressBody = z.object({
  area: text(60).min(1, "Choose the area"),
  zone: text(20).default(""),
  street: text(120).default(""),
  /** The building number; its name is buildingName */
  building: text(60).default(""),
  buildingName: text(100).default(""),
  unit: text(60).default(""),
  floor: text(10).default(""),
  /** The map pin (the app's saved pin; the website: the current location) */
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  propertyType: z.enum(PROPERTY_TYPES).optional(),
  mapLink: z.union([z.literal(""), z.string().trim().url().max(500)]).default(""),
  notes: text(500).default(""),
});

/** The booking kit's options for a question (its keys, as the form sends them) */
const kitOption = (name: string) => z.enum(BOOKING_KIT.options[name].map((o) => o.k) as [string, ...string[]]);

/**
 * The form's answers beyond the price's (BOOKING_KIT.form: which family asks which): kept on the booking (`answers`)
 * and shown to the company and in the booking. Each is checked when sent; the form decides which it asks.
 */
const answerFields = {
  /** apartment · villa · office · commercial · other */
  propertyType: z.enum(PROPERTY_TYPES).optional(),
  /** once · daily · weekly · monthly (cleaning). Kept on the booking: repeat visits aren't created yet */
  frequency: kitOption("frequency").optional(),
  /** Who brings the equipment: cleany (the team) · customer */
  equipment: z.enum(["cleany", "customer"]).optional(),
  /** What needs doing; maintenance: the problem; repair: the damage */
  description: text(2000).optional(),
  /** Maintenance: when it started (today · days · weeks · unsure) */
  started: kitOption("started").optional(),
  /** Maintenance, repair: urgent · soon · flexible */
  urgency: kitOption("urgency").optional(),
  /** Repair: where (one or more of kitchen · bathroom · living · bedroom · outdoor · whole · other); kept as a list */
  problemLocation: z
    .union([kitOption("problem_location"), z.array(kitOption("problem_location")).min(1).max(7)])
    .transform((v) => [...new Set(Array.isArray(v) ? v : [v])])
    .optional(),
  /** Facility management: the services needed */
  requiredServices: z.array(kitOption("required_services")).max(11).optional(),
  /** Facility management: one_time · monthly · yearly */
  contract: kitOption("contract").optional(),
  /** Facility management: the facility's type */
  facilityType: kitOption("facility_type").optional(),
  /** Facility management: m² */
  totalArea: z.coerce.number().min(0).max(10_000_000).optional(),
  floors: z.coerce.number().int().min(0).max(300).optional(),
  facilityUnits: z.coerce.number().int().min(0).max(100_000).optional(),
  /** Maintenance: affected units (AC units, rooms, points) */
  units: z.coerce.number().int().min(0).max(1000).optional(),
};

/** The booking request (POST /bookings): also the Swagger docs' schema */
export const bookingBody = estimateInput.omit({ date: true, window: true, area: true, addressId: true }).extend({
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
  /** The address, or (signed in) `addressId`: one of the customer's saved addresses, with `address.notes` for this
   *  visit only (a gate code, parking), added to the saved address's notes */
  address: addressBody.partial().optional(),
  addressId: z.string().uuid().optional(),
  instructions: text(1000).default(""),
  ...answerFields,
  /** A business's VAT / tax number (the same as contact.vat) */
  taxNumber: text(40).optional(),
  /** The version of the Terms the customer accepted on the last step (GET /legal/terms) */
  termsVersion: z.coerce.number().int().positive().optional(),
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
  let address: z.infer<typeof addressBody>;
  if (input.addressId) {
    if (!member) throw Errors.authRequired();
    const saved = addressBody.parse(await savedAddress(member.id, input.addressId));
    const visit = input.address?.notes?.trim();
    address = visit ? { ...saved, notes: [saved.notes, visit].filter(Boolean).join(" · ").slice(0, 1000) } : saved;
  } else {
    if (!input.address) throw new AppError("ADDRESS_REQUIRED", "Choose a saved address or enter one");
    const typed = addressBody.safeParse(input.address);
    if (!typed.success) throw new AppError("VALIDATION_ERROR", `address.${typed.error.issues[0].path.join(".")}: ${typed.error.issues[0].message}`);
    address = typed.data;
  }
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
                             tracking_token_hash, idempotency_key, terms_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33)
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
        input.contact.type === "business" ? input.contact.vat || input.taxNumber || null : null,
        input.category,
        result.pricing,
        JSON.stringify({
          rooms: input.rooms,
          bathrooms: input.bathrooms,
          size: input.size,
          workers: input.workers,
          hours: input.hours,
          materials: input.materials,
          wantsQuote: input.wantsQuote,
          // The form's other answers, as sent (the property type falls back to the address's)
          ...Object.fromEntries(Object.keys(answerFields).map((k) => [k, input[k as keyof typeof answerFields]]).filter(([, v]) => v !== undefined && v !== "")),
          ...(input.propertyType || address.propertyType ? { propertyType: input.propertyType ?? address.propertyType } : {}),
        }),
        input.instructions || null,
        JSON.stringify({
          zone: address.zone,
          street: address.street,
          building: address.building,
          buildingName: address.buildingName,
          unit: address.unit,
          floor: address.floor,
          lat: address.lat ?? null,
          lng: address.lng ?? null,
          propertyType: address.propertyType ?? input.propertyType ?? null,
          mapLink: address.mapLink,
          notes: address.notes,
        }),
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
        input.termsVersion ?? null,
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
      result.pricing === "quote"
        ? [company.id, "New quotation request", "طلب عرض سعر جديد", `${row!.ref}: book the site visit.`, `${row!.ref}: احجز زيارة المعاينة.`, JSON.stringify({ bookingId: id })]
        : [company.id, "New order", "طلب جديد", `${row!.ref}: accept it at an exact arrival time.`, `${row!.ref}: اقبله وحدّد موعد الوصول.`, JSON.stringify({ bookingId: id })],
    );
    if (member) {
      const n = customerNotice("booking_received", { ref: row!.ref, company: { en: company.name_en, ar: company.name_ar || company.name_en }, quote: result.pricing === "quote" });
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
//   -> { items: [{ id, ref, status, pricing, categoryKey, preferredDate, timeWindow, startAt, endAt, arrivedAt, completedAt, total,
//        company: { id, kind, nameEn, nameAr }, companyName, services: [{ typeKey, nameEn, nameAr }], hours, workers,
//        address: { area, zone, street, building }, reviewed, cancelRequest: { status } | null }],
//        counts: { upcoming, active, past }, total, page, pageSize, pages }
export const listRoute = route(
  async ({ req, member }) => {
    const q = parseQuery(req, listQuery);
    // Each filter applies when given ($2 status, $3 category, $4 reference); the tab is one of the fixed conditions
    const where = `b.member_id = $1 AND ($2::text IS NULL OR b.status = $2) AND ($3::text IS NULL OR b.category_key = $3)
      AND ($4::text IS NULL OR b.ref ILIKE $4)${q.tab ? ` AND (${TAB_SQL[q.tab]})` : ""}`;
    const values = [member.id, q.status ?? null, q.category ?? null, q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null];
    const [rows, count, tabs] = await Promise.all([
      queryRows<{
        id: string; ref: string; status: string; pricing: string; category_key: string; preferred_date: string | null; time_window: string | null;
        start_at: Date | null; end_at: Date | null; arrived_at: Date | null; completed_at: Date | null; total: string | null; hours: string | null; workers: number | null;
        company_id: string; company_kind: string; company_en: string; company_ar: string; address: Record<string, string | undefined>; area_en: string | null; area_ar: string | null; area_key: string | null;
        services: { typeKey: string; nameEn: string; nameAr: string }[]; reviewed: boolean; cancel_status: string | null;
      }>(
        `SELECT b.id, b.ref, b.status, b.pricing, b.category_key, to_char(b.preferred_date, 'YYYY-MM-DD') AS preferred_date, b.time_window, b.start_at, b.end_at,
                b.arrived_at, b.completed_at, b.total, b.hours, b.workers, co.id AS company_id, co.kind AS company_kind, co.name_en AS company_en, co.name_ar AS company_ar,
                b.address, b.area_key, ar.name_en AS area_en, ar.name_ar AS area_ar,
                COALESCE((SELECT json_agg(json_build_object('typeKey', l.type_key, 'nameEn', l.name_en, 'nameAr', l.name_ar) ORDER BY l.sort_order) FROM booking_lines l WHERE l.booking_id = b.id), '[]') AS services,
                EXISTS (SELECT 1 FROM reviews rv WHERE rv.booking_id = b.id) AS reviewed,
                (SELECT cr.status FROM cancellation_requests cr WHERE cr.booking_id = b.id ORDER BY cr.created_at DESC LIMIT 1) AS cancel_status
           FROM bookings b JOIN companies co ON co.id = b.company_id LEFT JOIN service_areas ar ON ar.key = b.area_key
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
      // Each tab's count (the app's tab badges), whatever tab is asked for
      queryOne<{ upcoming: number; active: number; past: number }>(
        `SELECT count(*) FILTER (WHERE ${TAB_SQL.upcoming})::int AS upcoming, count(*) FILTER (WHERE ${TAB_SQL.active})::int AS active,
                count(*) FILTER (WHERE ${TAB_SQL.past})::int AS past
           FROM bookings b WHERE b.member_id = $1`,
        [member.id],
        db,
      ),
    ]);
    const iso = (d: Date | null) => d?.toISOString() ?? null;
    return ok({
      ...paged(
        rows.map((r) => ({
          id: r.id,
          ref: r.ref,
          status: r.status,
          pricing: r.pricing,
          categoryKey: r.category_key,
          preferredDate: r.preferred_date,
          timeWindow: r.time_window,
          startAt: iso(r.start_at),
          endAt: iso(r.end_at),
          arrivedAt: iso(r.arrived_at),
          completedAt: iso(r.completed_at),
          total: r.total === null ? null : Number(r.total),
          company: { id: r.company_id, kind: r.company_kind, nameEn: r.company_en, nameAr: r.company_ar || r.company_en },
          /** The company's name (kept for the app versions that read it as a string) */
          companyName: r.company_en,
          services: r.services,
          hours: r.hours === null ? null : Number(r.hours),
          workers: r.workers,
          address: { area: r.area_key ? { key: r.area_key, nameEn: r.area_en, nameAr: r.area_ar } : null, zone: r.address.zone ?? "", street: r.address.street ?? "", building: r.address.building ?? "" },
          reviewed: r.reviewed,
          cancelRequest: r.cancel_status ? { status: r.cancel_status } : null,
        })),
        count?.n ?? 0,
        q.page,
        q.pageSize,
      ),
      counts: tabs ?? { upcoming: 0, active: 0, past: 0 },
    });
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

/**
 * The booking as the customer sees it, each photo or video (theirs, and the inspection's) with the address to fetch it,
 * and (25 November 2026) each team member's photo, so the customer knows who's coming
 */
async function customerView(id: string, who: Awaited<ReturnType<typeof bookingOwner>>) {
  const b = await customerBooking(db, id, who);
  const url = <T extends { id: string }>(f: T) => ({ ...f, url: `/api/v1/bookings/${b.booking.id}/files/${f.id}` });
  const photos = await staffPhotos(db, b.team.map((m) => m.id));
  const team = b.team.map((m) => ({ ...m, photo: photoOf(photos.get(m.id), `/api/v1/bookings/${b.booking.id}/team/${m.id}/photo`) }));
  return { ...b, team, files: b.files.map(url), finishPhotos: b.finishPhotos.map(url), siteVisit: b.siteVisit ? { ...b.siteVisit, photos: b.siteVisit.photos.map(url) } : null };
}

// GET /api/v1/bookings/:id -> { booking, company, lines, team, quotes: { initial, final }, siteVisit, cancellation, files, due,
//   reviewUntil, events, can, review } (signed in, or the website's private link: X-Booking-Token / ?token=)
export const detailRoute = publicRoute<{ id: string }>(async ({ req, params }) => ok(await customerView(params.id, await bookingOwner(req))));

/** The booking's id and status when it's this customer's (BOOKING_NOT_FOUND otherwise) */
async function ownBooking(id: string, who: Awaited<ReturnType<typeof bookingOwner>>, lock = false) {
  const b = /^[0-9a-f-]{36}$/i.test(id)
    ? await queryOne<{ id: string; status: string }>(
        `SELECT id, status FROM bookings WHERE id = $1 AND ((member_id IS NOT NULL AND member_id = $2) OR (tracking_token_hash IS NOT NULL AND tracking_token_hash = $3))${lock ? " FOR UPDATE" : ""}`,
        [id, who.memberId, who.tokenHash],
      )
    : null;
  if (!b) throw new AppError("BOOKING_NOT_FOUND", "This booking doesn't exist");
  return b;
}

// POST /api/v1/bookings/:id/files  multipart: files (1–4 photos) -> 201 { files: [{ id, kind, name, mimeType, sizeBytes, width, height, url }] }
//   Right after the booking request (step 5's photos and videos), until the work starts. Up to 4 in all (BOOKING_KIT.limits); a photo up to
//   10 MB (JPG, PNG or WebP: kept as WebP).
export const uploadFilesRoute = publicRoute<{ id: string }>(async ({ req, params, ip }) => {
  if (hitRateLimit(`booking-files:${ip}`, 30, 60 * 60_000)) throw Errors.tooManyAttempts();
  const who = await bookingOwner(req);
  const booking = await ownBooking(params.id, who);
  if (!canAddBookingFiles(booking.status)) throw new AppError("FILES_CLOSED", "Photos can be added until the work starts");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new AppError("VALIDATION_ERROR", "Send the files as multipart/form-data (files)");
  }
  const files = form.getAll("files").filter((f): f is File => typeof f !== "string" && f.size > 0);
  if (files.length > BOOKING_FILE_LIMITS.files) throw new AppError("TOO_MANY_FILES", `Up to ${BOOKING_FILE_LIMITS.files} photos for a booking`);
  // Photos only (a video answers MEDIA_NOT_ALLOWED); larger than a photo can be: refused before reading it
  if (files.some((f) => f.type.startsWith("video/"))) throw new AppError("MEDIA_NOT_ALLOWED", "Send photos (JPG, PNG or WebP): videos aren't taken any more");
  if (files.some((f) => f.size > BOOKING_FILE_LIMITS.imageBytes)) throw new AppError("FILE_TOO_LARGE", "A photo can be up to 10 MB");
  const bodies = await Promise.all(files.map(async (f) => ({ name: f.name, body: Buffer.from(await f.arrayBuffer()) })));
  const saved = await withTransaction(async (tx) => {
    await ownBooking(params.id, who, true);
    return addBookingFiles(tx, params.id, bodies, putPrivate);
  });
  return created({ files: saved.map((f) => ({ ...f, url: `/api/v1/bookings/${params.id}/files/${f.id}` })) });
});

// GET /api/v1/bookings/:id/team/:staffId/photo (?v= from the member's photo.url) -> the photo (image/webp) of a team member on
// the booking now (signed in, or the private link) · BOOKING_NOT_FOUND · FILE_NOT_FOUND (none, or not on it)
export const teamPhotoRoute = publicRoute<{ id: string; staffId: string }>(async ({ req, params }) => {
  const booking = await ownBooking(params.id, await bookingOwner(req));
  const on = /^[0-9a-f-]{36}$/i.test(params.staffId)
    ? await queryOne<{ staff_id: string }>(`SELECT staff_id FROM booking_assignments WHERE booking_id = $1 AND staff_id = $2 AND removed_at IS NULL`, [booking.id, params.staffId])
    : null;
  const file = on ? await staffPhotoFile(db, on.staff_id) : null;
  const body = file ? await getPrivate(file.storage_key) : null;
  if (!file || !body) throw new AppError("FILE_NOT_FOUND", "There's no photo");
  return fileResponse(file, body);
});

// GET /api/v1/bookings/:id/files/:fileId -> the photo (WebP) or video (signed in, or the private link)
export const fileRoute = publicRoute<{ id: string; fileId: string }>(async ({ req, params }) => {
  const booking = await ownBooking(params.id, await bookingOwner(req));
  const file = await bookingFileFor(db, booking.id, params.fileId);
  const body = await getPrivate(file.storage_key);
  if (!body) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
  return fileResponse(file, body);
});

const decisionBody = z.object({
  /** The customer's own words */
  reason: text(500).optional(),
  /** Declining: which of the reasons (GET /app/config → values.declineReasons) */
  reasonKey: z.enum(DECLINE_REASONS).optional(),
});

/** A decision in a transaction, answering the booking as it is now */
const decide = (move: "approveVisit" | "declineVisit" | "acceptFinal" | "declineFinal") =>
  publicRoute<{ id: string }>(async ({ req, params }) => {
    const who = await bookingOwner(req);
    const text = await req.text();
    const body = decisionBody.parse(text ? JSON.parse(text) : {});
    await withTransaction((tx) => customerDecision(tx, params.id, who, move, body.reason, move === "declineVisit" || move === "declineFinal" ? body.reasonKey : undefined));
    return ok(await customerView(params.id, who));
  });

// POST /api/v1/bookings/:id/visit/approve · /visit/decline { reason?, reasonKey? } -> the booking (an older request's site visit,
//   after its initial quotation; declined, the request closes: status quote_declined)
export const approveVisitRoute = decide("approveVisit");
export const declineVisitRoute = decide("declineVisit");
// POST /api/v1/bookings/:id/quote/accept · /quote/decline { reason?, reasonKey? } -> the booking (the final quotation, within its 3 days)
export const acceptQuoteRoute = decide("acceptFinal");
export const declineQuoteRoute = decide("declineFinal");

// GET /api/v1/bookings/:id/policy -> { reschedule: { allowed, reason, until, minHours },
//   cancel: { allowed, reason, feePct, fee, freeUntil, freeCancelHours, lateFeePct, paid, refund }, reasons: [{ key, name }] }
export const policyRoute = publicRoute<{ id: string }>(async ({ req, params, locale }) => {
  const policy = await customerPolicy(db, params.id, await bookingOwner(req));
  /** The cancellation's reasons (send `reason`: one of these keys) */
  return ok({ ...policy, reasons: CANCEL_REASON_NAMES.map((r) => ({ key: r.key, name: locale === "ar" ? r.ar : r.en })) });
});

// POST /api/v1/bookings/:id/reschedule { date, window, altDate? } -> the booking (back to received: the company accepts it again)
export const rescheduleRoute = publicRoute<{ id: string }>(async ({ req, params }) => {
  const who = await bookingOwner(req);
  const body = await parseBody(req, rescheduleBody);
  await withTransaction((tx) => rescheduleBooking(tx, params.id, who, body));
  return ok(await customerView(params.id, who));
});

// POST /api/v1/bookings/:id/cancel-request { reason, note? } -> the booking (a partner's: the company accepts or declines)
export const cancelRequestRoute = publicRoute<{ id: string }>(async ({ req, params }) => {
  const who = await bookingOwner(req);
  const body = await parseBody(req, cancelRequestBody);
  await withTransaction((tx) => requestCancellation(tx, params.id, who, body));
  return ok(await customerView(params.id, who));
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
  return ok(await customerView(params.id, who));
});

/** Its owner as the booking itself says (a signed link opens it without the token) */
async function ownerOfBooking(id: string) {
  const b = /^[0-9a-f-]{36}$/i.test(id) ? await queryOne<{ member_id: string | null; tracking_token_hash: string | null }>(`SELECT member_id, tracking_token_hash FROM bookings WHERE id = $1`, [id]) : null;
  return { memberId: b?.member_id ?? null, tokenHash: b?.tracking_token_hash ?? null };
}

// GET /api/v1/bookings/:id/receipt -> { number, issuedAt, company, customer, address, visit, lines, money, payments, refunds, paid, due, htmlUrl }
//   ?format=html: the printable receipt (English and Arabic). `htmlUrl`: that page as a signed link (7 days, no token: to open
//   in a browser or share)
export const receiptRoute = publicRoute<{ id: string }>(async ({ req, params }) => {
  const who = hasValidSignature(req) ? await ownerOfBooking(params.id) : await bookingOwner(req);
  const receipt = await customerReceipt(db, params.id, who);
  if (req.nextUrl.searchParams.get("format") === "html") return new Response(receiptHtml(receipt), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } });
  return ok({ ...receipt, htmlUrl: signedPath(`/api/v1/bookings/${params.id}/receipt?format=html`, 7 * 24 * 60) });
});

const paymentsQuery = z.object({ ...pageQuery });

interface PaymentRow {
  id: string;
  source: "booking" | "shop";
  order_id: string;
  ref: string;
  kind: string;
  method: string;
  amount: string;
  status: string;
  txn: string | null;
  collected_by: string | null;
  created_at: Date;
  order_status: string;
  payment_status: string;
  start_at: Date | null;
  company_id: string | null;
}

/**
 * The customer's payments, newest first: the bookings' (each charge, refund or cancellation fee) and the Cleany Shop
 * orders' (paid on delivery or online), with what each was for. A shop order paid by card online (Mart delivery 8):
 * its card payment's reference and when it was paid.
 */
const PAYMENTS = `
  SELECT p.id, 'booking' AS source, b.id AS order_id, b.ref, p.kind, p.method, p.amount, p.status, p.provider_ref AS txn, st.name AS collected_by,
         p.created_at, b.status AS order_status, b.payment_status, b.start_at, b.company_id
    FROM booking_payments p JOIN bookings b ON b.id = p.booking_id LEFT JOIN company_staff st ON st.id = p.collected_by_staff
   WHERE b.member_id = $1
  UNION ALL
  SELECT o.id, 'shop', o.id, o.ref, 'charge', o.pay_method, o.total, 'succeeded',
         (SELECT sp.provider_ref FROM shop_payments sp WHERE sp.order_id = o.id AND sp.status = 'paid'), NULL,
         CASE WHEN o.payment_status = 'collected' THEN COALESCE(o.delivered_at, o.created_at)
              WHEN o.pay_method = 'online' THEN COALESCE(o.paid_at, o.created_at) ELSE o.created_at END, o.status, o.payment_status, NULL, NULL
    FROM shop_orders o WHERE o.member_id = $1 AND o.payment_status IN ('paid', 'collected', 'refunded')`;

// GET /api/v1/payments?page&pageSize (signed in) -> { items: [{ id, source, bookingId, shopOrderId, ref, kind, method, amount, status, createdAt,
//   paidAt, collectedAt, collectedBy, card, txn, hasReceipt, receiptNo, booking }], total, page, pageSize, pages }
export const paymentsRoute = route(
  async ({ req, member, locale }) => {
    const q = parseQuery(req, paymentsQuery);
    const [rows, count] = await Promise.all([
      queryRows<PaymentRow>(`SELECT * FROM (${PAYMENTS}) x ORDER BY created_at DESC, id LIMIT $2 OFFSET $3`, [member.id, q.pageSize, (q.page - 1) * q.pageSize]),
      queryOne<{ n: string }>(`SELECT count(*) AS n FROM (${PAYMENTS}) x`, [member.id]),
    ]);
    const bookingIds = [...new Set(rows.filter((r) => r.source === "booking").map((r) => r.order_id))];
    const [companies, services] = await Promise.all([
      bookingIds.length
        ? queryRows<{ booking_id: string; id: string; kind: string; name_en: string; name_ar: string }>(
            `SELECT b.id AS booking_id, c.id, c.kind, COALESCE(NULLIF(c.name_en, ''), c.legal_name) AS name_en, c.name_ar FROM bookings b JOIN companies c ON c.id = b.company_id WHERE b.id = ANY($1::uuid[])`,
            [bookingIds],
          )
        : [],
      bookingIds.length
        ? queryRows<{ booking_id: string; name_en: string; name_ar: string }>(`SELECT booking_id, name_en, name_ar FROM booking_lines WHERE booking_id = ANY($1::uuid[]) ORDER BY sort_order`, [bookingIds])
        : [],
    ]);
    const pick = (en: string, ar: string) => (locale === "ar" ? ar || en : en);
    return ok(
      paged(
        rows.map((r) => {
          const done = r.status === "succeeded";
          const company = companies.find((c) => c.booking_id === r.order_id);
          const hasReceipt = r.source === "booking" ? r.order_status === "completed" || (done && r.kind === "charge") : r.payment_status === "paid" || r.order_status === "delivered";
          return {
            id: r.id,
            /** booking · shop (a Cleany Shop order) */
            source: r.source,
            bookingId: r.source === "booking" ? r.order_id : null,
            shopOrderId: r.source === "shop" ? r.order_id : null,
            ref: r.ref,
            /** charge · refund · cancellation_fee */
            kind: r.kind,
            /** cash · card_on_site · pay_link · online (a shop order: cash · card_on_delivery · online) */
            method: r.method,
            amount: Number(r.amount),
            /** pending · succeeded · failed · cancelled */
            status: r.status,
            createdAt: r.created_at.toISOString(),
            paidAt: done ? r.created_at.toISOString() : null,
            /** Taken by the team (cash or card on site / on delivery): when, and by whom (the team member's name, else "company") */
            collectedAt: done && ["cash", "card_on_site", "card_on_delivery"].includes(r.method) ? r.created_at.toISOString() : null,
            collectedBy: done && ["cash", "card_on_site", "card_on_delivery"].includes(r.method) ? (r.collected_by ?? (r.source === "shop" ? "driver" : "company")) : null,
            /** With the card gateway: { brand, last4 }. `txn`: the payment's reference (a shop order paid by card online: its card payment's) */
            card: null,
            txn: r.txn,
            hasReceipt,
            receiptNo: hasReceipt ? r.ref : null,
            /** What it was for: the booking (its status, payment status, visit time, company and services) or the shop order */
            booking:
              r.source === "booking"
                ? {
                    status: r.order_status,
                    /** due · collected · outstanding · paid · refund_pending · refunded · partially_refunded · void */
                    paymentStatus: r.payment_status,
                    startAt: r.start_at?.toISOString() ?? null,
                    company: company ? { id: company.id, kind: company.kind, name: pick(company.name_en, company.name_ar) } : null,
                    services: services.filter((x) => x.booking_id === r.order_id).map((x) => pick(x.name_en, x.name_ar)),
                  }
                : null,
            shopOrder: r.source === "shop" ? { status: r.order_status, paymentStatus: r.payment_status } : null,
          };
        }),
        Number(count?.n ?? 0),
        q.page,
        q.pageSize,
      ),
    );
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 20, pages: 1 } },
);
