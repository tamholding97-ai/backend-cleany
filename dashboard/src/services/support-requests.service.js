import { apiBlob, apiFetch } from "@/lib/api-client";

// Operations -> Support requests (the Dashboard API: dashboard-api/src/modules/support-requests): what customers
// send from the app's Help → Requests, answered and moved open → in review → resolved.
export const supportRequestsService = {
  // { status: open | in_review | resolved | all, type, q, page, pageSize } -> { items, total, page, pageSize, counts }
  list: (query) => apiFetch("/api/v1/support-requests", { query }),
  // -> the request, its customer, booking and company, photos and the conversation with internal notes
  get: (id) => apiFetch(`/api/v1/support-requests/${id}`),
  // { id, body?, internal?, status? } -> the request (a reply tells the customer; a note stays with the team)
  act: ({ id, ...body }) => apiFetch(`/api/v1/support-requests/${id}/messages`, { method: "POST", body }),
  // A private photo, as a blob (shown with an object URL)
  photo: (url) => apiBlob(url),
};
