// Cleany Shop's rules (the app spec v1.8, "Cleany Shop API"), shared by the App API (the cart, delivery times,
// checkout, tracking) and the Dashboard API (products, orders, delivery settings). Pure: no database, no clock of its
// own (the caller passes `now`).

import { round2 } from "./money";
import { RETURN_DAYS_DEFAULT, RETURN_DAYS_MAX } from "./returns";
import { addDays, dayKey, qatarDay, qatarTime } from "./team";

// ---------------------------------------------------------------- settings

export interface ShopSettings {
  /** The delivery fee for a chosen day and time (QAR); by distance (Mart): up to `feeBaseKm` */
  fee: number;
  /** Mart step 3: the fee covers this many km from the branch… */
  feeBaseKm: number;
  /** …and each km more (or part of one) adds this much (QAR; 0: the same fee at any distance) */
  feePerKm: number;
  /** Mart step 3: it delivers now too ("arriving in 20–40 min", from the branch that's open and nearest) */
  deliverNow: boolean;
  /** Free delivery from this much of products (QAR) */
  freeOver: number;
  /** Every delivery free (the dashboard's switch) */
  freeAll: boolean;
  /** "Free delivery in 2-3 days": the first open window this many days on */
  standardDays: number;
  /** At most this many of one product per order */
  maxPerProduct: number;
  /** Orders per delivery window (0: no limit) */
  capacity: number;
  /** Days without delivery ("2026-12-18") */
  closedDays: string[];
  /** Delivery 7: days after delivery a customer can ask for a return (0: none through the app) */
  returnDays: number;
}

export const SHOP_DEFAULTS: ShopSettings = { fee: 10, feeBaseKm: 3, feePerKm: 0, deliverNow: false, freeOver: 150, freeAll: false, standardDays: 2, maxPerProduct: 10, capacity: 0, closedDays: [], returnDays: RETURN_DAYS_DEFAULT };

const num = (v: unknown, fallback: number, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : fallback);

/** The saved settings (platform_settings 'shop', snake_case) made whole; anything wrong falls back to the default */
export function readShopSettings(saved: unknown): ShopSettings {
  const v = (saved && typeof saved === "object" ? saved : {}) as Record<string, unknown>;
  const d = SHOP_DEFAULTS;
  const days = Array.isArray(v.closed_days) ? v.closed_days.filter((x): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x)) : [];
  return {
    fee: num(v.fee, d.fee, 0, 1000),
    feeBaseKm: num(v.fee_base_km, d.feeBaseKm, 0, 100),
    feePerKm: num(v.fee_per_km, d.feePerKm, 0, 100),
    deliverNow: typeof v.deliver_now === "boolean" ? v.deliver_now : d.deliverNow,
    freeOver: num(v.free_over, d.freeOver, 0, 100_000),
    freeAll: typeof v.free_all === "boolean" ? v.free_all : d.freeAll,
    standardDays: Math.round(num(v.standard_days, d.standardDays, 1, 7)),
    maxPerProduct: Math.round(num(v.max_per_product, d.maxPerProduct, 1, 99)),
    capacity: Math.round(num(v.capacity, d.capacity, 0, 10_000)),
    closedDays: [...new Set(days)].sort(),
    returnDays: Math.round(num(v.return_days, d.returnDays, 0, RETURN_DAYS_MAX)),
  };
}

/** The settings as they are saved */
export const shopSettingsRow = (s: ShopSettings) => ({
  fee: s.fee,
  fee_base_km: s.feeBaseKm,
  fee_per_km: s.feePerKm,
  deliver_now: s.deliverNow,
  free_over: s.freeOver,
  free_all: s.freeAll,
  standard_days: s.standardDays,
  max_per_product: s.maxPerProduct,
  capacity: s.capacity,
  closed_days: s.closedDays,
  return_days: s.returnDays,
});

// ---------------------------------------------------------------- products and stock

export type StockState = "in" | "low" | "out";
/** In stock · only a few left (from `low` down: "Only 3 left") · out of stock */
export const stockState = (stock: number, low: number): StockState => (stock <= 0 ? "out" : stock <= low ? "low" : "in");

export const STOCK_REASONS = ["count", "received", "damaged"] as const;

// ---------------------------------------------------------------- Buy X, get Y free (Mart delivery 7 part 5)

/** X and Y go up to this */
export const OFFER_MAX = 10;
/** A product's "Buy X, get Y free", from and to a day (Qatar, both counted; none: from now, until it's taken off) */
export interface BuyGet {
  buy: number;
  get: number;
  from?: string | null;
  to?: string | null;
}

/** Is the offer on, on this Qatar day? */
export function offerOn(o: BuyGet | null | undefined, today: string): o is BuyGet {
  if (!o || !(o.buy >= 1) || !(o.get >= 1)) return false;
  if (o.from && today < o.from) return false;
  if (o.to && today > o.to) return false;
  return true;
}

/**
 * The units free among `qty` (every buy + get units, get are free; in a set begun past its buy units, those past
 * them), and how many more the customer can add free now ("Add 1 more, it's free")
 */
export function freeUnits(qty: number, o: Pick<BuyGet, "buy" | "get"> | null | undefined) {
  if (!o || !(o.buy >= 1) || !(o.get >= 1) || qty <= 0) return { free: 0, addFree: 0 };
  const set = o.buy + o.get;
  const rest = qty % set;
  return { free: Math.floor(qty / set) * o.get + Math.max(0, rest - o.buy), addFree: rest >= o.buy ? set - rest : 0 };
}

/** "Buy 2, get 1 free" */
export const buyGetText = (o: Pick<BuyGet, "buy" | "get">) => ({ en: `Buy ${o.buy}, get ${o.get} free`, ar: `اشترِ ${o.buy} واحصل على ${o.get} مجانًا` });

/** A line's units, the free ones and what it costs: (units − free) × price */
export function lineAmount(l: { price: number; qty: number; offer?: Pick<BuyGet, "buy" | "get"> | null }) {
  const { free, addFree } = freeUnits(l.qty, l.offer);
  return { free, addFree, total: round2((l.qty - free) * l.price) };
}

// ---------------------------------------------------------------- the cart and the fee

/** now (Mart step 3: as soon as possible, from the nearest open branch) · window (a chosen day and time) · standard (free, in 2-3 days) · visit */
export const DELIVERY_TYPES = ["now", "window", "standard", "visit"] as const;
export type DeliveryType = (typeof DELIVERY_TYPES)[number];

