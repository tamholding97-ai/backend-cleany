import type { Locale } from "@/config/constants";

// Everything the Companies API says to the dashboard's company pages and the Team app, in English and Arabic
// (Accept-Language). The clients branch on `code`; `message` is ready to show.

type Text = { en: string; ar: string };

const ERRORS: Record<string, Text> = {
  INVALID_PERIOD: { en: "The start is after the end", ar: "تاريخ البداية بعد تاريخ النهاية" },
  PERIOD_TOO_LONG: { en: "Choose 400 days or fewer", ar: "اختر 400 يوم أو أقل" },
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
  // Logins come with Cleany's approval
  NOT_APPROVED_YET: {
    en: "Your company's application is still with Cleany. We'll email you a link to set your login once it's approved.",
    ar: "لا يزال طلب شركتك لدى كليني. سنرسل إليك رابطًا لإعداد تسجيل الدخول بعد الموافقة عليه.",
  },
  COMPANY_DECLINED: {
    en: "Your company's application wasn't approved, so its logins can't sign in. You can apply again on Cleany's website.",
    ar: "لم تتم الموافقة على طلب شركتك، لذا لا يمكن تسجيل الدخول بحساباتها. يمكنك التقديم من جديد على موقع كليني.",
  },
  HAS_LOGIN: {
    en: "This email already has a login to a Cleany partner dashboard. Sign in there instead.",
    ar: "هذا البريد الإلكتروني مسجّل بالفعل في لوحة تحكم أحد شركاء كليني. سجّل الدخول هناك بدلًا من ذلك.",
  },
  BAD_CODE: { en: "That code isn't right. Check it and try again.", ar: "الرمز غير صحيح. تحقّق منه وحاول مرة أخرى." },
  CODE_EXPIRED: { en: "That code has expired. Ask for a new one.", ar: "انتهت صلاحية الرمز. اطلب رمزًا جديدًا." },
  BAD_LINK: { en: "This link isn't valid any more. Ask for a new one.", ar: "هذا الرابط لم يعد صالحًا. اطلب رابطًا جديدًا." },
  ACCOUNT_SUSPENDED: { en: "This login is suspended. Please contact your company's owner or Cleany.", ar: "تسجيل الدخول هذا موقوف. يرجى التواصل مع مالك الشركة أو مع كليني." },
  OWNER_ONLY: { en: "Only the company's owner can do this.", ar: "لا يمكن القيام بهذا إلا لمالك الشركة." },
  CLEANY_ONLY: { en: "Only Cleany's own company runs Cleany Shop's orders.", ar: "تدير شركة كليني وحدها طلبات متجر كليني." },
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
  // The partner program
  NOT_A_PARTNER: { en: "Cleany's own company doesn't apply to the partner program.", ar: "شركة كليني نفسها لا تقدّم طلب انضمام إلى برنامج الشركاء." },
  WRONG_STEP: { en: "This step isn't open for this order now.", ar: "هذه الخطوة غير متاحة لهذا الطلب الآن." },
  NO_CANCEL_REQUEST: { en: "There's no cancellation request waiting: refresh the page.", ar: "لا يوجد طلب إلغاء بانتظار الرد: حدّث الصفحة." },
  TX_NOT_FOUND: { en: "This transaction doesn't exist.", ar: "هذه العملية غير موجودة." },
  NO_RECEIPT: { en: "Only a successful transaction has a receipt.", ar: "الإيصال متاح للعمليات الناجحة فقط." },
  REVIEW_NOT_FOUND: { en: "This review doesn't exist.", ar: "هذا التقييم غير موجود." },
  // Cleany Shop's orders (Cleany's own company)
  SHOP_ORDER_NOT_FOUND: { en: "This order doesn't exist.", ar: "هذا الطلب غير موجود." },
  AMOUNT_TOO_HIGH: { en: "That's more than the customer still owes.", ar: "هذا أكثر مما يدين به العميل." },
  ALREADY_CANCELLED: { en: "This order is already cancelled.", ar: "هذا الطلب ملغى بالفعل." },
  NOTICE_NOT_FOUND: { en: "This notice doesn't exist.", ar: "هذا الإشعار غير موجود." },
  NOT_DUE: { en: "Nothing is owed on this order now.", ar: "لا يوجد مبلغ مستحق على هذا الطلب الآن." },
  TOO_LATE: { en: "It's too late: this order is already picked up, delivered or cancelled.", ar: "فات الأوان: هذا الطلب استُلم أو سُلِّم أو أُلغي بالفعل." },
  VISIT_DELIVERY: { en: "This order comes with the customer's visit: the visit's team brings it.", ar: "يصل هذا الطلب مع زيارة العميل: يحضره فريق الزيارة." },
  WRONG_EMPLOYEE_LOGIN: { en: "Wrong employee ID or password.", ar: "رقم الموظف أو كلمة المرور غير صحيحة." },
  STAFF_LOGIN_OFF: { en: "Your company has turned off your sign-in. Ask your manager.", ar: "أوقفت شركتك تسجيل دخولك. تواصل مع مديرك." },
  STAFF_NOT_FOUND: { en: "This team member doesn't exist.", ar: "عضو الفريق هذا غير موجود." },
  APPLICATION_LOCKED: { en: "Your application is with Cleany's team, so it can't be changed now.", ar: "طلبك لدى فريق كليني، لذا لا يمكن تعديله الآن." },
  APPLICATION_INCOMPLETE: { en: "Your application isn't complete yet. Fill in what's missing, then send it.", ar: "طلبك غير مكتمل بعد. أكمل البيانات الناقصة ثم أرسله." },
  CR_TAKEN: { en: "A company with this CR number has already applied. Contact Cleany if it's yours.", ar: "تقدّمت شركة بهذا الرقم في السجل التجاري من قبل. تواصل مع كليني إن كانت شركتك." },
  CR_INVALID: { en: "Check the CR number: digits only, with the branch after a slash (123456/1).", ar: "تحقّق من رقم السجل التجاري: أرقام فقط، ورقم الفرع بعد شرطة مائلة (123456/1)." },
  AREA_NOT_FOUND: { en: "This area isn't one Cleany serves.", ar: "هذه المنطقة ليست من مناطق خدمة كليني." },
  CONSENT_REQUIRED: { en: "Tick the box to agree first.", ar: "ضع علامة في المربع للموافقة أولًا." },
  DOCUMENT_NOT_FOUND: { en: "This document doesn't exist.", ar: "هذا المستند غير موجود." },
  FILE_REQUIRED: { en: "Choose the file.", ar: "اختر الملف." },
  FILE_TOO_LARGE: { en: "The file is too big. The limit is 10 MB.", ar: "الملف كبير جدًا. الحد الأقصى 10 ميغابايت." },
  FILE_NOT_ALLOWED: { en: "Upload a PDF or a picture (JPG, PNG or WebP).", ar: "ارفع ملف PDF أو صورة (JPG أو PNG أو WebP)." },
  FILE_NOT_IMAGE: { en: "This file isn't a picture we can use. Upload a JPG, PNG or WebP.", ar: "هذا الملف ليس صورة يمكن استخدامها. ارفع صورة JPG أو PNG أو WebP." },
  FILE_NOT_FOUND: { en: "This file doesn't exist.", ar: "هذا الملف غير موجود." },
  TOO_MANY_FILES: { en: "You can send up to 12 documents. Remove one first.", ar: "يمكنك إرسال 12 مستندًا كحد أقصى. احذف واحدًا أولًا." },
  AGREEMENT_NOT_FOUND: { en: "There's no agreement to sign yet.", ar: "لا توجد اتفاقية للتوقيع بعد." },
  AGREEMENT_NOT_SIGNED: { en: "There's no signed agreement yet.", ar: "لا توجد اتفاقية موقّعة بعد." },
  PDF_UNAVAILABLE: { en: "The PDF can't be made right now. Try again in a few minutes.", ar: "تعذّر إنشاء ملف PDF الآن. حاول مرة أخرى بعد بضع دقائق." },
  EMAIL_IN_USE: { en: "This email is already used by another company on Cleany.", ar: "هذا البريد الإلكتروني مستخدم بالفعل لشركة أخرى في كليني." },
  IBAN_INVALID: { en: "Check the IBAN: a Qatari IBAN has 29 characters and starts with QA.", ar: "تحقّق من رقم الآيبان: يتكوّن الآيبان القطري من 29 حرفًا ورقمًا ويبدأ بـ QA." },
  SWIFT_INVALID: { en: "Check the SWIFT code: 8 or 11 letters and digits.", ar: "تحقّق من رمز السويفت: 8 أو 11 حرفًا ورقمًا." },
  SIGNATURE_INVALID: { en: "Sign in the box first.", ar: "وقّع في المربع أولًا." },
  PROFILE_NOT_YET: { en: "You can build your profile once your agreement is verified.", ar: "يمكنك إعداد ملف شركتك بعد التحقق من اتفاقيتك." },
  PROFILE_INCOMPLETE: { en: "Your profile isn't complete yet. Fill in what's missing, then send it.", ar: "ملف شركتك غير مكتمل بعد. أكمل البيانات الناقصة ثم أرسله." },
  NOTHING_TO_SEND: { en: "Change something in your profile first.", ar: "عدّل شيئًا في ملف شركتك أولًا." },
  NOTHING_TO_DISCARD: { en: "No changes are waiting.", ar: "لا توجد تعديلات بانتظار المراجعة." },
  ALREADY_SENT: { en: "It's already with Cleany's team.", ar: "أُرسل بالفعل إلى فريق كليني." },
  LOGO_REQUIRED: { en: "A published profile keeps its logo: upload a new one to replace it.", ar: "يحتفظ الملف المنشور بشعاره: ارفع شعارًا جديدًا لاستبداله." },
  PICTURE_NOT_FOUND: { en: "There's no picture to remove.", ar: "لا توجد صورة لحذفها." },
  SERVICES_NOT_YET: { en: "You can add services once your agreement is verified.", ar: "يمكنك إضافة الخدمات بعد التحقق من اتفاقيتك." },
  // Users
  USER_NOT_FOUND: { en: "This login doesn't exist.", ar: "تسجيل الدخول هذا غير موجود." },
  EMAIL_TAKEN: { en: "This email already has a Cleany company login.", ar: "هذا البريد الإلكتروني مسجّل بالفعل في حساب شركة على كليني." },
  NOT_YOURSELF: { en: "You can't change your own login here.", ar: "لا يمكنك تعديل تسجيل دخولك من هنا." },
  LAST_OWNER: { en: "Your company needs at least one active owner.", ar: "تحتاج شركتك إلى مالك واحد مفعّل على الأقل." },
  NOT_INVITED: { en: "This colleague has already accepted the invitation.", ar: "قبِل هذا الزميل الدعوة بالفعل." },
  NOT_ACCEPTED: { en: "This colleague hasn't accepted the invitation yet.", ar: "لم يقبل هذا الزميل الدعوة بعد." },
  // Bank transfers
  DEPOSITS_NOT_YET: { en: "You can add funds once your application is approved.", ar: "يمكنك إضافة رصيد بعد الموافقة على طلبك." },
  COMPANY_SUSPENDED: { en: "Your company account is suspended. Contact Cleany.", ar: "حساب شركتك موقوف. تواصل مع كليني." },
  METHOD_UNAVAILABLE: { en: "Bank transfers aren't available right now.", ar: "التحويلات البنكية غير متاحة حاليًا." },
  AMOUNT_INVALID: { en: "Enter the amount in riyals, to two decimals at most.", ar: "أدخل المبلغ بالريال، بخانتين عشريتين كحد أقصى." },
  BELOW_MINIMUM: { en: "That's below the smallest amount you can add.", ar: "هذا أقل من أصغر مبلغ يمكنك إضافته." },
  ABOVE_MAXIMUM: { en: "That's more than one transfer can add.", ar: "هذا أكثر مما يمكن إضافته في تحويل واحد." },
  TOO_MANY_PENDING: { en: "Wait until Cleany has checked your transfers before sending another.", ar: "انتظر حتى تراجع كليني تحويلاتك قبل إرسال تحويل آخر." },
  REFERENCE_REQUIRED: { en: "Enter the bank's reference or attach the slip.", ar: "أدخل مرجع التحويل من البنك أو أرفق إيصال التحويل." },
  // Bookings and orders
  ORDER_NOT_FOUND: { en: "This order doesn't exist.", ar: "هذا الطلب غير موجود." },
  TIME_PAST: { en: "That time has passed: choose a later one.", ar: "هذا الوقت مضى: اختر وقتًا لاحقًا." },
  TIME_CLOSED: { en: "The visit must fit inside your working hours that day.", ar: "يجب أن تكون الزيارة ضمن ساعات عملك في ذلك اليوم." },
  TIME_OUTSIDE_WINDOW: { en: "Choose a time inside the customer's time of day, on their day or their alternative day.", ar: "اختر وقتًا ضمن الفترة التي اختارها العميل، في يومه أو يومه البديل." },
  NO_TEAM_FREE: { en: "No trained team is free for the whole visit then: choose another time.", ar: "لا يوجد فريق مدرّب متاح طوال الزيارة في هذا الوقت: اختر وقتًا آخر." },
  TEAM_ON_THE_WAY: { en: "The team is already on its way.", ar: "الفريق في الطريق بالفعل." },
  TEAM_SIZE: { en: "Choose as many team members as the visit needs.", ar: "اختر عدد أعضاء الفريق الذي تحتاجه الزيارة." },
  MEMBER_NOT_FREE: { en: "One of them isn't free or trained for this visit.", ar: "أحدهم غير متاح أو غير مدرّب على هذه الزيارة." },
  NO_TEAM: { en: "Assign the team first.", ar: "أسند الفريق أولًا." },
  ALREADY_PAID: { en: "The payment is already recorded.", ar: "الدفعة مسجّلة بالفعل." },
  PAID_ONLINE: { en: "This booking is paid online.", ar: "هذا الحجز مدفوع إلكترونيًا." },
  QUOTE_EMPTY: { en: "The quotation adds up to nothing.", ar: "مجموع عرض السعر صفر." },
  QUOTE_TOO_HIGH: { en: "A quotation can be up to QAR 1,000,000.", ar: "لا يمكن أن يتجاوز عرض السعر 1,000,000 ر.ق." },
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
  legalName: { en: "Legal name", ar: "الاسم القانوني" },
  crNumber: { en: "CR number", ar: "رقم السجل التجاري" },
  companyType: { en: "Company type", ar: "نوع الشركة" },
  address: { en: "Address", ar: "العنوان" },
  city: { en: "City", ar: "المدينة" },
  website: { en: "Website", ar: "الموقع الإلكتروني" },
  contactName: { en: "Contact person", ar: "الشخص المسؤول" },
  contactTitle: { en: "Position", ar: "المنصب" },
  contactPhone: { en: "Mobile number", ar: "رقم الجوال" },
  contactEmail: { en: "Email", ar: "البريد الإلكتروني" },
  categories: { en: "Categories", ar: "الفئات" },
  servicesOther: { en: "Other services", ar: "خدمات أخرى" },
  areas: { en: "Areas", ar: "المناطق" },
  employees: { en: "Team size", ar: "حجم الفريق" },
  hours: { en: "Working hours", ar: "ساعات العمل" },
  emergency: { en: "Emergency call-outs", ar: "الطوارئ" },
  taglineEn: { en: "Tagline (English)", ar: "الشعار النصي (بالإنجليزية)" },
  taglineAr: { en: "Tagline (Arabic)", ar: "الشعار النصي (بالعربية)" },
  aboutEn: { en: "About (English)", ar: "نبذة (بالإنجليزية)" },
  aboutAr: { en: "About (Arabic)", ar: "نبذة (بالعربية)" },
  color: { en: "Colour", ar: "اللون" },
  signatoryName: { en: "Signatory", ar: "اسم المفوّض بالتوقيع" },
  signatoryTitle: { en: "Signatory's position", ar: "منصب المفوّض بالتوقيع" },
  bankName: { en: "Bank", ar: "البنك" },
  accountName: { en: "Account name", ar: "اسم الحساب" },
  iban: { en: "IBAN", ar: "الآيبان" },
  swift: { en: "SWIFT code", ar: "رمز السويفت" },
  signature: { en: "Signature", ar: "التوقيع" },
  accept: { en: "Agreement", ar: "الموافقة" },
  consent: { en: "Consent", ar: "الموافقة" },
  message: { en: "Message", ar: "الرسالة" },
  documentIds: { en: "Documents", ar: "المستندات" },
  role: { en: "Role", ar: "الدور" },
  status: { en: "Status", ar: "الحالة" },
  reference: { en: "Bank reference", ar: "مرجع التحويل" },
  kind: { en: "Document type", ar: "نوع المستند" },
};

