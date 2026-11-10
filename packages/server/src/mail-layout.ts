import { escapeHtml, type Mail } from "./mailer";

// The emails partner companies get, from the Companies API and the Dashboard API alike: one message in English
// and Arabic (the reader's language first), in Cleany's look: paper background, ink text, the champagne line.

export type MailLang = "en" | "ar";

export interface MailPart {
  title: string;
  lines: string[];
  /** a 6-digit code, shown big */
  code?: string;
  /** a button */
  link?: { href: string; label: string };
  /** a quoted message from Cleany's team or the company, kept as it was written */
  quote?: string;
  foot?: string;
}

const BRAND = { en: "Cleany", ar: "كليني" };

export function bilingualMail(subject: string, to: string, parts: Record<MailLang, MailPart>, first: MailLang): Mail {
  const order: MailLang[] = first === "ar" ? ["ar", "en"] : ["en", "ar"];
  const block = (lang: MailLang) => {
    const p = parts[lang];
    const dir = lang === "ar" ? "rtl" : "ltr";
    const align = lang === "ar" ? "right" : "left";
    const quoteBorder = lang === "ar" ? "border-right" : "border-left";
    return `<div dir="${dir}" lang="${lang}" style="text-align:${align}">
      <h1 style="margin:0 0 12px;font-size:20px;color:#1E1914">${escapeHtml(p.title)}</h1>
      ${p.lines.map((l) => `<p style="margin:0 0 10px;line-height:1.6">${escapeHtml(l)}</p>`).join("")}
      ${p.quote ? `<p style="margin:12px 0;padding:10px 14px;${quoteBorder}:3px solid #C9A86A;background:#F7F2EA;line-height:1.6;white-space:pre-line">${escapeHtml(p.quote)}</p>` : ""}
      ${p.code ? `<p dir="ltr" style="margin:18px 0;font-family:Consolas,Menlo,monospace;font-size:30px;font-weight:bold;letter-spacing:8px;text-align:center;color:#1E1914">${p.code}</p>` : ""}
      ${p.link ? `<p style="margin:18px 0;text-align:center"><a href="${escapeHtml(p.link.href)}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#C9A86A;color:#1E1914;font-weight:bold;text-decoration:none">${escapeHtml(p.link.label)}</a></p>` : ""}
      ${p.foot ? `<p style="margin:0;color:#5A4F45;font-size:13px;line-height:1.6">${escapeHtml(p.foot)}</p>` : ""}
    </div>`;
  };
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#F1EBE1;font-family:Arial,Helvetica,sans-serif;color:#1E1914">
  <div style="max-width:540px;margin:0 auto;background:#FFFDF9;border-radius:16px;padding:28px;border-top:4px solid #C9A86A">
    <p style="margin:0 0 18px;font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#80612F">${BRAND.en} · ${BRAND.ar}</p>
    ${block(order[0])}
    <hr style="border:0;border-top:1px solid #E6DDD0;margin:24px 0">
    ${block(order[1])}
  </div>
</body></html>`;
  const textOf = (lang: MailLang) => {
    const p = parts[lang];
    return [
      p.title,
      "",
      ...p.lines,
      ...(p.quote ? ["", p.quote] : []),
      ...(p.code ? ["", p.code] : []),
      ...(p.link ? ["", `${p.link.label}: ${p.link.href}`] : []),
      ...(p.foot ? ["", p.foot] : []),
    ].join("\n");
  };
  return { to, subject, html, text: `${textOf(order[0])}\n\n---\n\n${textOf(order[1])}` };
}