/**
 * A delivery's price by distance (Mart step 3): `fee` up to `feeBaseKm` from the branch, then `feePerKm` for each km
 * more or part of one. No distance known (no map pin), or no price per km: `fee`.
 */
export function distanceFee(s: ShopSettings, km: number | null = null) {
  if (km === null || !(s.feePerKm > 0)) return s.fee;
  return round2(s.fee + Math.ceil(Math.max(0, km - s.feeBaseKm) - 1e-9) * s.feePerKm);
}

/** The delivery fee: free with a visit or in 2-3 days, with the free-for-all switch, or from `freeOver` of products */
export function deliveryFee(subtotal: number, type: DeliveryType | null, s: ShopSettings, km: number | null = null) {
  if (type === "visit" || type === "standard" || s.freeAll || subtotal <= 0) return 0;
  return subtotal >= s.freeOver ? 0 : distanceFee(s, km);
}

/**
 * The cart's totals with a delivery (or, before one is chosen, a chosen day and time's): `km` from the branch it goes
 * out from (the fee by distance). A line's `wasPrice` (before an offer) or its Buy X get Y `offer` (on today: the
 * caller checks offerOn) makes the discount.
 */
export function cartTotals(
  lines: Array<{ price: number; qty: number; wasPrice?: number | null; offer?: Pick<BuyGet, "buy" | "get"> | null }>,
  type: DeliveryType | null,
  s: ShopSettings,
  km: number | null = null,
) {
  const subtotal = round2(lines.reduce((sum, l) => sum + lineAmount(l).total, 0));
  const before = round2(lines.reduce((sum, l) => sum + (l.wasPrice && l.wasPrice > l.price ? l.wasPrice : l.price) * l.qty, 0));
  const fee = deliveryFee(subtotal, type ?? "window", s, km);
  const t = type ?? "window";
  return {
    count: lines.reduce((n, l) => n + l.qty, 0),
    subtotal,
    /** The products at their prices before offers, and what the offers take off (0: none on offer) */
    subtotalBefore: before,
    discount: round2(before - subtotal),
    fee,
    /** The delivery's own price, before free delivery takes it off (0 with a visit or in 2-3 days): strike it through when `fee` is 0 */
    feeBefore: t === "visit" || t === "standard" || subtotal <= 0 ? 0 : distanceFee(s, km),
    total: round2(subtotal + fee),
    freeOver: s.freeOver,
    freeAll: s.freeAll,
    /** "Add QAR 49.00 more for free delivery" (0 when free already) */
    toFree: s.freeAll || subtotal >= s.freeOver ? 0 : round2(s.freeOver - subtotal),
  };
}

// ---------------------------------------------------------------- delivery times

export const SHOP_SLOTS = [
  { id: "w10", from: "10:00", to: "14:00" },
  { id: "w14", from: "14:00", to: "18:00" },
  { id: "w18", from: "18:00", to: "21:00" },
] as const;
export type SlotId = (typeof SHOP_SLOTS)[number]["id"];
export const SLOT_IDS = SHOP_SLOTS.map((s) => s.id) as [SlotId, ...SlotId[]];
/** A window closes this long before it starts */
export const CLOSES_BEFORE_MS = 2 * 3600_000;

export interface DeliverySlot {
  id: SlotId;
  from: string;
  to: string;
  open: boolean;
  /** Why it's shut: friday (mornings) · closed (no delivery that day) · past (closed 2 hours before) · full */
  why: "friday" | "closed" | "past" | "full" | null;
  /** When it stops taking orders (2 hours before it starts) */
  closesAt: string;
}

/**
 * Today and the next days (7 by default) with their windows: Fridays from 2 PM, each closing two hours before it
 * starts, none on the closed days, none once `capacity` orders take it (`taken`: "2026-11-20|w14" -> orders)
 */
export function deliveryDays(v: { now: Date; settings: ShopSettings; taken?: Map<string, number>; days?: number }) {
  const today = qatarDay(v.now);
  return Array.from({ length: v.days ?? 7 }, (_, i) => {
    const day = addDays(today, i);
    const closed = v.settings.closedDays.includes(day);
    const friday = dayKey(day) === "fri";
    const slots: DeliverySlot[] = SHOP_SLOTS.map((s) => {
      const why: DeliverySlot["why"] = closed
        ? "closed"
        : friday && s.id === "w10"
          ? "friday"
          : qatarTime(day, s.from).getTime() - CLOSES_BEFORE_MS <= v.now.getTime()
            ? "past"
            : v.settings.capacity > 0 && (v.taken?.get(`${day}|${s.id}`) ?? 0) >= v.settings.capacity
              ? "full"
              : null;
      return { id: s.id, from: s.from, to: s.to, open: why === null, why, closesAt: new Date(qatarTime(day, s.from).getTime() - CLOSES_BEFORE_MS).toISOString() };
    });
    return { day, slots };
  });
}

/** "Free delivery in 2-3 days": the first open window from `standardDays` on (null when none in two weeks) */
export function standardWindow(v: { now: Date; settings: ShopSettings; taken?: Map<string, number> }) {
  const first = addDays(qatarDay(v.now), v.settings.standardDays);
  for (const d of deliveryDays({ ...v, days: 14 })) {
    if (d.day < first) continue;
    const s = d.slots.find((x) => x.open);
    if (s) return { day: d.day, slot: s.id, from: s.from, to: s.to };
  }
  return null;
}

/** The first open window on the day after `day` or later (a cancelled visit's order moves there) */
export function nextDayWindow(v: { now: Date; settings: ShopSettings; taken?: Map<string, number>; after: string }) {
  for (const d of deliveryDays({ ...v, days: 14 })) {
    if (d.day <= v.after) continue;
    const s = d.slots.find((x) => x.open);
    if (s) return { day: d.day, slot: s.id };
  }
  return null;
}

/** A visit the order can come with: Cleany's own team, at least 3 hours away and within 7 days */
export const VISIT_MIN_MS = 3 * 3600_000;
export const VISIT_MAX_DAYS = 7;
export const visitFits = (startAt: Date, now: Date) => startAt.getTime() - now.getTime() >= VISIT_MIN_MS && startAt.getTime() - now.getTime() <= VISIT_MAX_DAYS * 86_400_000;

// ---------------------------------------------------------------- orders

