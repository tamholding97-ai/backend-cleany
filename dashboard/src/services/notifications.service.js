import { apiFetch } from "@/lib/api-client";

export const notificationsService = {
  // Messages sent from the dashboard (newest first) + whether push is set up
  list: ({ page = 1, pageSize = 10 } = {}) => apiFetch("/api/v1/notifications", { query: { page, pageSize } }),
  get: (id) => apiFetch(`/api/v1/notifications/${id}`),
  // { titleEn, titleAr, bodyEn, bodyAr, type, audience: "all" | "member" | "segment", memberId?, segment? }
  send: (payload) => apiFetch("/api/v1/notifications", { method: "POST", body: payload }),
  // How many members would receive it: { recipients, skipped, pushConfigured }
  audience: ({ type, audience, memberId, segment }) => apiFetch("/api/v1/notifications/audience", { query: { type, audience, memberId, segment } }),
  // A test push to one member's phones -> { pushConfigured, devices: [{ platform, outcome, error, ... }] }
  test: (memberId) => apiFetch("/api/v1/notifications/test", { method: "POST", body: { memberId } }),
  // The notification types (on / off, members' default)
  types: () => apiFetch("/api/v1/notifications/types"),
  // { isActive?, defaultOn?, nameEn?, nameAr?, descriptionEn?, descriptionAr? }
  updateType: ({ key, ...payload }) => apiFetch(`/api/v1/notifications/types/${key}`, { method: "PATCH", body: payload }),
};
