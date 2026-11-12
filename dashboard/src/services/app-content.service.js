import { apiFetch } from "@/lib/api-client";

// Customer app -> Home & pop-up and Offers & news (the Dashboard API: dashboard-api/src/modules/app-content).
export const appContentService = {
  // -> { home: { categories: [{ key, visible }], nextAvailable, shop }, categories: [{ key, nameEn, nameAr, active }], updatedAt }
  home: () => apiFetch("/api/v1/app-home"),
  saveHome: (home) => apiFetch("/api/v1/app-home", { method: "PUT", body: home }),
  // { stage: all | draft | scheduled | live | ended, kind, q, page, pageSize } -> { items, total, page, pageSize, counts }
  updates: (query) => apiFetch("/api/v1/app-updates", { query }),
  createUpdate: (body) => apiFetch("/api/v1/app-updates", { method: "POST", body }),
  saveUpdate: ({ id, ...body }) => apiFetch(`/api/v1/app-updates/${id}`, { method: "PATCH", body }),
  removeUpdate: (id) => apiFetch(`/api/v1/app-updates/${id}`, { method: "DELETE" }),
  // { days: 7 | 30 | 90 } -> { popular: [{ en, ar }], updatedAt, days, searches, people, top, noResults }
  search: (query) => apiFetch("/api/v1/search-settings", { query }),
  saveSearch: (body) => apiFetch("/api/v1/search-settings", { method: "PUT", body }),
};
