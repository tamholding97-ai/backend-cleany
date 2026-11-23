// Cleany Mart's returns and refunds (delivery 7, part 1; docs/mart/README.md "Returns and refunds"), shared by the
// three APIs and the dashboards. Pure: no database, no clock of its own (the caller passes `now`).
//
// Within its shop's return days after an order is delivered (7 by default; each shop sets its own, 0: none through the
// app), the customer asks to return some or all of its items for a problem: damaged, wrong item, missing or expired,
// with photos (none for a missing item). The shop accepts or rejects it with a reason; a rejected one can be taken to
// Cleany within 3 days, and Cleany's team decides (final). An accepted return is collected by one of the shop's drivers,
// who gives the money back (cash for now; each return keeps its refund method, for card or credit later), or the shop
// marks it refunded itself. The refund: the items' price, and the delivery fee when the whole order comes back.
// Cleany's order fee on the returned items goes back to the shop's wallet; the items the shop chooses go back in stock.

import { formatMoney, round2 } from "./money";

// ---------------------------------------------------------------- reasons and photos

export const RETURN_REASONS = ["damaged", "wrong_item", "missing", "expired"] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];
export const RETURN_REASON_TEXT: Record<ReturnReason, { en: string; ar: string }> = {
  damaged: { en: "Damaged or leaking", ar: "تالف أو يسرّب" },
  wrong_item: { en: "Wrong item", ar: "منتج غير المطلوب" },
  missing: { en: "Missing from the order", ar: "ناقص من الطلب" },
  expired: { en: "Expired", ar: "منتهي الصلاحية" },
};

/** Up to 4 photos with a return; at least one, except for a missing item (there's nothing to photograph) */
export const RETURN_PHOTOS_MAX = 4;
export const returnNeedsPhoto = (reason: string) => reason !== "missing";

/** A wrong item usually goes back on the shelf; a damaged, expired or missing one doesn't (the shop changes it) */
export const restockByDefault = (reason: string) => reason === "wrong_item";

/** How the money is given back: cash when the items are collected (for now); card and Cleany credit later */
export const REFUND_METHODS = ["cash", "card", "credit"] as const;
export type RefundMethod = (typeof REFUND_METHODS)[number];
export const REFUND_METHOD_NOW: RefundMethod = "cash";

// ---------------------------------------------------------------- when

/** Days after delivery a return can be asked for: 7 unless the shop sets its own (0: none through the app) */
export const RETURN_DAYS_DEFAULT = 7;
export const RETURN_DAYS_MAX = 30;
/** After the shop rejects a return, the customer can take it to Cleany for this many days */
export const ESCALATE_DAYS = 3;

const DAY_MS = 86_400_000;
const time = (d: Date | string | null) => (d === null ? null : new Date(d).getTime());

/** The last moment a return can be asked for (null: not delivered, or the shop takes none through the app) */
export function returnUntil(deliveredAt: Date | string | null, days: number): string | null {
  const t = time(deliveredAt);
  if (t === null || days <= 0) return null;
  return new Date(t + days * DAY_MS).toISOString();
}

/** Why a return can't be asked for now */
export type ReturnBlock = "not_delivered" | "not_paid" | "no_returns" | "too_late" | "open_return" | "nothing_left";
export const RETURN_BLOCK_TEXT: Record<ReturnBlock, { en: string; ar: string }> = {
  not_delivered: { en: "A return can be asked for once the order is delivered.", ar: "يمكن طلب الإرجاع بعد توصيل الطلب." },
  not_paid: { en: "This order isn't paid, so it can't be returned in the app. Contact us.", ar: "هذا الطلب غير مدفوع، لذا لا يمكن إرجاعه من التطبيق. تواصل معنا." },
  no_returns: { en: "This shop doesn't take returns in the app. Contact us.", ar: "لا يقبل هذا المتجر الإرجاع من التطبيق. تواصل معنا." },
  too_late: { en: "The time to ask for a return has passed.", ar: "انتهت مدة طلب الإرجاع." },
  open_return: { en: "A return of this order is already under way.", ar: "هناك طلب إرجاع قائم لهذا الطلب." },
  nothing_left: { en: "Everything in this order has been returned.", ar: "تم إرجاع كل ما في هذا الطلب." },
};

