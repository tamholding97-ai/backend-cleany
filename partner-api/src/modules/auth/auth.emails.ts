import { APP_NAME } from "@/config/brand";
import type { Mail } from "@/lib/mailer";
import { bilingualMail as layout } from "@cleany/server/mail-layout";

// The Companies API's emails about logins and applicants' codes, in English and Arabic (the reader's language first), in Cleany's look
// (packages/server/src/mail-layout.ts, shared with the Dashboard API's emails to companies).

type Lang = "en" | "ar";

/** The 6-digit code that confirms an applicant's email (the website's partner page, the Team app) */
export function applyCodeEmail(to: string, code: string, minutes: number, lang: Lang): Mail {
  return layout(
    `${code} is your ${APP_NAME.en} code · رمز ${APP_NAME.ar}`,
    to,
    {
      en: {
        title: "Confirm your email",
        lines: [`Enter this code to open your application to become a ${APP_NAME.en} partner:`],
        code,
        foot: `It works for ${minutes} minutes. Don't share it with anyone. If you didn't ask for it, you can ignore this email.`,
      },
      ar: {
        title: "تأكيد بريدك الإلكتروني",
        lines: [`أدخل هذا الرمز لفتح طلب انضمامك إلى شركاء ${APP_NAME.ar}:`],
        code,
        foot: `صالح لمدة ${minutes} دقيقة. لا تشاركه مع أحد. إذا لم تطلبه، يمكنك تجاهل هذه الرسالة.`,
      },
    },
    lang,
  );
}

/** Someone asked to apply with an email that already has a partner login (the answer to them doesn't say so) */
export function hasLoginEmail(to: string, signInUrl: string, lang: Lang): Mail {
  return layout(
    `Your ${APP_NAME.en} partner login · تسجيل دخولك كشريك في ${APP_NAME.ar}`,
    to,
    {
      en: {
        title: "You already have a login",
        lines: [`Someone asked to open a ${APP_NAME.en} partner application with this email, which already has a login to your company's dashboard. Sign in there instead, or reset your password if you've forgotten it.`],
        link: { href: signInUrl, label: "Sign in" },
        foot: "If it wasn't you, you can ignore this email: nothing has changed.",
      },
      ar: {
        title: "لديك تسجيل دخول بالفعل",
        lines: [`طلب أحدهم فتح طلب انضمام إلى شركاء ${APP_NAME.ar} بهذا البريد الإلكتروني، وهو مسجّل بالفعل في لوحة تحكم شركتك. سجّل الدخول هناك بدلًا من ذلك، أو أعد تعيين كلمة المرور إذا نسيتها.`],
        link: { href: signInUrl, label: "تسجيل الدخول" },
        foot: "إذا لم تكن أنت، يمكنك تجاهل هذه الرسالة، فلم يتغير شيء.",
      },
    },
    lang,
  );
}

/** A link to choose a new password (3 days, once) */
export function resetLinkEmail(to: string, link: string, days: number, lang: Lang): Mail {
  return layout(
    `Choose a new password · اختر كلمة مرور جديدة`,
    to,
    {
      en: {
        title: "Choose a new password",
        lines: [`Open this link to choose a new password for your ${APP_NAME.en} company account.`],
        link: { href: link, label: "Choose a new password" },
        foot: `The link works for ${days} days, once. If you didn't ask for it, you can ignore this email.`,
      },
      ar: {
        title: "اختر كلمة مرور جديدة",
        lines: [`افتح هذا الرابط لاختيار كلمة مرور جديدة لحساب شركتك في ${APP_NAME.ar}.`],
        link: { href: link, label: "اختيار كلمة مرور جديدة" },
        foot: `الرابط صالح لمدة ${days} أيام ولمرة واحدة. إذا لم تطلبه، يمكنك تجاهل هذه الرسالة.`,
      },
    },
    lang,
  );
}
