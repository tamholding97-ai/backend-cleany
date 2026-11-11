import { z } from "zod";
import { arrivalProblem, canOrder, customerNotice, formatArrival, orderTab, ORDER_MOVES, ORDER_TABS, type OrderMove, type OrderTab } from "@cleany/rules/orders";
import { readBooking, type WindowKey } from "@cleany/rules/settings";
import type { BookingStatus } from "@cleany/rules/statuses";
import { availableMembers, qatarDay, qatarTime } from "@cleany/rules/team";
import type { Queryable } from "./db";
import { AppError } from "./errors";
import { availabilityInputs } from "./team";
import { workHoursOf } from "./work-hours";

// The order engine (BUILD-PLAN.md: Bookings), shared by the Companies API (each company runs its own orders in its
// company dashboard: Cleany's own company and the partners alike) and, to oversee them, the Dashboard API. The rules
// are @cleany/rules/orders. Every step writes the booking's timeline and tells the customer (their app's bell).

export interface OrderActor {
  type: "company_user" | "admin" | "system";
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
  created_at: Date;
}

const ORDER_SELECT = `
  SELECT b.id, b.ref, b.company_id, co.name_en AS company_en, co.name_ar AS company_ar, b.member_id, b.source, b.lang, b.customer_type,
         b.contact_name, b.contact_phone, b.contact_email, b.business_name, b.category_key, c.name_en AS category_en, c.name_ar AS category_ar,
         b.pricing, b.answers, b.instructions, b.address, b.area_key, ar.name_en AS area_en, ar.name_ar AS area_ar, b.booking_type,
         to_char(b.preferred_date, 'YYYY-MM-DD') AS preferred_date, b.time_window, to_char(b.alt_date, 'YYYY-MM-DD') AS alt_date,
         b.start_at, b.end_at, b.time_confirmed_at, b.workers, b.hours, b.materials, b.status, b.status_at, b.on_the_way_at, b.arrived_at,
         b.started_at, b.completed_at, b.cancel_reason, b.subtotal, b.discount_kind, b.discount_amount, b.vat_amount, b.total,
         b.payment_method, b.payment_status, b.fee_pct, b.fee_amount, b.created_at
    FROM bookings b
    JOIN companies co ON co.id = b.company_id
    JOIN service_categories c ON c.key = b.category_key
    LEFT JOIN service_areas ar ON ar.key = b.area_key`;

const num = (v: string | null) => (v === null ? null : Number(v));
const iso = (d: Date | null) => (d ? d.toISOString() : null);

async function lockOrder(q: Queryable, companyId: string, id: string) {
  const row = /^[0-9a-f-]{36}$/i.test(id)
    ? (await q.query<OrderRow>(`${ORDER_SELECT} WHERE b.id = $1 AND b.company_id = $2 FOR UPDATE OF b`, [id, companyId])).rows[0]
    : null;
  if (!row) throw new AppError("ORDER_NOT_FOUND", "This order doesn't exist");
  return row;
}

const wrongStep = () => new AppError("WRONG_STEP", "This step isn't open for this order now: refresh to see where it stands");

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

export const ordersQuery = z.object({
  tab: z.enum(ORDER_TABS).default("new"),
  q: z.string().trim().max(100).optional(),
});

