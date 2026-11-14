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
  confirm_email: {
    en: { title: "Confirm your email", intro: `Enter this code in the ${APP_NAME.en} app to confirm your email:`, subject: `is your ${APP_NAME.en} confirmation code` },
    ar: { title: "تأكيد بريدك الإلكتروني", intro: `أدخل هذا الرمز في تطبيق ${APP_NAME.ar} لتأكيد بريدك:`, subject: "رمز التأكيد" },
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

/**
 * After signing up with a mobile number and an email: one email to confirm the email, with a button (the link, for
 * whoever opens it on the phone or a computer) and the same confirmation as a 6-digit code (typed in the app).
 */
export function confirmEmailMail(input: { to: string; name: string | null; code: string; link: string; hours: number; locale: "en" | "ar" }): Mail {
  const { name, code, link, hours } = input;
  const hello = { en: name ? `Hello ${name},` : "Hello,", ar: name ? `مرحبًا ${name}،` : "مرحبًا،" };
  const t = {
    en: { title: "Confirm your email", intro: `Tap the button to confirm this email for your ${APP_NAME.en} account.`, button: "Confirm my email", or: "Or enter this code in the app:", note: `The button and the code work for ${hours} hours. If you didn't create an account, you can ignore this email.` },
    ar: { title: "تأكيد بريدك الإلكتروني", intro: `اضغط الزر لتأكيد هذا البريد لحسابك في ${APP_NAME.ar}.`, button: "تأكيد بريدي", or: "أو أدخل هذا الرمز في التطبيق:", note: `يعمل الزر والرمز لمدة ${hours} ساعة. إذا لم تنشئ حسابًا، يمكنك تجاهل هذه الرسالة.` },
  };
  const order = input.locale === "ar" ? (["ar", "en"] as const) : (["en", "ar"] as const);
  const text = order
    .flatMap((l) => [hello[l], "", t[l].intro, link, "", `${t[l].or} ${code}`, t[l].note, "", "---", ""])
    .slice(0, -2)
    .join("\n");
  const button = (l: "en" | "ar") =>
    `<p style="margin:20px 0;text-align:center"><a href="${escapeHtml(link)}" style="display:inline-block;background:#17120e;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">${t[l].button}</a></p>`;
  const codeBox = `<p style="margin:12px 0;font-family:Consolas,Menlo,monospace;font-size:26px;font-weight:bold;letter-spacing:8px;text-align:center" dir="ltr">${code}</p>`;
  const part = (l: "en" | "ar") => `<div dir="${l === "ar" ? "rtl" : "ltr"}" lang="${l}"${l === "ar" ? ' style="text-align:right"' : ""}>
      <h1 style="margin:0 0 12px;font-size:20px">${t[l].title}</h1>
      <p>${escapeHtml(hello[l])}</p>
      <p>${t[l].intro}</p>
      ${button(l)}
      <p>${t[l].or}</p>
      ${codeBox}
      <p style="color:#5b6b7a">${t[l].note}</p>
    </div>`;
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#eef2f5;font-family:Arial,Helvetica,sans-serif;color:#13232b">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:14px;padding:28px">
    ${part(order[0])}
    <hr style="border:0;border-top:1px solid #dde3ea;margin:24px 0">
    ${part(order[1])}
  </div>
</body></html>`;
  return { to: input.to, subject: `${t.en.title} · ${t.ar.title}`, text, html };
}

/** The page the email's button opens: confirmed, expired (send it again from the app) or not valid */
export function confirmEmailPage(result: "confirmed" | "expired" | "invalid") {
  const t = {
    confirmed: { en: ["Your email is confirmed", "You can go back to the app."], ar: ["تم تأكيد بريدك الإلكتروني", "يمكنك العودة إلى التطبيق."] },
    expired: { en: ["This link has expired", `Open the ${APP_NAME.en} app: Profile, then Send email again.`], ar: ["انتهت صلاحية هذا الرابط", `افتح تطبيق ${APP_NAME.ar}: الملف الشخصي، ثم إعادة إرسال البريد.`] },
    invalid: { en: ["This link isn't valid", "It may have been replaced by a newer email. Use the latest one."], ar: ["هذا الرابط غير صالح", "ربما استُبدل برسالة أحدث. استخدم آخر رسالة."] },
  }[result];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t.en[0]} · ${APP_NAME.en}</title></head>
<body style="margin:0;padding:24px;background:#eef2f5;font-family:Arial,Helvetica,sans-serif;color:#13232b">
  <div style="max-width:480px;margin:40px auto;background:#ffffff;border-radius:14px;padding:28px;text-align:center">
    <h1 style="font-size:20px;margin:0 0 8px">${t.en[0]}</h1><p style="color:#5b6b7a;margin:0">${t.en[1]}</p>
    <hr style="border:0;border-top:1px solid #dde3ea;margin:22px 0">
    <div dir="rtl" lang="ar"><h1 style="font-size:20px;margin:0 0 8px">${t.ar[0]}</h1><p style="color:#5b6b7a;margin:0">${t.ar[1]}</p></div>
  </div>
</body></html>`;
}
