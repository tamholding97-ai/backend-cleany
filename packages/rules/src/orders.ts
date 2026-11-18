import type { Lang } from "./kits";
import type { BookingSettings, WindowKey } from "./settings";
import type { BookingStatus } from "./statuses";
import { addDays, dayKey, openHours, qatarDay, qatarTime, type WorkHours } from "./team";

// The order engine (BUILD-PLAN.md: Bookings), for a booking priced by estimate: the company that owns it (Cleany's
// own company or a partner, in its company dashboard) accepts it at an exact arrival time inside the customer's time
// of day, assigns a trained team, and runs the job: on the way, arrived, start, the checklist, finish, payment
// collected. A request priced by quotation goes first through the free site visit (booked by the company straight
// away: no initial quotation and no approval of the visit, decided 14 November 2026), the inspection and the final
// quotation (sent by the technician who visited, or by the office; the customer accepts it), then the same job.

/** The company's steps and the statuses each can be taken from (a step from any other answers WRONG_STEP) */
export const ORDER_MOVES = {
  /** The exact arrival time, inside the time of day (or on the alternative date): received → confirmed; a quoted
   *  request once its final quotation is accepted (the work, from the day after the site visit) */
  accept: { from: ["received", "reviewing", "quote_accepted"], to: "confirmed" },
  // A request priced by quotation: the company's steps (the site visit from "received"; visit_approved: a request
  // from before 14 November whose visit the customer approved)…
  scheduleVisit: { from: ["received", "reviewing", "visit_approved", "visit_scheduled"], to: "visit_scheduled" },
  inspect: { from: ["visit_scheduled"], to: "inspected" },
  sendFinal: { from: ["inspected", "quote_sent"], to: "quote_sent" },
  // …and the customer's (approving the visit: only requests from before 14 November still wait in visit_approval)
  approveVisit: { from: ["visit_approval"], to: "visit_approved" },
  declineVisit: { from: ["visit_approval"], to: "quote_declined" },
  acceptFinal: { from: ["quote_sent"], to: "quote_accepted" },
  declineFinal: { from: ["quote_sent"], to: "quote_declined" },
  /** The team, trained for every service, free for the whole visit: confirmed → assigned (or changed while assigned) */
  assign: { from: ["confirmed", "assigned"], to: "assigned" },
  onTheWay: { from: ["assigned"], to: "assigned" },
  arrive: { from: ["assigned"], to: "assigned" },
  start: { from: ["assigned"], to: "in_progress" },
  checklist: { from: ["in_progress"], to: "in_progress" },
  finish: { from: ["in_progress"], to: "completed" },
  /** Cash or card taken by the team: once it has started, and until it's collected */
  collect: { from: ["in_progress", "completed"], to: null },
  /** It can't be done (no team, closed…): the customer is told and the order fee goes back */
  unable: { from: ["received", "reviewing", "visit_approval", "visit_approved", "visit_scheduled", "inspected", "quote_sent", "quote_accepted", "confirmed", "assigned"], to: "unable" },
} as const satisfies Record<string, { from: readonly BookingStatus[]; to: BookingStatus | null }>;
export type OrderMove = keyof typeof ORDER_MOVES;

export const canOrder = (move: OrderMove, status: BookingStatus) => (ORDER_MOVES[move].from as readonly BookingStatus[]).includes(status);

/** The company's Orders tabs: new (the company's turn: to accept, quote, inspect or book the work), upcoming (accepted, or the
 *  customer's turn), active (today's or under way), past */
export const ORDER_TABS = ["new", "upcoming", "active", "past"] as const;
export type OrderTab = (typeof ORDER_TABS)[number];

export function orderTab(status: BookingStatus, startAt: Date | null, now = new Date(), cancelPending = false): OrderTab {
  if (cancelPending) return "new";
  if (["received", "reviewing", "visit_approved", "inspected", "quote_accepted"].includes(status)) return "new";
  if (status === "in_progress") return "active";
  if (["completed", "cancelled", "unable", "quote_declined"].includes(status)) return "past";
  if (status === "assigned" && startAt && qatarDay(startAt) <= qatarDay(now)) return "active";
  return "upcoming";
}

