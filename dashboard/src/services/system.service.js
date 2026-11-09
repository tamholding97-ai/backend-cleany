import { apiDownload, apiFetch } from "@/lib/api-client";

// Super Admin and System pages: maintenance mode, background jobs, the audit log, legal pages.
export const systemService = {
  // { active, enabled, messageEn, messageAr, until, changedAt, changedBy }
  maintenance: () => apiFetch("/api/v1/maintenance"),
  // { enabled, messageEn?, messageAr?, until? (ISO) }
  setMaintenance: (payload) => apiFetch("/api/v1/maintenance", { method: "PUT", body: payload }),
  // { enabled, items: [{ name, description, everyMinutes, lastRun, lastSuccessAt, failedLast24h }] }
  jobs: () => apiFetch("/api/v1/jobs"),
  runJob: (name) => apiFetch(`/api/v1/jobs/${name}`, { method: "POST", body: {} }),
  // { search, action, userId, entityType, entityId, dateFrom, dateTo, page, pageSize } -> { items, total, page, pageSize }
  auditLog: (query) => apiFetch("/api/v1/audit-log", { query }),
  auditLogCsv: (query) => apiDownload("/api/v1/audit-log", { query: { ...query, format: "csv", page: undefined, pageSize: undefined }, filename: `audit-log-${new Date().toISOString().slice(0, 10)}.csv` }),
  auditActions: () => apiFetch("/api/v1/audit-log/actions"),
  // { items: [{ kind, current, versions }] }
  legal: () => apiFetch("/api/v1/legal"),
  // kind: terms | privacy; { titleEn, titleAr, bodyEn, bodyAr, requiresAcceptance } -> the new version
  publishLegal: (kind, payload) => apiFetch(`/api/v1/legal/${kind}`, { method: "POST", body: payload }),
  legalVersion: (kind, version) => apiFetch(`/api/v1/legal/${kind}/${version}`),
};
