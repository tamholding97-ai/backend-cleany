import { apiDownload, apiFetch } from "@/lib/api-client";

// Website -> Inquiries & leads and Visitors (dashboard-api/src/modules/website/website-leads.ts).
export const leadsService = {
  // { status, kind, q, campaign, from, to, sort, page, pageSize } -> { items, total, page, pageSize, counts, campaigns }
  list: (query) => apiFetch("/api/v1/website-leads", { query }),
  exportCsv: (query = {}) => apiDownload("/api/v1/website-leads", { query: { ...query, format: "csv" }, filename: `website-leads-${new Date().toISOString().slice(0, 10)}.csv` }),
  // -> the lead with its history
  get: (id) => apiFetch(`/api/v1/website-leads/${id}`),
  setStatus: (id, status) => apiFetch(`/api/v1/website-leads/${id}`, { method: "PATCH", body: { status } }),
  addNote: (id, body) => apiFetch(`/api/v1/website-leads/${id}/notes`, { method: "POST", body: { body } }),
  remove: (id) => apiFetch(`/api/v1/website-leads/${id}`, { method: "DELETE" }),
  // -> { alertEmails, officeIps, yourIp, profiles: [{ lang, ownerId, file }], updatedAt }
  settings: () => apiFetch("/api/v1/website-lead-settings"),
  saveSettings: (body) => apiFetch("/api/v1/website-lead-settings", { method: "PUT", body }),
  // { days: 7 | 30 | 90 } -> { totals, previous, byDay, pages, sources, campaigns, devices, languages }
  visitors: (query) => apiFetch("/api/v1/visitors", { query }),
};