// ---------------------------------------------------------------- the arrival time

export interface ArrivalInput {
  /** The time of day the customer chose, the day and the alternative day */
  window: WindowKey | null;
  preferredDate: string | null;
  altDate: string | null;
  /** Immediate: any time today or tomorrow */
  immediate: boolean;
  /** Quoted work: any time from this day (the day after the site visit) within the booking window */
  quotedFrom?: string | null;
  hours: number;
  settings: Pick<BookingSettings, "hours" | "windows">;
  closedDays: string[];
  workHours: WorkHours | null;
  now: Date;
}

/**
 * Why an arrival time can't be confirmed, or null: in the past, not in the customer's time of day (on the day or the
 * alternative day), or the visit doesn't fit inside the day's service and company hours
 */
export function arrivalProblem(start: Date, i: ArrivalInput): "past" | "outside_window" | "closed" | null {
  if (start.getTime() < i.now.getTime()) return "past";
  const day = qatarDay(start);
  const end = new Date(start.getTime() + Math.round(i.hours * 60) * 60_000);
  if (i.closedDays.includes(day)) return "closed";
  const open = openHours(i.settings.hours[dayKey(day)], i.workHours, day);
  if (!open || start < qatarTime(day, open[0]) || end > qatarTime(day, open[1])) return "closed";
  const w = i.immediate ? undefined : i.settings.windows.find((x) => x.k === i.window);
  // Quoted work: any day from the day after the site visit, in the customer's time of day (any time: immediate)
  if (i.quotedFrom) return day < i.quotedFrom || (w && (start < qatarTime(day, w.from) || start >= qatarTime(day, w.to))) ? "outside_window" : null;
  // Immediate: any free time today, or tomorrow (decided 15 November)
  if (i.immediate) return day <= addDays(qatarDay(i.now), 1) ? null : "outside_window";
  if (day !== i.preferredDate && day !== i.altDate) return "outside_window";
  if (w && (start < qatarTime(day, w.from) || start >= qatarTime(day, w.to))) return "outside_window";
  return null;
}

// ---------------------------------------------------------------- what the customer is told

export interface CustomerNotice {
  kind: string;
  title: { en: string; ar: string };
  body: { en: string; ar: string };
}

