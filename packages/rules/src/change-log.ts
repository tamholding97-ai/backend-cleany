// The change log (Cleany Mart, delivery 7, part 4; docs/mart/README.md "The change log"): who changed what on a shop's
// side (products, prices, stock, categories, branches, the shop's profile and delivery settings, logins and roles, team
// members and drivers), with each field before and after. Shared by the Companies API (the company's owner and
// managers), the Dashboard API (Cleany's team: a company's page, System -> Audit log) and the dashboards. Pure: the
// areas, what each action and field is called in English and Arabic, and how a value reads.

import { ROLE_TEXT, VEHICLE_TEXT } from "./company-roles";
import type { Bilingual } from "./kits";
import { buyGetText, PRODUCT_UNIT_NAMES } from "./shop";

const both = (en: string, ar: string): Bilingual => ({ en, ar });

// ---------------------------------------------------------------- areas

export const CHANGE_AREAS = ["products", "stock", "categories", "branches", "shop", "logins", "team"] as const;
export type ChangeArea = (typeof CHANGE_AREAS)[number];

export const CHANGE_AREA_TEXT: Record<ChangeArea | "other", Bilingual> = {
  products: both("Products and prices", "المنتجات والأسعار"),
  stock: both("Stock", "المخزون"),
  categories: both("Categories", "الفئات"),
  branches: both("Branches", "الفروع"),
  shop: both("Shop and delivery", "المتجر والتوصيل"),
  logins: both("Logins and roles", "حسابات الدخول والأدوار"),
  team: both("Team and drivers", "الفريق والسائقون"),
  other: both("Other", "أخرى"),
};

/** The area an entry belongs to, from its action ("shop_product.update" → products) */
export function changeArea(action: string): ChangeArea | "other" {
  const [what, verb] = action.split(".");
  if (what === "shop_product") return verb === "stock" ? "stock" : "products";
  if (what === "shop_category" || what === "shop_subcategory") return "categories";
  if (what === "shop_branch") return "branches";
  if (what === "shop_store" || what === "shop_settings") return "shop";
  if (what === "company_user") return "logins";
  if (what === "staff") return "team";
  return "other";
}

/** The actions an area covers (a filter): SQL LIKE patterns on `action`, less the ones another area has */
export const CHANGE_AREA_ACTIONS: Record<ChangeArea, { include: string[]; exclude: string[] }> = {
  products: { include: ["shop_product.%"], exclude: ["shop_product.stock"] },
  stock: { include: ["shop_product.stock"], exclude: [] },
  categories: { include: ["shop_category.%", "shop_subcategory.%"], exclude: [] },
  branches: { include: ["shop_branch.%"], exclude: [] },
  shop: { include: ["shop_store.%", "shop_settings.%"], exclude: [] },
  logins: { include: ["company_user.%"], exclude: [] },
  team: { include: ["staff.%"], exclude: [] },
};

// ---------------------------------------------------------------- actions

