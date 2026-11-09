import { csvResponse } from "@/lib/csv";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";
import { listErrorLogs } from "./error-logs.repository";
import { getErrorLog, getErrorLogs, getErrorLogSummary } from "./error-logs.service";
import { listErrorLogsQuery } from "./error-logs.validation";

const permission = "errorLogs.view";

// GET /api/v1/error-logs?page&pageSize&source&category&severity&code&search&path&who&platform&appVersion&dateFrom&dateTo&sortBy&sortDir
//   (?format=csv: the filtered list as a download, up to 10,000 rows)
export const list = route(
  async ({ req }) => {
    const query = parseQuery(req, listErrorLogsQuery);
    if (query.format !== "csv") return ok(await getErrorLogs(query));
    const { rows } = await listErrorLogs({ ...query, page: 1, pageSize: 10_000 });
    return csvResponse(`error-logs-${new Date().toISOString().slice(0, 10)}`, ["When", "Source", "Category", "Severity", "Code", "Message", "Method", "Path", "Status", "Duration ms", "Member", "Admin", "Platform", "App version"], rows.map((r) => [
      r.occurred_at,
      r.source,
      r.category,
      r.severity,
      r.code,
      r.message,
      r.http_method,
      r.path,
      r.status_code,
      r.duration_ms,
      r.member_email ?? r.member_phone ?? r.member_name,
      r.admin_email,
      r.platform,
      r.app_version,
    ]));
  },
  { permission },
);

// GET /api/v1/error-logs/summary  -> last 24 hours counts and the most frequent codes
export const summary = route(async () => ok(await getErrorLogSummary()), { permission });

// GET /api/v1/error-logs/:id  -> everything, including the internal detail, stack and context
export const get = route<{ id: string }>(async ({ params }) => ok(await getErrorLog(params.id)), { permission });
