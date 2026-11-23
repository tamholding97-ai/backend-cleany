import type { Locale } from "@/config/constants";
import { RETURN_BLOCK_CODE, RETURN_BLOCK_TEXT, type ReturnBlock } from "@cleany/rules/returns";
import { APP_NAME } from "@/config/brand";

// Everything the Mobile API says to the app, in English and Arabic (Accept-Language).

type Text = { en: string; ar: string };

/** Error messages by code. The app still branches on `code`; `message` is for display. */
const ERRORS: Record<string, Text> = {
  VALIDATION_ERROR: { en: "Some information is missing or invalid.", ar: "بعض المعلومات ناقصة أو غير صالحة." },
  INVALID_REQUEST: { en: "The request couldn't be read.", ar: "تعذّرت قراءة الطلب." },
  INVALID_EMAIL: { en: "Enter a valid email address.", ar: "أدخل بريدًا إلكترونيًا صحيحًا." },
  WEAK_PASSWORD: {
    en: "Use at least 8 characters with an uppercase letter, a lowercase letter, a number and a symbol.",
    ar: "استخدم 8 أحرف على الأقل تتضمن حرفًا كبيرًا وحرفًا صغيرًا ورقمًا ورمزًا.",
  },
  TOO_MANY_ATTEMPTS: { en: "Too many attempts. Please wait a few minutes and try again.", ar: "محاولات كثيرة. يرجى الانتظار بضع دقائق ثم المحاولة مجددًا." },
  AUTH_REQUIRED: { en: "Please sign in.", ar: "يرجى تسجيل الدخول." },
  TOKEN_INVALID: { en: "Your session is no longer valid. Please sign in again.", ar: "جلستك لم تعد صالحة. يرجى تسجيل الدخول مجددًا." },
  SESSION_ENDED: { en: "You were signed out on this device. Please sign in again.", ar: "تم تسجيل خروجك على هذا الجهاز. يرجى تسجيل الدخول مجددًا." },
  SESSION_NOT_FOUND: { en: "This device isn't signed in any more.", ar: "هذا الجهاز لم يعد مسجّل الدخول." },
  FILE_REQUIRED: { en: "Choose a photo.", ar: "اختر صورة." },
  TOKEN_EXPIRED: { en: "Your session has expired.", ar: "انتهت صلاحية جلستك." },
  ACCOUNT_SUSPENDED: { en: "This account is suspended. Please contact support.", ar: "هذا الحساب موقوف. يرجى التواصل مع الدعم." },
  ACCOUNT_DEACTIVATED: { en: "This account has been deactivated. Please contact us.", ar: "تم إلغاء تفعيل هذا الحساب. يرجى التواصل معنا." },
  ACCOUNT_DELETED: { en: "This account was deleted.", ar: "تم حذف هذا الحساب." },
  ACCOUNT_NOT_ACTIVE: { en: "This account isn't active yet. Please contact us.", ar: "هذا الحساب غير نشط بعد. يرجى التواصل معنا." },
  NOTIFICATION_TYPE_NOT_FOUND: { en: "This notification setting isn't available.", ar: "إعداد الإشعارات هذا غير متاح." },
  NOTIFICATION_TYPE_LOCKED: { en: "These notifications are always on.", ar: "هذه الإشعارات مفعّلة دائمًا." },
  EMAIL_ALREADY_EXISTS: { en: "An account with this email already exists.", ar: "يوجد حساب بهذا البريد الإلكتروني." },
  PHONE_ALREADY_EXISTS: { en: "An account with this mobile number already exists.", ar: "يوجد حساب برقم الجوال هذا." },
  NOT_QATAR_MOBILE: { en: "Use a Qatar mobile number: +974 and 8 digits starting with 3, 5, 6 or 7.", ar: "استخدم رقم جوال قطريًا: ‎+974 ثم 8 أرقام تبدأ بـ 3 أو 5 أو 6 أو 7." },
  CONTACT_UNCHANGED: { en: "This is already on your account.", ar: "هذا موجود في حسابك بالفعل." },
  PHONE_CHANGE_NEEDS_CODE: { en: "Confirm the new mobile number with the code sent to it.", ar: "أكّد رقم الجوال الجديد بالرمز المرسل إليه." },
  INVALID_CREDENTIALS: {
    en: "Invalid credentials. Please check your details and try again.",
    ar: "بيانات غير صحيحة. يرجى التحقق من بياناتك والمحاولة مرة أخرى.",
  },
  EMAIL_OR_PHONE_REQUIRED: { en: "Enter either an email or a mobile number.", ar: "أدخل البريد الإلكتروني أو رقم الجوال." },
  OTP_INVALID: { en: "The code is wrong. Check it, or request a new one.", ar: "الرمز غير صحيح. تحقّق منه أو اطلب رمزًا جديدًا." },
  INVALID_TWO_FACTOR_CODE: {
    en: "The code is wrong. Check your authenticator app and try again.",
    ar: "الرمز غير صحيح. تحقّق من تطبيق المصادقة وحاول مرة أخرى.",
  },
  TWO_FACTOR_CHALLENGE_EXPIRED: { en: "This sign-in has expired. Please sign in again.", ar: "انتهت صلاحية تسجيل الدخول هذا. يرجى تسجيل الدخول مرة أخرى." },
  TWO_FACTOR_ALREADY_ENABLED: { en: "Two-factor authentication is already on.", ar: "المصادقة الثنائية مفعّلة بالفعل." },
  TWO_FACTOR_NOT_ENABLED: { en: "Two-factor authentication is off.", ar: "المصادقة الثنائية غير مفعّلة." },
  TWO_FACTOR_UNAVAILABLE: { en: "Two-factor authentication isn't available right now.", ar: "المصادقة الثنائية غير متاحة حاليًا." },
  OTP_EXPIRED: { en: "The OTP has expired. Please try again.", ar: "انتهت صلاحية رمز التحقق. يرجى المحاولة مرة أخرى." },
  OTP_DELIVERY_UNAVAILABLE: {
    en: "We can't send codes this way right now. Try your email instead.",
    ar: "لا يمكننا إرسال الرموز بهذه الطريقة حاليًا. جرّب بريدك الإلكتروني.",
  },
  OTP_DELIVERY_FAILED: { en: "The code couldn't be sent. Please try again.", ar: "تعذّر إرسال الرمز. يرجى المحاولة مجددًا." },
  REFRESH_TOKEN_INVALID: { en: "Please sign in again.", ar: "يرجى تسجيل الدخول مجددًا." },
  REFRESH_TOKEN_EXPIRED: { en: "Your session has expired. Please sign in again.", ar: "انتهت جلستك. يرجى تسجيل الدخول مجددًا." },
  REFRESH_TOKEN_REUSED: { en: "For your security, please sign in again.", ar: "لحمايتك، يرجى تسجيل الدخول مجددًا." },
  GOOGLE_SIGN_IN_DISABLED: { en: "Google sign-in isn't available right now.", ar: "تسجيل الدخول عبر Google غير متاح حاليًا." },
  GOOGLE_TOKEN_INVALID: { en: "Google sign-in failed. Please try again.", ar: "فشل تسجيل الدخول عبر Google. يرجى المحاولة مجددًا." },
  GOOGLE_EMAIL_NOT_VERIFIED: { en: "This Google account's email isn't verified.", ar: "البريد الإلكتروني لحساب Google هذا غير مُوثّق." },
  GOOGLE_ACCOUNT_MISMATCH: { en: "This email is linked to a different Google account.", ar: "هذا البريد الإلكتروني مرتبط بحساب Google آخر." },
  NO_PASSWORD_SET: {
    en: "This account has no password yet. Use \"Forgot password\" to set one.",
    ar: "لا توجد كلمة مرور لهذا الحساب بعد. استخدم «نسيت كلمة المرور» لتعيينها.",
  },
  PASSWORD_REQUIRED: { en: "Enter your password to continue.", ar: "أدخل كلمة المرور للمتابعة." },
  CURRENT_PASSWORD_INCORRECT: { en: "Current password is incorrect.", ar: "كلمة المرور الحالية غير صحيحة." },
  PASSWORD_UNCHANGED: { en: "The new password must be different from the current one.", ar: "يجب أن تختلف كلمة المرور الجديدة عن الحالية." },
  MEMBER_NOT_FOUND: { en: "Account not found.", ar: "الحساب غير موجود." },
  INVALID_DEVICE_HEADERS: { en: "Device information is missing.", ar: "معلومات الجهاز ناقصة." },
  NOTIFICATION_NOT_FOUND: { en: "Notification not found.", ar: "الإشعار غير موجود." },
  APP_UPDATE_REQUIRED: {
    en: "A new version of the app is required. Please update to continue.",
    ar: "يلزم إصدار جديد من التطبيق. يرجى التحديث للمتابعة.",
  },
  APPLE_SIGN_IN_DISABLED: { en: "Sign in with Apple isn't available right now.", ar: "تسجيل الدخول عبر Apple غير متاح حاليًا." },
  APPLE_TOKEN_INVALID: { en: "Sign in with Apple didn't work. Please try again.", ar: "لم ينجح تسجيل الدخول عبر Apple. يرجى المحاولة مجددًا." },
  APPLE_ACCOUNT_MISMATCH: { en: "This email is linked to a different Apple account.", ar: "هذا البريد الإلكتروني مرتبط بحساب Apple آخر." },
  LEGAL_VERSION_OUTDATED: { en: "There's a newer version. Please read it again and accept it.", ar: "يوجد إصدار أحدث. يرجى قراءته مجددًا والموافقة عليه." },
  LEGAL_NOT_FOUND: { en: "This page isn't available.", ar: "هذه الصفحة غير متاحة." },
  ROUTE_NOT_FOUND: { en: "This feature isn't available.", ar: "هذه الميزة غير متاحة." },
  NOT_FOUND: { en: "Not found.", ar: "غير موجود." },
  CATEGORY_NOT_FOUND: { en: "This category isn't available.", ar: "هذه الفئة غير متاحة." },
  COMPANY_NOT_FOUND: { en: "This company isn't available.", ar: "هذه الشركة غير متاحة." },
  SERVICE_NOT_OFFERED: { en: "This company doesn't offer one of these services right now.", ar: "لا تقدّم هذه الشركة إحدى هذه الخدمات حاليًا." },
  TOO_MANY_SERVICES: { en: "Choose fewer services for one visit.", ar: "اختر عددًا أقل من الخدمات للزيارة الواحدة." },
  INTERNAL_SERVER_ERROR: { en: "Something went wrong. Please try again.", ar: "حدث خطأ ما. يرجى المحاولة مجددًا." },
  // Bookings and orders
  SLOT_TAKEN: { en: "No team is free for this time of day any more: choose another.", ar: "لم يعد هناك فريق متاح في هذه الفترة: اختر فترة أخرى." },
REQUEST_NOT_FOUND: { en: "This request doesn't exist.", ar: "هذا الطلب غير موجود." },
  TOO_MANY_PHOTOS: { en: "You can add up to 4 photos.", ar: "يمكنك إضافة 4 صور كحد أقصى." },
  FILE_TOO_LARGE: { en: "Each photo can be up to 10 MB.", ar: "يمكن أن يصل حجم كل صورة إلى 10 ميغابايت." },
  FILE_NOT_ALLOWED: { en: "Add photos (JPG, PNG or WebP).", ar: "أضف صورًا (JPG أو PNG أو WebP)." },
  // A booking's photos and videos
  VIDEO_TOO_LARGE: { en: "Each video can be up to 40 MB.", ar: "يمكن أن يصل حجم كل فيديو إلى 40 ميغابايت." },
  MEDIA_NOT_ALLOWED: { en: "Add photos (JPG, PNG or WebP) or videos (MP4, MOV or WebM).", ar: "أضف صورًا (JPG أو PNG أو WebP) أو مقاطع فيديو (MP4 أو MOV أو WebM)." },
  TOO_MANY_FILES: { en: "You can add up to 4 photos.", ar: "يمكنك إضافة 4 صور كحد أقصى." },
  FILES_TOO_LARGE: { en: "Photos and videos can be up to 100 MB in all.", ar: "يمكن أن يصل الحجم الإجمالي للصور ومقاطع الفيديو إلى 100 ميغابايت." },
  FILES_CLOSED: { en: "Photos and videos can't be added once the work has started.", ar: "لا يمكن إضافة الصور ومقاطع الفيديو بعد بدء العمل." },
  // The email given at sign-up, confirmed afterwards
  NO_EMAIL: { en: "There's no email on your account yet: add one in your profile.", ar: "لا يوجد بريد إلكتروني في حسابك بعد: أضفه من ملفك الشخصي." },
  EMAIL_ALREADY_CONFIRMED: { en: "Your email is already confirmed.", ar: "بريدك الإلكتروني مؤكد بالفعل." },
  FILE_NOT_FOUND: { en: "This photo doesn't exist.", ar: "هذه الصورة غير موجودة." },
  ADDRESS_NOT_FOUND: { en: "This address doesn't exist.", ar: "هذا العنوان غير موجود." },
  TOO_MANY_ADDRESSES: { en: "You can save up to 20 addresses: delete one first.", ar: "يمكنك حفظ 20 عنوانًا كحد أقصى: احذف عنوانًا أولًا." },
  ADDRESS_REQUIRED: { en: "Choose a saved address or enter one.", ar: "اختر عنوانًا محفوظًا أو أدخل عنوانًا." },
  AREA_REQUIRED: { en: "Choose your area to see the companies near you.", ar: "اختر منطقتك لترى الشركات القريبة منك." },
  SEARCH_NOT_FOUND: { en: "This search isn't in your recent searches.", ar: "هذا البحث غير موجود في عمليات البحث الأخيرة." },
  SHOP_CLOSED: { en: "Cleany Shop is closed for now. Please come back soon.", ar: "متجر كليني مغلق حاليًا. يرجى العودة قريبًا." },
  PRODUCT_NOT_FOUND: { en: "This product isn't available.", ar: "هذا المنتج غير متاح." },
  STORE_NOT_FOUND: { en: "This shop isn't available.", ar: "هذا المتجر غير متاح." },
  STORE_CLOSED: { en: "This shop is closed now: you can order once it opens.", ar: "هذا المتجر مغلق الآن: يمكنك الطلب عند فتحه." },
  BELOW_MIN_ORDER: { en: "Add more to your basket to reach the shop's minimum order.", ar: "أضف المزيد إلى سلتك لتبلغ الحد الأدنى للطلب في هذا المتجر." },
  CART_OTHER_STORE: { en: "Your basket has items from another shop.", ar: "سلتك فيها منتجات من متجر آخر." },
  OUT_OF_STOCK: { en: "Not enough in stock: the quantity left is shown.", ar: "الكمية المتوفرة غير كافية: تظهر الكمية المتبقية." },
  MAX_QTY: { en: "You can order up to 10 of one product.", ar: "يمكنك طلب 10 قطع كحد أقصى من المنتج الواحد." },
  CART_NEEDS_DEVICE: { en: "Sign in to use the cart.", ar: "سجّل الدخول لاستخدام السلة." },
  CART_EMPTY: { en: "Your cart is empty.", ar: "سلتك فارغة." },
  WINDOW_CLOSED: { en: "This delivery time isn't available any more: choose another.", ar: "موعد التوصيل هذا لم يعد متاحًا: اختر موعدًا آخر." },
  NO_DELIVERY_TIME: { en: "No delivery time is free in the next two weeks. Please try again later.", ar: "لا يوجد موعد توصيل متاح خلال الأسبوعين القادمين. يرجى المحاولة لاحقًا." },
  VISIT_UNAVAILABLE: { en: "This visit can't bring your order: choose a delivery time.", ar: "لا يمكن إحضار طلبك مع هذه الزيارة: اختر موعد توصيل." },
  PRICE_CHANGED: { en: "The total has changed: check it and place the order again.", ar: "تغيّر الإجمالي: راجعه ثم قدّم الطلب مجددًا." },
  ONLINE_PAYMENT_OFF: { en: "Online payment isn't available yet: pay by card or cash on delivery.", ar: "الدفع الإلكتروني غير متاح بعد: ادفع بالبطاقة أو نقدًا عند التوصيل." },
  SHOP_ORDER_NOT_FOUND: { en: "This order doesn't exist.", ar: "هذا الطلب غير موجود." },
  // Cleany Mart step 4: the live service isn't set up (the app asks /track every few seconds)
  LIVE_OFF: { en: "Live updates aren't on yet: we'll check your order every few seconds.", ar: "التحديثات المباشرة غير مفعّلة بعد: سنتحقق من طلبك كل بضع ثوانٍ." },
  CARD_PAYMENT_OFF: { en: "Card payment isn't available yet. Please pay in cash.", ar: "الدفع بالبطاقة غير متاح بعد. يُرجى الدفع نقدًا." },
  ALREADY_CANCELLED: { en: "This order is already cancelled.", ar: "هذا الطلب ملغى بالفعل." },
  TOO_LATE: { en: "It's packed already, so it can't be cancelled.", ar: "تم تجهيز الطلب، لذا لا يمكن إلغاؤه." },
  SHOP_RECEIPT_NOT_READY: { en: "The receipt is ready once the order is delivered or paid.", ar: "يصبح الإيصال جاهزًا بعد توصيل الطلب أو دفعه." },
  // Cleany Mart delivery 7: returns (why one can't be asked for: @cleany/rules/returns RETURN_BLOCK_TEXT)
  ...Object.fromEntries((Object.keys(RETURN_BLOCK_CODE) as ReturnBlock[]).map((k) => [RETURN_BLOCK_CODE[k], RETURN_BLOCK_TEXT[k]])),
  RETURN_NOT_FOUND: { en: "This return doesn't exist.", ar: "طلب الإرجاع هذا غير موجود." },
  RETURN_ITEMS: { en: "Choose what to return: up to what's left of each item in this order.", ar: "اختر ما تريد إرجاعه: بحد أقصى ما تبقى من كل منتج في هذا الطلب." },
  RETURN_PHOTO_REQUIRED: { en: "Add a photo of the problem.", ar: "أضف صورة توضّح المشكلة." },
  RETURN_STEP: { en: "This isn't possible for this return now. Refresh to see where it stands.", ar: "هذا غير ممكن لطلب الإرجاع الآن. حدّث لترى آخر حالة." },
  ESCALATE_TOO_LATE: { en: "The 3 days to ask Cleany to review it have passed.", ar: "انتهت مدة الأيام الثلاثة لطلب مراجعة كليني." },
  ALREADY_REVIEWED: { en: "You've already rated this visit.", ar: "لقد قيّمت هذه الزيارة من قبل." },
  CANNOT_REVIEW: { en: "You can rate a visit once it's completed, within 30 days.", ar: "يمكنك تقييم الزيارة بعد اكتمالها، خلال 30 يومًا." },
  NO_RECEIPT_YET: { en: "The receipt is ready once the visit is completed or paid.", ar: "يصبح الإيصال جاهزًا بعد اكتمال الزيارة أو الدفع." },
  TOO_LATE_TO_MOVE: { en: "A visit can be moved until 24 hours before it starts.", ar: "يمكن تغيير موعد الزيارة حتى 24 ساعة قبل بدئها." },
  CANCEL_PENDING: { en: "Your cancellation request is waiting for the company's answer.", ar: "طلب الإلغاء بانتظار رد الشركة." },
  CANNOT_CANCEL: { en: "Cleany's own visits can't be cancelled here: move it to another time, or contact us.", ar: "لا يمكن إلغاء زيارات كليني من هنا: غيّر موعدها أو تواصل معنا." },
  WRONG_STEP: { en: "This isn't possible for this booking now. Refresh to see where it stands.", ar: "هذا غير ممكن لهذا الحجز الآن. حدّث لترى آخر حالة." },
  NO_TIME_FREE: { en: "Nothing is free today or tomorrow: choose a day.", ar: "لا يوجد وقت متاح اليوم أو غدًا: اختر يومًا." },
  AREA_NOT_SERVED: { en: "This company doesn't work in that area.", ar: "هذه الشركة لا تعمل في تلك المنطقة." },
  AREA_NOT_FOUND: { en: "Choose one of the areas Cleany serves.", ar: "اختر إحدى المناطق التي تخدمها كليني." },
  DATE_OUT_OF_RANGE: { en: "Choose a day within the booking window.", ar: "اختر يومًا ضمن فترة الحجز المتاحة." },
  ALT_DATE_INVALID: { en: "Choose another day as the alternative.", ar: "اختر يومًا آخر كبديل." },
  BOOKING_NOT_FOUND: { en: "This booking doesn't exist.", ar: "هذا الحجز غير موجود." },
  QUOTE_EXPIRED: { en: "This quotation has expired: ask for a new one.", ar: "انتهت صلاحية عرض السعر: اطلب عرضًا جديدًا." },
  NOT_DELIVERED_HERE: { en: "This shop doesn't deliver to this area yet.", ar: "هذا المتجر لا يوصل إلى هذه المنطقة حاليًا." },
};

