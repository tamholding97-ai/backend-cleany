import { escapeHtml, type Mail } from "@/lib/mailer";
import { minutesText, type OtpPurpose } from "@/lib/otp-delivery";
import { APP_NAME } from "@/config/brand";

const TEXTS: Record<OtpPurpose, { en: { title: string; intro: string; subject: string }; ar: { title: string; intro: string; subject: string } }> = {
  register: {
    en: { title: "Confirm your email", intro: `Enter this code in the ${APP_NAME.en} app to finish creating your account:`, subject: `is your ${APP_NAME.en} verification code` },
    ar: { title: "تأكيد بريدك الإلكتروني", intro: `أدخل هذا الرمز في تطبيق ${APP_NAME.ar} لإكمال إنشاء حسابك:`, subject: "رمز التحقق" },
  },
  login: {
    en: { title: "Your sign-in code", intro: `Enter this code in the ${APP_NAME.en} app to sign in:`, subject: `is your ${APP_NAME.en} sign-in code` },
    ar: { title: "رمز تسجيل الدخول", intro: `أدخل هذا الرمز في تطبيق ${APP_NAME.ar} لتسجيل الدخول:`, subject: "رمز تسجيل الدخول" },
  },
  reset_password: {
    en: { title: "Reset your password", intro: `Enter this code in the ${APP_NAME.en} app:`, subject: `is your ${APP_NAME.en} reset code` },
    ar: { title: "إعادة تعيين كلمة المرور", intro: `أدخل هذا الرمز في تطبيق ${APP_NAME.ar}:`, subject: "رمز إعادة التعيين" },
  },
  change_email: {
    en: { title: "Confirm your new email", intro: `Enter this code in the ${APP_NAME.en} app to use this email on your account:`, subject: `is your ${APP_NAME.en} confirmation code` },
    ar: { title: "تأكيد بريدك الإلكتروني الجديد", intro: `أدخل هذا الرمز في تطبيق ${APP_NAME.ar} لاستخدام هذا البريد في حسابك:`, subject: "رمز التأكيد" },
  },
  change_phone: {
    en: { title: "Confirm your mobile number", intro: `Enter this code in the ${APP_NAME.en} app:`, subject: `is your ${APP_NAME.en} confirmation code` },
    ar: { title: "تأكيد رقم الجوال", intro: `أدخل هذا الرمز في تطبيق ${APP_NAME.ar}:`, subject: "رمز التأكيد" },
  },
};

/** A one-time code (sign-up, sign-in, password reset or a new email), in English and Arabic. */
export function otpEmail(input: { to: string; name: string | null; code: string; minutes: number; purpose: OtpPurpose }): Mail {
  const { name, code, minutes } = input;
  const t = TEXTS[input.purpose];
  const hello = { en: name ? `Hello ${name},` : "Hello,", ar: name ? `مرحبًا ${name}،` : "مرحبًا،" };
  const ignore = {
    en: `It expires in ${minutesText(minutes, "en")}. Don't share it with anyone. If you didn't ask for it, you can ignore this email.`,
    ar: `تنتهي صلاحيته خلال ${minutesText(minutes, "ar")}. لا تشاركه مع أحد. إذا لم تطلبه، يمكنك تجاهل هذه الرسالة.`,
  };

  const text = [hello.en, "", `${t.en.intro} ${code}`, ignore.en, "", "---", "", hello.ar, "", `${t.ar.intro} ${code}`, ignore.ar].join("\n");

  const codeBox = `<p style="margin:16px 0;font-family:Consolas,Menlo,monospace;font-size:30px;font-weight:bold;letter-spacing:8px;text-align:center" dir="ltr">${code}</p>`;
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#eef2f5;font-family:Arial,Helvetica,sans-serif;color:#13232b">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:14px;padding:28px">
    <div dir="ltr" lang="en">
      <h1 style="margin:0 0 12px;font-size:20px">${t.en.title}</h1>
      <p>${escapeHtml(hello.en)}</p>
      <p>${t.en.intro}</p>
      ${codeBox}
      <p style="color:#5b6b7a">${ignore.en}</p>
    </div>
    <hr style="border:0;border-top:1px solid #dde3ea;margin:24px 0">
    <div dir="rtl" lang="ar" style="text-align:right">
      <h1 style="margin:0 0 12px;font-size:20px">${t.ar.title}</h1>
      <p>${escapeHtml(hello.ar)}</p>
      <p>${t.ar.intro}</p>
      ${codeBox}
      <p style="color:#5b6b7a">${ignore.ar}</p>
    </div>
  </div>
</body></html>`;

  return { to: input.to, subject: `${code} ${t.en.subject} · ${t.ar.subject}`, text, html };
}