/** The API's error code for each (the message: RETURN_BLOCK_TEXT) */
export const RETURN_BLOCK_CODE: Record<ReturnBlock, string> = {
  not_delivered: "RETURN_NOT_DELIVERED",
  not_paid: "RETURN_NOT_PAID",
  no_returns: "RETURNS_OFF",
  too_late: "RETURN_TOO_LATE",
  open_return: "RETURN_OPEN",
  nothing_left: "RETURN_NOTHING_LEFT",
};

/**
 * Can the customer ask for a return of this order now? Delivered and paid (collected on delivery, or online), within
 * the shop's return days, no return of it under way, and something left to return.
 */
export function returnCheck(
  o: { status: string; paymentStatus: string; deliveredAt: Date | string | null; returnDays: number; openReturn: boolean; itemsLeft: number },
  now: Date,
): { ok: true; until: string } | { ok: false; why: ReturnBlock; until: string | null } {
  const until = returnUntil(o.deliveredAt, o.returnDays);
  if (o.status !== "delivered" || !o.deliveredAt) return { ok: false, why: "not_delivered", until };
  if (o.paymentStatus !== "collected" && o.paymentStatus !== "paid") return { ok: false, why: "not_paid", until };
  if (!until) return { ok: false, why: "no_returns", until };
  if (now.getTime() > new Date(until).getTime()) return { ok: false, why: "too_late", until };
  if (o.openReturn) return { ok: false, why: "open_return", until };
  if (o.itemsLeft <= 0) return { ok: false, why: "nothing_left", until };
  return { ok: true, until };
}

// ---------------------------------------------------------------- statuses and who does what

export const RETURN_STATUSES = ["requested", "accepted", "rejected", "escalated", "refunded", "cancelled"] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];
/** Under way: one per order at a time */
export const RETURN_OPEN: readonly string[] = ["requested", "accepted", "escalated"];
export const RETURN_STATUS_TEXT: Record<ReturnStatus, { en: string; ar: string }> = {
  requested: { en: "Return requested", ar: "طُلب الإرجاع" },
  accepted: { en: "Return accepted", ar: "قُبل الإرجاع" },
  rejected: { en: "Return not accepted", ar: "لم يُقبل الإرجاع" },
  escalated: { en: "With Cleany", ar: "لدى كليني للمراجعة" },
  refunded: { en: "Refunded", ar: "تم رد المبلغ" },
  cancelled: { en: "Return cancelled", ar: "أُلغي الإرجاع" },
};

/** The shop accepts or rejects a new return */
export const shopCanDecide = (status: string) => status === "requested";
/** The shop gives an accepted return to a driver, or marks it refunded itself */
export const shopCanCollect = (status: string) => status === "accepted";
/** The customer withdraws it: until a decision, or accepted before a driver has it */
export const customerCanCancelReturn = (status: string, hasDriver: boolean) => status === "requested" || status === "escalated" || (status === "accepted" && !hasDriver);

/** Until when a rejected return can be taken to Cleany (null: it can't: not rejected by the shop, or Cleany decided) */
export function escalateUntil(r: { status: string; cleanyDecision: string | null; decidedAt: Date | string | null }): string | null {
  const t = time(r.decidedAt);
  if (r.status !== "rejected" || r.cleanyDecision || t === null) return null;
  return new Date(t + ESCALATE_DAYS * DAY_MS).toISOString();
}
export const canEscalate = (r: { status: string; cleanyDecision: string | null; decidedAt: Date | string | null }, now: Date) => {
  const until = escalateUntil(r);
  return until !== null && now.getTime() <= new Date(until).getTime();
};

/** The shop's tabs: new (to decide) · accepted (to collect and refund) · escalated (with Cleany) · done */
export const SHOP_RETURN_TABS = ["new", "accepted", "escalated", "done"] as const;
export type ShopReturnTab = (typeof SHOP_RETURN_TABS)[number];
export const shopReturnTab = (status: string): ShopReturnTab =>
  status === "requested" ? "new" : status === "accepted" ? "accepted" : status === "escalated" ? "escalated" : "done";

/** Cleany's tabs: escalated (to decide) · open (with the shops) · done · all */
export const CLEANY_RETURN_TABS = ["escalated", "open", "done", "all"] as const;
export type CleanyReturnTab = (typeof CLEANY_RETURN_TABS)[number];

