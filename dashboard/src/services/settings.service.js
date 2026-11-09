import { apiFetch } from "@/lib/api-client";

export const settingsService = {
  get: () => apiFetch("/api/v1/settings"),
  update: (payload) => apiFetch("/api/v1/settings", { method: "PUT", body: payload }),
};
