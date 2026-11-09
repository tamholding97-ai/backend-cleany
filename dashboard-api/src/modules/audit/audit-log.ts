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
}

const SELECT = `
  SELECT a.id::text, a.at, a.action, a.entity_type, a.entity_id, a.summary, a.changes, a.ip, a.user_agent, a.user_id, u.name AS user_name, u.email AS user_email
  FROM audit_log a LEFT JOIN users u ON u.id = a.user_id`;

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
  ip: r.ip,
  userAgent: r.user_agent,
});

// GET /api/v1/audit-log?search&action&userId&entityType&entityId&dateFrom&dateTo&page&pageSize&format=csv
export const listRoute = route(
  async ({ req }) => {
    const q = parseQuery(req, listQuery);
    const f = { where: [] as string[], values: [] as unknown[] };
    if (q.search) {
      f.values.push(likePattern(q.search));
      const i = f.values.length;
      f.where.push(`(a.summary ILIKE $${i} OR a.action ILIKE $${i} OR u.name ILIKE $${i} OR u.email ILIKE $${i})`);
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
    dateRangeFilter(f, "a.at", q.dateFrom, q.dateTo);
    const where = f.where.length ? `WHERE ${f.where.join(" AND ")}` : "";
    if (q.format === "csv") {
      const rows = await queryRows<Row>(`${SELECT} ${where} ORDER BY a.at DESC, a.id DESC LIMIT ${CSV_MAX_ROWS}`, f.values);
      return csvResponse(`audit-log-${new Date().toISOString().slice(0, 10)}`, ["When", "Admin", "Email", "Action", "About", "Summary", "Changes", "IP"], rows.map((r) => [
        r.at,
        r.user_name,
        r.user_email,
        r.action,
        [r.entity_type, r.entity_id].filter(Boolean).join(" "),
        r.summary,
        r.changes ? JSON.stringify(r.changes) : "",
        r.ip,
      ]));
    }
    const [rows, total] = await Promise.all([
      queryRows<Row>(`${SELECT} ${where} ORDER BY a.at DESC, a.id DESC LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`, f.values),
      queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ${where}`, f.values),
    ]);
    return ok({ items: rows.map(present), total: total?.n ?? 0, page: q.page, pageSize: q.pageSize });
  },
  { permission: "auditLog.view" },
);

// GET /api/v1/audit-log/actions -> { items: ["member.suspend", …] }   the actions recorded so far (for the filter)
export const actionsRoute = route(
  async () => ok({ items: (await queryRows<{ action: string }>(`SELECT DISTINCT action FROM audit_log ORDER BY action`)).map((r) => r.action) }),
  { permission: "auditLog.view" },
);