/** A return's steps, for the timelines (an order's events of kind 'return' carry the same in `status`) */
export const RETURN_STEPS = ["requested", "accepted", "rejected", "escalated", "cleany_accepted", "cleany_rejected", "assigned", "failed", "refunded", "cancelled"] as const;
export type ReturnStep = (typeof RETURN_STEPS)[number];
export const RETURN_STEP_TEXT: Record<ReturnStep, { en: string; ar: string }> = {
  requested: { en: "Return requested", ar: "طُلب الإرجاع" },
  accepted: { en: "Accepted by the shop", ar: "قبله المتجر" },
  rejected: { en: "Not accepted by the shop", ar: "لم يقبله المتجر" },
  escalated: { en: "Sent to Cleany to review", ar: "أُرسل إلى كليني للمراجعة" },
  cleany_accepted: { en: "Accepted by Cleany", ar: "قبلته كليني" },
  cleany_rejected: { en: "Not accepted by Cleany", ar: "لم تقبله كليني" },
  assigned: { en: "A driver is collecting it", ar: "سائق في طريقه لاستلامه" },
  failed: { en: "The pickup failed", ar: "تعذّر الاستلام" },
  refunded: { en: "Refunded", ar: "تم رد المبلغ" },
  cancelled: { en: "Return cancelled", ar: "أُلغي الإرجاع" },
};

