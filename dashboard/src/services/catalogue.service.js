import { apiFetch } from "@/lib/api-client";

// Services & pricing (dashboard-api/src/modules/catalogue): the catalogue, Cleany's services, the booking
// form's rules, discounts, areas and hours, and the partners' services waiting for review.
export const catalogueService = {
  // -> { categories: [{ key, …, photo, providers, types: [...] }], families: [{ key, nameEn, nameAr, subtitleEn, subtitleAr, photo }] }
  catalogue: () => apiFetch("/api/v1/catalogue"),
  updateCategory: ({ key, ...body }) => apiFetch(`/api/v1/catalogue/categories/${key}`, { method: "PATCH", body }),
  // C108: a service family's subtitle (its photo: savePicture with ownerType service_family)
  updateFamily: ({ key, ...body }) => apiFetch(`/api/v1/catalogue/families/${key}`, { method: "PATCH", body }),
  orderCategories: (keys) => apiFetch("/api/v1/catalogue/categories/order", { method: "PUT", body: { keys } }),
  createType: ({ categoryKey, ...body }) => apiFetch(`/api/v1/catalogue/categories/${categoryKey}/types`, { method: "POST", body }),
  updateType: ({ key, ...body }) => apiFetch(`/api/v1/catalogue/types/${key}`, { method: "PATCH", body }),
  orderTypes: ({ categoryKey, keys }) => apiFetch(`/api/v1/catalogue/categories/${categoryKey}/types/order`, { method: "PUT", body: { keys } }),

  areas: () => apiFetch("/api/v1/catalogue/areas"),
  createArea: (body) => apiFetch("/api/v1/catalogue/areas", { method: "POST", body }),
  updateArea: ({ key, ...body }) => apiFetch(`/api/v1/catalogue/areas/${key}`, { method: "PATCH", body }),
  orderAreas: (keys) => apiFetch("/api/v1/catalogue/areas/order", { method: "PUT", body: { keys } }),
  closedDays: () => apiFetch("/api/v1/catalogue/closed-days"),
  createClosedDay: (body) => apiFetch("/api/v1/catalogue/closed-days", { method: "POST", body }),
  updateClosedDay: ({ id, ...body }) => apiFetch(`/api/v1/catalogue/closed-days/${id}`, { method: "PUT", body }),
  deleteClosedDay: (id) => apiFetch(`/api/v1/catalogue/closed-days/${id}`, { method: "DELETE" }),
  hours: () => apiFetch("/api/v1/catalogue/hours"),
  saveHours: (body) => apiFetch("/api/v1/catalogue/hours", { method: "PUT", body }),

  bookingRules: () => apiFetch("/api/v1/catalogue/booking-rules"),
  saveBookingRules: (body) => apiFetch("/api/v1/catalogue/booking-rules", { method: "PUT", body }),
  discounts: () => apiFetch("/api/v1/catalogue/discounts"),
  saveDiscounts: (body) => apiFetch("/api/v1/catalogue/discounts", { method: "PUT", body }),
  // -> { companies: [{ id, kind, nameEn, nameAr, categories }] }
  previewCompanies: () => apiFetch("/api/v1/catalogue/preview"),
  // { companyId?, category, types, rooms, bathrooms, size, workers, hours, materials, date, window, firstBooking } -> the price
  preview: (body) => apiFetch("/api/v1/catalogue/preview", { method: "POST", body }),

  // Cleany's own services (company no. 1): live at once
  cleanyServices: () => apiFetch("/api/v1/cleany-services"),
  createCleanyService: (body) => apiFetch("/api/v1/cleany-services", { method: "POST", body }),
  updateCleanyService: ({ id, ...body }) => apiFetch(`/api/v1/cleany-services/${id}`, { method: "PATCH", body }),
  deleteCleanyService: (id) => apiFetch(`/api/v1/cleany-services/${id}`, { method: "DELETE" }),
  saveCleanyMaterials: (materialsPerHour) => apiFetch("/api/v1/cleany-services/materials", { method: "PUT", body: { materialsPerHour } }),

  // Partners' new services and new text, waiting for the team
  serviceReviews: () => apiFetch("/api/v1/service-reviews"),
  approveService: ({ id, submittedAt }) => apiFetch(`/api/v1/service-reviews/${id}/approve`, { method: "POST", body: { submittedAt } }),
  rejectService: ({ id, submittedAt, note }) => apiFetch(`/api/v1/service-reviews/${id}/reject`, { method: "POST", body: { submittedAt, note } }),
};
