import { z } from "zod";
import { APP_TEXT_MAX, appHomeProblem, POPUP_AHEAD, POPUP_EVERY, POPUP_MAX, POPUP_WHEN, POPUP_WHO, readAppHome } from "@cleany/rules/app-home";
import { audit } from "@/lib/audit";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { picturesFor } from "@/modules/attachments/attachments.service";

// Customer app -> Home & pop-up and Offers & news (appContent.manage): what the app's Home shows (the categories and
// their order, the next free times pop-up's rules, the Shop switches; the app reads them as GET /api/v1/app/config),
// and the offers, news and tips behind the app's bell, each with a picture (POST /api/v1/attachments, ownerType
// app_update, purpose photo), an optional link and the days it shows.

// ---------------------------------------------------------------- Home & pop-up

async function categories() {
  return queryRows<{ key: string; name_en: string; name_ar: string; is_active: boolean }>(`SELECT key, name_en, name_ar, is_active FROM service_categories ORDER BY sort_order, name_en`);
}

async function loadHome() {
  const [cats, saved] = await Promise.all([categories(), queryOne<{ value: unknown; updated_at: Date }>(`SELECT value, updated_at FROM platform_settings WHERE key = 'app_home'`)]);
  return {
    home: readAppHome(saved?.value ?? null, cats.map((c) => c.key)),
    categories: cats.map((c) => ({ key: c.key, nameEn: c.name_en, nameAr: c.name_ar, active: c.is_active })),
    updatedAt: saved?.updated_at.toISOString() ?? null,
  };
}

// GET /api/v1/app-home -> { home: { categories: [{ key, visible }], nextAvailable, shop }, categories (names), updatedAt }
export const homeRoute = route(async () => ok(await loadHome()), { permission: "appContent.manage" });

const homeBody = z.object({
  categories: z.array(z.object({ key: z.string().trim().min(1).max(60), visible: z.boolean() })).max(50),
  nextAvailable: z.object({
    enabled: z.boolean(),
    when: z.enum(POPUP_WHEN),
    who: z.enum(POPUP_WHO),
    everyDays: z.union([z.literal(POPUP_EVERY[0]), z.literal(POPUP_EVERY[1]), z.literal(POPUP_EVERY[2])]),
    aheadDays: z.union([z.literal(POPUP_AHEAD[0]), z.literal(POPUP_AHEAD[1]), z.literal(POPUP_AHEAD[2])]),
    /** How many free times the pop-up shows (2, 3, 4 or 6; 4 when left out) */
    max: z.coerce.number().refine((n) => (POPUP_MAX as readonly number[]).includes(n), "2, 3, 4 or 6").optional(),
  }),
  shop: z.object({ enabled: z.boolean(), homeBanner: z.boolean() }),
  /** Home's brand line and the welcome texts, Cleany Mart's title and introduction (each left out: kept as it is; empty: the default) */
  texts: z
    .object(
      Object.fromEntries(
        Object.entries(APP_TEXT_MAX).map(([k, max]) => [k, z.object({ en: z.string().trim().max(max), ar: z.string().trim().max(max) })]),
      ) as Record<keyof typeof APP_TEXT_MAX, z.ZodObject<{ en: z.ZodString; ar: z.ZodString }>>,
    )
    .partial()
    .optional(),
});

// PUT /api/v1/app-home { categories: [{ key, visible }] in their order, nextAvailable, shop, texts? } -> the settings (NO_CATEGORY: none visible)
export const saveHomeRoute = route(
  async ({ req, user }) => {
    const body = await parseBody(req, homeBody);
    const cats = await categories();
    const before = await queryOne<{ value: Record<string, unknown> | null }>(`SELECT value FROM platform_settings WHERE key = 'app_home'`);
    const home = readAppHome({ ...body, texts: { ...(before?.value?.texts ?? {}), ...(body.texts ?? {}) } }, cats.map((c) => c.key));
    if (appHomeProblem(home)) throw new AppError("NO_CATEGORY", "Show at least one category on Home");
    await queryOne(
      `INSERT INTO platform_settings (key, value, updated_by) VALUES ('app_home', $1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by`,
      [JSON.stringify(home), user.id],
    );
    await audit(req, user.id, {
      action: "app_home.update",
      entityType: "settings",
      entityId: null,
      summary: `Home: ${home.categories.filter((c) => c.visible).length} categories shown; pop-up ${home.nextAvailable.enabled ? `on (${home.nextAvailable.when}, ${home.nextAvailable.who}, every ${home.nextAvailable.everyDays} d, ${home.nextAvailable.aheadDays} d ahead)` : "off"}; shop ${home.shop.enabled ? "on" : "off"}`,
    });
    return ok(await loadHome());
  },
  { permission: "appContent.manage" },
);

