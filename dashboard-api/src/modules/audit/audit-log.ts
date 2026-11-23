import { z } from "zod";
import { PAGE_SIZE_MAX } from "@/config/constants";
import { CSV_MAX_ROWS, csvResponse } from "@/lib/csv";
import { queryOne, queryRows } from "@/lib/db";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";
import { dateRangeFilter } from "@/utils/sql-filters";
import { isoDate, isUuid, likePattern, optionalQuery, queryWithDefault } from "@/utils/validation";

// The audit log (System -> Audit log): who changed what in the dashboard, newest first. Entries are
// written by lib/audit and never edited or deleted.

const listQuery = z.object({
  // The summary, the action or the admin's name / email
  search: optionalQuery(z.string().trim().max(100)),
  // An exact action ("member.suspend") or an area ("member.")
  action: optionalQuery(z.string().trim().max(60)),
  userId: optionalQuery(z.string().uuid()),
  entityType: optionalQuery(z.string().trim().max(40)),
  entityId: optionalQuery(z.string().trim().max(100)),
  /** Delivery 7 (the change log): team (Cleany's team's changes) · companies (the companies' own logins and team members) */
  actor: optionalQuery(z.enum(["team", "companies"])),
  /** The entries about one company (its shops, logins, team; the team's changes to it) */
  companyId: optionalQuery(z.string().uuid()),
  dateFrom: optionalQuery(isoDate),
  dateTo: optionalQuery(isoDate),
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 25),
  format: optionalQuery(z.enum(["json", "csv"])),
});

interface Row {
  id: string;
  at: Date;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  summary: string | null;
  changes: Record<string, [unknown, unknown]> | null;
  ip: string | null;
  user_agent: string | null;
  user_id: string | null;
  user_name: string | null;
  user_email: string | null;
  actor_type: "user" | "company_user" | "staff" | "system";
  actor_id: string | null;
  actor_name: string | null;
  company_id: string | null;
  company_en: string | null;
  company_ar: string | null;
  store_key: string | null;
}

const FROM = `FROM audit_log a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN companies c ON c.id = a.company_id`;
const SELECT = `
  SELECT a.id::text, a.at, a.action, a.entity_type, a.entity_id, a.summary, a.changes, a.ip, a.user_agent, a.user_id, u.name AS user_name, u.email AS user_email,
         a.actor_type, COALESCE(a.company_user_id, a.staff_id)::text AS actor_id, a.actor_name, a.company_id::text AS company_id,
         COALESCE(NULLIF(c.name_en, ''), c.legal_name) AS company_en, NULLIF(c.name_ar, '') AS company_ar, a.store_key
  ${FROM}`;

const present = (r: Row) => ({
  id: r.id,
  at: r.at.toISOString(),
  action: r.action,
  entityType: r.entity_type,
  entityId: r.entity_id,
  summary: r.summary,
  /** { field: [before, after] } */
  changes: r.changes,
  by: r.user_id ? { id: r.user_id, name: r.user_name ?? "", email: r.user_email ?? "" } : null,
  /**
   * Delivery 7: who, for any entry: user (Cleany's team, as `by`) · company_user (a company login) · staff (a team
   * member, the Team app) · system; `name` then
   */
  actor: { type: r.actor_type, id: r.actor_type === "user" ? r.user_id : r.actor_id, name: r.actor_type === "user" ? r.user_name : r.actor_name },
  /** The company it's about (its shops, logins and team; the team's changes to it), and the shop */
  company: r.company_id ? { id: r.company_id, nameEn: r.company_en ?? "", nameAr: r.company_ar ?? r.company_en ?? "" } : null,
  store: r.store_key,
  ip: r.ip,
  userAgent: r.user_agent,
});

