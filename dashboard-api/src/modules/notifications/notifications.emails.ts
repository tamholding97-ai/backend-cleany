import { escapeHtml, type Mail } from "@/lib/mailer";
import type { NotificationContent } from "./notifications.types";
import { APP_NAME, INITIALS } from "@/config/brand";

// The email copy of a member's notification (what the push says), in English and Arabic, sent with
// every push to one member (notifyMember). Same look as the other member emails.

const BRAND = "#0e4a5c";
const ACCENT = "#80612f";
const MUTED = "#5b6b7a";
const LINE = "#dde3ea";

const T = {
  en: {
    hello: (name: string) => (name ? `Hello ${name},` : "Hello,"),
    app: `Open the ${APP_NAME.en} app to see more.`,
    questions: (email: string) => `Questions? Write to us at <a href="mailto:${email}" style="color:${BRAND}">${email}</a>.`,
    questionsText: (email: string) => `Questions? Write to us at ${email}.`,
    regards: "Kind regards,",
    team: `The ${APP_NAME.en} Team`,
    footer: `You're receiving this email because you have a ${APP_NAME.en} account.`,
    turnOff: `You can choose which of these updates you get in the notification settings of the ${APP_NAME.en} app.`,
  },
  ar: {
    hello: (name: string) => (name ? `مرحبًا ${name}،` : "مرحبًا،"),
    app: `افتح تطبيق ${APP_NAME.ar} لمعرفة المزيد.`,
    questions: (email: string) => `لديك أسئلة؟ راسلنا على <a href="mailto:${email}" style="color:${BRAND}" dir="ltr">${email}</a>.`,
    questionsText: (email: string) => `لديك أسئلة؟ راسلنا على ${email}.`,
    regards: "مع أطيب التحيات،",
    team: `فريق ${APP_NAME.ar}`,
    footer: `تصلك هذه الرسالة لأن لديك حسابًا في ${APP_NAME.ar}.`,
    turnOff: `يمكنك اختيار التحديثات التي تصلك من إعدادات الإشعارات في تطبيق ${APP_NAME.ar}.`,
  },
};

const paragraphs = (text: string, style: string) =>
  escapeHtml(text)
    .split(/\n+/)
    .filter(Boolean)
    .map((p) => `<p style="${style}">${p}</p>`)
    .join("");

export function notificationEmail(input: { to: string; name: string; content: NotificationContent; supportEmail: string; canTurnOff: boolean }): Mail {
  const c = input.content;
  const support = escapeHtml(input.supportEmail);
  const section = (lang: "en" | "ar") => {
    const t = T[lang];
    const rtl = lang === "ar";
    const align = rtl ? "right" : "left";
    const title = lang === "ar" ? c.titleAr || c.titleEn : c.titleEn;
    const body = lang === "ar" ? c.bodyAr || c.bodyEn : c.bodyEn;
    return `
    <div dir="${rtl ? "rtl" : "ltr"}" lang="${lang}" style="text-align:${align}">
      <h1 style="margin:0 0 16px;font-size:22px;color:${BRAND}">${escapeHtml(title)}</h1>
      <p style="margin:0 0 12px;font-size:15px">${t.hello(escapeHtml(input.name))}</p>
      <div style="background:#f6f8fa;border:1px solid ${LINE};border-radius:12px;padding:14px 18px;margin:0 0 18px">
        ${paragraphs(body, "margin:4px 0;font-size:15px;line-height:1.6")}
      </div>
      <p style="margin:0 0 8px;font-size:15px;line-height:1.6">${t.app}</p>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.6">${t.questions(support)}</p>
      <p style="margin:0;font-size:15px">${t.regards}</p>
      <p style="margin:2px 0 0;font-size:15px;font-weight:bold">${t.team}</p>
    </div>`;
  };
  const footer = (lang: "en" | "ar") => `${T[lang].footer}${input.canTurnOff ? ` ${T[lang].turnOff}` : ""}`;

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px 12px;background:#eef2f5;font-family:Arial,Helvetica,sans-serif;color:#13232b">
  <div style="display:none;max-height:0;overflow:hidden">${escapeHtml(c.bodyEn)}</div>
  <div style="max-width:560px;margin:0 auto">
    <div style="background:${BRAND};border-radius:14px 14px 0 0;padding:22px 28px">
      <span style="display:inline-block;width:36px;height:36px;line-height:36px;border-radius:18px;background:${ACCENT};color:#ffffff;font-weight:bold;font-size:14px;text-align:center;vertical-align:middle">${INITIALS}</span>
      <span style="color:#ffffff;font-size:18px;font-weight:bold;vertical-align:middle;margin-left:10px">${APP_NAME.en}</span>
    </div>
    <div style="background:#ffffff;border-radius:0 0 14px 14px;padding:28px">
      ${section("en")}
      <hr style="border:0;border-top:1px solid ${LINE};margin:28px 0">
      ${section("ar")}
    </div>
    <p style="margin:16px 8px 0;font-size:12px;line-height:1.5;color:${MUTED};text-align:center">${footer("en")}<br><span dir="rtl" lang="ar">${footer("ar")}</span></p>
  </div>
</body></html>`;

  const block = (lang: "en" | "ar") => {
    const t = T[lang];
    return [
      lang === "ar" ? c.titleAr || c.titleEn : c.titleEn,
      "",
      t.hello(input.name),
      "",
      lang === "ar" ? c.bodyAr || c.bodyEn : c.bodyEn,
      "",
      t.app,
      t.questionsText(input.supportEmail),
      "",
      t.regards,
      t.team,
    ].join("\n");
  };

  return {
    to: input.to,
    subject: c.titleAr && c.titleAr !== c.titleEn ? `${c.titleEn} · ${c.titleAr}` : c.titleEn,
    text: [block("en"), "", "---", "", block("ar"), "", "---", footer("en"), footer("ar")].join("\n"),
    html,
  };
}