/** Why a field was refused, in Arabic (English: zod's own words) */
function arabicReason(i: { code: string; type?: string; minimum?: number; maximum?: number } | undefined, missing?: boolean) {
  if (missing) return "مطلوب";
  if (!i) return "قيمة غير صالحة";
  const n = (v?: number) => (v === undefined ? "" : String(v));
  if (i.code === "too_small")
    return i.type === "string" ? `${n(i.minimum)} أحرف على الأقل` : i.type === "array" ? `${n(i.minimum)} على الأقل` : `يجب ألا يقل عن ${n(i.minimum)}`;
  if (i.code === "too_big")
    return i.type === "string" ? `${n(i.maximum)} حرفًا على الأكثر` : i.type === "array" ? `${n(i.maximum)} على الأكثر` : `يجب ألا يزيد على ${n(i.maximum)}`;
  if (i.code === "invalid_type") return "نوع القيمة غير صحيح";
  if (i.code === "invalid_enum_value" || i.code === "invalid_literal") return "اختر قيمة من القائمة";
  if (i.code === "invalid_string") return "الصيغة غير صحيحة";
  return "قيمة غير صالحة";
}

/** Why a field was refused, in plain English (P58: not zod's own words) */
function englishReason(i: { code: string; type?: string; minimum?: number; maximum?: number } | undefined, missing: boolean | undefined, fallback: string) {
  if (missing) return "Required.";
  if (!i) return fallback ? `${fallback.charAt(0).toUpperCase()}${fallback.slice(1)}${/[.!?]$/.test(fallback) ? "" : "."}` : "Not valid.";
  const n = (v?: number) => (v === undefined ? "" : String(v));
  if (i.code === "too_small") return i.type === "string" ? `At least ${n(i.minimum)} characters.` : `At least ${n(i.minimum)}.`;
  if (i.code === "too_big") return i.type === "string" ? `Up to ${n(i.maximum)} characters.` : `Up to ${n(i.maximum)}.`;
  if (i.code === "invalid_type") return "Not the right kind of value.";
  if (i.code === "invalid_enum_value" || i.code === "invalid_literal") return "Choose one from the list.";
  if (i.code === "invalid_string" || i.code === "invalid_date") return "Not in the right format.";
  return "Not valid.";
}

type Validation = { field?: string; missing?: boolean; path?: string; issue?: { code: string; type?: string; minimum?: number; maximum?: number } };

/** A refused field's reason alone, without its name (the app shows it under the field named by `field`) */
export function validationReason(locale: Locale, fallback: string, validation: Validation) {
  return locale === "ar" ? arabicReason(validation.issue, validation.missing) : englishReason(validation.issue, validation.missing, fallback.replace(/^[^:]+:\s*/, ""));
}

export function errorMessage(code: string, locale: Locale, fallback: string, validation?: Validation) {
  if (code === "VALIDATION_ERROR" && validation?.field) {
    // A field inside a list or object is named by its path (materials[1].price); a top-level one by its name
    const nested = validation.path && validation.path !== validation.field;
    const field = nested ? validation.path : (FIELDS[validation.field]?.[locale] ?? validation.field);
    return `${field}: ${validationReason(locale, fallback, validation)}`;
  }
  return ERRORS[code]?.[locale] ?? fallback;
}