/** The company's orders in a tab, newest first for the past, soonest first otherwise, and each tab's count */
export async function listOrders(q: Queryable, companyId: string, query: z.infer<typeof ordersQuery>) {
  const like = query.q ? `%${query.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
  const { rows } = await q.query<OrderRow & { team: string[] }>(
    `${ORDER_SELECT.replace(
      "b.payment_method, b.payment_status",
      `b.payment_method, b.payment_status,
       ARRAY(SELECT s.name FROM booking_assignments a JOIN company_staff s ON s.id = a.staff_id WHERE a.booking_id = b.id AND a.removed_at IS NULL ORDER BY s.name) AS team`,
    )}
      WHERE b.company_id = $1 AND (b.status NOT IN ('completed', 'cancelled', 'unable', 'quote_declined') OR b.status_at > now() - interval '60 days')
        AND ($2::text IS NULL OR b.ref ILIKE $2 OR b.contact_name ILIKE $2 OR b.contact_phone ILIKE $2)
      ORDER BY COALESCE(b.start_at, b.preferred_date::timestamptz, b.created_at)
      LIMIT 1000`,
    [companyId, like],
  );
  const now = new Date();
  const tabbed = rows.map((r) => ({ r, tab: orderTab(r.status, r.start_at, now) }));
  const counts = Object.fromEntries(ORDER_TABS.map((t) => [t, tabbed.filter((x) => x.tab === t).length])) as Record<OrderTab, number>;
  const list = tabbed.filter((x) => x.tab === query.tab).map((x) => x.r);
  if (query.tab === "past") list.reverse();
  return {
    counts,
    orders: list.slice(0, 300).map((r) => ({
      id: r.id,
      ref: r.ref,
      status: r.status,
      category: { key: r.category_key, nameEn: r.category_en, nameAr: r.category_ar },
      customer: r.contact_name,
      area: r.area_en ? { nameEn: r.area_en, nameAr: r.area_ar } : null,
      preferredDate: r.preferred_date,
      timeWindow: r.time_window,
      immediate: r.booking_type === "immediate",
      startAt: iso(r.start_at),
      endAt: iso(r.end_at),
      workers: r.workers,
      hours: num(r.hours),
      total: num(r.total),
      paymentStatus: r.payment_status,
      team: r.team,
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
    q.query<{ id: string; name: string; name_ar: string; phone: string | null; job_title: string }>(
      `SELECT s.id, s.name, s.name_ar, s.phone, s.job_title FROM booking_assignments a JOIN company_staff s ON s.id = a.staff_id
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
  // The checklist: the visit's services, each ticked when done
  const ticked = new Set((events.rows.find((e) => e.kind === "checklist")?.data?.done as string[] | undefined) ?? []);
  const collected = payments.rows.some((p) => p.kind === "charge" && p.status === "succeeded");
  const can = Object.fromEntries((Object.keys(ORDER_MOVES) as OrderMove[]).map((m) => [m, canOrder(m, o.status)])) as Record<OrderMove, boolean>;
  if (o.pricing === "quote") can.accept = false; // quoted requests go through the quotation steps (next)
  can.onTheWay = can.onTheWay && team.rows.length > 0 && !o.on_the_way_at;
  can.arrive = can.arrive && Boolean(o.on_the_way_at) && !o.arrived_at;
  can.start = can.start && team.rows.length > 0;
  can.collect = can.collect && !collected && ["cash", "card_on_site", null].includes(o.payment_method as string | null) && o.payment_status === "due";
  return {
    order: {
      id: o.id,
      ref: o.ref,
      status: o.status,
      statusAt: iso(o.status_at),
      tab: orderTab(o.status, o.start_at),
      source: o.source,
      pricing: o.pricing,
      category: { key: o.category_key, nameEn: o.category_en, nameAr: o.category_ar },
      customer: {
        type: o.customer_type,
        name: o.contact_name,
        phone: o.contact_phone,
        email: o.contact_email,
        business: o.business_name,
        signedIn: Boolean(o.member_id),
      },
      address: o.address,
      area: o.area_en ? { key: o.area_key, nameEn: o.area_en, nameAr: o.area_ar } : null,
      instructions: o.instructions,
      answers: o.answers,
      immediate: o.booking_type === "immediate",
      preferredDate: o.preferred_date,
      timeWindow: o.time_window,
      altDate: o.alt_date,
      startAt: iso(o.start_at),
      endAt: iso(o.end_at),
      timeConfirmedAt: iso(o.time_confirmed_at),
      workers: o.workers,
      hours: num(o.hours),
      materials: o.materials,
      onTheWayAt: iso(o.on_the_way_at),
      arrivedAt: iso(o.arrived_at),
      startedAt: iso(o.started_at),
      completedAt: iso(o.completed_at),
      cancelReason: o.cancel_reason,
      money: {
        subtotal: num(o.subtotal),
        discountKind: o.discount_kind,
        discount: Number(o.discount_amount),
        vat: Number(o.vat_amount),
        total: num(o.total),
        paymentMethod: o.payment_method,
        paymentStatus: o.payment_status,
        feePct: num(o.fee_pct),
        fee: num(o.fee_amount),
      },
      createdAt: iso(o.created_at),
    },
    lines: lines.rows.map((l) => ({ id: l.id, typeKey: l.type_key, nameEn: l.name_en, nameAr: l.name_ar, hours: num(l.hours), rate: num(l.rate), amount: num(l.amount), done: ticked.has(l.id) })),
    team: team.rows.map((s) => ({ id: s.id, name: s.name, nameAr: s.name_ar, phone: s.phone, jobTitle: s.job_title })),
    payments: payments.rows.map((p) => ({ id: p.id, kind: p.kind, method: p.method, amount: Number(p.amount), status: p.status, createdAt: iso(p.created_at) })),
    events: events.rows.map((e) => ({ id: e.id, kind: e.kind, status: e.status, actorType: e.actor_type, by: (e.data?.by as string) ?? null, note: e.note, data: e.data, createdAt: iso(e.created_at) })),
    can,
  };
}

// ---------------------------------------------------------------- the steps

/** One step: lock the order, check the step is open, do it, write the timeline */
async function step<T>(q: Queryable, companyId: string, id: string, move: OrderMove, fn: (o: OrderRow) => Promise<T>) {
  const o = await lockOrder(q, companyId, id);
  if (!canOrder(move, o.status)) throw wrongStep();
  if (move === "accept" && o.pricing === "quote") throw wrongStep();
  return fn(o);
}

export const acceptBody = z.object({ start: z.string().datetime({ offset: true }) });

/** Accept: the exact arrival time, inside the customer's time of day (or on the alternative day) */
export async function acceptOrder(q: Queryable, companyId: string, id: string, actor: OrderActor, body: z.infer<typeof acceptBody>) {
  return step(q, companyId, id, "accept", async (o) => {
    const start = new Date(body.start);
    const hours = Number(o.hours ?? 2);
    const day = qatarDay(start);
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
  });
}

