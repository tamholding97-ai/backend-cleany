import type { Lang } from "./kits";
import type { BookingSettings, WindowKey } from "./settings";
import type { BookingStatus } from "./statuses";
import { addDays, dayKey, openHours, qatarDay, qatarTime, type WorkHours } from "./team";

// The order engine (BUILD-PLAN.md: Bookings), for a booking priced by estimate: the company that owns it (Cleany's
// own company or a partner, in its company dashboard) accepts it at an exact arrival time inside the customer's time
// of day, assigns a trained team, and runs the job: on the way, arrived, start, the checklist, finish, payment
// collected. Quoted requests (the site visit and the quotations) come next.

/** The company's steps and the statuses each can be taken from (a step from any other answers WRONG_STEP) */
export const ORDER_MOVES = {
  /** The exact arrival time, inside the time of day (or on the alternative date): received → confirmed */
  accept: { from: ["received", "reviewing"], to: "confirmed" },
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
  unable: { from: ["received", "reviewing", "confirmed", "assigned"], to: "unable" },
} as const satisfies Record<string, { from: readonly BookingStatus[]; to: BookingStatus | null }>;
export type OrderMove = keyof typeof ORDER_MOVES;

export const canOrder = (move: OrderMove, status: BookingStatus) => (ORDER_MOVES[move].from as readonly BookingStatus[]).includes(status);

/** The company's Orders tabs: new (to accept), upcoming, active (today's or under way), past */
export const ORDER_TABS = ["new", "upcoming", "active", "past"] as const;
export type OrderTab = (typeof ORDER_TABS)[number];

export function orderTab(status: BookingStatus, startAt: Date | null, now = new Date()): OrderTab {
  if (status === "received" || status === "reviewing") return "new";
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
  if (i.immediate) return day <= addDays(qatarDay(i.now), 1) ? null : "outside_window";
  if (day !== i.preferredDate && day !== i.altDate) return "outside_window";
  const w = i.settings.windows.find((x) => x.k === i.window);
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
export function customerNotice(kind: string, v: { ref: string; company: { en: string; ar: string }; when?: { en: string; ar: string } }): CustomerNotice {
  const c = v.company;
  switch (kind) {
    case "booking_received":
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

/** "Sun 23 Nov, 09:30" in the reader's language (Qatar time) */
export function formatArrival(at: Date, lang: Lang) {
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-u-nu-latn" : "en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Qatar" }).format(at);
}