// ---------------------------------------------------------------- Offers & news

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const KINDS = ["offer", "news", "tip"] as const;

interface UpdateRow {
  id: string;
  kind: string;
  title_en: string;
  title_ar: string;
  body_en: string;
  body_ar: string;
  link_kind: string;
  link_value: string | null;
  starts_at: Date;
  ends_at: Date | null;
  status: string;
  pinned: boolean;
  button_en: string;
  button_ar: string;
  company_id: string | null;
  company_en: string | null;
  company_ar: string | null;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
}

const COLUMNS = `u.id, u.kind, u.title_en, u.title_ar, u.body_en, u.body_ar, u.link_kind, u.link_value, u.starts_at, u.ends_at, u.status, u.pinned,
                 u.button_en, u.button_ar, u.company_id, co.name_en AS company_en, co.name_ar AS company_ar,
                 us.name AS created_by, u.created_at, u.updated_at`;
const FROM = `app_updates u LEFT JOIN users us ON us.id = u.created_by LEFT JOIN companies co ON co.id = u.company_id`;

/** Where it stands for customers: a draft, published to come, showing now, or ended */
const stage = (r: UpdateRow, now = new Date()) =>
  r.status === "draft" ? "draft" : r.starts_at > now ? "scheduled" : r.ends_at && r.ends_at <= now ? "ended" : "live";

async function present(rows: UpdateRow[]) {
  const pics = await picturesFor("app_update", rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    titleEn: r.title_en,
    titleAr: r.title_ar,
    bodyEn: r.body_en,
    bodyAr: r.body_ar,
    link: r.link_kind === "none" ? null : { kind: r.link_kind, value: r.link_value },
    /** The button's words in the app (empty: the app's own, e.g. "Book now") */
    buttonEn: r.button_en,
    buttonAr: r.button_ar,
    /** The company the offer is from (its "Book now" books with it) */
    company: r.company_id ? { id: r.company_id, nameEn: r.company_en ?? "", nameAr: r.company_ar ?? "" } : null,
    startsAt: r.starts_at.toISOString(),
    endsAt: r.ends_at?.toISOString() ?? null,
    status: r.status,
    stage: stage(r),
    pinned: r.pinned,
    photo: pics.get(r.id)?.photo ?? null,
    createdBy: r.created_by,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  }));
}

const listQuery = z.object({
  stage: z.preprocess(blank, z.enum(["draft", "scheduled", "live", "ended", "all"]).default("all")),
  kind: z.preprocess(blank, z.enum(KINDS).optional()),
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(20)),
});

const STAGE_SQL = {
  all: "true",
  draft: "u.status = 'draft'",
  scheduled: "u.status = 'published' AND u.starts_at > now()",
  live: "u.status = 'published' AND u.starts_at <= now() AND (u.ends_at IS NULL OR u.ends_at > now())",
  ended: "u.status = 'published' AND u.ends_at IS NOT NULL AND u.ends_at <= now()",
} as const;

