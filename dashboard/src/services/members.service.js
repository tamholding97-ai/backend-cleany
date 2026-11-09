import { apiDownload, apiFetch } from "@/lib/api-client";

export const membersService = {
  // Filters: search (name, email or phone), status, source, segment (inactive | new), dateFrom, dateTo
  // (joined, YYYY-MM-DD). sortBy: name | status | source | lastActive | timeOnApp | createdAt; sortDir: asc | desc
  list: (query = {}) => apiFetch("/api/v1/members", { query }),
  // The same filters, the whole list as a CSV download
  exportCsv: (query = {}) => apiDownload("/api/v1/members", { query: { ...query, format: "csv", page: undefined, pageSize: undefined }, filename: `members-${new Date().toISOString().slice(0, 10)}.csv` }),
  // How many members are in each segment now: { inactive, new }
  segments: () => apiFetch("/api/v1/members/segments"),
  get: (id) => apiFetch(`/api/v1/members/${id}`),
  // The member page: the member, notifications turned off, Terms / Privacy accepted, counts per tab
  profile: (id) => apiFetch(`/api/v1/members/${id}/profile`),
  // One tab of the member page (signIns, devices, sessions, notifications, feedback, activity, legal), newest first
  history: (id, section, { page = 1, pageSize = 10 } = {}) => apiFetch(`/api/v1/members/${id}/history/${section}`, { query: { page, pageSize } }),
  // { name, email, phone }
  update: (id, payload) => apiFetch(`/api/v1/members/${id}`, { method: "PUT", body: payload }),
  // { status: "active" | "suspended" | "deactivated" }
  changeStatus: (id, payload) => apiFetch(`/api/v1/members/${id}`, { method: "PATCH", body: payload }),
  // Turn off the member's two-step verification (lost phone and backup codes)
  disableTwoFactor: (id) => apiFetch(`/api/v1/members/${id}/two-factor/disable`, { method: "POST" }),
};