/** The customer's notification at each step (the app's bell and push), with the booking's reference */
export function customerNotice(kind: string, v: { ref: string; company: { en: string; ar: string }; when?: { en: string; ar: string }; quote?: boolean }): CustomerNotice {
  const c = v.company;
  switch (kind) {
    case "booking_received":
      // A request priced by quotation: the company books the free site visit first
      if (v.quote) return { kind, title: { en: "Quotation request received", ar: "استلمنا طلب عرض السعر" }, body: { en: `${v.ref}: ${c.en} will book a free site visit with you.`, ar: `${v.ref}: ستحجز ${c.ar} معك زيارة معاينة مجانية.` } };
      return { kind, title: { en: "Booking request received", ar: "استلمنا طلب الحجز" }, body: { en: `${v.ref}: ${c.en} will confirm your arrival time.`, ar: `${v.ref}: ستؤكد ${c.ar} موعد الوصول.` } };
    case "booking_confirmed":
      return {
        kind,
        title: { en: "Your booking is confirmed", ar: "تم تأكيد حجزك" },
        body: { en: `${v.ref}: ${c.en} arrives ${v.when?.en ?? ""}.`, ar: `${v.ref}: تصل ${c.ar} ${v.when?.ar ?? ""}.` },
      };
    case "team_assigned":
      return { kind, title: { en: "Your team is ready", ar: "فريقك جاهز" }, body: { en: `${v.ref}: ${c.en} has chosen the team for your visit.`, ar: `${v.ref}: اختارت ${c.ar} الفريق لزيارتك.` } };
    case "team_on_the_way":
      return { kind, title: { en: "Your team is on the way", ar: "فريقك في الطريق" }, body: { en: `${v.ref}: the ${c.en} team is on its way to you.`, ar: `${v.ref}: فريق ${c.ar} في الطريق إليك.` } };
    case "visit_started":
      return { kind, title: { en: "Your visit has started", ar: "بدأت زيارتك" }, body: { en: `${v.ref}: the team has started.`, ar: `${v.ref}: بدأ الفريق العمل.` } };
    case "visit_completed":
      return { kind, title: { en: "Visit completed", ar: "اكتملت الزيارة" }, body: { en: `${v.ref}: done. How was it? Rate your visit in the app.`, ar: `${v.ref}: تمّت. كيف كانت؟ قيّم زيارتك في التطبيق.` } };
    case "visit_scheduled":
      return {
        kind,
        title: { en: "Site visit scheduled", ar: "تمت جدولة زيارة الموقع" },
        body: { en: `${v.ref}: a technician from ${c.en} visits ${v.when?.en ?? ""}.`, ar: `${v.ref}: يزورك فني من ${c.ar} ${v.when?.ar ?? ""}.` },
      };
    case "inspection_done":
      return { kind, title: { en: "Site inspection completed", ar: "اكتملت معاينة الموقع" }, body: { en: `${v.ref}: your final quotation comes next.`, ar: `${v.ref}: يصلك عرض السعر النهائي قريبًا.` } };
    case "final_quote":
      return {
        kind,
        title: { en: "Your final quotation is ready", ar: "عرض السعر النهائي جاهز" },
        body: { en: `${v.ref}: accept it within 3 days to confirm the work.`, ar: `${v.ref}: اقبله خلال 3 أيام لتأكيد العمل.` },
      };
    case "booking_rescheduled":
      return { kind, title: { en: "Your booking is moved", ar: "تم تغيير موعد حجزك" }, body: { en: `${v.ref}: ${c.en} will confirm the new arrival time.`, ar: `${v.ref}: ستؤكد ${c.ar} موعد الوصول الجديد.` } };
    case "cancel_accepted":
      return { kind, title: { en: "Your booking is cancelled", ar: "تم إلغاء حجزك" }, body: { en: `${v.ref}: ${c.en} accepted your cancellation request.`, ar: `${v.ref}: قبلت ${c.ar} طلب الإلغاء.` } };
    case "cancel_declined":
      return { kind, title: { en: "Your booking goes ahead", ar: "حجزك قائم" }, body: { en: `${v.ref}: ${c.en} declined the cancellation request; the visit stays as it is.`, ar: `${v.ref}: رفضت ${c.ar} طلب الإلغاء، وتبقى الزيارة كما هي.` } };
    case "visit_reminder":
      return { kind, title: { en: "Your visit is tomorrow", ar: "زيارتك غدًا" }, body: { en: `${v.ref}: ${c.en} arrives ${v.when?.en ?? ""}.`, ar: `${v.ref}: تصل ${c.ar} ${v.when?.ar ?? ""}.` } };
    case "quote_expired":
      return { kind, title: { en: "Your quotation expired", ar: "انتهت صلاحية عرض السعر" }, body: { en: `${v.ref}: ask ${c.en} for a new one if you still need the work.`, ar: `${v.ref}: اطلب عرضًا جديدًا من ${c.ar} إن كنت ما زلت تحتاج العمل.` } };
    case "booking_unable":
      return {
        kind,
        title: { en: "We couldn't arrange your visit", ar: "تعذّر ترتيب زيارتك" },
        body: { en: `${v.ref}: ${c.en} can't take this booking. Anything you paid is refunded.`, ar: `${v.ref}: لا تستطيع ${c.ar} تنفيذ هذا الحجز، وسيُعاد أي مبلغ دفعته.` },
      };
    default:
      throw new Error(`No customer notice for ${kind}`);
  }
}

/** A team member's notice in the Team app (their bell; push with Firebase), with the booking's reference */
export type StaffNoticeKind =
  | "job_assigned"
  | "job_removed"
  | "job_moved"
  | "job_cancelled"
  | "visit_assigned"
  | "visit_moved"
  | "quote_accepted"
  | "quote_declined"
  | "delivery_assigned"
  | "delivery_removed"
  | "delivery_cancelled";

