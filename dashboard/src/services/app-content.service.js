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

// Website -> Website content (dashboard-api/src/modules/website): the draft, Publish, earlier publishes, partner logos.
export const websiteService = {
  // -> { defaults: { sections, texts: [{ key, section, en, ar }], services, contact, social, partners }, draft, draftChanges, draftSavedAt, draftSavedBy, published, unpublished }
  get: () => apiFetch("/api/v1/website-content"),
  save: (changes) => apiFetch("/api/v1/website-content", { method: "PUT", body: { changes } }),
  publish: (note) => apiFetch("/api/v1/website-content/publish", { method: "POST", body: { note } }),
  discard: () => apiFetch("/api/v1/website-content/discard", { method: "POST" }),
  history: () => apiFetch("/api/v1/website-content/history"),
  restore: (id) => apiFetch(`/api/v1/website-content/history/${id}/restore`, { method: "POST" }),
  // -> { id }: then upload the picture (attachments, ownerType website_logo, purpose logo)
  createLogo: (name) => apiFetch("/api/v1/website-logos", { method: "POST", body: { name } }),
};
