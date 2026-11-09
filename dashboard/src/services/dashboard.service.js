import { apiFetch } from "@/lib/api-client";

export const dashboardService = {
  // { admins, members, feedback, errors, signups, recent } (each null when not allowed)
  overview: () => apiFetch("/api/v1/dashboard/overview"),
};
