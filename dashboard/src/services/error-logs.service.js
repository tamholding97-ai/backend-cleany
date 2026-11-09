import { apiDownload, apiFetch } from "@/lib/api-client";

export const errorLogsService = {
  // Filters: source, category, severity, code, search, path, who, platform, appVersion, dateFrom, dateTo (YYYY-MM-DD)
  // sortBy: occurredAt | severity | source | category | code | statusCode | duration; sortDir: asc | desc
  list: ({ page = 1, pageSize = 20, ...query } = {}) => apiFetch("/api/v1/error-logs", { query: { page, pageSize, ...query } }),
  // The same filters, as a CSV download (up to 10,000 rows)
  exportCsv: (query = {}) => apiDownload("/api/v1/error-logs", { query: { ...query, format: "csv" }, filename: `error-logs-${new Date().toISOString().slice(0, 10)}.csv` }),
  summary: () => apiFetch("/api/v1/error-logs/summary"),
  get: (id) => apiFetch(`/api/v1/error-logs/${id}`),
};
