// The shop's reports (Cleany Mart, delivery 7, part 3; docs/mart/README.md "The shop's reports"), shared by the
// Companies API (a shop's company: owners, managers and accounts), the Dashboard API (Cleany's team: every shop or
// one) and the dashboards. Pure: what each number means, the orders' status groups, the payment methods, and the words
// of the Excel and PDF files, in English and Arabic.
//
// Decided 23 November: an order counts as a sale on the day it's delivered and a refund comes off on the day it's
// paid; orders placed count by the day they were placed, with their status today. Orders keep each item's price before
// an offer from that day (list_price), so the reports show the discounts given; older orders show none.

import type { Bilingual, Lang } from "./kits";
import { formatMoney } from "./money";

const both = (en: string, ar: string): Bilingual => ({ en, ar });

// ---------------------------------------------------------------- orders by status

/** The orders placed in the period, by where they are now */
export const REPORT_STATUS_GROUPS = ["new", "accepted", "ready", "out", "delivered", "cancelled"] as const;
export type ReportStatusGroup = (typeof REPORT_STATUS_GROUPS)[number];

const STATUS_GROUP: Record<string, ReportStatusGroup> = {
  placed: "new",
  confirmed: "accepted",
  packed: "ready",
  out_for_delivery: "out",
  delivered: "delivered",
  cancelled: "cancelled",
};
export const reportStatusGroup = (status: string): ReportStatusGroup => STATUS_GROUP[status] ?? "new";
/** The order statuses of a group (the orders list's filter) */
export const statusesOf = (group: ReportStatusGroup) => Object.keys(STATUS_GROUP).filter((s) => STATUS_GROUP[s] === group);

export const REPORT_STATUS_TEXT: Record<ReportStatusGroup | "returned", Bilingual> = {
  new: both("New", "جديدة"),
  accepted: both("Preparing", "قيد التجهيز"),
  ready: both("Ready for pickup", "جاهزة للاستلام"),
  out: both("Out for delivery", "في الطريق"),
  delivered: both("Delivered", "تم التوصيل"),
  cancelled: both("Cancelled or rejected", "ملغاة أو مرفوضة"),
  returned: both("Returned (some or all)", "مُرتجعة (جزئيًا أو كليًا)"),
};

// ---------------------------------------------------------------- payments

export const REPORT_METHODS = ["cash", "card_on_delivery", "online"] as const;
export type ReportMethod = (typeof REPORT_METHODS)[number];
export const REPORT_METHOD_TEXT: Record<ReportMethod, Bilingual> = {
  cash: both("Cash", "نقدًا"),
  card_on_delivery: both("Card at the door", "بالبطاقة عند الباب"),
  online: both("Card online", "بالبطاقة عبر الإنترنت"),
};

/** An order's payment, in words */
export const PAYMENT_STATUS_TEXT: Record<string, Bilingual> = {
  pending: both("Waiting for the card payment", "بانتظار الدفع بالبطاقة"),
  due: both("Still owed", "مستحق"),
  collected: both("Collected", "تم التحصيل"),
  paid: both("Paid online", "مدفوع عبر الإنترنت"),
  refunded: both("Refunded", "مسترد"),
  void: both("None", "لا يوجد"),
};

// ---------------------------------------------------------------- what each number means

export const SHOP_REPORT_MEASURES = [
  "orders",
  "grossSales",
  "discounts",
  "returns",
  "netSales",
  "deliveryFees",
  "collected",
  "owed",
  "cleanyFees",
  "keeps",
] as const;
export type ShopReportMeasure = (typeof SHOP_REPORT_MEASURES)[number];

