import type { NextRequest } from "next/server";
import { z } from "zod";
import { isIp, LEAD_KINDS, LEAD_STATUSES, MAX_ALERT_EMAILS, MAX_OFFICE_IPS, readLeadSettings, VISITS_KEEP_DAYS } from "@cleany/rules/website-leads";
import { audit } from "@/lib/audit";
import { CSV_MAX_ROWS, csvResponse } from "@/lib/csv";
import { db, queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { picturesFor } from "@/modules/attachments/attachments.service";

// Website -> Inquiries & leads (inquiries.manage): the website's contact form messages and company profile downloads
// (sent through the App API, POST /website/leads), each with the campaign it came from; the team moves each through
// new -> contacted -> closed and keeps notes. Its settings: who gets an email about a new lead, the company profile
// PDFs (English and Arabic), and the office's own connections (not counted in Visitors).
// Website -> Visitors (visitors.view): page views counted without cookies (App API POST /website/visits).

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const ipOf = (req: NextRequest) => req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "";

interface LeadRow {
  id: string;
  kind: string;
  name: string;
  email: string;
  phone: string;
  company: string;
  message: string;
  lang: string;
  status: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  referrer: string;
  page: string;
  handled_by: string | null;
  created_at: Date;
  updated_at: Date;
  notes: string;
}

const COLUMNS = `l.id, l.kind, l.name, l.email, l.phone, l.company, l.message, l.lang, l.status, l.utm_source, l.utm_medium, l.utm_campaign,
                 l.referrer, l.page, u.name AS handled_by, l.created_at, l.updated_at,
                 (SELECT count(*) FROM website_lead_notes n WHERE n.lead_id = l.id AND n.kind = 'note') AS notes`;

const present = (r: LeadRow) => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  email: r.email,
  phone: r.phone,
  company: r.company,
  message: r.message,
  lang: r.lang,
  status: r.status,
  source: { utmSource: r.utm_source, utmMedium: r.utm_medium, utmCampaign: r.utm_campaign, referrer: r.referrer, page: r.page },
  handledBy: r.handled_by,
  notes: Number(r.notes),
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
});

const listQuery = z.object({
  status: z.preprocess(blank, z.enum([...LEAD_STATUSES, "all"]).default("all")),
  kind: z.preprocess(blank, z.enum(LEAD_KINDS).optional()),
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  campaign: z.preprocess(blank, z.string().trim().max(100).optional()),
  from: z.preprocess(blank, z.string().date().optional()),
  to: z.preprocess(blank, z.string().date().optional()),
  sort: z.preprocess(blank, z.enum(["newest", "oldest"]).default("newest")),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(20)),
  format: z.preprocess(blank, z.enum(["json", "csv"]).default("json")),
});

