import { apiFetch } from "@/lib/api-client";

// Super Admin -> App versions: what the app's GET /app/version answers, per platform.
export const appVersionsService = {
  // { platforms: [{ platform, saved, minVersion, latestVersion, storeUrl, messageEn, messageAr, updatedAt, updatedBy, usage }], history }
  get: () => apiFetch("/api/v1/app-versions"),
  // { minVersion, latestVersion, storeUrl, messageEn, messageAr } -> the same as get
  save: (platform, payload) =>
    apiFetch(`/api/v1/app-versions/${platform}`, { method: "PUT", body: payload }),
};