/** Shown on the page and in the files: how each number is counted (the requirements: no vague "profit") */
export const SHOP_REPORT_DEFINITIONS: Record<ShopReportMeasure, { label: Bilingual; text: Bilingual }> = {
  orders: {
    label: both("Orders placed", "الطلبات المستلمة"),
    text: both(
      "The orders placed in the period, whatever happened to them since, by their status today.",
      "الطلبات التي وصلت خلال الفترة، أيًّا كان ما حدث لها بعد ذلك، موزّعة حسب حالتها اليوم.",
    ),
  },
  grossSales: {
    label: both("Gross sales", "إجمالي المبيعات"),
    text: both(
      "The products of the orders delivered in the period, at their price before any offer. Delivery fees aren't in it.",
      "منتجات الطلبات التي تم توصيلها خلال الفترة، بسعرها قبل أي عرض. لا تشمل رسوم التوصيل.",
    ),
  },
  discounts: {
    label: both("Discounts", "الخصومات"),
    text: both(
      "What offers took off those products: a lower price, and the units free with Buy X, get Y free. Orders placed before 23 November 2026 kept no price before an offer, so they show none.",
      "ما خصمته العروض من تلك المنتجات: السعر المخفّض، والوحدات المجانية مع عرض اشترِ واحصل مجانًا. الطلبات التي وصلت قبل 23 نوفمبر 2026 لم يُحفظ فيها السعر قبل العرض، فلا يظهر لها خصم.",
    ),
  },
  returns: {
    label: both("Returns", "المرتجعات"),
    text: both(
      "The products refunded in the period, at the price the customer paid: returns marked refunded on a day of the period.",
      "المنتجات التي رُدّ ثمنها خلال الفترة بالسعر الذي دفعه العميل: طلبات الإرجاع التي سُجّل استرداد مبلغها في أحد أيام الفترة.",
    ),
  },
  netSales: {
    label: both("Net sales", "صافي المبيعات"),
    text: both("Gross sales, less discounts and returns.", "إجمالي المبيعات بعد طرح الخصومات والمرتجعات."),
  },
  deliveryFees: {
    label: both("Delivery fees", "رسوم التوصيل"),
    text: both(
      "The delivery fees of the orders delivered in the period, less the ones refunded with a whole order's return in the period.",
      "رسوم توصيل الطلبات التي تم توصيلها خلال الفترة، بعد طرح الرسوم المستردة مع إرجاع طلب كامل خلال الفترة.",
    ),
  },
  collected: {
    label: both("Collected", "المبالغ المحصّلة"),
    text: both(
      "The money of the orders delivered in the period that was taken: in cash or by card at the door, or paid online.",
      "مبالغ الطلبات التي تم توصيلها خلال الفترة وتم تحصيلها: نقدًا أو بالبطاقة عند الباب، أو المدفوعة عبر الإنترنت.",
    ),
  },
  owed: {
    label: both("Still owed", "مبالغ مستحقة"),
    text: both(
      "The orders delivered in the period whose money wasn't taken yet.",
      "الطلبات التي تم توصيلها خلال الفترة ولم يُحصَّل مبلغها بعد.",
    ),
  },
  cleanyFees: {
    label: both("Cleany's fees", "رسوم كليني"),
    text: both(
      "Cleany's fee on the orders accepted in the period, less the fees given back in the period for cancelled orders and returns. Cleany's own shop pays none.",
      "رسوم كليني على الطلبات المقبولة خلال الفترة، بعد طرح الرسوم المعادة خلال الفترة عن الطلبات الملغاة والمرتجعات. متجر كليني نفسه لا يدفع رسومًا.",
    ),
  },
  keeps: {
    label: both("What the shop keeps", "ما يبقى للمتجر"),
    text: both(
      "Net sales plus delivery fees, less Cleany's fees: before the shop's own costs. It isn't the same as the cash received.",
      "صافي المبيعات مع رسوم التوصيل، بعد طرح رسوم كليني: قبل تكاليف المتجر الخاصة. ولا يساوي بالضرورة المبالغ المستلمة.",
    ),
  },
};

/** Card payments: shown once they're on (customers pay in cash on delivery for now) */
export const CARD_NOTE = both(
  "Card payments show here once they're on: for now customers pay in cash on delivery.",
  "تظهر هنا مدفوعات البطاقات بعد تفعيلها: يدفع العملاء حاليًا نقدًا عند التوصيل.",
);

// ---------------------------------------------------------------- the files' words