/**
 * A shop order: placed (waiting to be accepted; since 14 November 2026) → confirmed (accepted) → packed (picked up) →
 * out_for_delivery → delivered; or cancelled (the customer, until it's packed; Cleany's company rejecting it; Cleany's team)
 */
export const SHOP_ORDER_STATUSES = ["placed", "confirmed", "packed", "out_for_delivery", "delivered", "cancelled"] as const;
export type ShopOrderStatus = (typeof SHOP_ORDER_STATUSES)[number];
/** The one step forward from each status (the dashboard's button) */
export const SHOP_NEXT: Partial<Record<ShopOrderStatus, ShopOrderStatus>> = { placed: "confirmed", confirmed: "packed", packed: "out_for_delivery", out_for_delivery: "delivered" };
/**
 * The customer cancels until it's ready (packed); Cleany's team until it's delivered; the shop's company rejects it until
 * its driver picks it up (Mart step 4: a ready order too, and one whose delivery failed, back at the shop)
 */
export const customerCanCancel = (status: string) => status === "placed" || status === "confirmed";
export const teamCanCancel = (status: string) => status === "placed" || status === "confirmed" || status === "packed" || status === "out_for_delivery";
export const companyCanReject = (status: string, pickedUp = false) => status === "placed" || status === "confirmed" || (status === "packed" && !pickedUp);
/** The Team app's tabs for Cleany's company: new (to accept), current (accepted, under way), past */
export const SHOP_ORDER_TABS = ["new", "current", "past"] as const;
export type ShopOrderTab = (typeof SHOP_ORDER_TABS)[number];
export const shopOrderTab = (status: string): ShopOrderTab => (status === "placed" ? "new" : status === "delivered" || status === "cancelled" ? "past" : "current");
export const PAY_METHODS = ["online", "card_on_delivery", "cash"] as const;

/** A delivery time's hours ("10:00" to "14:00"), or null (an order coming with a visit) */
export function shopWindow(slot: string | null) {
  const s = SHOP_SLOTS.find((x) => x.id === slot);
  return s ? { from: s.from, to: s.to } : null;
}

/**
 * The delivery's steps in the Team app (its driver, or the visit's team for an order coming with a visit): picked up
 * (ready then, if the shop didn't mark it), on the way (the customer follows it on the map; not with a visit), arrived
 * at the door (optional), the delivery photo, delivered (with the payment), or failed (with a reason: it goes back to
 * the shop). Mart step 4: a driver's delivery needs its photo first (`needsPhoto`); the visit's team needs none.
 */
/**
 * P61 (26 November 2026, the owner's decision): a driver never delivers without the door photo. Asking to deliver
 * without it (and deciding such a request) is refused with PHOTO_ALWAYS_REQUIRED; the delivered step always needs a photo
 * from this attempt. Kept as a switch so the earlier exception flow could come back by turning it on.
 */
export const NO_PHOTO_EXCEPTIONS = false;

export function deliverySteps(o: {
  status: string;
  deliveryType: string;
  pickedUp: boolean;
  arrived?: boolean;
  photos?: number;
  /** After delivery 8: this attempt's request to deliver without the photo (pending · approved · refused · withdrawn; null: none) */
  noPhoto?: string | null;
}) {
  const before = o.status === "confirmed" || o.status === "packed";
  const visit = o.deliveryType === "visit";
  const underWay = o.status === "out_for_delivery" || (o.status === "packed" && o.pickedUp);
  return {
    pickUp: before && !o.pickedUp,
    onTheWay: before && !visit,
    arrive: o.status === "out_for_delivery" && !visit && !o.arrived,
    photo: underWay && !visit,
    deliver: before || o.status === "out_for_delivery",
    fail: underWay && !visit,
    /** Delivered is refused until this attempt's delivery photo is up (PHOTO_REQUIRED) */
    needsPhoto: !visit && !(o.photos ?? 0) && !(NO_PHOTO_EXCEPTIONS && o.noPhoto === "approved"),
    /** After delivery 8: the driver can't take the photo, so asks the shop. Always false since P61 (NO_PHOTO_EXCEPTIONS) */
    askNoPhoto: NO_PHOTO_EXCEPTIONS && underWay && !visit && !(o.photos ?? 0) && o.noPhoto !== "pending" && o.noPhoto !== "approved",
  };
}

// ---------------------------------------------------------------- the order's stages (Mart step 4)

/**
 * The finer steps the apps show, by who does them: the shop accepts (or rejects), marks it ready for pickup and gives it
 * to a driver; the driver picks it up, is on the way, arrives (optional) and delivers it, or the delivery fails (it goes
 * back to the shop, ready, with no driver). An order coming with a visit: accepted, ready, with your team, delivered.
 * `status` stays as before for the apps already in use; `stage` is the finer one.
 */
export const ORDER_STAGES = ["new", "accepted", "ready", "driver_assigned", "picked_up", "on_the_way", "arrived", "with_team", "delivered", "failed", "rejected", "cancelled"] as const;
export type OrderStage = (typeof ORDER_STAGES)[number];

export const STAGE_TEXT: Record<OrderStage, { en: string; ar: string }> = {
  new: { en: "Order placed", ar: "تم تقديم الطلب" },
  accepted: { en: "Accepted", ar: "تم قبول الطلب" },
  ready: { en: "Ready for pickup", ar: "جاهز للاستلام" },
  driver_assigned: { en: "Driver assigned", ar: "تم تعيين السائق" },
  picked_up: { en: "Picked up", ar: "استلمه السائق" },
  on_the_way: { en: "On the way", ar: "في الطريق" },
  arrived: { en: "Driver at your door", ar: "السائق عند بابك" },
  with_team: { en: "With your team", ar: "مع فريقك" },
  delivered: { en: "Delivered", ar: "تم التوصيل" },
  failed: { en: "Delivery failed", ar: "تعذّر التوصيل" },
  rejected: { en: "Rejected by the shop", ar: "رفض المتجر الطلب" },
  cancelled: { en: "Cancelled", ar: "تم الإلغاء" },
};

export interface StageInput {
  status: string;
  deliveryType: string;
  /** customer · admin · company · system (who cancelled it) */
  cancelledBy?: string | null;
  /** A driver has it now (the Team app's team member, or the dashboard's driver) */
  hasDriver: boolean;
  times: {
    placed: string | null;
    accepted: string | null;
    /** Ready for pickup (packed) */
    packed: string | null;
    assigned?: string | null;
    pickedUp: string | null;
    out: string | null;
    arrived?: string | null;
    delivered: string | null;
    failed?: string | null;
    cancelled: string | null;
  };
}

