import { createHmac } from "node:crypto";
import { z } from "zod";
import { bilingualMail } from "@cleany/server/mail-layout";
import { readWebsiteChanges } from "@cleany/rules/website-content";
import { cleanPath, deviceOf, isBot, readLeadSettings, referrerHost, utmValue } from "@cleany/rules/website-leads";
import { env } from "@/config/env";
import { cached, ttl } from "@/lib/cache";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { sendMail } from "@/lib/mailer";
import { hitRateLimit } from "@/lib/rate-limit";
import { ok } from "@/lib/response";
import { parseBody, publicRoute } from "@/middleware/route";

// What the website (cleany.qa) reads and sends:
// - the content the team published in the dashboard (Website -> Website content), only what differs from the
//   approved design (packages/rules/src/website-content.ts), and which company profile PDFs can be downloaded;
// - a lead: a message from the contact form, or a company profile download (Website -> Inquiries & leads), with the
//   campaign it came from; the people set in the dashboard get an email;
// - a page view, counted without cookies (Website -> Visitors).

const mediaUrl = (key: string) => `${env().MEDIA_BASE_URL.replace(/\/$/, "")}/${key}`;

/** The company profile PDFs uploaded in the dashboard: lang -> address */
const profiles = () =>
  cached("website:profiles", ttl(), async () => {
    const rows = await queryRows<{ lang: "en" | "ar"; storage_key: string }>(
      `SELECT p.lang, a.storage_key FROM website_profiles p
         JOIN attachments a ON a.owner_type = 'website_profile' AND a.owner_id = p.id AND a.purpose = 'pdf' AND a.status = 'active'`,
    );
    return Object.fromEntries(rows.map((r) => [r.lang, mediaUrl(r.storage_key)])) as Partial<Record<"en" | "ar", string>>;
  });