export function staffNotice(kind: StaffNoticeKind, v: { ref: string; when?: { en: string; ar: string } }): CustomerNotice {
  const at = { en: v.when ? `, ${v.when.en}` : "", ar: v.when ? `، ${v.when.ar}` : "" };
  switch (kind) {
    case "job_assigned":
      return { kind, title: { en: "New job", ar: "مهمة جديدة" }, body: { en: `${v.ref}${at.en}: you're on the team.`, ar: `${v.ref}${at.ar}: أنت ضمن الفريق.` } };
    case "job_removed":
      return { kind, title: { en: "A job taken off your list", ar: "أُزيلت مهمة من قائمتك" }, body: { en: `${v.ref}: the office gave it to someone else.`, ar: `${v.ref}: أسندها المكتب إلى شخص آخر.` } };
    case "job_moved":
      return { kind, title: { en: "A job was moved", ar: "تغيّر موعد مهمة" }, body: { en: `${v.ref}: the customer moved it; the office sets the new time and the team.`, ar: `${v.ref}: غيّر العميل الموعد؛ يحدد المكتب الوقت الجديد والفريق.` } };
    case "job_cancelled":
      return { kind, title: { en: "A job was cancelled", ar: "أُلغيت مهمة" }, body: { en: `${v.ref}: it won't go ahead.`, ar: `${v.ref}: لن تُنفَّذ.` } };
    case "visit_assigned":
      return { kind, title: { en: "New site visit", ar: "زيارة موقع جديدة" }, body: { en: `${v.ref}${at.en}: inspect it and send the quotation.`, ar: `${v.ref}${at.ar}: عاين الموقع وأرسل عرض السعر.` } };
    case "visit_moved":
      return { kind, title: { en: "Site visit moved", ar: "تغيّر موعد زيارة الموقع" }, body: { en: `${v.ref}: now${at.en.replace(/^, /, " ")}.`, ar: `${v.ref}: الموعد الجديد${at.ar.replace(/^، /, " ")}.` } };
    case "quote_accepted":
      return { kind, title: { en: "Quotation accepted", ar: "قُبل عرض السعر" }, body: { en: `${v.ref}: the customer accepted your quotation; the office books the work.`, ar: `${v.ref}: قبل العميل عرض سعرك؛ يحجز المكتب موعد العمل.` } };
    case "quote_declined":
      return { kind, title: { en: "Quotation declined", ar: "رُفض عرض السعر" }, body: { en: `${v.ref}: the customer declined the quotation; the request is closed.`, ar: `${v.ref}: رفض العميل عرض السعر، وأُغلق الطلب.` } };
    // Cleany Shop's deliveries (Cleany's own team)
    case "delivery_assigned":
      return { kind, title: { en: "New delivery", ar: "توصيل جديد" }, body: { en: `${v.ref}${at.en}: a Cleany Shop order to deliver.`, ar: `${v.ref}${at.ar}: طلب من متجر كليني لتوصيله.` } };
    case "delivery_removed":
      return { kind, title: { en: "A delivery taken off your list", ar: "أُزيل توصيل من قائمتك" }, body: { en: `${v.ref}: the office gave it to someone else.`, ar: `${v.ref}: أسنده المكتب إلى شخص آخر.` } };
    case "delivery_cancelled":
      return { kind, title: { en: "A delivery was cancelled", ar: "أُلغي توصيل" }, body: { en: `${v.ref}: it won't go out.`, ar: `${v.ref}: لن يُرسَل.` } };
  }
}

/** The Team app shows Start from this long before the arrival time (the API doesn't refuse an earlier start) */
export const START_OPENS_MINUTES = 60;

/** "Sun 23 Nov, 09:30" in the reader's language (Qatar time) */
export function formatArrival(at: Date, lang: Lang) {
  // 12-hour, as the apps show times: "Mon 16 Nov, 1:00 PM" / "الاثنين، 16 نوفمبر، 1:00 م"
  const text = new Intl.DateTimeFormat(lang === "ar" ? "ar-u-nu-latn" : "en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Qatar" }).format(at);
  return lang === "ar" ? text : text.replace(/\b(am|pm)\b/, (m) => m.toUpperCase());
}

// ---------------------------------------------------------------- quotations