const STATUS_RANK: Record<string, number> = { placed: 0, confirmed: 1, packed: 2, out_for_delivery: 5, delivered: 8 };

/** The order's finer step now */
export function orderStage(o: StageInput): OrderStage {
  if (o.status === "cancelled") return o.cancelledBy === "company" ? "rejected" : "cancelled";
  if (o.status === "delivered") return "delivered";
  const visit = o.deliveryType === "visit";
  if (o.status === "out_for_delivery") return visit ? "with_team" : o.times.arrived ? "arrived" : "on_the_way";
  if (o.times.pickedUp && !visit) return "picked_up";
  // Back at the shop after a failed delivery, until it's given to a driver again
  if (o.times.failed && !o.hasDriver && o.status === "packed") return "failed";
  if (o.hasDriver && !visit) return "driver_assigned";
  if (o.status === "packed") return "ready";
  if (o.status === "confirmed") return "accepted";
  return "new";
}

/**
 * The order's timeline: each stage with its time (null when it wasn't recorded, e.g. before step 4), `done` and the
 * `current` one. Arrived shows once it happened; a failed delivery or the end (rejected, cancelled) comes last.
 */
export function orderStages(o: StageInput) {
  const visit = o.deliveryType === "visit";
  const stage = orderStage(o);
  const at: Partial<Record<OrderStage, string | null>> = {
    new: o.times.placed,
    accepted: o.times.accepted,
    ready: o.times.packed,
    driver_assigned: o.hasDriver ? (o.times.assigned ?? null) : null,
    picked_up: o.times.pickedUp,
    on_the_way: o.times.out,
    arrived: o.times.arrived ?? null,
    with_team: o.times.out,
    delivered: o.times.delivered,
  };
  const keys: OrderStage[] = visit
    ? ["new", "accepted", "ready", "with_team", "delivered"]
    : ["new", "accepted", "ready", "driver_assigned", "picked_up", "on_the_way", ...(o.times.arrived ? (["arrived"] as const) : []), "delivered"];
  // A later status means the steps before it were done, even without their time
  const rank = STATUS_RANK[o.status] ?? 0;
  const implied: Partial<Record<OrderStage, number>> = { new: 0, accepted: 1, ready: 2, driver_assigned: 5, picked_up: 5, on_the_way: 5, with_team: 5, arrived: 9, delivered: 8 };
  const isDone = (k: OrderStage) => k === "new" || Boolean(at[k]) || (o.status !== "cancelled" && rank >= (implied[k] ?? 99));
  const item = (k: OrderStage, done: boolean, when: string | null) => ({ key: k, label: STAGE_TEXT[k], at: when, done, current: k === stage });
  if (stage === "rejected" || stage === "cancelled") {
    return [...keys.filter((k) => k === "new" || at[k]).map((k) => item(k, true, at[k] ?? null)), item(stage, true, o.times.cancelled)];
  }
  if (stage === "failed") return [...keys.filter((k) => isDone(k) && k !== "driver_assigned" && k !== "picked_up").map((k) => item(k, true, at[k] ?? null)), item("failed", true, o.times.failed ?? null)];
  return keys.map((k) => item(k, isDone(k), at[k] ?? null));
}

/** Why a delivery failed (the driver's choice; `other` needs their words) */
export const FAIL_REASONS = ["no_answer", "wrong_address", "refused", "no_access", "other"] as const;
export type FailReason = (typeof FAIL_REASONS)[number];
export const FAIL_REASON_TEXT: Record<FailReason, { en: string; ar: string }> = {
  no_answer: { en: "The customer didn't answer", ar: "لم يرد العميل" },
  wrong_address: { en: "The address is wrong or incomplete", ar: "العنوان خاطئ أو غير مكتمل" },
  refused: { en: "The customer refused the order", ar: "رفض العميل الطلب" },
  no_access: { en: "The driver couldn't reach the address", ar: "تعذّر على السائق الوصول إلى العنوان" },
  other: { en: "Another reason", ar: "سبب آخر" },
};

// ---------------------------------------------------------------- a delivery without its photo (after delivery 8)

/**
 * Why the driver can't take the delivery photo: they ask the shop (its owner, a manager, a branch or orders login) or
 * Cleany's team, who approve or refuse it (requirements 10B.2: an exception with an authorised review and a logged
 * decision, never delivered by itself). `other` needs a note.
 */
export const NO_PHOTO_REASONS = ["camera", "upload", "customer", "other"] as const;
export type NoPhotoReason = (typeof NO_PHOTO_REASONS)[number];
export const NO_PHOTO_REASON_TEXT: Record<NoPhotoReason, { en: string; ar: string }> = {
  camera: { en: "The phone's camera isn't working", ar: "كاميرا الهاتف لا تعمل" },
  upload: { en: "The photo won't upload", ar: "تعذّر رفع الصورة" },
  customer: { en: "The customer doesn't want a photo taken", ar: "لا يرغب العميل في التقاط صورة" },
  other: { en: "Another reason", ar: "سبب آخر" },
};
/** A request's state: pending (waiting for a decision) · approved · refused · withdrawn (the photo taken, the delivery failed, or the order cancelled) */
export const NO_PHOTO_STATUSES = ["pending", "approved", "refused", "withdrawn"] as const;
export type NoPhotoStatus = (typeof NO_PHOTO_STATUSES)[number];

/** The driver's notices in the Team app: delivering without the photo approved or refused (with the decision's note) */
export const NO_PHOTO_STAFF_KINDS = ["delivery_no_photo_approved", "delivery_no_photo_refused"] as const;
export type NoPhotoStaffKind = (typeof NO_PHOTO_STAFF_KINDS)[number];

