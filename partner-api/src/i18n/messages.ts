import type { Locale } from "@/config/constants";

// Everything the Companies API says to the dashboard's company pages and the Team app, in English and Arabic
// (Accept-Language). The clients branch on `code`; `message` is ready to show.

type Text = { en: string; ar: string };

const ERRORS: Record<string, Text> = {
  VALIDATION_ERROR: { en: "Some information is missing or invalid.", ar: "بعض المعلومات ناقصة أو غير صالحة." },
  INVALID_REQUEST: { en: "The request couldn't be read.", ar: "تعذّرت قراءة الطلب." },
  ROUTE_NOT_FOUND: { en: "This address doesn't exist.", ar: "هذا العنوان غير موجود." },
  INTERNAL_SERVER_ERROR: { en: "Something went wrong on our side. Please try again.", ar: "حدث خطأ لدينا. يرجى المحاولة مرة أخرى." },
  TOO_MANY_ATTEMPTS: { en: "Too many attempts. Please wait a few minutes and try again.", ar: "محاولات كثيرة. يرجى الانتظار بضع دقائق ثم المحاولة مجددًا." },
  AUTH_REQUIRED: { en: "Please sign in.", ar: "يرجى تسجيل الدخول." },
  TOKEN_INVALID: { en: "Your session is no longer valid. Please sign in again.", ar: "جلستك لم تعد صالحة. يرجى تسجيل الدخول مجددًا." },
  TOKEN_EXPIRED: { en: "Your session has expired.", ar: "انتهت صلاحية جلستك." },
  SESSION_ENDED: { en: "You were signed out. Please sign in again.", ar: "تم تسجيل خروجك. يرجى تسجيل الدخول مجددًا." },
  WEAK_PASSWORD: { en: "Use 8 to 200 characters with at least one letter and one number.", ar: "استخدم من 8 إلى 200 حرف تتضمن حرفًا ورقمًا على الأقل." },
  INVALID_CREDENTIALS: { en: "Wrong email or password.", ar: "البريد الإلكتروني أو كلمة المرور غير صحيحة." },
  EMAIL_UNVERIFIED: { en: "Confirm your email first: we've sent you a new code.", ar: "أكّد بريدك الإلكتروني أولًا، فقد أرسلنا إليك رمزًا جديدًا." },
  BAD_CODE: { en: "That code isn't right. Check it and try again.", ar: "الرمز غير صحيح. تحقّق منه وحاول مرة أخرى." },
  CODE_EXPIRED: { en: "That code has expired. Ask for a new one.", ar: "انتهت صلاحية الرمز. اطلب رمزًا جديدًا." },
  BAD_LINK: { en: "This link isn't valid any more. Ask for a new one.", ar: "هذا الرابط لم يعد صالحًا. اطلب رابطًا جديدًا." },
  ACCOUNT_SUSPENDED: { en: "This login is suspended. Please contact your company's owner or Cleany.", ar: "تسجيل الدخول هذا موقوف. يرجى التواصل مع مالك الشركة أو مع كليني." },
  OWNER_ONLY: { en: "Only the company's owner can do this.", ar: "لا يمكن القيام بهذا إلا لمالك الشركة." },
  WRONG_PASSWORD: { en: "Your current password isn't right.", ar: "كلمة المرور الحالية غير صحيحة." },
  // Services & prices
  SERVICE_NOT_FOUND: { en: "This service doesn't exist.", ar: "هذه الخدمة غير موجودة." },
  SERVICE_TYPE_NOT_FOUND: { en: "This service isn't in Cleany's catalogue.", ar: "هذه الخدمة ليست في كتالوج كليني." },
  SERVICE_EXISTS: { en: "You already offer this service.", ar: "أنت تقدّم هذه الخدمة بالفعل." },
  CATEGORY_NOT_FOUND: { en: "This category doesn't exist.", ar: "هذه الفئة غير موجودة." },
  CATEGORY_NOT_YOURS: { en: "Your company doesn't work in this category.", ar: "شركتك لا تعمل في هذه الفئة." },
  CATEGORY_CLOSED: { en: "This category is closed: move money to its wallet to open it.", ar: "هذه الفئة مغلقة: حوّل مبلغًا إلى محفظتها لفتحها." },
  PRICE_TYPE_NOT_AVAILABLE: { en: "This service is priced by quotation: choose a starting price or a quotation.", ar: "تُسعَّر هذه الخدمة بعرض سعر: اختر سعرًا يبدأ من، أو عرض سعر." },
  PRICE_REQUIRED: { en: "Enter the price.", ar: "أدخل السعر." },
  PRICE_RANGE: { en: "Enter a price from QAR 1 to 100,000.", ar: "أدخل سعرًا من 1 إلى 100,000 ر.ق." },
  MIN_HOURS_RANGE: { en: "Minimum hours: 0.5 to 12, in quarter hours.", ar: "الحد الأدنى للساعات: من 0.5 إلى 12، بأرباع الساعة." },
  // Wallets
  NOT_ENOUGH_MONEY: { en: "There isn't that much money in this wallet.", ar: "لا يوجد هذا المبلغ في هذه المحفظة." },
  WALLET_NOT_NEEDED: { en: "Cleany's categories are always open: there's no money to move.", ar: "فئات كليني مفتوحة دائمًا: لا حاجة إلى تحويل أي مبلغ." },
};