export const CHANGE_ACTION_TEXT: Record<string, Bilingual> = {
  "shop_product.create": both("Added a product", "أضاف منتجًا"),
  "shop_product.update": both("Changed a product", "عدّل منتجًا"),
  "shop_product.delete": both("Removed a product", "حذف منتجًا"),
  "shop_product.stock": both("Changed the stock", "عدّل المخزون"),
  "shop_product.photo": both("Changed a product's photo", "غيّر صورة منتج"),
  "shop_product.photo_remove": both("Removed a product's photo", "حذف صورة منتج"),
  "shop_product.gallery_add": both("Added a photo to a product", "أضاف صورة إلى منتج"),
  "shop_product.gallery_remove": both("Removed one of a product's photos", "حذف إحدى صور منتج"),
  "shop_product.import": both("Imported products from a file", "استورد منتجات من ملف"),
  "shop_product.approve": both("Approved a product", "وافق على منتج"),
  "shop_product.reject": both("Turned down a product", "رفض منتجًا"),
  "shop_product.hide": both("Hid a product from the app", "أخفى منتجًا من التطبيق"),
  "shop_product.show": both("Showed a product in the app again", "أعاد إظهار منتج في التطبيق"),
  "shop_category.create": both("Added a category", "أضاف فئة"),
  "shop_category.update": both("Changed a category", "عدّل فئة"),
  "shop_category.delete": both("Removed a category", "حذف فئة"),
  "shop_category.order": both("Changed the categories' order", "غيّر ترتيب الفئات"),
  "shop_category.photo": both("Changed a category's photo", "غيّر صورة فئة"),
  "shop_category.photo_remove": both("Removed a category's photo", "حذف صورة فئة"),
  "shop_category.hide": both("Hid a category from the app", "أخفى فئة من التطبيق"),
  "shop_category.show": both("Showed a category in the app again", "أعاد إظهار فئة في التطبيق"),
  "shop_subcategory.create": both("Added a subcategory", "أضاف فئة فرعية"),
  "shop_subcategory.update": both("Changed a subcategory", "عدّل فئة فرعية"),
  "shop_subcategory.delete": both("Removed a subcategory", "حذف فئة فرعية"),
  "shop_branch.create": both("Added a branch", "أضاف فرعًا"),
  "shop_branch.update": both("Changed a branch", "عدّل فرعًا"),
  "shop_branch.delete": both("Removed a branch", "حذف فرعًا"),
  "shop_store.create": both("Added the shop", "أضاف المتجر"),
  "shop_store.update": both("Changed the shop", "عدّل المتجر"),
  "shop_store.delete": both("Removed the shop", "حذف المتجر"),
  "shop_store.logo": both("Changed the shop's logo", "غيّر شعار المتجر"),
  "shop_store.logo_remove": both("Removed the shop's logo", "حذف شعار المتجر"),
  "shop_store.cover": both("Changed the shop's cover", "غيّر غلاف المتجر"),
  "shop_store.cover_remove": both("Removed the shop's cover", "حذف غلاف المتجر"),
  "shop_settings.update": both("Changed the delivery settings", "عدّل إعدادات التوصيل"),
  "company_user.invite": both("Invited a login", "دعا مستخدمًا"),
  "company_user.resend": both("Sent a login's invitation again", "أعاد إرسال دعوة مستخدم"),
  "company_user.update": both("Changed a login", "عدّل مستخدمًا"),
  "company_user.remove": both("Removed a login", "حذف مستخدمًا"),
  "staff.create": both("Added a team member", "أضاف عضوًا إلى الفريق"),
  "staff.update": both("Changed a team member", "عدّل بيانات عضو في الفريق"),
  "staff.remove": both("Removed a team member", "حذف عضوًا من الفريق"),
  "staff.driver": both("Changed a driver's details", "عدّل بيانات سائق"),
  "staff.photo": both("Changed a team member's photo", "غيّر صورة عضو في الفريق"),
  "staff.photo_remove": both("Removed a team member's photo", "حذف صورة عضو في الفريق"),
  "staff.login_on": both("Turned on a Team app sign-in", "فعّل الدخول إلى تطبيق الفريق"),
  "staff.login_off": both("Turned off a Team app sign-in", "أوقف الدخول إلى تطبيق الفريق"),
  "staff.invite": both("Sent a Team app invitation", "أرسل دعوة إلى تطبيق الفريق"),
  "staff.invite_cancel": both("Withdrew a Team app invitation", "سحب دعوة إلى تطبيق الفريق"),
};

/** What an action is called ("shop_product.update" → "Changed a product"); one not listed: its own words */
export function changeActionText(action: string): Bilingual {
  const known = CHANGE_ACTION_TEXT[action];
  if (known) return known;
  const words = action.replace(/[._]/g, " ");
  return both(words.charAt(0).toUpperCase() + words.slice(1), words);
}

// ---------------------------------------------------------------- fields

/**
 * How a value reads: text · long (a description: shortened) · money (QAR) · number · pct · km · minutes · bool (yes/no)
 * · on (on/off) · date · time · list (words) · names (a name in both languages, or a list of them) · role · vehicle ·
 * unit · status · reason (of a stock change) · shift ({ days, from, to }: the days by name) · offer ({ buy, get, from,
 * to }: Buy X, get Y free) · fact (said once, no before: a stock change's reason, its note)
 */
export type ChangeFieldKind =
  | "text"
  | "long"
  | "money"
  | "number"
  | "pct"
  | "km"
  | "minutes"
  | "bool"
  | "on"
  | "date"
  | "time"
  | "list"
  | "names"
  | "role"
  | "vehicle"
  | "unit"
  | "status"
  | "reason"
  | "shift"
  | "offer"
  | "fact";

const f = (en: string, ar: string, kind: ChangeFieldKind = "text") => ({ label: both(en, ar), kind });