/** How long the free site visit takes, and how long a final quotation can be accepted */
export const SITE_VISIT_MINUTES = 45;
/** What the site visit (the inspection before a quotation) costs the customer, QAR: 0 = free (C160) */
export const SITE_VISIT_FEE = 0;
export const FINAL_QUOTE_DAYS = 3;
/** A final quotation's highest total (QAR, VAT included): more answers QUOTE_TOO_HIGH */
export const FINAL_QUOTE_MAX = 1_000_000;

export interface FinalQuoteInput {
  materials: Array<{ qty: number; price: number }>;
  labour: number;
  vatRate: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The final quotation's money: materials and parts (quantity × price), labour, VAT on both, the total */
export function finalQuoteTotal(q: FinalQuoteInput) {
  const parts = round2(q.materials.reduce((sum, m) => sum + m.qty * m.price, 0));
  const net = round2(parts + q.labour);
  const vat = round2((net * (q.vatRate || 0)) / 100);
  return { parts, labour: round2(q.labour), net, vat, total: round2(net + vat) };
}

/** The work's length in hours, from the final quotation's time (a day of work: 8 hours) */
export const workHours = (d: { value: number; unit: "hours" | "days" }) => (d.unit === "days" ? d.value * 8 : d.value);

// ---------------------------------------------------------------- rescheduling and cancelling

/** A visit can be moved until this many hours before it starts (the price stays; the company confirms again) */
export const RESCHEDULE_HOURS = 24;
/** A cancellation request is free until this many hours before the start; after, CANCEL_FEE_PCT of the total */
export const CANCEL_FREE_HOURS = 24;
export const CANCEL_FEE_PCT = 50;

/** When the visit starts: the confirmed arrival, else the start of the customer's time of day */
export function visitStart(o: { startAt: Date | null; preferredDate: string | null; timeWindow: WindowKey | null }, windows: Array<{ k: WindowKey; from: string }>) {
  if (o.startAt) return o.startAt;
  const w = windows.find((x) => x.k === o.timeWindow);
  return o.preferredDate ? qatarTime(o.preferredDate, w?.from ?? "08:00") : null;
}

export interface PolicyInput {
  status: BookingStatus;
  pricing: "estimate" | "quote";
  companyKind: "cleany" | "partner";
  start: Date | null;
  onTheWay: boolean;
  total: number | null;
  cancelPending: boolean;
  now: Date;
}

/**
 * What the customer can do now: move the visit (until 24 h before, before the team is on its way, not while a
 * cancellation request waits) and ask to cancel it (a partner's booking only: Cleany's services are moved, never
 * cancelled; free until 24 h before, 50 % of the total after, the fee fixed when the request is sent)
 */
export function bookingPolicy(i: PolicyInput) {
  const hoursLeft = i.start ? (i.start.getTime() - i.now.getTime()) / 3_600_000 : Number.POSITIVE_INFINITY;
  const movable = ["received", "reviewing", "confirmed", "assigned"].includes(i.status) && i.pricing === "estimate";
  const reschedule =
    !movable ? "status" : i.onTheWay ? "on_the_way" : i.cancelPending ? "cancel_pending" : hoursLeft < RESCHEDULE_HOURS ? "too_late" : null;
  const cancellable = ["received", "reviewing", "visit_approval", "visit_approved", "visit_scheduled", "inspected", "quote_sent", "quote_accepted", "confirmed", "assigned"].includes(i.status);
  const cancel = i.companyKind === "cleany" ? "cleany" : !cancellable || i.onTheWay ? "status" : i.cancelPending ? "pending" : hoursLeft <= 0 ? "started" : null;
  const feePct = hoursLeft < CANCEL_FREE_HOURS ? CANCEL_FEE_PCT : 0;
  const fee = Math.round((i.total ?? 0) * feePct) / 100;
  return {
    reschedule: { allowed: reschedule === null, reason: reschedule, until: i.start ? new Date(i.start.getTime() - RESCHEDULE_HOURS * 3_600_000).toISOString() : null },
    cancel: { allowed: cancel === null, reason: cancel, feePct: cancel === null ? feePct : 0, fee: cancel === null ? fee : 0, freeUntil: i.start ? new Date(i.start.getTime() - CANCEL_FREE_HOURS * 3_600_000).toISOString() : null },
  };
}
