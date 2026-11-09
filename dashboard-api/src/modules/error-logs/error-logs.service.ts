import { AppError } from "@/lib/errors";
import { isUuid, toIso } from "@/utils/validation";
import { errorLogSummary, findErrorLog, listErrorLogs, type ErrorLogRow } from "./error-logs.repository";
import type { ListErrorLogsQuery } from "./error-logs.validation";

// Error Logs (read only): every error the Mobile API and Dashboard API returned, and the errors and
// crashes the app reported. Rows are never changed or removed here.

function present(row: ErrorLogRow, full: boolean) {
  return {
    id: row.id,
    occurredAt: toIso(row.occurred_at),
    source: row.source,
    category: row.category,
    severity: row.severity,
    code: row.code,
    message: row.message,
    request: row.http_method || row.path
      ? { method: row.http_method, path: row.path, query: row.query, statusCode: row.status_code, apiVersion: row.api_version, durationMs: row.duration_ms }
      : null,
    member: row.member_id ? { id: row.member_id, name: row.member_name, email: row.member_email, phone: row.member_phone } : null,
    admin: row.admin_user_id ? { id: row.admin_user_id, name: row.admin_name, email: row.admin_email } : null,
    device: {
      platform: row.platform,
      appVersion: row.app_version,
      osVersion: row.os_version,
      deviceModel: row.device_model,
      deviceId: row.device_id,
    },
    locale: row.locale,
    ip: row.ip,
    // The long internal fields only in the detail view
    ...(full
      ? { detail: row.detail, stack: row.stack, userAgent: row.user_agent, context: row.context ?? {} }
      : { hasDetail: Boolean(row.detail || row.stack) }),
  };
}

export async function getErrorLogs(query: ListErrorLogsQuery) {
  const { rows, total } = await listErrorLogs(query);
  return { items: rows.map((row) => present(row, false)), total, page: query.page, pageSize: query.pageSize };
}

export async function getErrorLog(id: string) {
  const row = isUuid(id) ? await findErrorLog(id) : null;
  if (!row) throw new AppError("ERROR_LOG_NOT_FOUND", "Error log not found");
  return present(row, true);
}

export async function getErrorLogSummary() {
  const { counts, topCodes } = await errorLogSummary();
  return {
    last24Hours: {
      total: counts?.total ?? 0,
      critical: counts?.critical ?? 0,
      errors: counts?.errors ?? 0,
      codeBugs: counts?.code_bugs ?? 0,
      appCrashes: counts?.app_crashes ?? 0,
      serverErrors: counts?.server ?? 0,
    },
    topCodes,
  };
}