const leadSettings = () =>
  cached("website:lead-settings", ttl(), async () =>
    readLeadSettings((await queryOne<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'website_leads'`))?.value ?? null),
  );

// GET /api/v1/website/content -> { changes: { texts, services, contact, social, partners }, publishedAt, profiles: { en, ar } }
// (nothing published: empty changes, null; profiles: true when that language's PDF can be downloaded)
export const contentRoute = publicRoute(
  async () => {
    const [row, files] = await Promise.all([
      cached("website:content", ttl(), () =>
        queryOne<{ changes: unknown; published_at: Date }>(`SELECT changes, published_at FROM website_publishes ORDER BY published_at DESC, id DESC LIMIT 1`),
      ),
      profiles(),
    ]);
    return ok({
      changes: readWebsiteChanges(row?.changes ?? null),
      publishedAt: row?.published_at.toISOString() ?? null,
      profiles: { en: !!files.en, ar: !!files.ar },
    });
  },
  { skipVersionCheck: true, skipMaintenance: true },
);

// ---------------------------------------------------------------- leads

const text = (max: number) => z.string().trim().max(max).default("");
const leadBody = z
  .object({
    kind: z.enum(["inquiry", "profile"]),
    name: z.string().trim().min(1).max(100),
    email: z.union([z.literal(""), z.string().trim().toLowerCase().email().max(254)]).default(""),
    phone: z
      .string()
      .trim()
      .max(30)
      .regex(/^[+\d\s()-]*$/)
      .default(""),
    company: text(120),
    message: text(3000),
    lang: z.enum(["en", "ar"]).default("en"),
    utm: z.object({ source: z.unknown(), medium: z.unknown(), campaign: z.unknown() }).partial().default({}),
    referrer: z.unknown().optional(),
    page: z.unknown().optional(),
    /** Hidden on the form: a bot fills it in */
    website: z.string().max(200).default(""),
  })
  .refine((b) => b.email || b.phone.replace(/\D/g, "").length >= 7, { message: "Give an email or a phone number", path: ["email"] })
  .refine((b) => b.kind !== "inquiry" || b.message.length >= 10, { message: "Write a message (10 characters or more)", path: ["message"] });

/** The team hears of a new lead by email (after it is saved; a failure is only logged) */
async function alertTeam(lead: { id: string; kind: string; name: string; email: string; phone: string; company: string; message: string; lang: string; campaign: string }) {
  const { alertEmails } = await leadSettings();
  if (!alertEmails.length) return;
  const base = env().DASHBOARD_URL.replace(/\/$/, "");
  const who = [lead.name, lead.company, lead.email, lead.phone].filter(Boolean).join(" · ");
  const en = lead.kind === "inquiry" ? `New website inquiry from ${lead.name}` : `${lead.name} downloaded the company profile`;
  const ar = lead.kind === "inquiry" ? `استفسار جديد من الموقع: ${lead.name}` : `${lead.name} حمّل ملف الشركة`;
  const lines = (l: "en" | "ar") => [who, ...(lead.message ? [lead.message] : []), ...(lead.campaign ? [`${l === "ar" ? "الحملة" : "Campaign"}: ${lead.campaign}`] : [])];
  await Promise.all(
    alertEmails.map((to) =>
      sendMail(
        bilingualMail(
          `${en} · ${ar}`,
          to,
          {
            en: { title: en, lines: lines("en"), link: { href: `${base}/en/inquiries?lead=${lead.id}`, label: "Open the lead" } },
            ar: { title: ar, lines: lines("ar"), link: { href: `${base}/ar/inquiries?lead=${lead.id}`, label: "فتح الطلب" } },
          },
          "en",
        ),
      ).catch((error) => console.error("[website lead] alert email failed", error)),
    ),
  );
}

// POST /api/v1/website/leads { kind: inquiry | profile, name, email?, phone? (one of them), company?, message (inquiry),
//   lang, utm: { source, medium, campaign }, referrer, page, website (hidden) } -> { id, downloadUrl (profile) }
// PROFILE_NOT_AVAILABLE: no profile in that language; TOO_MANY_ATTEMPTS: 5 in 10 minutes from one address
export const leadRoute = publicRoute(
  async ({ req, ip }) => {
    const body = await parseBody(req, leadBody);
    if (hitRateLimit(`website-lead:${ip}`, 5, 10 * 60_000)) throw new AppError("TOO_MANY_ATTEMPTS", "Too many messages. Please wait a few minutes and try again.");
    const files = body.kind === "profile" ? await profiles() : {};
    const downloadUrl = body.kind === "profile" ? (files[body.lang] ?? files.en ?? files.ar ?? null) : null;
    if (body.kind === "profile" && !downloadUrl) throw new AppError("PROFILE_NOT_AVAILABLE", "The company profile isn't available right now");
    // A bot: answered as if it was saved
    if (body.website) return ok({ id: null, downloadUrl });
    const utm = { source: utmValue(body.utm.source), medium: utmValue(body.utm.medium), campaign: utmValue(body.utm.campaign) };
    const row = await queryOne<{ id: string }>(
      `INSERT INTO website_leads (kind, name, email, phone, company, message, lang, utm_source, utm_medium, utm_campaign, referrer, page)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [body.kind, body.name, body.email, body.phone, body.company, body.kind === "inquiry" ? body.message : "", body.lang, utm.source, utm.medium, utm.campaign, referrerHost(body.referrer), cleanPath(body.page)],
    );
    void alertTeam({ id: row!.id, ...body, campaign: [utm.source, utm.campaign].filter(Boolean).join(" / ") });
    return ok({ id: row!.id, downloadUrl });
  },
  { skipVersionCheck: true },
);

// ---------------------------------------------------------------- visits

const visitBody = z.object({
  path: z.string().max(500),
  lang: z.enum(["en", "ar"]).catch("en"),
  referrer: z.unknown().optional(),
  utm: z.object({ source: z.unknown(), campaign: z.unknown() }).partial().default({}),
});

/** A visitor today: the address, the browser and the day, hashed with a secret (nothing kept can find the person) */
const visitorOf = (ip: string, userAgent: string, day: string) =>
  createHmac("sha256", env().JWT_SECRET).update(`visit|${day}|${ip}|${userAgent}`).digest("base64url").slice(0, 32);

// POST /api/v1/website/visits { path, lang, referrer, utm: { source, campaign } } -> { counted }
// The website sends one per page (navigator.sendBeacon, so the body may come as text/plain). Not counted: crawlers,
// the office's own connections (set in the dashboard), more than 120 a minute from one address.
export const visitRoute = publicRoute(
  async ({ req, ip, userAgent }) => {
    const body = await parseBody(req, visitBody);
    if (isBot(userAgent) || hitRateLimit(`website-visit:${ip}`, 120, 60_000)) return ok({ counted: false });
    const { officeIps } = await leadSettings();
    if (officeIps.some((o) => o.ip === ip.toLowerCase())) return ok({ counted: false });
    const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Qatar" });
    await queryOne(
      `INSERT INTO website_visits (day, visitor, path, lang, device, referrer, utm_source, utm_campaign) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [day, visitorOf(ip, userAgent ?? "", day), cleanPath(body.path), body.lang, deviceOf(userAgent), referrerHost(body.referrer), utmValue(body.utm.source), utmValue(body.utm.campaign)],
    );
    return ok({ counted: true });
  },
  { skipVersionCheck: true, skipMaintenance: true },
);

