import { z } from "zod";
import { byChangeField, CHANGE_AREA_ACTIONS, CHANGE_AREAS, changeActionText, changeArea, changeField, CLEANY_ACTOR, SYSTEM_ACTOR } from "@cleany/rules/change-log";
import type { Queryable } from "./db";
import { CLEANY_COMPANY_SQL, shopSettings } from "./shop";

// The change log (Cleany Mart, delivery 7, part 4; docs/mart/README.md "The change log"): every change on a shop's side
// (products, prices, stock, categories, branches, the shop's profile and delivery settings, logins and roles, team
// members and drivers), who made it (a company login, Cleany's team, a team member) and each field before and after,
// kept in the audit log with the company and shop it's about. Writing: take a snapshot before, make the change, then
// `logChange` with the snapshot after (the fields that differ are kept). Reading: `readChangeLog`, the company's (its
// owner and managers: Cleany's team's changes to the shop as "Cleany") or Cleany's team's (everything about a company).
// The words: @cleany/rules/change-log.

/** A thing as the log compares it: its fields (camelCase, as @cleany/rules/change-log names them), and `_` keys for its company, shop and name */
export type Snapshot = Record<string, unknown> & { _company?: string | null; _store?: string | null; _name?: string | null };
export type SnapshotType = "shop_product" | "shop_category" | "shop_subcategory" | "shop_branch" | "shop_store" | "shop_settings" | "company_user" | "staff";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A shop's company: its own, or Cleany's for Cleany's own shop */
const STORE_COMPANY = (s: string) => `COALESCE(${s}.company_id, ${CLEANY_COMPANY_SQL})`;
const NAMES = (t: string) => `json_build_object('en', ${t}.name_en, 'ar', NULLIF(${t}.name_ar, ''))`;

