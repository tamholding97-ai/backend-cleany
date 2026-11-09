import { queryOne, queryRows } from "@/lib/db";
import { dateRangeFilter, textFilter } from "@/utils/sql-filters";
import { likePattern } from "@/utils/validation";
import type { ListErrorLogsQuery } from "./error-logs.validation";

export interface ErrorLogRow {
  id: string;
  occurred_at: Date;
  source: string;
  category: string;
  severity: string;
  code: string;
  message: string | null;
  detail: string | null;
  stack: string | null;
  http_method: string | null;
  path: string | null;
  query: string | null;
  status_code: number | null;
  duration_ms: number | null;
  api_version: string | null;
  member_id: string | null;
  member_name: string | null;
  member_email: string | null;
  member_phone: string | null;
  admin_user_id: string | null;
  admin_name: string | null;
  admin_email: string | null;
  device_id: string | null;
  platform: string | null;
  app_version: string | null;
  os_version: string | null;
  device_model: string | null;
  locale: string | null;
  ip: string | null;
  user_agent: string | null;
  context: Record<string, unknown>;
}

const SELECT = `
  SELECT e.id, e.occurred_at, e.source, e.category, e.severity, e.code, e.message, e.detail, e.stack,
         e.http_method, e.path, e.query, e.status_code, e.duration_ms, e.api_version,
         e.member_id, m.name AS member_name, m.email AS member_email, m.phone AS member_phone,
         e.admin_user_id, u.name AS admin_name, u.email AS admin_email,
         e.device_id, e.platform, e.app_version, e.os_version, e.device_model, e.locale, e.ip, e.user_agent, e.context
  FROM api_error_logs e
  LEFT JOIN members m ON m.id = e.member_id
  LEFT JOIN users u ON u.id = e.admin_user_id`;

const SEVERITY_ORDER = "CASE e.severity WHEN 'critical' THEN 4 WHEN 'error' THEN 3 WHEN 'warning' THEN 2 ELSE 1 END";
const SORT_SQL: Record<ListErrorLogsQuery["sortBy"], string> = {
  occurredAt: "e.occurred_at",
  severity: SEVERITY_ORDER,
  source: "e.source",
  category: "e.category",
  code: "e.code",
  statusCode: "e.status_code",
  duration: "e.duration_ms",
};

export async function listErrorLogs(filters: ListErrorLogsQuery) {
  const q = { where: [] as string[], values: [] as unknown[] };
  for (const [column, value] of [
    ["e.source", filters.source],
    ["e.category", filters.category],
    ["e.severity", filters.severity],
    ["e.platform", filters.platform],
    ["e.app_version", filters.appVersion],
  ] as const) {
    if (!value) continue;
    q.values.push(value);
    q.where.push(`${column} = $${q.values.length}`);
  }
  textFilter(q, "e.code", filters.code);
  textFilter(q, "e.path", filters.path);
  if (filters.search) {
    q.values.push(likePattern(filters.search));
    const i = q.values.length;
    q.where.push(`(e.message ILIKE $${i} OR e.path ILIKE $${i} OR e.code ILIKE $${i} OR e.detail ILIKE $${i})`);
  }
  if (filters.who) {
    q.values.push(likePattern(filters.who));
    const i = q.values.length;
    q.where.push(`(m.name ILIKE $${i} OR m.email ILIKE $${i} OR m.phone ILIKE $${i} OR u.name ILIKE $${i} OR u.email ILIKE $${i})`);
  }
  dateRangeFilter(q, "e.occurred_at", filters.dateFrom, filters.dateTo);
  const whereSql = q.where.length ? `WHERE ${q.where.join(" AND ")}` : "";
  const { values } = q;

  const total = await queryOne<{ count: number }>(
    `SELECT count(*)::int AS count FROM api_error_logs e
     LEFT JOIN members m ON m.id = e.member_id LEFT JOIN users u ON u.id = e.admin_user_id ${whereSql}`,
    values,
  );
  values.push(filters.pageSize, (filters.page - 1) * filters.pageSize);
  const dir = filters.sortDir === "asc" ? "ASC" : "DESC";
  const rows = await queryRows<ErrorLogRow>(
    `${SELECT} ${whereSql}
     ORDER BY ${SORT_SQL[filters.sortBy]} ${dir} NULLS LAST, e.occurred_at DESC, e.id
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return { rows, total: total?.count ?? 0 };
}

export function findErrorLog(id: string) {
  return queryOne<ErrorLogRow>(`${SELECT} WHERE e.id = $1`, [id]);
}

/** The last 24 hours at a glance, and the most frequent codes. */
export async function errorLogSummary() {
  const counts = await queryOne<{
    total: number;
    critical: number;
    errors: number;
    code_bugs: number;
    app_crashes: number;
    server: number;
  }>(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE severity = 'critical')::int AS critical,
            count(*) FILTER (WHERE severity = 'error')::int AS errors,
            count(*) FILTER (WHERE category = 'code_bug')::int AS code_bugs,
            count(*) FILTER (WHERE category = 'client_crash')::int AS app_crashes,
            count(*) FILTER (WHERE status_code >= 500)::int AS server
     FROM api_error_logs WHERE occurred_at > now() - interval '24 hours'`,
  );
  const topCodes = await queryRows<{ code: string; count: number }>(
    `SELECT code, count(*)::int AS count FROM api_error_logs
     WHERE occurred_at > now() - interval '24 hours'
     GROUP BY code ORDER BY count(*) DESC, code LIMIT 5`,
  );
  return { counts, topCodes };
}