export function noPhotoStaffNotice(kind: NoPhotoStaffKind, v: { ref: string; note?: string | null }) {
  const note = v.note?.trim() || null;
  return kind === "delivery_no_photo_approved"
    ? {
        kind,
        title: { en: "You can deliver without the photo", ar: "يمكنك التسليم دون صورة" },
        body: {
          en: `${v.ref}: delivering it without the photo is approved${note ? ` (${note})` : ""}. Mark it delivered when you hand it over.`,
          ar: `${v.ref}: تمت الموافقة على تسليمه دون صورة${note ? ` (${note})` : ""}. سجّل التسليم عند تسليمه للعميل.`,
        },
      }
    : {
        kind,
        title: { en: "Take the delivery photo", ar: "التقط صورة التوصيل" },
        body: {
          en: `${v.ref}: delivering it without the photo was refused${note ? `: ${note}` : ""}. Take the photo, or mark the delivery failed.`,
          ar: `${v.ref}: رُفض تسليمه دون صورة${note ? `: ${note}` : ""}. التقط الصورة، أو سجّل تعذّر التوصيل.`,
        },
      };
}

// ---------------------------------------------------------------- the driver's position (Mart step 4)

/** The Team app sends its position about this often (seconds) while a delivery is under way */
export const POSITION_EVERY_SECONDS = 5;
/** A position older than this isn't shown as live (minutes) */
export const POSITION_FRESH_MINUTES = 10;
/** At the door: parking and handing it over (minutes) */
export const LIVE_DOOR_MINUTES = 2;

/** Minutes until it arrives, from the driver's distance to the address (the drive at DRIVE_KMH, then the door) */
export const liveArrival = (km: number) => Math.max(1, Math.ceil((Math.max(0, km) / DRIVE_KMH) * 60) + LIVE_DOOR_MINUTES);
/** The same from the drive's minutes (Google Maps, with traffic), then the door */
export const liveArrivalFromDrive = (driveMinutes: number) => Math.max(1, Math.ceil(Math.max(0, driveMinutes)) + LIVE_DOOR_MINUTES);

/** Its receipt: once it's delivered, or paid online (and not cancelled) */
export const shopReceiptReady = (status: string, paymentStatus: string) => status === "delivered" || (paymentStatus === "paid" && status !== "cancelled");

const STEP_KEYS = ["placed", "confirmed", "packed", "out_for_delivery", "delivered"] as const;
const STEP_TEXT: Record<(typeof STEP_KEYS)[number] | "cancelled" | "with_team", { en: string; ar: string }> = {
  placed: { en: "Order placed", ar: "تم تقديم الطلب" },
  confirmed: { en: "Accepted", ar: "تم قبول الطلب" },
  packed: { en: "Packed", ar: "تم التجهيز" },
  out_for_delivery: { en: "On the way", ar: "في الطريق" },
  with_team: { en: "With your team", ar: "مع فريقك" },
  delivered: { en: "Delivered", ar: "تم التوصيل" },
  cancelled: { en: "Cancelled", ar: "تم الإلغاء" },
};

/** The order's status in words, for the customer (any status, a new one too: its key when it has no words yet) */
export function shopStatusLabel(status: string, deliveryType: string) {
  if (status === "out_for_delivery" && deliveryType === "visit") return STEP_TEXT.with_team;
  return STEP_TEXT[status as keyof typeof STEP_TEXT] ?? { en: status, ar: status };
}

/**
 * The order's steps for the customer's timeline: each with its time (null when it wasn't recorded, e.g. an order
 * accepted before acceptance existed), `done` and the `current` one. A cancelled order ends with its cancellation.
 */
export function shopSteps(o: {
  status: string;
  deliveryType: string;
  times: { placed: string | null; accepted: string | null; packed: string | null; out: string | null; delivered: string | null; cancelled: string | null };
}) {
  const at: Record<(typeof STEP_KEYS)[number], string | null> = { placed: o.times.placed, confirmed: o.times.accepted, packed: o.times.packed, out_for_delivery: o.times.out, delivered: o.times.delivered };
  const reached = STEP_KEYS.indexOf(o.status as (typeof STEP_KEYS)[number]);
  const label = (k: (typeof STEP_KEYS)[number]) => (k === "out_for_delivery" && o.deliveryType === "visit" ? STEP_TEXT.with_team : STEP_TEXT[k]);
  if (o.status === "cancelled") {
    const done = STEP_KEYS.filter((k) => k === "placed" || at[k]);
    return [
      ...done.map((k) => ({ key: k, label: label(k), at: at[k], done: true, current: false })),
      { key: "cancelled" as const, label: STEP_TEXT.cancelled, at: o.times.cancelled, done: true, current: true },
    ];
  }
  return STEP_KEYS.map((k, i) => ({ key: k, label: label(k), at: at[k], done: i <= reached || Boolean(at[k]), current: k === o.status }));
}

/** The payment's status when the order is placed, delivered or cancelled */
/**
 * Mart delivery 8: an order paid by card ("online") waits for its payment (pending) until it's paid, for this many
 * minutes after it's placed; the shop sees it once it's paid. Cash and card at the door: owed (due).
 */
export const PAY_WINDOW_MINUTES = 15;
export const paymentOnPlace = (method: string) => (method === "online" ? "pending" : "due");
/** Paid by card, or waiting to be (null: neither); `pending` orders can be paid, `void` online ones never were */
export const SHOP_PAYMENT_STATUSES = ["pending", "paid", "refunded", "due", "collected", "void"] as const;
export const paymentOnDeliver = (current: string) => (current === "due" ? "collected" : current);
/** Delivered without the money (P54): the cash can be recorded later, by its driver or Cleany's company */
export const canCollectLater = (o: { status: string; payment: { method: string; status: string } }) => o.status === "delivered" && o.payment.status === "due" && o.payment.method !== "online";
export const paymentOnCancel = (current: string) => (current === "paid" ? "refunded" : current === "due" || current === "pending" ? "void" : current);

/**
 * Where the order is, for the customer's tracking card. There's no live map position until Google Maps and the
 * drivers' phones are connected: on its way, the arrival is estimated (an hour after it left, at the latest the
 * window's end).
 */