/** Who can do it: trained for every service, on shift and free for the whole visit (this order's own team included) */
export async function orderCandidates(q: Queryable, companyId: string, id: string) {
  const o = (await q.query<OrderRow>(`${ORDER_SELECT} WHERE b.id = $1 AND b.company_id = $2`, [id, companyId])).rows[0];
  if (!o) throw new AppError("ORDER_NOT_FOUND", "This order doesn't exist");
  if (!o.start_at || !o.end_at) return { members: [], needed: o.workers ?? 1 };
  const types = (await q.query<{ type_key: string }>(`SELECT type_key FROM booking_lines WHERE booking_id = $1`, [o.id])).rows.map((r) => r.type_key);
  const inputs = await availabilityInputs(q, companyId, new Date(o.start_at.getTime() - 86_400_000), new Date(o.end_at.getTime() + 86_400_000), o.id);
  const free = new Set(availableMembers(inputs.members, inputs.busy, { start: o.start_at, end: o.end_at, types }).map((m) => m.id));
  const staff = await q.query<{ id: string; name: string; name_ar: string; job_title: string; skills: string[] }>(
    `SELECT id, name, name_ar, job_title, skills FROM company_staff WHERE company_id = $1 AND status = 'active' ORDER BY name`,
    [companyId],
  );
  return {
    needed: o.workers ?? 1,
    members: staff.rows.map((s) => ({
      id: s.id,
      name: s.name,
      nameAr: s.name_ar,
      jobTitle: s.job_title,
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
  });
}

/** On the way, arrived, start, finish */
export async function moveOrder(q: Queryable, companyId: string, id: string, actor: OrderActor, move: "onTheWay" | "arrive" | "start" | "finish") {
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
      await setStatus(q, o.id, "completed", "completed_at = now()");
      await addEvent(q, o.id, actor, "status", { status: "completed" });
      await notifyCustomer(q, o, "visit_completed");
    }
  });
}

export const checklistBody = z.object({ done: z.array(z.string().uuid()).max(20) });

/** The checklist: the visit's services, ticked as each is done */
export async function checklistOrder(q: Queryable, companyId: string, id: string, actor: OrderActor, body: z.infer<typeof checklistBody>) {
  return step(q, companyId, id, "checklist", async (o) => {
    const lines = (await q.query<{ id: string }>(`SELECT id FROM booking_lines WHERE booking_id = $1`, [o.id])).rows.map((r) => r.id);
    const done = [...new Set(body.done)].filter((d) => lines.includes(d));
    await addEvent(q, o.id, actor, "checklist", { data: { done, of: lines.length } });
  });
}

export const collectBody = z.object({
  method: z.enum(["cash", "card_on_site"]),
  amount: z.coerce.number().positive().max(1_000_000),
  note: z.string().trim().max(500).optional(),
});

/** Cash or card taken by the team on site */
export async function collectPayment(q: Queryable, companyId: string, id: string, actor: OrderActor, body: z.infer<typeof collectBody>) {
  return step(q, companyId, id, "collect", async (o) => {
    if (o.payment_status !== "due") throw new AppError("ALREADY_PAID", "The payment is already recorded");
    if (o.payment_method === "online" || o.payment_method === "pay_link") throw new AppError("PAID_ONLINE", "This booking is paid online");
    await q.query(
      `INSERT INTO booking_payments (booking_id, kind, method, amount, status, recorded_by_type, recorded_by, note) VALUES ($1, 'charge', $2, $3, 'succeeded', $4, $5, $6)`,
      [o.id, body.method, body.amount, actor.type, actor.id, body.note || null],
    );
    await q.query(`UPDATE bookings SET payment_status = 'collected', payment_method = $2 WHERE id = $1`, [o.id, body.method]);
    await addEvent(q, o.id, actor, "payment.collected", { data: { method: body.method, amount: body.amount } });
  });
}

export const unableBody = z.object({ reason: z.string().trim().min(1, "Say why").max(500) });

/** Unable to do it: the customer is told, the order fee goes back to the wallet */
export async function unableOrder(q: Queryable, companyId: string, id: string, actor: OrderActor, body: z.infer<typeof unableBody>) {
  return step(q, companyId, id, "unable", async (o) => {
    await q.query(`UPDATE booking_assignments SET removed_at = now() WHERE booking_id = $1 AND removed_at IS NULL`, [o.id]);
    await setStatus(q, o.id, "unable", "cancel_reason = $3, payment_status = CASE WHEN payment_status = 'due' THEN 'void' ELSE payment_status END", [body.reason]);
    await refundOrderFee(q, o.id);
    await addEvent(q, o.id, actor, "status", { status: "unable", note: body.reason });
    await notifyCustomer(q, o, "booking_unable");
  });
}

/** The Qatar day's start and end of the visit, for the timeline and lists */
export const visitTimes = (start: Date | null, end: Date | null) => (start && end ? { day: qatarDay(start), start: start.toISOString(), end: end.toISOString() } : null);
export { qatarTime };