/** The Excel workbook's sheets and the PDF's headings */
export const SHOP_REPORT_TEXT = {
  title: both("Shop report", "تقرير المتجر"),
  allShops: both("All shops", "كل المتاجر"),
  period: both("Period", "الفترة"),
  previous: both("Compared with", "مقارنةً بـ"),
  made: both("Made", "تاريخ الإعداد"),
  filters: both("Filters", "عوامل التصفية"),
  shop: both("Shop", "المتجر"),
  branch: both("Branch", "الفرع"),
  method: both("Payment", "الدفع"),
  driver: both("Driver", "السائق"),
  all: both("All", "الكل"),
  summary: both("Summary", "الملخص"),
  measure: both("Measure", "البند"),
  thisPeriod: both("This period", "هذه الفترة"),
  before: both("Period before", "الفترة السابقة"),
  orders: both("Orders", "الطلبات"),
  byStatus: both("Orders placed, by status today", "الطلبات المستلمة حسب حالتها اليوم"),
  byMethod: both("Delivered orders, by payment", "الطلبات الموصّلة حسب طريقة الدفع"),
  products: both("Products", "المنتجات"),
  topProducts: both("Best sellers", "الأكثر مبيعًا"),
  lowProducts: both("Fewest sold", "الأقل مبيعًا"),
  categories: both("Categories", "الفئات"),
  branches: both("Branches", "الفروع"),
  drivers: both("Drivers", "السائقون"),
  returnsSheet: both("Returns", "المرتجعات"),
  lowStock: both("Low stock", "مخزون منخفض"),
  shops: both("Shops", "المتاجر"),
  definitions: both("How each number is counted", "كيف يُحسب كل رقم"),
  // columns
  ref: both("Order", "الطلب"),
  placed: both("Placed", "تاريخ الطلب"),
  delivered: both("Delivered", "تاريخ التوصيل"),
  cancelledAt: both("Cancelled", "تاريخ الإلغاء"),
  status: both("Status", "الحالة"),
  payment: both("Payment status", "حالة الدفع"),
  items: both("Items", "القطع"),
  subtotal: both("Products (QAR)", "المنتجات (ر.ق)"),
  discount: both("Discount (QAR)", "الخصم (ر.ق)"),
  fee: both("Delivery fee (QAR)", "رسوم التوصيل (ر.ق)"),
  total: both("Total (QAR)", "الإجمالي (ر.ق)"),
  cleanyFee: both("Cleany's fee (QAR)", "رسوم كليني (ر.ق)"),
  refunded: both("Refunded (QAR)", "المسترد (ر.ق)"),
  product: both("Product", "المنتج"),
  size: both("Size", "الحجم"),
  sku: both("SKU", "رمز المنتج"),
  qty: both("Quantity sold", "الكمية المباعة"),
  sales: both("Sales (QAR)", "المبيعات (ر.ق)"),
  returnedQty: both("Quantity returned", "الكمية المرتجعة"),
  returnedValue: both("Returned (QAR)", "المرتجع (ر.ق)"),
  stock: both("In stock", "المتوفر"),
  lowAt: both("Low from", "منخفض عند"),
  category: both("Category", "الفئة"),
  placedCount: both("Orders placed", "الطلبات المستلمة"),
  deliveredCount: both("Delivered", "تم توصيلها"),
  cancelledCount: both("Cancelled", "ملغاة"),
  minutes: both("Minutes to deliver (average)", "دقائق التوصيل (متوسط)"),
  deliveries: both("Deliveries", "التوصيلات"),
  failed: both("Failed deliveries", "توصيلات متعذّرة"),
  cash: both("Cash collected (QAR)", "النقد المحصّل (ر.ق)"),
  pickups: both("Returns collected", "مرتجعات مستلمة"),
  refundsPaid: both("Refunds paid (QAR)", "المبالغ المردودة (ر.ق)"),
  returnRef: both("Return", "طلب الإرجاع"),
  reason: both("Reason", "السبب"),
  refundedAt: both("Refunded", "تاريخ الاسترداد"),
  whole: both("Whole order", "الطلب كاملًا"),
  yes: both("Yes", "نعم"),
  no: both("No", "لا"),
  count: both("Count", "العدد"),
  amount: both("Amount (QAR)", "المبلغ (ر.ق)"),
  fullReturns: both("Whole orders returned", "طلبات مرتجعة كاملة"),
  partReturns: both("Partly returned", "مرتجعة جزئيًا"),
  feesCharged: both("Cleany's fees charged", "رسوم كليني المحسوبة"),
  feesBack: both("Cleany's fees given back", "رسوم كليني المعادة"),
  firstRows: both("The first {n} orders: narrow the period or the filters for the rest.", "أول {n} طلب: ضيّق الفترة أو عوامل التصفية لعرض الباقي."),
  byDay: both("By day", "حسب اليوم"),
  byMonth: both("By month", "حسب الشهر"),
  day: both("Day", "اليوم"),
  month: both("Month", "الشهر"),
  change: both("Change", "التغيّر"),
  meaning: both("How it's counted", "طريقة الحساب"),
  collectedCol: both("Collected (QAR)", "المحصّل (ر.ق)"),
  owedCol: both("Still owed (QAR)", "المستحق (ر.ق)"),
  qatarTime: both("Qatar time", "بتوقيت قطر"),
  productsRefunded: both("Products refunded (QAR)", "المنتجات المستردة (ر.ق)"),
  feesRefunded: both("Delivery fees refunded (QAR)", "رسوم التوصيل المستردة (ر.ق)"),
  totalRefunded: both("Refunded in all (QAR)", "إجمالي المسترد (ر.ق)"),
  returnsAndFees: both("Returns and Cleany's fees", "المرتجعات ورسوم كليني"),
  mostReturned: both("Most returned", "الأكثر إرجاعًا"),
  nothing: both("Nothing in this period.", "لا شيء خلال هذه الفترة."),
  firstOnly: both("The first {n} shown.", "يظهر أول {n}."),
} satisfies Record<string, Bilingual>;

export type ShopReportWord = keyof typeof SHOP_REPORT_TEXT;
export const reportWord = (key: ShopReportWord, lang: Lang) => SHOP_REPORT_TEXT[key][lang];

/** How much a number changed against the period before (0.125: up 12.5%); null when there was nothing before */
export function reportChange(now: number, before: number): number | null {
  if (!before) return null;
  return Math.round(((now - before) / Math.abs(before)) * 10_000) / 10_000;
}

/** "QAR 1,234.50" · "1,234.50 ر.ق" */
export const reportMoney = (value: number, lang: Lang) => formatMoney(value, lang);

/** How many orders a file lists at most (the rest: a narrower period or filters) */
export const REPORT_FILE_MAX_ORDERS = 10_000;