const SNAPSHOT_SQL: Record<Exclude<SnapshotType, "shop_settings">, string> = {
  shop_product: `
    SELECT p.store_key AS "_store", ${STORE_COMPANY("s")} AS "_company", concat_ws(' · ', p.name_en, NULLIF(p.size_en, '')) AS "_name",
           p.name_en AS "nameEn", NULLIF(p.name_ar, '') AS "nameAr", NULLIF(p.size_en, '') AS "sizeEn", NULLIF(p.size_ar, '') AS "sizeAr",
           p.price::float AS price, p.was_price::float AS "wasPrice",
           CASE WHEN p.offer_buy IS NULL THEN NULL ELSE jsonb_build_object('buy', p.offer_buy, 'get', p.offer_get,
             'from', to_char(p.offer_from, 'YYYY-MM-DD'), 'to', to_char(p.offer_to, 'YYYY-MM-DD')) END AS offer,
           ${NAMES("c")} AS category,
           CASE WHEN sc.id IS NULL THEN NULL ELSE ${NAMES("sc")} END AS subcategory,
           NULLIF(p.sku, '') AS sku, NULLIF(p.barcode, '') AS barcode, NULLIF(p.brand_en, '') AS "brandEn", NULLIF(p.brand_ar, '') AS "brandAr", p.unit,
           NULLIF(p.sds_url, '') AS "sdsUrl", p.max_per_order AS "maxPerOrder", p.low_stock AS "lowStock", p.best_seller AS "bestSeller",
           p.sort_order AS "sortOrder", p.is_active AS active, NULLIF(p.desc_en, '') AS "descEn", NULLIF(p.desc_ar, '') AS "descAr",
           NULLIF(p.how_en, '') AS "howEn", NULLIF(p.how_ar, '') AS "howAr", NULLIF(p.warning_en, '') AS "warningEn",
           NULLIF(p.warning_ar, '') AS "warningAr", NULLIF(p.search_words, '') AS "searchWords", p.review_status AS review,
           NULLIF(p.review_note, '') AS "reviewNote", p.cleany_hidden AS "cleanyHidden", NULLIF(p.hidden_note, '') AS "hiddenNote"
      FROM shop_products p JOIN shop_stores s ON s.key = p.store_key
      LEFT JOIN shop_categories c ON c.store_key = p.store_key AND c.key = p.category_key
      LEFT JOIN shop_subcategories sc ON sc.id = p.subcategory_id
     WHERE p.id = $1`,
  shop_category: `
    SELECT c.store_key AS "_store", ${STORE_COMPANY("s")} AS "_company", c.name_en AS "_name",
           c.name_en AS "nameEn", NULLIF(c.name_ar, '') AS "nameAr", NULLIF(c.desc_en, '') AS "descEn", NULLIF(c.desc_ar, '') AS "descAr",
           c.icon, c.tint, c.sort_order AS "sortOrder", c.is_active AS active, c.cleany_hidden AS "cleanyHidden", NULLIF(c.hidden_note, '') AS "hiddenNote"
      FROM shop_categories c JOIN shop_stores s ON s.key = c.store_key
     WHERE c.id = $1`,
  shop_subcategory: `
    SELECT sc.store_key AS "_store", ${STORE_COMPANY("s")} AS "_company", sc.name_en AS "_name",
           sc.name_en AS "nameEn", NULLIF(sc.name_ar, '') AS "nameAr", ${NAMES("c")} AS category, sc.sort_order AS "sortOrder", sc.is_active AS active
      FROM shop_subcategories sc JOIN shop_stores s ON s.key = sc.store_key
      LEFT JOIN shop_categories c ON c.store_key = sc.store_key AND c.key = sc.category_key
     WHERE sc.id = $1`,
  shop_branch: `
    SELECT b.store_key AS "_store", ${STORE_COMPANY("s")} AS "_company", b.name_en AS "_name",
           b.name_en AS "nameEn", NULLIF(b.name_ar, '') AS "nameAr",
           CASE WHEN a.key IS NULL THEN NULL ELSE json_build_object('en', a.name_en, 'ar', NULLIF(a.name_ar, '')) END AS area,
           NULLIF(b.address, '') AS address,
           CASE WHEN b.lat IS NULL THEN NULL ELSE concat(round(b.lat, 5), ', ', round(b.lng, 5)) END AS location,
           NULLIF(b.phone, '') AS phone,
           COALESCE((SELECT json_agg(json_build_object('en', z.name_en, 'ar', NULLIF(z.name_ar, '')) ORDER BY z.name_en)
                       FROM service_areas z WHERE z.key = ANY(b.zones)), '[]') AS zones,
           b.radius_km::float AS "radiusKm", to_char(b.opens_at, 'HH24:MI') AS "opensAt", to_char(b.closes_at, 'HH24:MI') AS "closesAt",
           b.prep_minutes AS "prepMinutes", b.large_from_items AS "largeFromItems", b.large_extra_minutes AS "largeExtraMinutes",
           b.is_main AS main, b.sort_order AS "sortOrder", b.is_active AS active
      FROM shop_branches b JOIN shop_stores s ON s.key = b.store_key
      LEFT JOIN service_areas a ON a.key = b.area_key
     WHERE b.id = $1`,
  shop_store: `
    SELECT s.key AS "_store", ${STORE_COMPANY("s")} AS "_company", s.name_en AS "_name",
           s.name_en AS "nameEn", NULLIF(s.name_ar, '') AS "nameAr", NULLIF(s.tagline_en, '') AS "taglineEn", NULLIF(s.tagline_ar, '') AS "taglineAr",
           NULLIF(s.promo_en, '') AS "promoEn", NULLIF(s.promo_ar, '') AS "promoAr", s.tags_en AS "tagsEn", s.tags_ar AS "tagsAr",
           s.eta_min AS "etaMin", s.eta_max AS "etaMax", s.min_order::float AS "minOrder",
           to_char(s.opens_at, 'HH24:MI') AS "opensAt", to_char(s.closes_at, 'HH24:MI') AS "closesAt",
           s.status, NULLIF(s.status_reason, '') AS "statusReason", s.commission_pct::float AS "commissionPct", s.sort_order AS "sortOrder",
           s.review_products AS "reviewProducts", s.big_brand AS "bigBrand"
      FROM shop_stores s
     WHERE s.key = $1`,
  company_user: `
    SELECT u.company_id AS "_company", NULL AS "_store", concat_ws(' · ', u.name, u.email) AS "_name",
           u.name, u.email, u.role, u.status,
           COALESCE((SELECT json_agg(${NAMES("b")} ORDER BY b.name_en) FROM shop_branches b WHERE b.id = ANY(u.branch_ids)), '[]') AS branches
      FROM company_users u
     WHERE u.id = $1`,
  staff: `
    SELECT m.company_id AS "_company", NULL AS "_store", m.name AS "_name",
           m.name, NULLIF(m.name_ar, '') AS "nameAr", NULLIF(m.phone, '') AS phone, NULLIF(m.job_title, '') AS "jobTitle",
           NULLIF(m.job_title_ar, '') AS "jobTitleAr",
           COALESCE((SELECT json_agg(${NAMES("t")} ORDER BY t.name_en, t.key) FROM service_types t WHERE t.key = ANY(m.skills)), '[]') AS skills,
           CASE WHEN m.shift ? 'from' THEN jsonb_build_object('days', COALESCE(m.shift -> 'days', '[]'::jsonb), 'from', m.shift ->> 'from', 'to', m.shift ->> 'to') END AS shift,
           ARRAY(SELECT to_char(d, 'YYYY-MM-DD') FROM unnest(m.days_off) d ORDER BY d) AS "daysOff", m.status, NULLIF(m.notes, '') AS notes, m.login_enabled AS "teamApp",
           m.qatar_since AS "qatarSince", NULLIF(m.last_job, '') AS "lastJob",
           m.is_driver AS "isDriver", m.vehicle, NULLIF(m.plate, '') AS plate, NULLIF(m.licence_no, '') AS "licenceNo",
           to_char(m.licence_expiry, 'YYYY-MM-DD') AS "licenceExpiry",
           COALESCE((SELECT json_agg(${NAMES("b")} ORDER BY b.name_en) FROM shop_branches b WHERE b.id = ANY(m.driver_branch_ids)), '[]') AS branches,
           m.available
      FROM company_staff m
     WHERE m.id = $1`,
};