/** Field names, for "Field: Required" */
const FIELDS: Record<string, Text> = {
  email: { en: "Email", ar: "البريد الإلكتروني" },
  password: { en: "Password", ar: "كلمة المرور" },
  code: { en: "Code", ar: "الرمز" },
  signup: { en: "Sign-up", ar: "التسجيل" },
  lang: { en: "Language", ar: "اللغة" },
  name: { en: "Name", ar: "الاسم" },
  phone: { en: "Mobile number", ar: "رقم الجوال" },
  token: { en: "Link", ar: "الرابط" },
  refreshToken: { en: "Session", ar: "الجلسة" },
  currentPassword: { en: "Current password", ar: "كلمة المرور الحالية" },
  newPassword: { en: "New password", ar: "كلمة المرور الجديدة" },
  typeKey: { en: "Service", ar: "الخدمة" },
  nameEn: { en: "Name (English)", ar: "الاسم (بالإنجليزية)" },
  nameAr: { en: "Name (Arabic)", ar: "الاسم (بالعربية)" },
  descriptionEn: { en: "Description (English)", ar: "الوصف (بالإنجليزية)" },
  descriptionAr: { en: "Description (Arabic)", ar: "الوصف (بالعربية)" },
  priceType: { en: "Price type", ar: "نوع السعر" },
  price: { en: "Price", ar: "السعر" },
  minHours: { en: "Minimum hours", ar: "الحد الأدنى للساعات" },
  isActive: { en: "On / off", ar: "تشغيل / إيقاف" },
  materialsPerHour: { en: "Materials per hour", ar: "المواد لكل ساعة" },
  from: { en: "From", ar: "من" },
  to: { en: "To", ar: "إلى" },
  amount: { en: "Amount", ar: "المبلغ" },
  note: { en: "Note", ar: "ملاحظة" },
};

export function errorMessage(code: string, locale: Locale, fallback: string, validation?: { field?: string; missing?: boolean }) {
  if (code === "VALIDATION_ERROR" && validation?.field) {
    const field = FIELDS[validation.field]?.[locale] ?? validation.field;
    if (locale === "ar") return `${field}: ${validation.missing ? "مطلوب" : "قيمة غير صالحة"}`;
    return `${field}: ${validation.missing ? "Required" : fallback.replace(/^[^:]+:\s*/, "")}`;
  }
  return ERRORS[code]?.[locale] ?? fallback;
}