export function trackOrder(
  o: { status: string; deliveryType: string; day: string; slot: string | null; outAt: Date | null; deliveredAt: Date | null; visitStart?: Date | null; placedAt?: Date; etaMax?: number | null },
  now: Date,
) {
  if (o.status === "cancelled") return { phase: "cancelled" as const, progress: 0, eta: null, etaMin: null, leaves: null, at: null, late: false };
  if (o.status === "delivered") return { phase: "delivered" as const, progress: 1, eta: null, etaMin: null, leaves: null, at: o.deliveredAt?.toISOString() ?? null, late: false };
  if (o.deliveryType === "visit") return { phase: "visit" as const, progress: 0, eta: o.visitStart?.toISOString() ?? null, etaMin: null, leaves: null, at: null, late: false };
  if (o.deliveryType === "now" && o.placedAt) {
    // Delivered now (Mart step 3): due by the end of the arrival time it was given; late after it
    const due = new Date(o.placedAt.getTime() + (o.etaMax ?? 60) * 60_000);
    const late = now.getTime() > due.getTime();
    const minutes = (t: Date) => Math.max(5, Math.round((t.getTime() - now.getTime()) / 60_000));
    if (o.status !== "out_for_delivery" || !o.outAt) return { phase: "waiting" as const, progress: 0, eta: (late ? new Date(now.getTime() + 15 * 60_000) : due).toISOString(), etaMin: late ? 15 : minutes(due), leaves: null, at: null, late };
    let eta = new Date(Math.max(due.getTime(), o.outAt.getTime() + 10 * 60_000));
    if (eta.getTime() < now.getTime()) eta = new Date(now.getTime() + 10 * 60_000);
    const left = Math.max(0, eta.getTime() - now.getTime());
    const progress = Math.min(0.95, Math.max(0.05, 1 - left / Math.max(1, eta.getTime() - o.outAt.getTime())));
    return { phase: "driving" as const, progress: round2(progress), eta: eta.toISOString(), etaMin: minutes(eta), leaves: null, at: null, late };
  }
  const slot = SHOP_SLOTS.find((s) => s.id === o.slot) ?? SHOP_SLOTS[0];
  const start = qatarTime(o.day, slot.from);
  const end = qatarTime(o.day, slot.to);
  // Late (C146): the delivery time has ended and it isn't delivered
  const late = now.getTime() > end.getTime();
  if (o.status !== "out_for_delivery" || !o.outAt) return { phase: "waiting" as const, progress: 0, eta: null, etaMin: null, leaves: start.toISOString(), at: null, late };
  let eta = new Date(Math.min(o.outAt.getTime() + 60 * 60_000, Math.max(end.getTime(), o.outAt.getTime() + 15 * 60_000)));
  // Past its expected time: a new one, 15 minutes from now
  if (eta.getTime() < now.getTime()) eta = new Date(now.getTime() + 15 * 60_000);
  const left = Math.max(0, eta.getTime() - now.getTime());
  const progress = Math.min(0.95, Math.max(0.05, 1 - left / Math.max(1, eta.getTime() - o.outAt.getTime())));
  return { phase: "driving" as const, progress: round2(progress), eta: eta.toISOString(), etaMin: Math.max(5, Math.round(left / 60_000)), leaves: null, at: null, late };
}

// ---------------------------------------------------------------- what the customer is told

const DAY_FMT = { en: new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }), ar: new Intl.DateTimeFormat("ar", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC", numberingSystem: "latn" }) };
const HOUR = { en: (t: string) => { const h = Number(t.slice(0, 2)); return `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`; }, ar: (t: string) => { const h = Number(t.slice(0, 2)); return `${h % 12 || 12} ${h < 12 ? "ص" : "م"}`; } };

/** A delivery now: "As soon as possible (20–40 min)" / its Arabic */
export function nowLabel(etaMin: number | null, etaMax: number | null) {
  const range = etaMin !== null && etaMax !== null ? `${etaMin}–${etaMax}` : null;
  return { en: `As soon as possible${range ? ` (${range} min)` : ""}`, ar: `في أقرب وقت${range ? ` (${range} دقيقة)` : ""}` };
}

/** The delivery in words: now (with its arrival time), or a day and window */
export const deliveryLabel = (type: string, day: string, slot: string | null, eta: { min: number | null; max: number | null } = { min: null, max: null }) =>
  type === "now" ? nowLabel(eta.min, eta.max) : windowLabel(day, slot);

/** "Sat 14 Nov, 2 PM–6 PM" / its Arabic, for a day and window */
export function windowLabel(day: string, slot: string | null) {
  const s = SHOP_SLOTS.find((x) => x.id === slot);
  const date = new Date(`${day}T00:00:00Z`);
  return {
    en: `${DAY_FMT.en.format(date)}${s ? `, ${HOUR.en(s.from)}–${HOUR.en(s.to)}` : ""}`,
    ar: `${DAY_FMT.ar.format(date)}${s ? `، ${HOUR.ar(s.from)}–${HOUR.ar(s.to)}` : ""}`,
  };
}

// ---------------------------------------------------------------- running late (after delivery 8)

/** An order is running late this long after the latest time its customer was given (the customer and the shop are told) */
export const SHOP_LATE_AFTER_MINUTES = 10;

/**
 * The arrival time the customer was given at checkout, kept on the order (the mobile team's C173: "Originally …"): a
 * delivery now's "arriving in" range from when it was placed, or its delivery window on its day; null with a visit (it
 * follows the visit). Its `max` is when the order is due: running late counts from it.
 */
export function shopOrderPromise(o: {
  deliveryType: string;
  day: string;
  slot: string | null;
  placedAt: Date;
  etaMin?: number | null;
  etaMax: number | null;
}): { min: Date; max: Date } | null {
  if (o.deliveryType === "visit") return null;
  if (o.deliveryType === "now") {
    const max = o.etaMax ?? 60;
    const min = Math.min(o.etaMin ?? max, max);
    return { min: new Date(o.placedAt.getTime() + min * 60_000), max: new Date(o.placedAt.getTime() + max * 60_000) };
  }
  const slot = SHOP_SLOTS.find((s) => s.id === o.slot) ?? SHOP_SLOTS[0];
  return { min: qatarTime(o.day, slot.from), max: qatarTime(o.day, slot.to) };
}

/**
 * The latest time the customer was given: the end of a delivery now's "arriving in" range, or of the delivery window
 * (as `trackOrder`); null with a visit (it follows the visit)
 */
export function shopOrderDue(o: { deliveryType: string; day: string; slot: string | null; placedAt: Date; etaMax: number | null }): Date | null {
  return shopOrderPromise(o)?.max ?? null;
}

/** Running late now: not delivered or cancelled yet, SHOP_LATE_AFTER_MINUTES past its due time. -> { minutes } past it, or null */
export function shopOrderLate(o: { status: string; deliveryType: string; day: string; slot: string | null; placedAt: Date; etaMax: number | null }, now: Date) {
  if (!["placed", "confirmed", "packed", "out_for_delivery"].includes(o.status)) return null;
  const due = shopOrderDue(o);
  if (!due) return null;
  const minutes = Math.floor((now.getTime() - due.getTime()) / 60_000);
  return minutes >= SHOP_LATE_AFTER_MINUTES ? { minutes } : null;
}

/** "4:35 PM" / "4:35 م", Qatar time (a notice's time today) */
export function clockText(at: Date, lang: "en" | "ar") {
  const text = new Intl.DateTimeFormat(lang === "ar" ? "ar-u-nu-latn" : "en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Qatar" }).format(at);
  return lang === "ar" ? text : text.replace(/\b(am|pm)\b/, (m) => m.toUpperCase());
}