// GET /api/v1/app-updates?stage=draft|scheduled|live|ended|all&kind&q&page&pageSize -> { items, total, page, pageSize, counts }
export const listRoute = route(
  async ({ req }) => {
    const q = parseQuery(req, listQuery);
    const like = q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const where = `u.deleted_at IS NULL AND ($1::text IS NULL OR u.kind = $1) AND ($2::text IS NULL OR u.title_en ILIKE $2 OR u.title_ar ILIKE $2)`;
    const [rows, counts] = await Promise.all([
      queryRows<UpdateRow>(
        `SELECT ${COLUMNS} FROM ${FROM}
          WHERE ${where} AND ${STAGE_SQL[q.stage]} ORDER BY u.pinned DESC, u.starts_at DESC, u.created_at DESC LIMIT $3 OFFSET $4`,
        [q.kind ?? null, like, q.pageSize, (q.page - 1) * q.pageSize],
      ),
      queryOne<Record<keyof typeof STAGE_SQL, string>>(
        `SELECT ${Object.entries(STAGE_SQL).map(([k, s]) => `count(*) FILTER (WHERE ${s}) AS ${k}`).join(", ")} FROM app_updates u WHERE ${where}`,
        [q.kind ?? null, like],
      ),
    ]);
    const n = Object.fromEntries(Object.keys(STAGE_SQL).map((k) => [k, Number(counts?.[k as keyof typeof STAGE_SQL] ?? 0)])) as Record<keyof typeof STAGE_SQL, number>;
    return ok({ items: await present(rows), total: n[q.stage], page: q.page, pageSize: q.pageSize, counts: n });
  },
  { permission: "appContent.manage" },
);

const text = (max: number) => z.string().trim().max(max);
const updateFields = {
  kind: z.enum(KINDS),
  titleEn: text(120).min(1, "Write the English title"),
  titleAr: text(120).default(""),
  bodyEn: text(2000).default(""),
  bodyAr: text(2000).default(""),
  /** A category's page or booking it ("book"; both: its key), a company (its id) or a web address; null: no link */
  link: z
    .object({ kind: z.enum(["category", "book", "company", "url"]), value: text(500).min(1) })
    .nullable()
    .default(null),
  /** The button's words (empty: the app's own) */
  buttonEn: text(30).default(""),
  buttonAr: text(30).default(""),
  /** The company the offer is from, for a category or "Book now" link */
  companyId: z.string().uuid().nullable().default(null),
  startsAt: z.string().datetime({ offset: true }).optional(),
  endsAt: z.string().datetime({ offset: true }).nullable().optional(),
  status: z.enum(["draft", "published"]).default("draft"),
  pinned: z.boolean().default(false),
};
const createBody = z.object(updateFields);
const patchBody = z.object(updateFields).partial();

async function checkLink(link: { kind: string; value: string } | null | undefined) {
  if (!link) return;
  if ((link.kind === "category" || link.kind === "book") && !(await queryOne(`SELECT 1 FROM service_categories WHERE key = $1`, [link.value])))
    throw new AppError("LINK_NOT_FOUND", "This category doesn't exist");
  if (link.kind === "company" && !(/^[0-9a-f-]{36}$/i.test(link.value) && (await queryOne(`SELECT 1 FROM companies WHERE id = $1 AND deleted_at IS NULL`, [link.value]))))
    throw new AppError("LINK_NOT_FOUND", "This company doesn't exist");
  if (link.kind === "url" && !/^https:\/\/[^\s]+$/i.test(link.value)) throw new AppError("LINK_NOT_FOUND", "Use a web address starting with https://");
}

async function one(id: string) {
  const r = /^[0-9a-f-]{36}$/i.test(id) ? await queryOne<UpdateRow>(`SELECT ${COLUMNS} FROM ${FROM} WHERE u.id = $1 AND u.deleted_at IS NULL`, [id]) : null;
  if (!r) throw new AppError("UPDATE_NOT_FOUND", "This item doesn't exist");
  return (await present([r]))[0];
}

// GET /api/v1/app-updates/:id -> the item
export const detailRoute = route<{ id: string }>(async ({ params }) => ok(await one(params.id)), { permission: "appContent.manage" });

/** The company an offer is from: one that's still there, for a category or "Book now" link only */
async function checkCompany(companyId: string | null | undefined, link: { kind: string } | null | undefined) {
  if (!companyId) return;
  if (link?.kind !== "category" && link?.kind !== "book") throw new AppError("VALIDATION_ERROR", "Choose the company with a category or Book now link");
  if (!(await queryOne(`SELECT 1 FROM companies WHERE id = $1 AND deleted_at IS NULL`, [companyId]))) throw new AppError("LINK_NOT_FOUND", "This company doesn't exist");
}

