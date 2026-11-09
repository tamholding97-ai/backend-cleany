import nodemailer from "nodemailer";
import { z } from "zod";

// POST /api/contact  { name, email, phone?, message, locale, website (hidden: bots) }
// Emails the message to CONTACT_TO (reply goes straight to the sender). Without SMTP_HOST it's written
// to the server log instead, so the form works while developing. 5 messages per 10 minutes per address.

const body = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().max(30).optional().default(""),
  message: z.string().trim().min(10).max(3000),
  locale: z.enum(["en", "ar"]).optional().default("en"),
  website: z.string().optional().default(""),
});

const hits = new Map();
function tooMany(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 10 * 60_000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) for (const [k, list] of hits) if (list.every((t) => now - t > 10 * 60_000)) hits.delete(k);
  return recent.length > 5;
}

const json = (data, status = 200) => Response.json(data, { status });
const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export async function POST(req) {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  if (tooMany(ip)) return json({ success: false, code: "TOO_MANY_REQUESTS" }, 429);
  let parsed;
  try {
    parsed = body.safeParse(await req.json());
  } catch {
    return json({ success: false, code: "INVALID_REQUEST" }, 400);
  }
  if (!parsed.success) return json({ success: false, code: "VALIDATION_ERROR" }, 400);
  const m = parsed.data;
  // The hidden field was filled in: a bot. Answer as if it was sent.
  if (m.website) return json({ success: true });

  const subject = `Website message from ${m.name}`;
  const text = `${m.message}\n\n— ${m.name}\n${m.email}${m.phone ? `\n${m.phone}` : ""}\n(${m.locale === "ar" ? "Arabic" : "English"} website)`;
  const html = `<p style="white-space:pre-line">${escape(m.message)}</p><hr><p>${escape(m.name)}<br><a href="mailto:${escape(m.email)}">${escape(m.email)}</a>${m.phone ? `<br>${escape(m.phone)}` : ""}</p>`;

  if (!process.env.SMTP_HOST) {
    console.log(`[contact] SMTP_HOST isn't set; the message would go to ${process.env.CONTACT_TO || "(CONTACT_TO not set)"}:\n${subject}\n${text}`);
    return json({ success: true });
  }
  try {
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === "true",
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
    await transport.sendMail({ from: process.env.MAIL_FROM, to: process.env.CONTACT_TO, replyTo: `${m.name} <${m.email}>`, subject, text, html });
    return json({ success: true });
  } catch (error) {
    console.error("[contact] the message couldn't be sent:", error.message);
    return json({ success: false, code: "SEND_FAILED" }, 500);
  }
}