// GET /api/v1/website-leads?status=new|contacted|closed|all&kind=inquiry|profile&q&campaign&from&to&sort=newest|oldest&page&pageSize(&format=csv)
//   -> { items, total, page, pageSize, counts: { all, new, contacted, closed }, campaigns: [..] }
export const listRoute = route(
  async ({ req }) => {
    const q = parseQuery(req, listQuery);
    const like = q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const params = [q.kind ?? null, like, q.campaign ?? null, q.from ?? null, q.to ?? null];
    const where = `l.deleted_at IS NULL AND ($1::text IS NULL OR l.kind = $1)
      AND ($2::text IS NULL OR l.name ILIKE $2 OR l.email ILIKE $2 OR l.phone ILIKE $2 OR l.company ILIKE $2 OR l.message ILIKE $2)
      AND ($3::text IS NULL OR l.utm_campaign = $3 OR l.utm_source = $3)
      AND ($4::date IS NULL OR l.created_at >= ($4::date::timestamp AT TIME ZONE 'Asia/Qatar'))
      AND ($5::date IS NULL OR l.created_at < (($5::date + 1)::timestamp AT TIME ZONE 'Asia/Qatar'))`;
    const statusSql = q.status === "all" ? "true" : "l.status = $6";
    const order = q.sort === "oldest" ? "l.created_at ASC" : "l.created_at DESC";
    if (q.format === "csv") {
      const rows = await queryRows<LeadRow>(
        `SELECT ${COLUMNS} FROM website_leads l LEFT JOIN users u ON u.id = l.handled_by WHERE ${where} AND ${statusSql} ORDER BY ${order} LIMIT ${CSV_MAX_ROWS}`,
        q.status === "all" ? params : [...params, q.status],
      );
      return csvResponse(
        `website-leads-${new Date().toISOString().slice(0, 10)}`,
        ["Received", "Kind", "Status", "Name", "Company", "Email", "Phone", "Message", "Language", "Source", "Campaign", "Medium", "From site", "Page", "Handled by"],
        rows.map((r) => [r.created_at, r.kind, r.status, r.name, r.company, r.email, r.phone, r.message, r.lang, r.utm_source, r.utm_campaign, r.utm_medium, r.referrer, r.page, r.handled_by]),
      );
    }
    const [rows, counts, campaigns] = await Promise.all([
      queryRows<LeadRow>(
        `SELECT ${COLUMNS} FROM website_leads l LEFT JOIN users u ON u.id = l.handled_by WHERE ${where} AND ${statusSql}
          ORDER BY ${order} LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`,
        q.status === "all" ? params : [...params, q.status],
      ),
      queryOne<Record<string, string>>(
        `SELECT count(*) AS all, ${LEAD_STATUSES.map((s) => `count(*) FILTER (WHERE l.status = '${s}') AS ${s}`).join(", ")} FROM website_leads l WHERE ${where}`,
        params,
      ),
      queryRows<{ c: string }>(
        `SELECT DISTINCT c FROM (SELECT utm_campaign AS c FROM website_leads WHERE deleted_at IS NULL UNION SELECT utm_source FROM website_leads WHERE deleted_at IS NULL) x WHERE c <> '' ORDER BY c LIMIT 100`,
      ),
    ]);
    const n = Object.fromEntries(["all", ...LEAD_STATUSES].map((k) => [k, Number(counts?.[k] ?? 0)]));
    return ok({ items: rows.map(present), total: n[q.status], page: q.page, pageSize: q.pageSize, counts: n, campaigns: campaigns.map((c) => c.c) });
  },
  { permission: "inquiries.manage" },
);

async function one(id: string) {
  const r = /^[0-9a-f-]{36}$/i.test(id)
    ? await queryOne<LeadRow>(`SELECT ${COLUMNS} FROM website_leads l LEFT JOIN users u ON u.id = l.handled_by WHERE l.id = $1 AND l.deleted_at IS NULL`, [id])
    : null;
  if (!r) throw new AppError("LEAD_NOT_FOUND", "This lead doesn't exist");
  const notes = await queryRows<{ id: string; kind: string; body: string; by: string | null; created_at: Date }>(
    `SELECT n.id, n.kind, n.body, u.name AS by, n.created_at FROM website_lead_notes n LEFT JOIN users u ON u.id = n.created_by WHERE n.lead_id = $1 ORDER BY n.created_at, n.id`,
    [id],
  );
  return { ...present(r), history: notes.map((n) => ({ id: Number(n.id), kind: n.kind, body: n.body, by: n.by, at: n.created_at.toISOString() })) };
}

// GET /api/v1/website-leads/:id -> the lead with its history (notes and status changes)
export const detailRoute = route<{ id: string }>(async ({ params }) => ok(await one(params.id)), { permission: "inquiries.manage" });

const patchBody = z.object({ status: z.enum(LEAD_STATUSES) });

// PATCH /api/v1/website-leads/:id { status } -> the lead (the change goes in its history)
export const updateRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, patchBody);
    const lead = await one(params.id);
    if (lead.status !== body.status) {
      await queryOne(`UPDATE website_leads SET status = $2, handled_by = $3, updated_at = now() WHERE id = $1`, [lead.id, body.status, user.id]);
      await queryOne(`INSERT INTO website_lead_notes (lead_id, kind, body, created_by) VALUES ($1, 'status', $2, $3)`, [lead.id, body.status, user.id]);
      await audit(req, user.id, { action: "website_lead.status", entityType: "website_lead", entityId: lead.id, summary: `Lead ${lead.name}: ${lead.status} -> ${body.status}` });
    }
    return ok(await one(params.id));
  },
  { permission: "inquiries.manage" },
);

