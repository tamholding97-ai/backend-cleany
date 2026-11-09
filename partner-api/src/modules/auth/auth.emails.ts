import { APP_NAME } from "@/config/brand";
import { escapeHtml, type Mail } from "@/lib/mailer";

// The Companies API's emails, in English and Arabic (the company's language first). Cleany's look:
// paper background, ink text, the champagne line.

type Lang = "en" | "ar";
interface Part {
  title: string;
  lines: string[];
  /** a 6-digit code, shown big */
  code?: string;
  /** a button */
  link?: { href: string; label: string };
  foot?: string;
}

function layout(subject: string, to: string, parts: Record<Lang, Part>, first: Lang): Mail {
  const order: Lang[] = first === "ar" ? ["ar", "en"] : ["en", "ar"];
  const block = (lang: Lang) => {
    const p = parts[lang];
    const dir = lang === "ar" ? "rtl" : "ltr";
    const align = lang === "ar" ? "right" : "left";
    return `<div dir="${dir}" lang="${lang}" style="text-align:${align}">
      <h1 style="margin:0 0 12px;font-size:20px;color:#1E1914">${escapeHtml(p.title)}</h1>
      ${p.lines.map((l) => `<p style="margin:0 0 10px;line-height:1.6">${escapeHtml(l)}</p>`).join("")}
      ${p.code ? `<p dir="ltr" style="margin:18px 0;font-family:Consolas,Menlo,monospace;font-size:30px;font-weight:bold;letter-spacing:8px;text-align:center;color:#1E1914">${p.code}</p>` : ""}
      ${p.link ? `<p style="margin:18px 0;text-align:center"><a href="${escapeHtml(p.link.href)}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#C9A86A;color:#1E1914;font-weight:bold;text-decoration:none">${escapeHtml(p.link.label)}</a></p>` : ""}
      ${p.foot ? `<p style="margin:0;color:#5A4F45;font-size:13px;line-height:1.6">${escapeHtml(p.foot)}</p>` : ""}
    </div>`;
  };
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#F1EBE1;font-family:Arial,Helvetica,sans-serif;color:#1E1914">
  <div style="max-width:540px;margin:0 auto;background:#FFFDF9;border-radius:16px;padding:28px;border-top:4px solid #C9A86A">
    <p style="margin:0 0 18px;font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#80612F">${APP_NAME.en} · ${APP_NAME.ar}</p>
    ${block(order[0])}
    <hr style="border:0;border-top:1px solid #E6DDD0;margin:24px 0">
    ${block(order[1])}
  </div>
</body></html>`;
  const textOf = (lang: Lang) => {
    const p = parts[lang];
    return [p.title, "", ...p.lines, ...(p.code ? ["", p.code] : []), ...(p.link ? ["", `${p.link.label}: ${p.link.href}`] : []), ...(p.foot ? ["", p.foot] : [])].join("\n");
  };
  return { to, subject, html, text: `${textOf(order[0])}\n\n---\n\n${textOf(order[1])}` };
}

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