/** Field names for validation messages. */
const FIELDS: Record<string, Text> = {
  name: { en: "Name", ar: "الاسم" },
  email: { en: "Email", ar: "البريد الإلكتروني" },
  phone: { en: "Mobile number", ar: "رقم الجوال" },
  password: { en: "Password", ar: "كلمة المرور" },
  newPassword: { en: "New password", ar: "كلمة المرور الجديدة" },
  currentPassword: { en: "Current password", ar: "كلمة المرور الحالية" },
  code: { en: "Code", ar: "الرمز" },
  idToken: { en: "Google token", ar: "رمز Google" },
  identityToken: { en: "Apple token", ar: "رمز Apple" },
  acceptedLegal: { en: "Terms and privacy", ar: "الشروط والخصوصية" },
  refreshToken: { en: "Refresh token", ar: "رمز التحديث" },
  fcmToken: { en: "FCM token", ar: "رمز FCM" },
  deviceName: { en: "Device name", ar: "اسم الجهاز" },
  appSignature: { en: "App signature", ar: "توقيع التطبيق" },
  page: { en: "Page", ar: "الصفحة" },
  pageSize: { en: "Page size", ar: "حجم الصفحة" },
  message: { en: "Message", ar: "الرسالة" },
  companyId: { en: "Company", ar: "الشركة" },
  category: { en: "Category", ar: "الفئة" },
  types: { en: "Services", ar: "الخدمات" },
  rooms: { en: "Rooms", ar: "الغرف" },
  bathrooms: { en: "Bathrooms", ar: "دورات المياه" },
  size: { en: "Size", ar: "المساحة" },
  workers: { en: "Team size", ar: "عدد العمال" },
  hours: { en: "Hours", ar: "الساعات" },
  materials: { en: "Cleaning materials", ar: "مواد التنظيف" },
  date: { en: "Date", ar: "التاريخ" },
  window: { en: "Time of day", ar: "وقت الزيارة" },
};