const noteBody = z.object({ body: z.string().trim().min(1).max(2000) });

// POST /api/v1/website-leads/:id/notes { body } -> 201 the lead
export const noteRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, noteBody);
    const lead = await one(params.id);
    await queryOne(`INSERT INTO website_lead_notes (lead_id, kind, body, created_by) VALUES ($1, 'note', $2, $3)`, [lead.id, body.body, user.id]);
    await queryOne(`UPDATE website_leads SET handled_by = $2, updated_at = now() WHERE id = $1`, [lead.id, user.id]);
    return created(await one(params.id));
  },
  { permission: "inquiries.manage" },
);

// DELETE /api/v1/website-leads/:id -> { removed: true } (kept in the database, gone from the list: spam)
export const removeRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const lead = await one(params.id);
    await queryOne(`UPDATE website_leads SET deleted_at = now(), handled_by = $2 WHERE id = $1`, [lead.id, user.id]);
    await audit(req, user.id, { action: "website_lead.remove", entityType: "website_lead", entityId: lead.id, summary: `Lead removed: ${lead.name}` });
    return ok({ removed: true });
  },
  { permission: "inquiries.manage" },
);

// ---------------------------------------------------------------- settings

async function loadSettings(req: NextRequest) {
  const [row, profiles] = await Promise.all([
    queryOne<{ value: unknown; updated_at: Date }>(`SELECT value, updated_at FROM platform_settings WHERE key = 'website_leads'`),
    queryRows<{ id: string; lang: string }>(`SELECT id, lang FROM website_profiles ORDER BY lang DESC`),
  ]);
  const files = await picturesFor("website_profile", profiles.map((p) => p.id));
  const ip = ipOf(req);
  return {
    ...readLeadSettings(row?.value ?? null),
    /** The address this request came from: "Add this connection" adds it to officeIps */
    yourIp: isIp(ip) ? ip : null,
    /** The company profile PDFs: upload with POST /api/v1/attachments (ownerType website_profile, ownerId, purpose pdf) */
    profiles: profiles.map((p) => ({ lang: p.lang, ownerId: p.id, file: files.get(p.id)?.pdf ?? null })),
    updatedAt: row?.updated_at.toISOString() ?? null,
  };
}

// GET /api/v1/website-lead-settings -> { alertEmails, officeIps: [{ ip, label }], yourIp, profiles: [{ lang, ownerId, file }], updatedAt }
export const settingsRoute = route(async ({ req }) => ok(await loadSettings(req)), { permission: "inquiries.manage" });

const settingsBody = z.object({
  alertEmails: z.array(z.string().trim().toLowerCase().email().max(254)).max(MAX_ALERT_EMAILS),
  officeIps: z
    .array(z.object({ ip: z.string().trim().refine(isIp, "Not an IP address"), label: z.string().trim().max(60).default("") }))
    .max(MAX_OFFICE_IPS),
});

// PUT /api/v1/website-lead-settings { alertEmails, officeIps } -> the settings
export const saveSettingsRoute = route(
  async ({ req, user }) => {
    const body = await parseBody(req, settingsBody);
    const value = readLeadSettings(body);
    await queryOne(
      `INSERT INTO platform_settings (key, value, updated_by) VALUES ('website_leads', $1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by`,
      [JSON.stringify(value), user.id],
    );
    await audit(req, user.id, {
      action: "website_leads.settings",
      entityType: "settings",
      entityId: null,
      summary: `Lead alerts to ${value.alertEmails.length} address(es); ${value.officeIps.length} office connection(s) not counted`,
    });
    return ok(await loadSettings(req));
  },
  { permission: "inquiries.manage" },
);

