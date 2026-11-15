import { BOOKING_KIT } from "./kits";
import { CANCELLATION_REASONS } from "./statuses";

// Every list of allowed values the apps show, with its names in English and Arabic, in one place (GET /app/config →
// `values`), so the apps don't keep their own copies: the service families, the times of day, the property and
// customer types, how often, the address kinds, the payment methods, the cancellation and decline reasons and the
// review tags. The booking form's own options are in the booking kit (GET /booking/form).

type Named = { key: string; en: string; ar: string };

const fromKit = (list: Array<{ k: string; en: string; ar: string }>): Named[] => list.map((o) => ({ key: o.k, en: o.en, ar: o.ar }));
const opts = BOOKING_KIT.options as unknown as Record<string, Array<{ k: string; en: string; ar: string; from?: string; to?: string }>>;

export const ADDRESS_KINDS: Named[] = [
  { key: "home", en: "Home", ar: "المنزل" },
  { key: "work", en: "Work", ar: "العمل" },
  { key: "other", en: "Other", ar: "أخرى" },
];

/** How a booking is paid; `available` false until the card gateway is connected (cash only for now: decided 15 November) */
export const PAYMENT_METHOD_NAMES: Array<Named & { available: boolean }> = [
  { key: "cash", en: "Cash", ar: "نقدًا", available: true },
  { key: "card_on_site", en: "Card, to the team", ar: "بطاقة للفريق", available: false },
  { key: "pay_link", en: "Payment link", ar: "رابط دفع", available: false },
  { key: "online", en: "Online", ar: "عبر الإنترنت", available: false },
];

const CANCEL_TEXT: Record<(typeof CANCELLATION_REASONS)[number], [string, string]> = {
  plans: ["My plans changed", "تغيّرت خططي"],
  mistake: ["Booked by mistake", "حجزت بالخطأ"],
  time: ["The time doesn't suit me", "الموعد لا يناسبني"],
  price: ["The price", "السعر"],
  other: ["Something else", "سبب آخر"],
};
export const CANCEL_REASON_NAMES: Named[] = CANCELLATION_REASONS.map((k) => ({ key: k, en: CANCEL_TEXT[k][0], ar: CANCEL_TEXT[k][1] }));

/** Why a quotation (or an older request's site visit) is declined: `reasonKey` on the decline */
export const DECLINE_REASONS = ["price", "time", "other_co", "not_needed", "other"] as const;
export const DECLINE_REASON_NAMES: Named[] = [
  { key: "price", en: "Too expensive", ar: "السعر مرتفع" },
  { key: "time", en: "The timing doesn't work", ar: "التوقيت لا يناسبني" },
  { key: "other_co", en: "I chose another company", ar: "اخترت شركة أخرى" },
  { key: "not_needed", en: "I don't need it any more", ar: "لم أعد بحاجة إليه" },
  { key: "other", en: "Something else", ar: "سبب آخر" },
];

/** The review's tags: what went well (`positive`) or not */
export const REVIEW_TAGS = ["punctual", "thorough", "friendly", "respectful", "value", "missed", "late"] as const;
export const REVIEW_TAG_NAMES: Array<Named & { positive: boolean }> = [
  { key: "punctual", en: "On time", ar: "في الموعد", positive: true },
  { key: "thorough", en: "Thorough", ar: "دقيق", positive: true },
  { key: "friendly", en: "Friendly", ar: "ودود", positive: true },
  { key: "respectful", en: "Respectful", ar: "محترم", positive: true },
  { key: "value", en: "Good value", ar: "سعر مناسب", positive: true },
  { key: "missed", en: "Missed spots", ar: "أماكن لم تُنظَّف", positive: false },
  { key: "late", en: "Arrived late", ar: "تأخّر في الوصول", positive: false },
];

/** How a Cleany Shop order is paid: cash only until the card gateway is connected (decided 15 November) */
export const SHOP_PAYMENT_METHOD_NAMES: Array<Named & { available: boolean }> = [
  { key: "cash", en: "Cash on delivery", ar: "نقدًا عند الاستلام", available: true },
  { key: "card_on_delivery", en: "Card on delivery", ar: "بطاقة عند الاستلام", available: false },
  { key: "online", en: "Online", ar: "عبر الإنترنت", available: false },
];

/** The lists, both languages; each API picks the request's language */
export function appValues() {
  return {
    families: Object.entries(BOOKING_KIT.families).map(([key, f]) => ({ key, en: f.en, ar: f.ar, pricing: f.pricing })),
    windows: (opts.window ?? []).map((o) => ({ key: o.k, en: o.en, ar: o.ar, from: o.from ?? null, to: o.to ?? null })),
    propertyTypes: fromKit(opts.property_type ?? []),
    customerTypes: fromKit(opts.customer_type ?? []),
    frequencies: fromKit(opts.frequency ?? []),
    addressKinds: ADDRESS_KINDS,
    paymentMethods: PAYMENT_METHOD_NAMES,
    shopPaymentMethods: SHOP_PAYMENT_METHOD_NAMES,
    cancelReasons: CANCEL_REASON_NAMES,
    declineReasons: DECLINE_REASON_NAMES,
    reviewTags: REVIEW_TAG_NAMES,
  };
}