// GET /api/v1/audit-log?search&action&userId&entityType&entityId&actor=team|companies&companyId&dateFrom&dateTo&page&pageSize&format=csv
export const listRoute = route(
  async ({ req }) => {
    const q = parseQuery(req, listQuery);
    const f = { where: [] as string[], values: [] as unknown[] };
    if (q.search) {
      f.values.push(likePattern(q.search));
      const i = f.values.length;
      f.where.push(`(a.summary ILIKE $${i} OR a.action ILIKE $${i} OR u.name ILIKE $${i} OR u.email ILIKE $${i} OR a.actor_name ILIKE $${i})`);
    }
    if (q.action) {
      f.values.push(q.action.endsWith(".") ? `${q.action}%` : q.action);
      f.where.push(q.action.endsWith(".") ? `a.action LIKE $${f.values.length}` : `a.action = $${f.values.length}`);
    }
    if (q.userId && isUuid(q.userId)) {
      f.values.push(q.userId);
      f.where.push(`a.user_id = $${f.values.length}`);
    }
    if (q.entityType) {
      f.values.push(q.entityType);
      f.where.push(`a.entity_type = $${f.values.length}`);
    }
    if (q.entityId) {
      f.values.push(q.entityId);
      f.where.push(`a.entity_id = $${f.values.length}`);
    }
    if (q.actor) f.where.push(q.actor === "team" ? `a.actor_type = 'user'` : `a.actor_type IN ('company_user', 'staff')`);
    if (q.companyId) {
      f.values.push(q.companyId);
      f.where.push(`a.company_id = $${f.values.length}`);
    }
    dateRangeFilter(f, "a.at", q.dateFrom, q.dateTo);
    const where = f.where.length ? `WHERE ${f.where.join(" AND ")}` : "";
    if (q.format === "csv") {
      const rows = await queryRows<Row>(`${SELECT} ${where} ORDER BY a.at DESC, a.id DESC LIMIT ${CSV_MAX_ROWS}`, f.values);
      return csvResponse(`audit-log-${new Date().toISOString().slice(0, 10)}`, ["When", "Who", "Email", "Company", "Action", "About", "Summary", "Changes", "IP"], rows.map((r) => [
        r.at,
        r.actor_type === "user" ? r.user_name : r.actor_name,
        r.user_email,
        r.company_en,
        r.action,
        [r.entity_type, r.entity_id].filter(Boolean).join(" "),
        r.summary,
        r.changes ? JSON.stringify(r.changes) : "",
        r.ip,
      ]));
    }
    const [rows, total] = await Promise.all([
      queryRows<Row>(`${SELECT} ${where} ORDER BY a.at DESC, a.id DESC LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`, f.values),
      queryOne<{ n: number }>(`SELECT count(*)::int AS n ${FROM} ${where}`, f.values),
    ]);
    return ok({ items: rows.map(present), total: total?.n ?? 0, page: q.page, pageSize: q.pageSize });
  },
  { permission: "auditLog.view" },
);

// GET /api/v1/audit-log/actions -> { items: ["member.suspend", …] }   the actions recorded so far (for the filter)
// GET /api/v1/audit-log/actions -> { items: the actions recorded, companies: the companies entries are about } (the filters)
export const actionsRoute = route(
  async () => {
    const [actions, companies] = await Promise.all([
      queryRows<{ action: string }>(`SELECT DISTINCT action FROM audit_log ORDER BY action`),
      queryRows<{ id: string; name_en: string; name_ar: string | null }>(
        `SELECT c.id::text, COALESCE(NULLIF(c.name_en, ''), c.legal_name) AS name_en, NULLIF(c.name_ar, '') AS name_ar
           FROM companies c
          WHERE c.id IN (SELECT DISTINCT company_id FROM audit_log WHERE company_id IS NOT NULL)
          ORDER BY 2, 1`,
      ),
    ]);
    return ok({
      items: actions.map((r) => r.action),
      companies: companies.map((r) => ({ id: r.id, nameEn: r.name_en, nameAr: r.name_ar ?? r.name_en })),
    });
  },
  { permission: "auditLog.view" },
);
