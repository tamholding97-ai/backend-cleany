import { companyFetch } from "@/lib/company-api-client";

// The company's Services & prices and its wallets (partner-api/src/modules/services, …/wallets)
export const companyServicesService = {
  // -> { company: { kind, materialsPerHour }, categories: [{ key, …, balance, open, types: [{ key, …, priceTypes, service | null }] }] }
  list: () => companyFetch("/api/v1/services"),
  // { typeKey, priceType, price, minHours, nameEn, nameAr, descriptionEn, descriptionAr, isActive } -> the service (waiting for Cleany)
  create: (body) => companyFetch("/api/v1/services", { method: "POST", body }),
  update: ({ id, ...body }) => companyFetch(`/api/v1/services/${id}`, { method: "PATCH", body }),
  remove: (id) => companyFetch(`/api/v1/services/${id}`, { method: "DELETE" }),
  saveMaterials: (materialsPerHour) => companyFetch("/api/v1/services/materials", { method: "PUT", body: { materialsPerHour } }),
  // -> { needed, total, main: { balance }, categories: [{ key, …, balance, open, yours }], pendingDeposits, canMove }
  wallets: () => companyFetch("/api/v1/wallets"),
  // { from: "main" | category, to: "main" | category, amount, note? } (the owner) -> { move, wallets }
  move: (body) => companyFetch("/api/v1/wallets/move", { method: "POST", body }),
};
