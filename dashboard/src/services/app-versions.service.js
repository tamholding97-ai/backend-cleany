import { apiFetch } from "@/lib/api-client";

// Super Admin -> App versions: what each app's GET /app/version answers, per platform.
// app: "customer" (the customer app) or "partner" (the Team app for partner companies).
export const appVersionsService = {
  // { platforms: [{ platform, saved, minVersion, latestVersion, storeUrl, messageEn, messageAr, updatedAt, updatedBy, usage }], history }
  get: (app) => apiFetch("/api/v1/app-versions", { query: { app } }),
  // { minVersion, latestVersion, storeUrl, messageEn, messageAr } -> the same as get
  save: (app, platform, payload) =>
    apiFetch(`/api/v1/app-versions/${platform}`, { method: "PUT", query: { app }, body: payload }),
};