/** A thing as it is now (null: there's none) */
export async function snapshot(q: Queryable, type: SnapshotType, id: string | null | undefined): Promise<Snapshot | null> {
  if (!id) return null;
  if (type === "shop_settings") {
    const { rows } = await q.query<{ company: string | null; name: string }>(`SELECT ${STORE_COMPANY("s")} AS company, s.name_en AS name FROM shop_stores s WHERE s.key = $1`, [id]);
    if (!rows[0]) return null;
    return { _store: id, _company: rows[0].company, _name: rows[0].name, ...(await shopSettings(q, id)) };
  }
  if (type !== "shop_store" && !UUID.test(id)) return null;
  const { rows } = await q.query<Snapshot>(SNAPSHOT_SQL[type], [id]);
  return rows[0] ?? null;
}

/** Many products at once (an import's before), by id */
export async function productSnapshots(q: Queryable, ids: string[]): Promise<Map<string, Snapshot>> {
  const out = new Map<string, Snapshot>();
  if (!ids.length) return out;
  const sql = SNAPSHOT_SQL.shop_product.replace("SELECT p.store_key", `SELECT p.id::text AS "_id", p.store_key`).replace("WHERE p.id = $1", "WHERE p.id = ANY($1::uuid[])");
  const { rows } = await q.query<Snapshot & { _id: string }>(sql, [ids]);
  for (const { _id, ...r } of rows) out.set(_id, r);
  return out;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const empty = (v: unknown) => v === null || v === undefined || v === "" || v === false || (Array.isArray(v) && !v.length);

/**
 * { field: [before, after] } for the fields that differ (`_` keys aside). Added (no before): the fields it has (not the
 * empty ones); removed (no after): none, its name says it.
 */
export function diffSnapshots(before: Snapshot | null | undefined, after: Snapshot | null | undefined): Record<string, [unknown, unknown]> | null {
  const out: Record<string, [unknown, unknown]> = {};
  if (!after) return null;
  for (const [k, v] of Object.entries(after)) {
    if (k.startsWith("_")) continue;
    if (!before) {
      if (!empty(v) && k !== "sortOrder" && k !== "review" && k !== "status") out[k] = [null, v];
    } else if (!same(before[k], v)) out[k] = [before[k] ?? null, v ?? null];
  }
  return Object.keys(out).length ? out : null;
}

export interface ChangeActor {
  /** user: Cleany's team (the dashboard) · company_user: a company login · staff: a team member (the Team app) · system */
  type: "user" | "company_user" | "staff" | "system";
  id: string | null;
  name?: string | null;
}

export interface ChangeInput {
  /** "<what>.<verb>": shop_product.update, company_user.invite… (@cleany/rules/change-log names them) */
  action: string;
  entityType: string;
  entityId: string | null;
  /** The thing's name, kept if it's renamed later (by default the snapshot's) */
  summary?: string | null;
  before?: Snapshot | null;
  after?: Snapshot | null;
  /** The thing, for its name, company and shop only (a photo changed: nothing to compare) */
  subject?: Snapshot | null;
  /** Said once, without a before (a stock change's reason and note): shown as "Reason: Damaged" */
  facts?: Record<string, unknown>;
  /** Worked out already (instead of before and after) */
  changes?: Record<string, [unknown, unknown]> | null;
  /** The company and shop (by default the snapshot's) */
  companyId?: string | null;
  storeKey?: string | null;
}

/** The request's address and browser, for the entry (no request: none) */
export interface ChangeRequest {
  headers: { get(name: string): string | null };
}

/**
 * Writes an entry (never throws: a failed entry is logged, the change stands). An edit that changed nothing isn't
 * written. Never passwords, tokens or codes in it.
 */
export async function logChange(q: Queryable, actor: ChangeActor, input: ChangeInput, req?: ChangeRequest | null) {
  try {
    const snap = input.after ?? input.before ?? input.subject ?? null;
    const changes: Record<string, [unknown, unknown]> = { ...(input.changes ?? diffSnapshots(input.before, input.after) ?? {}) };
    for (const [k, v] of Object.entries(input.facts ?? {})) if (!empty(v)) changes[k] = [null, v];
    const edit = /\.(update|driver)$/.test(input.action);
    if (edit && !Object.keys(changes).length) return;
    await q.query(
      `INSERT INTO audit_log (user_id, actor_type, company_user_id, staff_id, actor_name, action, entity_type, entity_id, summary, changes, company_id, store_key, ip, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        actor.type === "user" ? actor.id : null,
        actor.type,
        actor.type === "company_user" ? actor.id : null,
        actor.type === "staff" ? actor.id : null,
        actor.name?.slice(0, 160) ?? null,
        input.action,
        input.entityType,
        input.entityId,
        (input.summary ?? snap?._name ?? null)?.slice(0, 300) ?? null,
        Object.keys(changes).length ? JSON.stringify(changes) : null,
        input.companyId ?? snap?._company ?? null,
        input.storeKey ?? snap?._store ?? null,
        req?.headers.get("x-forwarded-for")?.split(",")[0].trim() || req?.headers.get("x-real-ip") || null,
        req?.headers.get("user-agent")?.slice(0, 500) ?? null,
      ],
    );
  } catch (error) {
    console.error("[change-log] could not write the entry:", (error as Error).message, input.action);
  }
}

/**
 * The company and shop an entry of Cleany's team is about, from what it names (the Dashboard API's audit log): a shop,
 * its products, categories, branches and delivery settings, a company, its services, wallet rows, a shop order or return
 */
export async function changeOwner(q: Queryable, entityType: string | null | undefined, entityId: string | null | undefined, action: string) {
  const one = async (sql: string, id: string) => (await q.query<{ company_id: string | null; store_key: string | null }>(sql, [id])).rows[0] ?? null;
  const byStore = (from: string, where: string) =>
    `SELECT ${STORE_COMPANY("s")} AS company_id, s.key AS store_key FROM ${from} JOIN shop_stores s ON s.key = x.store_key WHERE ${where}`;
  try {
    if (action.startsWith("shop_settings.") && !entityId) {
      return one(`SELECT ${CLEANY_COMPANY_SQL} AS company_id, 'cleany' AS store_key WHERE $1::text IS NOT NULL`, "cleany");
    }
    if (!entityType || !entityId) return null;
    switch (entityType) {
      case "company":
        return UUID.test(entityId) ? one(`SELECT id AS company_id, NULL AS store_key FROM companies WHERE id = $1`, entityId) : null;
      case "shop_store":
        return one(`SELECT ${STORE_COMPANY("s")} AS company_id, s.key AS store_key FROM shop_stores s WHERE s.key = $1`, entityId);
      case "shop_product":
      case "shop_category":
      case "shop_subcategory":
      case "shop_branch": {
        if (!UUID.test(entityId)) return null;
        const table = { shop_product: "shop_products", shop_category: "shop_categories", shop_subcategory: "shop_subcategories", shop_branch: "shop_branches" }[entityType];
        return one(byStore(`${table} x`, "x.id = $1"), entityId);
      }
      case "shop_order":
        return UUID.test(entityId) ? one(byStore("shop_orders x", "x.id = $1"), entityId) : null;
      case "shop_return":
        return UUID.test(entityId) ? one(byStore("shop_returns r JOIN shop_orders x ON x.id = r.order_id", "r.id = $1"), entityId) : null;
      case "company_service":
        return UUID.test(entityId) ? one(`SELECT company_id, NULL AS store_key FROM company_services WHERE id = $1`, entityId) : null;
      case "wallet_tx":
        return UUID.test(entityId) ? one(`SELECT company_id, NULL AS store_key FROM wallet_tx WHERE id = $1`, entityId) : null;
      default:
        return null;
    }
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- reading

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const changeLogQuery = z.object({
  /** Words in the entry: the thing's name, who, the action */
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  /** products · stock · categories · branches · shop · logins · team */
  area: z.preprocess(blank, z.enum(CHANGE_AREAS).optional()),
  /** Who: a login's or a team member's id, or `cleany` (Cleany's team) */
  by: z.preprocess(blank, z.union([z.literal("cleany"), z.string().uuid()]).optional()),
  /** One of the company's shops */
  store: z.preprocess(blank, z.string().trim().toLowerCase().max(40).optional()),
  /** YYYY-MM-DD, Qatar days */
  from: z.preprocess(blank, z.string().regex(DAY).optional()),
  to: z.preprocess(blank, z.string().regex(DAY).optional()),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(30)),
});
export type ChangeLogQuery = z.infer<typeof changeLogQuery>;

/** The shop-side entries of Cleany's team a company sees in its log (its shops and what's in them) */
const COMPANY_SEES_CLEANY = `(a.entity_type IN ('shop_store', 'shop_product', 'shop_category', 'shop_subcategory', 'shop_branch') OR a.action LIKE 'shop_settings.%')`;

interface Row {
  id: string;
  at: Date;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  summary: string | null;
  changes: Record<string, [unknown, unknown]> | null;
  actor_type: "user" | "company_user" | "staff" | "system";
  actor_id: string | null;
  actor_name: string | null;
  store_key: string | null;
  store_en: string | null;
  store_ar: string | null;
}

/**
 * A company's change log, newest first. `viewer` company: its own people's changes and Cleany's team's to its shops
 * (as "Cleany"); team: every entry about the company, with the team member's name.
 */
export async function readChangeLog(q: Queryable, companyId: string, query: ChangeLogQuery, viewer: "company" | "team") {
  const where = [`a.company_id = $1`];
  const args: unknown[] = [companyId];
  const arg = (v: unknown) => (args.push(v), `$${args.length}`);
  if (viewer === "company") where.push(`(a.actor_type <> 'user' OR ${COMPANY_SEES_CLEANY})`);
  if (query.area) {
    const { include, exclude } = CHANGE_AREA_ACTIONS[query.area];
    where.push(`a.action LIKE ANY(${arg(include)}::text[])`);
    if (exclude.length) where.push(`NOT (a.action LIKE ANY(${arg(exclude)}::text[]))`);
  }
  if (query.by === "cleany") where.push(`a.actor_type = 'user'`);
  else if (query.by) where.push(`(a.company_user_id = ${arg(query.by)} OR a.staff_id = $${args.length})`);
  if (query.store) where.push(`a.store_key = ${arg(query.store)}`);
  if (query.from) where.push(`a.at >= (${arg(query.from)}::date::timestamp AT TIME ZONE 'Asia/Qatar')`);
  if (query.to) where.push(`a.at < ((${arg(query.to)}::date + 1)::timestamp AT TIME ZONE 'Asia/Qatar')`);
  if (query.q) {
    const like = arg(`%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    // The company finds Cleany's team's entries by "Cleany", never by the person's name
    const team = viewer === "team" ? `u.name ILIKE ${like}` : `(a.actor_type = 'user' AND 'Cleany كليني' ILIKE ${like})`;
    where.push(`(a.summary ILIKE ${like} OR a.actor_name ILIKE ${like} OR ${team} OR a.action ILIKE ${like})`);
  }
  const from = `FROM audit_log a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN shop_stores s ON s.key = a.store_key WHERE ${where.join(" AND ")}`;
  const [{ rows }, count, people] = await Promise.all([
    q.query<Row>(
      `SELECT a.id::text AS id, a.at, a.action, a.entity_type, a.entity_id, a.summary, a.changes, a.actor_type,
              COALESCE(a.company_user_id, a.staff_id, a.user_id)::text AS actor_id, COALESCE(a.actor_name, u.name) AS actor_name,
              a.store_key, s.name_en AS store_en, NULLIF(s.name_ar, '') AS store_ar
         ${from}
        ORDER BY a.at DESC, a.id DESC
        LIMIT ${arg(query.pageSize)} OFFSET ${arg((query.page - 1) * query.pageSize)}`,
      args,
    ),
    q.query<{ n: string }>(`SELECT count(*) AS n ${from}`, args.slice(0, args.length - 2)),
    // Who appears in the company's log (the filter's choices)
    q.query<{ type: string; id: string | null; name: string | null }>(
      `SELECT DISTINCT ON (type, id) type, id, name FROM (
         SELECT CASE WHEN a.actor_type = 'user' THEN 'cleany' ELSE a.actor_type END AS type,
                CASE WHEN a.actor_type = 'user' THEN NULL ELSE COALESCE(a.company_user_id, a.staff_id)::text END AS id,
                CASE WHEN a.actor_type = 'user' THEN NULL ELSE a.actor_name END AS name, a.at
           FROM audit_log a
          WHERE a.company_id = $1 AND a.actor_type <> 'system' ${viewer === "company" ? `AND (a.actor_type <> 'user' OR ${COMPANY_SEES_CLEANY})` : ""}
       ) x ORDER BY type, id, at DESC LIMIT 300`,
      [companyId],
    ),
  ]);
  const total = Number(count.rows[0]?.n ?? 0);
  return {
    items: rows.map((r) => {
      const cleany = r.actor_type === "user";
      return {
        id: r.id,
        at: r.at.toISOString(),
        area: changeArea(r.action),
        action: r.action,
        /** What happened, in English and Arabic */
        actionText: changeActionText(r.action),
        /** What it was done to: its kind, id and name then */
        entity: { type: r.entity_type, id: r.entity_id, name: r.summary },
        store: r.store_key ? { key: r.store_key, nameEn: r.store_en ?? r.store_key, nameAr: r.store_ar ?? r.store_en ?? r.store_key } : null,
        /**
         * Who: company_user (a login) · staff (a team member) · cleany (Cleany's team: the company reads "Cleany", the team
         * the person's name) · system
         */
        by: {
          type: cleany ? ("cleany" as const) : r.actor_type,
          id: cleany && viewer === "company" ? null : r.actor_id,
          name: cleany ? (viewer === "company" ? null : r.actor_name) : r.actor_type === "system" ? null : r.actor_name,
          label: cleany && viewer === "company" ? CLEANY_ACTOR : r.actor_type === "system" ? SYSTEM_ACTOR : null,
        },
        /** Each field that changed: its name in both languages, how it reads, before (null for something added) and after */
        changes: Object.entries(r.changes ?? {})
          .sort(([a], [b]) => byChangeField(a, b))
          .map(([field, [before, after]]) => ({ field, label: changeField(field).label, kind: changeField(field).kind, before, after })),
      };
    }),
    total,
    page: query.page,
    pageSize: query.pageSize,
    pages: Math.max(1, Math.ceil(total / query.pageSize)),
    /** The filter's choices: who appears in the log */
    people: people.rows
      .map((p) => ({ type: p.type as "company_user" | "staff" | "cleany", id: p.id, name: p.name }))
      .sort((a, b) => (a.type === "cleany" ? 1 : b.type === "cleany" ? -1 : (a.name ?? "").localeCompare(b.name ?? ""))),
  };
}
export type ChangeLogItem = Awaited<ReturnType<typeof readChangeLog>>["items"][number];