/** Every field, in the order an entry shows them (the name first) */
export const CHANGE_FIELDS: Record<string, { label: Bilingual; kind: ChangeFieldKind }> = {
  // names and words
  name: f("Name", "الاسم"),
  nameEn: f("Name (English)", "الاسم (بالإنجليزية)"),
  nameAr: f("Name (Arabic)", "الاسم (بالعربية)"),
  email: f("Email", "البريد الإلكتروني"),
  sizeEn: f("Size (English)", "الحجم (بالإنجليزية)"),
  sizeAr: f("Size (Arabic)", "الحجم (بالعربية)"),
  descEn: f("Description (English)", "الوصف (بالإنجليزية)", "long"),
  descAr: f("Description (Arabic)", "الوصف (بالعربية)", "long"),
  howEn: f("How to use (English)", "طريقة الاستخدام (بالإنجليزية)", "long"),
  howAr: f("How to use (Arabic)", "طريقة الاستخدام (بالعربية)", "long"),
  warningEn: f("Warning (English)", "التحذير (بالإنجليزية)", "long"),
  warningAr: f("Warning (Arabic)", "التحذير (بالعربية)", "long"),
  searchWords: f("Search words", "كلمات البحث", "long"),
  brandEn: f("Brand (English)", "العلامة التجارية (بالإنجليزية)"),
  brandAr: f("Brand (Arabic)", "العلامة التجارية (بالعربية)"),
  taglineEn: f("Line under the name (English)", "السطر تحت الاسم (بالإنجليزية)"),
  taglineAr: f("Line under the name (Arabic)", "السطر تحت الاسم (بالعربية)"),
  promoEn: f("Offer line (English)", "سطر العرض (بالإنجليزية)"),
  promoAr: f("Offer line (Arabic)", "سطر العرض (بالعربية)"),
  tagsEn: f("Tags (English)", "الوسوم (بالإنجليزية)", "list"),
  tagsAr: f("Tags (Arabic)", "الوسوم (بالعربية)", "list"),
  // a product
  price: f("Price", "السعر", "money"),
  wasPrice: f("Price before the offer", "السعر قبل العرض", "money"),
  offer: f("Buy X, get Y free", "اشترِ X واحصل على Y مجانًا", "offer"),
  category: f("Category", "الفئة", "names"),
  subcategory: f("Subcategory", "الفئة الفرعية", "names"),
  sku: f("SKU", "رمز المنتج"),
  barcode: f("Barcode", "الباركود"),
  unit: f("Unit", "الوحدة", "unit"),
  sdsUrl: f("Safety data sheet", "صحيفة بيانات السلامة"),
  maxPerOrder: f("Most per order", "الحد الأقصى للطلب الواحد", "number"),
  lowStock: f("Low stock from", "مخزون منخفض عند", "number"),
  stock: f("Stock", "المخزون", "number"),
  bestSeller: f("Best seller", "الأكثر مبيعًا", "bool"),
  sortOrder: f("Place in the list", "الترتيب", "number"),
  active: f("On", "مفعّل", "on"),
  review: f("Cleany's review", "مراجعة كليني", "status"),
  cleanyHidden: f("Hidden by Cleany", "مخفي من كليني", "bool"),
  hiddenNote: f("Cleany's note", "ملاحظة كليني", "long"),
  reviewNote: f("Why it was turned down", "سبب الرفض", "long"),
  sizes: f("Sizes", "الأحجام", "fact"),
  // a stock change
  reason: f("Reason", "السبب", "reason"),
  qty: f("Quantity", "الكمية", "fact"),
  note: f("Note", "ملاحظة", "fact"),
  branch: f("Branch", "الفرع", "names"),
  file: f("File", "الملف", "fact"),
  rows: f("Rows", "الصفوف", "fact"),
  // a category
  icon: f("Icon", "الأيقونة"),
  tint: f("Colour", "اللون"),
  // a branch
  area: f("Area", "المنطقة", "names"),
  address: f("Address", "العنوان"),
  location: f("Map pin", "الموقع على الخريطة"),
  phone: f("Phone", "الهاتف"),
  zones: f("Delivers to", "يوصّل إلى", "names"),
  radiusKm: f("Delivery radius", "نطاق التوصيل", "km"),
  opensAt: f("Opens", "يفتح", "time"),
  closesAt: f("Closes", "يغلق", "time"),
  prepMinutes: f("Minutes to get an order ready", "دقائق تجهيز الطلب", "minutes"),
  // after delivery 8: large orders' extra preparation time
  largeFromItems: f("Large orders: from (items)", "الطلبات الكبيرة: من (قطعة)", "number"),
  largeExtraMinutes: f("Large orders: more minutes to get ready", "الطلبات الكبيرة: دقائق تجهيز إضافية", "minutes"),
  main: f("Main branch", "الفرع الرئيسي", "bool"),
  // the shop
  etaMin: f("Delivery time from", "وقت التوصيل من", "minutes"),
  etaMax: f("Delivery time to", "وقت التوصيل إلى", "minutes"),
  minOrder: f("Smallest order", "الحد الأدنى للطلب", "money"),
  status: f("Status", "الحالة", "status"),
  statusReason: f("Why", "السبب", "long"),
  commissionPct: f("Cleany's fee", "رسوم كليني", "pct"),
  reviewProducts: f("Cleany reviews new products", "كليني يراجع المنتجات الجديدة", "bool"),
  bigBrand: f("Big brand", "علامة تجارية كبرى", "bool"),
  // delivery settings
  fee: f("Delivery fee", "رسوم التوصيل", "money"),
  feeBaseKm: f("The fee covers", "تغطي الرسوم", "km"),
  feePerKm: f("Each km more", "كل كيلومتر إضافي", "money"),
  deliverNow: f("Delivers now", "التوصيل الفوري", "bool"),
  freeOver: f("Free delivery from", "توصيل مجاني من", "money"),
  freeAll: f("Every delivery free", "كل التوصيلات مجانية", "bool"),
  standardDays: f("Free delivery in (days)", "التوصيل المجاني خلال (أيام)", "number"),
  maxPerProduct: f("Most of one product", "الحد الأقصى من المنتج الواحد", "number"),
  capacity: f("Orders per delivery time", "الطلبات لكل موعد توصيل", "number"),
  closedDays: f("Days without delivery", "أيام بلا توصيل", "list"),
  returnDays: f("Days to ask for a return", "أيام طلب الإرجاع", "number"),
  // a login
  role: f("Role", "الدور", "role"),
  branches: f("Branches", "الفروع", "names"),
  // a team member and a driver
  jobTitle: f("Job title (English)", "المسمى الوظيفي (بالإنجليزية)"),
  jobTitleAr: f("Job title (Arabic)", "المسمى الوظيفي (بالعربية)"),
  skills: f("Trained for", "مدرَّب على", "names"),
  shift: f("Shift", "المناوبة", "shift"),
  daysOff: f("Days off", "أيام الإجازة", "list"),
  notes: f("Notes", "ملاحظات", "long"),
  teamApp: f("Team app sign-in", "الدخول إلى تطبيق الفريق", "on"),
  newPassword: f("A new password set", "تعيين كلمة مرور جديدة", "bool"),
  isDriver: f("Driver", "سائق", "bool"),
  vehicle: f("Vehicle", "المركبة", "vehicle"),
  plate: f("Plate", "رقم اللوحة"),
  licenceNo: f("Licence number", "رقم الرخصة"),
  licenceExpiry: f("Licence's last day", "آخر يوم لصلاحية الرخصة", "date"),
  available: f("Available now", "متاح الآن", "bool"),
  qatarSince: f("In Qatar since", "مقيم في قطر منذ", "number"),
  lastJob: f("Last job", "آخر وظيفة"),
  photo: f("Photo", "الصورة", "fact"),
};