/** Messages for successful answers that carry one (two-factor authentication). */
const SUCCESS: Record<string, Text> = {
  TWO_FACTOR_REQUIRED: { en: "Enter the code from your authenticator app.", ar: "أدخل الرمز من تطبيق المصادقة." },
  TWO_FACTOR_SETUP: { en: "Scan the QR code with your authenticator app.", ar: "امسح رمز QR باستخدام تطبيق المصادقة." },
  TWO_FACTOR_ENABLED: { en: "Two-factor authentication is on.", ar: "تم تفعيل المصادقة الثنائية." },
  TWO_FACTOR_DISABLED: { en: "Two-factor authentication is off.", ar: "تم إيقاف المصادقة الثنائية." },
  SIGNED_IN: { en: "Signed in.", ar: "تم تسجيل الدخول." },
};

export const successMessage = (key: keyof typeof SUCCESS, locale: Locale) => SUCCESS[key][locale];

/**
 * The message for an error code in the member's language. Validation errors name the field:
 * "Mobile number: Invalid phone number" / "رقم الجوال: قيمة غير صالحة".
 */
export function errorMessage(code: string, locale: Locale, fallback: string, validation?: { field?: string; missing?: boolean }) {
  if (code === "VALIDATION_ERROR" && validation?.field) {
    const field = FIELDS[validation.field]?.[locale] ?? validation.field;
    if (locale === "ar") return `${field}: ${validation.missing ? "مطلوب" : "قيمة غير صالحة"}`;
    return `${field}: ${validation.missing ? "Required" : fallback.replace(/^[^:]+:\s*/, "")}`;
  }
  return ERRORS[code]?.[locale] ?? fallback;
}

// ---------------------------------------------------------------- labels for values in the data

const LABELS: Record<string, Record<string, Text>> = {
  status: {
    active: { en: "Active", ar: "نشط" },
    suspended: { en: "Suspended", ar: "موقوف" },
    deactivated: { en: "Deactivated", ar: "غير مفعّل" },
    deleted: { en: "Deleted", ar: "محذوف" },
  },
  source: {
    mobile_app: { en: "Signed up in the app", ar: "التسجيل عبر التطبيق" },
    admin: { en: `Added by ${APP_NAME.en}`, ar: `أُضيف من قبل ${APP_NAME.ar}` },
  },
};

/** "active" -> "Active" / "نشط". Unknown values come back as they are. */
export function label(kind: keyof typeof LABELS, value: string, locale: Locale) {
  return LABELS[kind]?.[value]?.[locale] ?? value;
}