/**
 * The customer's notices (Mart step 4: accepted, on its way and delivered; also cancelled or rejected, a failed
 * delivery and a moved one; `shop_packed` isn't sent any more, older ones stay in the bell). After delivery 8:
 * `shop_late`, running late (once per order).
 */
export const SHOP_NOTICE_KINDS = ["shop_placed", "shop_accepted", "shop_packed", "shop_out", "shop_delivered", "shop_cancelled", "shop_moved", "shop_failed", "shop_late"] as const;

/** The customer's notification at each step of a shop order */
export function shopNotice(
  kind: (typeof SHOP_NOTICE_KINDS)[number],
  v: {
    ref: string;
    when?: { en: string; ar: string };
    visit?: boolean;
    refund?: boolean;
    reason?: string | null;
    why?: { en: string; ar: string };
    /** shop_late: the new arrival time while it's on its way (none: still at the shop), and its driver */
    at?: { en: string; ar: string };
    driver?: { en: string; ar: string };
  },
) {
  const w = v.when ?? { en: "", ar: "" };
  switch (kind) {
    case "shop_late":
      return {
        kind,
        title: { en: "Your order is running late", ar: "طلبك متأخر" },
        body: v.at
          ? {
              en: `${v.ref}: sorry for the wait. ${v.driver?.en ?? "Your driver"} is on the way, now arriving around ${v.at.en}.`,
              ar: `${v.ref}: نعتذر عن التأخير. ${v.driver?.ar ?? "السائق"} في الطريق، ويصل نحو ${v.at.ar}.`,
            }
          : {
              en: `${v.ref}: sorry for the wait. The shop is still getting it ready; we'll tell you when it's on its way.`,
              ar: `${v.ref}: نعتذر عن التأخير. ما زال المتجر يجهّز طلبك، وسنخبرك عند انطلاقه.`,
            },
      };
    case "shop_failed":
      return {
        kind,
        title: { en: "We couldn't deliver your order", ar: "تعذّر توصيل طلبك" },
        body: { en: `${v.ref}: ${v.why?.en ?? "the delivery failed"}. The shop will contact you.`, ar: `${v.ref}: ${v.why?.ar ?? "تعذّر التوصيل"}. سيتواصل معك المتجر.` },
      };
    case "shop_placed":
      return { kind, title: { en: "Order placed", ar: "تم تقديم طلبك" }, body: v.visit ? { en: `${v.ref}: your team brings it on your next visit.`, ar: `${v.ref}: يحضره فريقك في زيارتك القادمة.` } : { en: `${v.ref}: delivery ${w.en}.`, ar: `${v.ref}: التوصيل ${w.ar}.` } };
    case "shop_accepted":
      return { kind, title: { en: "Order accepted", ar: "تم قبول طلبك" }, body: { en: `${v.ref}: we're getting it ready.`, ar: `${v.ref}: نجهّزه لك الآن.` } };
    case "shop_packed":
      return { kind, title: { en: "Your order is packed", ar: "تم تجهيز طلبك" }, body: { en: `${v.ref}: it's ready to go.`, ar: `${v.ref}: طلبك جاهز للانطلاق.` } };
    case "shop_out":
      return v.visit
        ? { kind, title: { en: "Your team has your order", ar: "طلبك مع فريقك" }, body: { en: `${v.ref}: it comes with your visit.`, ar: `${v.ref}: يصلك مع زيارتك.` } }
        : { kind, title: { en: "Your order is on its way", ar: "طلبك في الطريق" }, body: { en: `${v.ref}: track it in the app.`, ar: `${v.ref}: تابعه في التطبيق.` } };
    case "shop_delivered":
      return { kind, title: { en: "Delivered", ar: "تم التوصيل" }, body: { en: `${v.ref}: enjoy! Buy again any time from your orders.`, ar: `${v.ref}: استمتع! يمكنك الشراء مجددًا من طلباتك.` } };
    case "shop_cancelled":
      return {
        kind,
        title: { en: "Order cancelled", ar: "تم إلغاء الطلب" },
        body: v.refund
          ? { en: `${v.ref}: your payment is being refunded to your card.${v.reason ? ` ${v.reason}` : ""}`, ar: `${v.ref}: يجري رد المبلغ إلى بطاقتك.${v.reason ? ` ${v.reason}` : ""}` }
          : v.why
            ? { en: `${v.ref} was cancelled: ${v.why.en}.`, ar: `تم إلغاء ${v.ref}: ${v.why.ar}.` }
            : { en: `${v.ref} was cancelled.${v.reason ? ` ${v.reason}` : ""}`, ar: `تم إلغاء ${v.ref}.${v.reason ? ` ${v.reason}` : ""}` },
      };
    case "shop_moved":
      return { kind, title: { en: "Delivery moved", ar: "تم تغيير موعد التوصيل" }, body: { en: `${v.ref}: your visit was cancelled, so your order comes ${w.en}, still free.`, ar: `${v.ref}: أُلغيت زيارتك، لذا يصلك طلبك ${w.ar} مجانًا.` } };
  }
}

// ---------------------------------------------------------------- several shops (C170)

/** Cleany's own shop: the one the App API means when no `store` is sent */
export const CLEANY_STORE = "cleany";

// ---------------------------------------------------------------- distance and the arrival time (Mart step 3)

/** The distance between two map pins, in km (as the crow flies, Haversine), to 2 decimals */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h))) * 100) / 100;
}

