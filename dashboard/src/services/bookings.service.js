import { apiBlob, apiFetch } from "@/lib/api-client";

// Operations -> Bookings and Cancellation requests (the Dashboard API: dashboard-api/src/modules/bookings): every
// company's bookings, Cleany's own included, to oversee them. Companies run their orders in their own pages.
export const bookingsService = {
  // { tab: all | new | upcoming | active | past, status, companyId, category, from, to, q, sort, page, pageSize } -> { items, total, page, pageSize, counts }
  list: (query) => apiFetch("/api/v1/bookings", { query }),
  // -> { companies, categories } (the filters' choices)
  filters: () => apiFetch("/api/v1/bookings/filters"),
  // -> { order, company, quotes, siteVisit, cancellation, lines, team, payments, events }
  get: (id) => apiFetch(`/api/v1/bookings/${id}`),
  // { status: pending | accepted | declined | lapsed | all, q, page, pageSize } -> { items, total, page, pageSize, counts }
  cancellations: (query) => apiFetch("/api/v1/cancellations", { query }),
  // A request a company left waiting (bookings.refund): { decision: accept | decline, note? } -> the booking
  decide: ({ id, decision, note }) => apiFetch(`/api/v1/cancellations/${id}/decision`, { method: "POST", body: { decision, note: note || undefined } }),
  // The customer's photo or video sent with the request (files[].url), as a Blob
  file: (url) => apiBlob(url),
};