/** A return's timeline from its times, oldest first (the last pickup only) */
export function returnHistory(r: {
  times: { requested: string; decided: string | null; escalated: string | null; cleanyDecided: string | null; assigned: string | null; failed: string | null; refunded: string | null; cancelled: string | null };
  shopAccepted: boolean | null;
  cleanyDecision: string | null;
}) {
  const t = r.times;
  const out: Array<{ step: ReturnStep; at: string; label: { en: string; ar: string } }> = [];
  const add = (step: ReturnStep, at: string | null) => {
    if (at) out.push({ step, at, label: RETURN_STEP_TEXT[step] });
  };
  add("requested", t.requested);
  add(r.shopAccepted ? "accepted" : "rejected", t.decided);
  add("escalated", t.escalated);
  add(r.cleanyDecision === "accepted" ? "cleany_accepted" : "cleany_rejected", t.cleanyDecided);
  add("failed", t.failed);
  add("assigned", t.assigned);
  add("refunded", t.refunded);
  add("cancelled", t.cancelled);
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

// ---------------------------------------------------------------- the money

/** Is it the whole order: every item, all of it, with what was returned before (product id -> quantity) */
export function wholeOrder(ordered: Map<string, number>, returned: Map<string, number>) {
  for (const [id, qty] of ordered) if ((returned.get(id) ?? 0) < qty) return false;
  return ordered.size > 0;
}

/** The money back: the items' price, and the order's delivery fee when the whole order comes back with it */
export function returnRefund(v: { items: Array<{ price: number; qty: number; total?: number }>; deliveryFee: number; wholeOrder: boolean }) {
  const items = round2(v.items.reduce((s, i) => s + (i.total ?? i.price * i.qty), 0));
  const fee = v.wholeOrder ? round2(Math.max(0, v.deliveryFee)) : 0;
  return { items, fee, total: round2(items + fee) };
}

/**
 * Cleany's order fee back to the shop's wallet for a return's items: the fee's share of them, never more than what's
 * left of it (all that's left when the whole order has come back). 0: no fee was taken (Cleany's own shop).
 */
export function returnFeeBack(v: { orderFee: number | null; subtotal: number; itemsAmount: number; givenBack: number; wholeOrder: boolean }) {
  if (!v.orderFee || v.orderFee <= 0 || v.subtotal <= 0) return 0;
  const left = round2(v.orderFee - v.givenBack);
  if (left <= 0) return 0;
  if (v.wholeOrder) return left;
  return Math.min(left, round2((v.orderFee * v.itemsAmount) / v.subtotal));
}

/** An order's returns: none · requested (one under way) · partial (some of it refunded) · returned (all of it refunded) */
export type OrderReturnState = "none" | "requested" | "partial" | "returned";
export function orderReturnState(v: { open: boolean; refundedQty: number; orderedQty: number }): OrderReturnState {
  if (v.orderedQty > 0 && v.refundedQty >= v.orderedQty) return "returned";
  if (v.open) return "requested";
  return v.refundedQty > 0 ? "partial" : "none";
}
export const ORDER_RETURN_TEXT: Record<Exclude<OrderReturnState, "none">, { en: string; ar: string }> = {
  requested: { en: "Return requested", ar: "طُلب الإرجاع" },
  partial: { en: "Partly returned", ar: "أُرجع جزء منه" },
  returned: { en: "Returned", ar: "تم إرجاعه" },
};

// ---------------------------------------------------------------- notices

const money = (n: number) => ({ en: formatMoney(n, "en"), ar: formatMoney(n, "ar") });
const both = (en: string, ar: string) => ({ en, ar });
/** Someone's words as a sentence (a full stop when they didn't end with one) */
const sentence = (t: string) => (/[.!?؟]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`);

/** The customer's notices (their bell, push and email; the shop group) */
export const RETURN_CUSTOMER_KINDS = ["shop_return_accepted", "shop_return_rejected", "shop_return_decided", "shop_return_failed", "shop_return_refunded"] as const;
export type ReturnCustomerKind = (typeof RETURN_CUSTOMER_KINDS)[number];

/**
 * A customer's notice of their return (`ref`: the return's RT-…, `order`: its order's CS-…). shop_return_decided is
 * Cleany's decision (`accepted`); `reason` the shop's or Cleany's words; `why` a failed pickup's reason.
 */
export function returnNotice(
  kind: ReturnCustomerKind,
  v: { ref: string; order: string; amount: number; missing?: boolean; accepted?: boolean; reason?: string | null; why?: { en: string; ar: string } },
) {
  const m = money(v.amount);
  const r = v.reason?.trim() ? ` ${sentence(v.reason)}` : "";
  const collect = v.missing
    ? both(`the shop will bring you ${m.en} in cash.`, `سيُحضر لك المتجر ${m.ar} نقدًا.`)
    : both(`the shop will collect the items and give you ${m.en} in cash.`, `سيستلم المتجر المنتجات ويعيد لك ${m.ar} نقدًا.`);
  switch (kind) {
    case "shop_return_accepted":
      return { kind, title: both("Return accepted", "قُبل طلب الإرجاع"), body: both(`${v.ref} (${v.order}): ${collect.en}`, `${v.ref} (${v.order}): ${collect.ar}`) };
    case "shop_return_rejected":
      return {
        kind,
        title: both("Return not accepted", "لم يُقبل طلب الإرجاع"),
        body: both(
          `${v.ref} (${v.order}):${r || " the shop didn't accept it."} If you disagree, ask Cleany to review it within ${ESCALATE_DAYS} days.`,
          `${v.ref} (${v.order}):${r || " لم يقبله المتجر."} إن لم توافق، اطلب من كليني مراجعته خلال ${ESCALATE_DAYS} أيام.`,
        ),
      };
    case "shop_return_decided":
      return v.accepted
        ? { kind, title: both("Cleany accepted your return", "قبلت كليني طلب الإرجاع"), body: both(`${v.ref} (${v.order}): ${collect.en}`, `${v.ref} (${v.order}): ${collect.ar}`) }
        : {
            kind,
            title: both("Cleany reviewed your return", "راجعت كليني طلب الإرجاع"),
            body: both(`${v.ref} (${v.order}): it can't be accepted.${r}`, `${v.ref} (${v.order}): لا يمكن قبوله.${r}`),
          };
    case "shop_return_failed":
      return {
        kind,
        title: both("We couldn't collect your return", "تعذّر استلام المرتجع"),
        body: both(`${v.ref}: ${v.why?.en ?? "the pickup failed"}. The shop will contact you.`, `${v.ref}: ${v.why?.ar ?? "تعذّر الاستلام"}. سيتواصل معك المتجر.`),
      };
    case "shop_return_refunded":
      return { kind, title: both("Refund given", "تم رد المبلغ"), body: both(`${v.ref} (${v.order}): ${m.en} given back in cash.`, `${v.ref} (${v.order}): أُعيد لك ${m.ar} نقدًا.`) };
  }
}

/** The shop's company notices (its dashboard's bell and the Team app's owners and managers) */
export const RETURN_COMPANY_KINDS = ["shop_return_new", "shop_return_escalated", "shop_return_decided", "shop_return_cancelled", "shop_return_failed"] as const;
export type ReturnCompanyKind = (typeof RETURN_COMPANY_KINDS)[number];

