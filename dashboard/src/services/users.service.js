import { apiDownload, apiFetch } from "@/lib/api-client";

export const usersService = {
  list: ({ page = 1, pageSize = 10, search, roleId, status } = {}) =>
    apiFetch("/api/v1/users", { query: { page, pageSize, search, roleId, status } }),
  create: (payload) => apiFetch("/api/v1/users", { method: "POST", body: payload }),
  add: (payload) => apiFetch("/api/v1/users/add", { method: "POST", body: payload }),
  update: (id, payload) => apiFetch(`/api/v1/users/${id}`, { method: "PATCH", body: payload }),
  setPassword: (id, password) => apiFetch(`/api/v1/users/${id}/password`, { method: "POST", body: { password } }),
  resendInvite: (id) => apiFetch(`/api/v1/users/${id}/invite`, { method: "POST" }),
  // Super admin: turn off an admin's two-step verification (lost phone and backup codes)
  resetTwoFactor: (id) => apiFetch(`/api/v1/users/${id}/two-factor/disable`, { method: "POST" }),
  // Every admin as a CSV download
  exportCsv: () => apiDownload("/api/v1/users", { query: { format: "csv" }, filename: `admins-${new Date().toISOString().slice(0, 10)}.csv` }),
};