/** A field's name and kind (one not listed: its own name, as text) */
export const changeField = (key: string) => CHANGE_FIELDS[key] ?? { label: both(key, key), kind: "text" as ChangeFieldKind };

const FIELD_ORDER = new Map(Object.keys(CHANGE_FIELDS).map((k, i) => [k, i]));
/** To sort an entry's fields as CHANGE_FIELDS lists them (ones not listed last) */
export const byChangeField = (a: string, b: string) => (FIELD_ORDER.get(a) ?? 1e4) - (FIELD_ORDER.get(b) ?? 1e4) || a.localeCompare(b);

// ---------------------------------------------------------------- values

const STATUS_TEXT: Record<string, Bilingual> = {
  active: both("Active", "نشط"),
  inactive: both("Inactive", "غير نشط"),
  suspended: both("Suspended", "موقوف"),
  invited: both("Invited", "مدعو"),
  removed: both("Removed", "محذوف"),
  setup: both("Being set up", "قيد الإعداد"),
  closed: both("Closed", "مغلق"),
  pending: both("Waiting for Cleany", "بانتظار كليني"),
  approved: both("Approved", "معتمد"),
  rejected: both("Turned down", "مرفوض"),
};
const REASON_TEXT: Record<string, Bilingual> = {
  count: both("Counted", "جرد"),
  received: both("Delivery received", "استلام شحنة"),
  damaged: both("Damaged or lost", "تالف أو مفقود"),
};
const DAY_TEXT: Record<string, Bilingual> = {
  sat: both("Sat", "السبت"),
  sun: both("Sun", "الأحد"),
  mon: both("Mon", "الاثنين"),
  tue: both("Tue", "الثلاثاء"),
  wed: both("Wed", "الأربعاء"),
  thu: both("Thu", "الخميس"),
  fri: both("Fri", "الجمعة"),
};
const YES = both("Yes", "نعم");
const NO = both("No", "لا");
const ON = both("On", "مفعّل");
const OFF = both("Off", "متوقف");
const NONE = both("None", "لا يوجد");