// ---------------------------------------------------------------- visitors

const visitorsQuery = z.object({ days: z.preprocess(blank, z.coerce.number().pipe(z.union([z.literal(7), z.literal(30), z.literal(90)])).default(30)) });

// GET /api/v1/visitors?days=7|30|90 -> { days, from, to, totals: { visitors, views, leads }, previous: { visitors, views, leads },
//   byDay: [{ day, visitors, views }], pages, sources, campaigns, devices, languages: [{ key, visitors, views }] }
// A visitor: one browser on one day (no cookies), so over a period the same person on two days counts twice.
export const visitorsRoute = route(
  async ({ req }) => {
    const { days } = parseQuery(req, visitorsQuery);
    const today = `(now() AT TIME ZONE 'Asia/Qatar')::date`;
    const range = (back: number) => `day > ${today} - ${back} AND day <= ${today} - ${back - days}`;
    const cur = range(days);
    const prev = range(days * 2);
    const top = (col: string, extra = "") =>
      queryRows<{ key: string; visitors: string; views: string }>(
        `SELECT ${col} AS key, count(DISTINCT (day, visitor)) AS visitors, count(*) AS views FROM website_visits WHERE ${cur} ${extra}
          GROUP BY 1 ORDER BY 2 DESC, 3 DESC LIMIT 10`,
      );
    const totals = (where: string) =>
      queryOne<{ visitors: string; views: string }>(`SELECT count(DISTINCT (day, visitor)) AS visitors, count(*) AS views FROM website_visits WHERE ${where}`);
    const leads = (back: number) =>
      queryOne<{ n: string }>(
        `SELECT count(*) AS n FROM website_leads WHERE deleted_at IS NULL AND (created_at AT TIME ZONE 'Asia/Qatar')::date > ${today} - ${back}
           AND (created_at AT TIME ZONE 'Asia/Qatar')::date <= ${today} - ${back - days}`,
      );
    const [t, p, lt, lp, byDay, pages, sources, campaigns, devices, languages] = await Promise.all([
      totals(cur),
      totals(prev),
      leads(days),
      leads(days * 2),
      queryRows<{ day: string; visitors: string; views: string }>(
        `SELECT to_char(d, 'YYYY-MM-DD') AS day, count(DISTINCT v.visitor) AS visitors, count(v.id) AS views
           FROM generate_series(${today} - ${days - 1}, ${today}, interval '1 day') d LEFT JOIN website_visits v ON v.day = d::date
          GROUP BY d ORDER BY d`,
      ),
      top("path"),
      top("CASE WHEN referrer = '' THEN '' ELSE referrer END"),
      top("CASE WHEN utm_campaign <> '' THEN utm_source || ' / ' || utm_campaign ELSE utm_source END", "AND (utm_source <> '' OR utm_campaign <> '')"),
      top("device"),
      top("lang"),
    ]);
    const list = (rows: Array<{ key: string; visitors: string; views: string }>) => rows.map((r) => ({ key: r.key, visitors: Number(r.visitors), views: Number(r.views) }));
    return ok({
      days,
      totals: { visitors: Number(t?.visitors ?? 0), views: Number(t?.views ?? 0), leads: Number(lt?.n ?? 0) },
      previous: { visitors: Number(p?.visitors ?? 0), views: Number(p?.views ?? 0), leads: Number(lp?.n ?? 0) },
      byDay: byDay.map((r) => ({ day: r.day, visitors: Number(r.visitors), views: Number(r.views) })),
      pages: list(pages),
      sources: list(sources),
      campaigns: list(campaigns),
      devices: list(devices),
      languages: list(languages),
    });
  },
  { permission: "visitors.view" },
);

/** The job "website-visits-cleanup": page views kept 400 days */
export async function trimVisits() {
  const r = await db.query(`DELETE FROM website_visits WHERE day < (now() AT TIME ZONE 'Asia/Qatar')::date - ${VISITS_KEEP_DAYS}`);
  return { deleted: r.rowCount ?? 0 };
}

