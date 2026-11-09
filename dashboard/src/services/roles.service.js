import { apiFetch } from "@/lib/api-client";

export const rolesService = {
  // Active and inactive roles (deleted ones never)
  list: () => apiFetch("/api/v1/roles"),
  // { nameEn, nameAr, descriptionEn?, descriptionAr?, isActive?, copyPermissionsFrom? }
  create: (payload) => apiFetch("/api/v1/roles", { method: "POST", body: payload }),
  // { nameEn?, nameAr?, descriptionEn?, descriptionAr?, isActive? }
  update: (id, payload) => apiFetch(`/api/v1/roles/${id}`, { method: "PATCH", body: payload }),
  // Hidden, kept in the database; only when no admin has the role
  remove: (id) => apiFetch(`/api/v1/roles/${id}`, { method: "DELETE" }),
};