/** A value as words in the reader's language (null: none) */
export function changeValueText(field: string, value: unknown, lang: "en" | "ar"): string {
  const { kind } = changeField(field);
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)) return NONE[lang];
  const num = (v: unknown, digits = 2) => new Intl.NumberFormat("en-US", { minimumFractionDigits: 0, maximumFractionDigits: digits }).format(Number(v));
  const named = (v: unknown): string => {
    if (v && typeof v === "object" && ("en" in v || "ar" in v)) {
      const b = v as Partial<Bilingual>;
      return (lang === "ar" ? b.ar || b.en : b.en || b.ar) ?? "";
    }
    return v && typeof v === "object" ? JSON.stringify(v) : String(v);
  };
  switch (kind) {
    case "money":
      return lang === "ar" ? `${num(value)} ر.ق` : `QAR ${num(value)}`;
    case "number":
    case "fact":
      return Array.isArray(value) ? value.map(named).join(", ") : typeof value === "number" ? num(value) : named(value);
    case "pct":
      return `${num(value)}%`;
    case "km":
      return lang === "ar" ? `${num(value)} كم` : `${num(value)} km`;
    case "minutes":
      return lang === "ar" ? `${num(value, 0)} دقيقة` : `${num(value, 0)} min`;
    case "bool":
      return (value ? YES : NO)[lang];
    case "on":
      return (value ? ON : OFF)[lang];
    case "list":
    case "names":
      return (Array.isArray(value) ? value : [value]).map(named).join(lang === "ar" ? "، " : ", ");
    case "role":
      return ROLE_TEXT[value as keyof typeof ROLE_TEXT]?.[lang] ?? String(value);
    case "vehicle":
      return VEHICLE_TEXT[value as keyof typeof VEHICLE_TEXT]?.[lang] ?? String(value);
    case "unit":
      return PRODUCT_UNIT_NAMES[value as keyof typeof PRODUCT_UNIT_NAMES]?.[lang] ?? String(value);
    case "status":
      return STATUS_TEXT[String(value)]?.[lang] ?? String(value);
    case "reason":
      return REASON_TEXT[String(value)]?.[lang] ?? String(value);
    case "shift": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return named(value);
      const s = value as { days?: string[]; from?: string; to?: string };
      const days = (s.days ?? []).map((d) => DAY_TEXT[d]?.[lang] ?? d).join(lang === "ar" ? "، " : ", ");
      // The hours kept left to right in Arabic too (an isolate: "08:00–16:00", not "16:00–08:00")
      return `${days} · \u2066${s.from ?? "?"}–${s.to ?? "?"}\u2069`;
    }
    case "offer": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return named(value);
      const o = value as { buy: number; get: number; from?: string | null; to?: string | null };
      const when =
        o.from && o.to
          ? lang === "ar" ? ` · من ${o.from} إلى ${o.to}` : ` · from ${o.from} to ${o.to}`
          : o.from
            ? lang === "ar" ? ` · من ${o.from}` : ` · from ${o.from}`
            : o.to
              ? lang === "ar" ? ` · حتى ${o.to}` : ` · until ${o.to}`
              : "";
      return `${buyGetText(o)[lang]}${when}`;
    }
    case "long": {
      const s = named(value);
      return s.length > 120 ? `${s.slice(0, 117)}…` : s;
    }
    default:
      return named(value);
  }
}

/** Who made a change, as the company reads it: Cleany's team is "Cleany" */
export const CLEANY_ACTOR = both("Cleany", "كليني");
export const SYSTEM_ACTOR = both("Cleany (automatic)", "كليني (تلقائي)");