export function returnCompanyNotice(
  kind: ReturnCompanyKind,
  v: { ref: string; order: string; amount: number; reason?: string; accepted?: boolean; why?: { en: string; ar: string } },
) {
  const m = money(v.amount);
  const why = v.reason && (RETURN_REASONS as readonly string[]).includes(v.reason) ? RETURN_REASON_TEXT[v.reason as ReturnReason] : both("a problem", "مشكلة");
  switch (kind) {
    case "shop_return_new":
      return {
        kind,
        title: both("New return request", "طلب إرجاع جديد"),
        body: both(`${v.ref} for ${v.order}: ${why.en.toLowerCase()}. Accept or reject it.`, `${v.ref} للطلب ${v.order}: ${why.ar}. اقبله أو ارفضه.`),
      };
    case "shop_return_escalated":
      return {
        kind,
        title: both("Return taken to Cleany", "طلب إرجاع لدى كليني"),
        body: both(`${v.ref} (${v.order}): the customer asked Cleany to review your rejection.`, `${v.ref} (${v.order}): طلب العميل من كليني مراجعة رفضك.`),
      };
    case "shop_return_decided":
      return v.accepted
        ? {
            kind,
            title: both("Cleany accepted a return", "قبلت كليني طلب إرجاع"),
            body: both(`${v.ref} (${v.order}): collect the items and give the customer ${m.en} back.`, `${v.ref} (${v.order}): استلم المنتجات وأعِد للعميل ${m.ar}.`),
          }
        : { kind, title: both("Cleany rejected a return", "رفضت كليني طلب إرجاع"), body: both(`${v.ref} (${v.order}): your rejection stands.`, `${v.ref} (${v.order}): يبقى رفضك كما هو.`) };
    case "shop_return_cancelled":
      return { kind, title: both("Return cancelled", "أُلغي طلب إرجاع"), body: both(`${v.ref} (${v.order}): the customer cancelled it.`, `${v.ref} (${v.order}): ألغاه العميل.`) };
    case "shop_return_failed":
      return {
        kind,
        title: both("Return pickup failed", "تعذّر استلام مرتجع"),
        body: both(
          `${v.ref} (${v.order}): ${v.why?.en ?? "the pickup failed"}. Give it to a driver again or mark it refunded.`,
          `${v.ref} (${v.order}): ${v.why?.ar ?? "تعذّر الاستلام"}. أسنده إلى سائق مجددًا أو سجّله مُستردًّا.`,
        ),
      };
  }
}

/** A driver's notices in the Team app */
export const RETURN_STAFF_KINDS = ["return_assigned", "return_removed", "return_cancelled"] as const;
export type ReturnStaffKind = (typeof RETURN_STAFF_KINDS)[number];

export function returnStaffNotice(kind: ReturnStaffKind, v: { ref: string; amount: number; missing?: boolean }) {
  const m = money(v.amount);
  switch (kind) {
    case "return_assigned":
      return {
        kind,
        title: both("Return to collect", "مرتجع لاستلامه"),
        body: v.missing
          ? both(`${v.ref}: take ${m.en} in cash to the customer.`, `${v.ref}: سلّم العميل ${m.ar} نقدًا.`)
          : both(`${v.ref}: collect the items and give the customer ${m.en} in cash.`, `${v.ref}: استلم المنتجات وأعطِ العميل ${m.ar} نقدًا.`),
      };
    case "return_removed":
      return { kind, title: both("A return taken off your list", "أُزيل مرتجع من قائمتك"), body: both(`${v.ref}: the office gave it to someone else.`, `${v.ref}: أسنده المكتب إلى شخص آخر.`) };
    case "return_cancelled":
      return { kind, title: both("A return was cancelled", "أُلغي مرتجع"), body: both(`${v.ref}: the customer cancelled it; nothing to collect.`, `${v.ref}: ألغاه العميل؛ لا شيء لاستلامه.`) };
  }
}

/**
 * What `qty` units of an order's line give back (Mart delivery 7 part 5): what they cost, the line's paid total shared
 * among its units (Buy 1 get 1 at QAR 10: QAR 5 a unit), so the line's returns never come to more than was paid
 * (`before`: its units already given back)
 */
export function returnShare(line: { total: number; qty: number }, before: number, qty: number) {
  if (line.qty <= 0 || qty <= 0) return 0;
  const upTo = (n: number) => round2((line.total * Math.min(n, line.qty)) / line.qty);
  return round2(upTo(before + qty) - upTo(before));
}