// POST /api/v1/app-updates { kind, titleEn, titleAr?, bodyEn?, bodyAr?, link?, buttonEn?, buttonAr?, companyId?, startsAt?, endsAt?, status?, pinned? } -> 201 the item
export const createRoute = route(
  async ({ req, user }) => {
    const b = await parseBody(req, createBody);
    await checkLink(b.link);
    await checkCompany(b.companyId, b.link);
    if (b.endsAt && Date.parse(b.endsAt) <= Date.parse(b.startsAt ?? new Date().toISOString())) throw new AppError("BAD_DATES", "The end must be after the start");
    const row = await queryOne<{ id: string }>(
      `INSERT INTO app_updates (kind, title_en, title_ar, body_en, body_ar, link_kind, link_value, starts_at, ends_at, status, pinned, created_by, button_en, button_ar, company_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::timestamptz, now()), $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
      [b.kind, b.titleEn, b.titleAr, b.bodyEn, b.bodyAr, b.link?.kind ?? "none", b.link?.value ?? null, b.startsAt ?? null, b.endsAt ?? null, b.status, b.pinned, user.id, b.buttonEn, b.buttonAr, b.companyId],
    );
    await audit(req, user.id, { action: "app_update.create", entityType: "app_update", entityId: row!.id, summary: `${b.kind}: ${b.titleEn} (${b.status})` });
    return created(await one(row!.id));
  },
  { permission: "appContent.manage" },
);

// PATCH /api/v1/app-updates/:id { any of the fields } -> the item
export const updateRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, patchBody);
    const cur = await one(params.id);
    if (b.link !== undefined) await checkLink(b.link);
    // A company stays with a category or Book now link only
    const link = b.link === undefined ? cur.link : b.link;
    const companyId = b.companyId === undefined ? (cur.company?.id ?? null) : b.companyId;
    if (b.companyId !== undefined) await checkCompany(b.companyId, link);
    const keepCompany = link?.kind === "category" || link?.kind === "book" ? companyId : null;
    const starts = b.startsAt ?? cur.startsAt;
    const ends = b.endsAt === undefined ? cur.endsAt : b.endsAt;
    if (ends && Date.parse(ends) <= Date.parse(starts)) throw new AppError("BAD_DATES", "The end must be after the start");
    const cols: Array<[string, unknown]> = [
      ["kind", b.kind],
      ["title_en", b.titleEn],
      ["title_ar", b.titleAr],
      ["body_en", b.bodyEn],
      ["body_ar", b.bodyAr],
      ["starts_at", b.startsAt],
      ["ends_at", b.endsAt],
      ["status", b.status],
      ["pinned", b.pinned],
      ["button_en", b.buttonEn],
      ["button_ar", b.buttonAr],
      ["company_id", keepCompany !== (cur.company?.id ?? null) ? keepCompany : undefined],
    ];
    if (b.link !== undefined) cols.push(["link_kind", b.link?.kind ?? "none"], ["link_value", b.link?.value ?? null]);
    const set = cols.filter(([, v]) => v !== undefined);
    if (set.length) await queryOne(`UPDATE app_updates SET ${set.map(([c], i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`, [cur.id, ...set.map(([, v]) => v)]);
    await audit(req, user.id, { action: "app_update.update", entityType: "app_update", entityId: cur.id, summary: `${b.titleEn ?? cur.titleEn}${b.status ? ` (${b.status})` : ""}` });
    return ok(await one(cur.id));
  },
  { permission: "appContent.manage" },
);

// DELETE /api/v1/app-updates/:id -> { ok } (gone from the app at once; kept in the database)
export const removeRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const cur = await one(params.id);
    await queryOne(`UPDATE app_updates SET deleted_at = now() WHERE id = $1`, [cur.id]);
    await audit(req, user.id, { action: "app_update.delete", entityType: "app_update", entityId: cur.id, summary: cur.titleEn });
    return ok({ ok: true });
  },
  { permission: "appContent.manage" },
);
