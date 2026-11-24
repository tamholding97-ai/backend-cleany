// The customer app's Help & Support, in one place for the App API, the dashboard and their docs: the support
// request's types (with an icon, and whether it's usually about a booking, or about a shop order: Cleany Mart, after
// delivery 8), its statuses, what the team did about it (the resolution), the FAQ's categories and the limits of what a
// customer writes.

type Named = { key: string; en: string; ar: string };

export const SUPPORT_TYPES = ["booking", "team", "late", "quality", "damage", "payment", "shop_order", "app", "account", "other"] as const;
export type SupportType = (typeof SUPPORT_TYPES)[number];

/**
 * `aboutBooking`: offer to choose the booking it's about (optional). `aboutShopOrder` (Cleany Mart, after delivery 8):
 * choose the shop order it's about (needed): its shop's company is told and reads it on the order.
 */
export const SUPPORT_TYPE_NAMES: Array<Named & { key: SupportType; icon: string; aboutBooking: boolean; aboutShopOrder: boolean }> = [
  { key: "booking", en: "A booking", ar: "حجز", icon: "calendar", aboutBooking: true, aboutShopOrder: false },
  { key: "team", en: "The team", ar: "الفريق", icon: "users", aboutBooking: true, aboutShopOrder: false },
  { key: "late", en: "Late arrival", ar: "تأخر الوصول", icon: "clock", aboutBooking: true, aboutShopOrder: false },
  { key: "quality", en: "Cleaning quality", ar: "جودة التنظيف", icon: "sparkles", aboutBooking: true, aboutShopOrder: false },
  { key: "damage", en: "Damage", ar: "ضرر", icon: "alert", aboutBooking: true, aboutShopOrder: false },
  { key: "payment", en: "Payment", ar: "الدفع", icon: "card", aboutBooking: true, aboutShopOrder: false },
  { key: "shop_order", en: "A shop order", ar: "طلب من المتجر", icon: "bag", aboutBooking: false, aboutShopOrder: true },
  { key: "app", en: "The app", ar: "التطبيق", icon: "phone", aboutBooking: false, aboutShopOrder: false },
  { key: "account", en: "My account", ar: "حسابي", icon: "user", aboutBooking: false, aboutShopOrder: false },
  { key: "other", en: "Something else", ar: "أمر آخر", icon: "help", aboutBooking: false, aboutShopOrder: false },
];

export const SUPPORT_STATUSES = ["open", "in_review", "resolved"] as const;
export const SUPPORT_STATUS_NAMES: Named[] = [
  { key: "open", en: "Open", ar: "مفتوح" },
  { key: "in_review", en: "In review", ar: "قيد المراجعة" },
  { key: "resolved", en: "Resolved", ar: "تم الحل" },
];

/** What the team did about a request */
export const SUPPORT_RESOLUTIONS = ["reclean", "refund", "partial_refund", "credit", "explained", "no_action", "other"] as const;
export type SupportResolution = (typeof SUPPORT_RESOLUTIONS)[number];
export const SUPPORT_RESOLUTION_NAMES: Named[] = [
  { key: "reclean", en: "Free re-clean", ar: "إعادة تنظيف مجانية" },
  { key: "refund", en: "Refunded", ar: "استرداد المبلغ" },
  { key: "partial_refund", en: "Partly refunded", ar: "استرداد جزء من المبلغ" },
  { key: "credit", en: "Credit for a next booking", ar: "رصيد لحجز قادم" },
  { key: "explained", en: "Answered", ar: "تمت الإجابة" },
  { key: "no_action", en: "No action needed", ar: "لا يلزم إجراء" },
  { key: "other", en: "Other", ar: "أخرى" },
];

export const FAQ_CATEGORIES = ["bookings", "payments", "account", "shop", "partners", "general"] as const;
export const FAQ_CATEGORY_NAMES: Array<Named & { icon: string }> = [
  { key: "bookings", en: "Bookings", ar: "الحجوزات", icon: "calendar" },
  { key: "payments", en: "Payments", ar: "الدفع", icon: "card" },
  { key: "account", en: "Account", ar: "الحساب", icon: "user" },
  { key: "shop", en: "Cleany Shop", ar: "متجر كليني", icon: "bag" },
  { key: "partners", en: "Companies", ar: "الشركات", icon: "building" },
  { key: "general", en: "General", ar: "عام", icon: "help" },
];

/** What a customer writes: a request's description, a reply, feedback; photos per request and per reply */
export const SUPPORT_LIMITS = {
  description: { min: 5, max: 2000 },
  reply: { min: 1, max: 2000 },
  feedback: { min: 10, max: 1000 },
  photos: 4,
  replyPhotos: 4,
  /** Each photo (JPG, PNG, WebP or HEIC) */
  photoMb: 10,
} as const;
