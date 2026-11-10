import { APP_NAME } from "@/config/brand";
import type { Mail } from "@/lib/mailer";
import { bilingualMail as layout } from "@cleany/server/mail-layout";

// The Companies API's sign-in emails, in English and Arabic (the reader's language first), in Cleany's look
// (packages/server/src/mail-layout.ts, shared with the Dashboard API's emails to companies).

type Lang = "en" | "ar";

/** The 6-digit code that confirms a new company login's email */
export function signupCodeEmail(to: string, code: string, minutes: number, lang: Lang): Mail {
  return layout(
    `${code} is your ${APP_NAME.en} code · رمز ${APP_NAME.ar}`,
    to,
    {
      en: {
        title: "Confirm your email",
        lines: [`Enter this code to finish creating your company account on ${APP_NAME.en}:`],
        code,
        foot: `It works for ${minutes} minutes. Don't share it with anyone. If you didn't ask for it, you can ignore this email.`,
      },
      ar: {
        title: "تأكيد بريدك الإلكتروني",
        lines: [`أدخل هذا الرمز لإكمال إنشاء حساب شركتك في ${APP_NAME.ar}:`],
        code,
        foot: `صالح لمدة ${minutes} دقيقة. لا تشاركه مع أحد. إذا لم تطلبه، يمكنك تجاهل هذه الرسالة.`,
      },
    },
    lang,
  );
}

/** Someone tried to sign up with an email that already has a login (the answer to them doesn't say so) */
export function accountExistsEmail(to: string, signInUrl: string, lang: Lang): Mail {
  return layout(
    `Your ${APP_NAME.en} company account · حساب شركتك في ${APP_NAME.ar}`,
    to,
    {
      en: {
        title: "You already have an account",
        lines: [`Someone tried to create a ${APP_NAME.en} company account with this email, which already has one. Sign in instead, or reset your password if you've forgotten it.`],
        link: { href: signInUrl, label: "Sign in" },
        foot: "If it wasn't you, you can ignore this email: nothing has changed.",
      },
      ar: {
        title: "لديك حساب بالفعل",
        lines: [`حاول أحدهم إنشاء حساب شركة في ${APP_NAME.ar} بهذا البريد الإلكتروني، وهو مسجّل بالفعل. سجّل الدخول بدلًا من ذلك، أو أعد تعيين كلمة المرور إذا نسيتها.`],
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
