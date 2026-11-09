import { apiFetch } from "@/lib/api-client";

export const permissionsService = {
  get: () => apiFetch("/api/v1/permissions"),
  saveMatrix: (matrix) => apiFetch("/api/v1/permissions", { method: "PUT", body: { matrix } }),
};