/** Driving in town for an arrival time: km per hour, and minutes at the door (parking, the building) */
export const DRIVE_KMH = 30;
export const DOOR_MINUTES = 10;
/** The arrival time from a branch, in minutes from now: its preparation, the drive, the door; a 15-minute range, in fives */
export function arrivalMinutes(prepMinutes: number, km: number) {
  return arrivalFromDrive(prepMinutes, (km / DRIVE_KMH) * 60);
}
/** The same from the drive's minutes (Google Maps, with traffic, 25 November 2026) instead of the distance */
export function arrivalFromDrive(prepMinutes: number, driveMinutes: number) {
  const min = Math.max(10, Math.ceil((prepMinutes + Math.max(0, driveMinutes) + DOOR_MINUTES) / 5) * 5);
  return { min, max: min + 15 };
}

/**
 * After delivery 8: a branch's extra preparation time for large orders (the requirements: each merchant sets "extra
 * preparation time for large orders; branches may differ"): from `fromItems` units in the basket, `extraMinutes` more
 * to get it ready (null: none). The minutes a basket of `units` adds (0: not a large order).
 */
export type LargeOrderRule = { fromItems: number; extraMinutes: number };
export const largeOrderMinutes = (rule: LargeOrderRule | null, units: number) => (rule && units >= rule.fromItems ? rule.extraMinutes : 0);
/** Arabic counts: 3 to 10 take the plural (5 دقائق), the others the singular (15 دقيقة) */
const arCount = (n: number, one: string, few: string) => `${n} ${n >= 2 && n <= 10 ? few : one}`;
/** The customer's line for a large order: why it takes longer */
export const largeOrderText = (rule: LargeOrderRule) => ({
  en: `A large order (${rule.fromItems} items or more): ${rule.extraMinutes} more minutes to get it ready.`,
  ar: `طلب كبير (${arCount(rule.fromItems, "قطعة", "قطع")} أو أكثر): ${arCount(rule.extraMinutes, "دقيقة", "دقائق")} إضافية لتجهيزه.`,
});

export const STORE_KEY = /^[a-z][a-z0-9-]{1,39}$/;

/**
 * A shop's ordering hours today, Qatar time ("08:00" to "22:00"; closing before opening runs past midnight; none: all
 * day). `open` when the shop is on and inside its hours; `opensAt` (closed: the next opening) or `closesAt` (open).
 */
export function storeHours(v: { active: boolean; opensAt: string | null; closesAt: string | null; now: Date }) {
  if (!v.active) return { open: false, opensAt: null, closesAt: null };
  if (!v.opensAt || !v.closesAt) return { open: true, opensAt: null, closesAt: null };
  const from = v.opensAt.slice(0, 5);
  const to = v.closesAt.slice(0, 5);
  const today = qatarDay(v.now);
  const t = v.now.getTime();
  // Today's span and yesterday's (one running past midnight may still be on)
  const spans = [addDays(today, -1), today, addDays(today, 1)].map((d) => {
    const start = qatarTime(d, from);
    const end = to > from ? qatarTime(d, to) : qatarTime(addDays(d, 1), to);
    return { start, end };
  });
  const now = spans.find((s) => s.start.getTime() <= t && t < s.end.getTime());
  if (now) return { open: true, opensAt: null, closesAt: now.end.toISOString() };
  const next = spans.find((s) => s.start.getTime() > t);
  return { open: false, opensAt: next?.start.toISOString() ?? null, closesAt: null };
}

/** The basket is below the shop's minimum (0: none) */
export const belowMinOrder = (subtotal: number, minOrder: number) => minOrder > 0 && subtotal > 0 && subtotal < minOrder;

// ---------------------------------------------------------------- Cleany Mart (docs/mart/README.md)

/**
 * A shop's status, set by Cleany: setup (being prepared, not in the app) · active (in the app, taking orders) ·
 * suspended (out of the app for now: no new orders, the open ones go on) · closed (the same, for good)
 */
export const STORE_STATUSES = ["setup", "active", "suspended", "closed"] as const;
export type StoreStatus = (typeof STORE_STATUSES)[number];

/**
 * What a shop needs before Cleany can make it active: its company onboarded and active, a branch, a product in stock,
 * a logo and (Mart step 6) its company's agreement in force with the Cleany Mart annex (Cleany's own shop: a product
 * in stock)
 */
export const STORE_READY_CHECKS = ["company", "branch", "products", "logo", "annex"] as const;
export type StoreReadyCheck = (typeof STORE_READY_CHECKS)[number];

/** A Qatar phone number (+974 and 8 digits, spaces and dashes allowed) as "+97444001234", or null when it isn't one */
export function qatarPhone(v: string): string | null {
  const digits = v.replace(/[\s-]/g, "");
  const m = /^(?:\+974|00974)?(\d{8})$/.exec(digits);
  return m ? `+974${m[1]}` : null;
}

/** A map pin in Qatar (with a margin for the coast and the islands) */
export const inQatar = (lat: number, lng: number) => lat >= 24.3 && lat <= 26.3 && lng >= 50.6 && lng <= 51.8;

/** How a product is sold (Mart step 2) */
export const PRODUCT_UNITS = ["piece", "bottle", "can", "bag", "box", "carton", "pack", "set", "roll", "litre", "kg", "metre"] as const;
export type ProductUnit = (typeof PRODUCT_UNITS)[number];
export const PRODUCT_UNIT_NAMES: Record<ProductUnit, { en: string; ar: string }> = {
  piece: { en: "Piece", ar: "قطعة" },
  bottle: { en: "Bottle", ar: "عبوة" },
  can: { en: "Can", ar: "علبة معدنية" },
  bag: { en: "Bag", ar: "كيس" },
  box: { en: "Box", ar: "صندوق" },
  carton: { en: "Carton", ar: "كرتونة" },
  pack: { en: "Pack", ar: "باكيت" },
  set: { en: "Set", ar: "طقم" },
  roll: { en: "Roll", ar: "لفة" },
  litre: { en: "Litre", ar: "لتر" },
  kg: { en: "Kilogram", ar: "كيلوغرام" },
  metre: { en: "Metre", ar: "متر" },
};

/** Cleany's review of a product: pending (a shop that reviews new products; not in the app yet) · approved · rejected */
export const PRODUCT_REVIEW = ["pending", "approved", "rejected"] as const;
export type ProductReview = (typeof PRODUCT_REVIEW)[number];

/** A product's extra photos (besides its main one) */
export const PRODUCT_GALLERY_MAX = 5;

/** At most this many of one product in an order: the product's own limit when it has one, else the shop's */
export const maxPerOrder = (productMax: number | null, shopMax: number) => productMax ?? shopMax;
