import { apiDownload, apiFetch } from "@/lib/api-client";

// Feedback: one-way feedback from the app (issue / improvement / general), no reply.
export const feedbackService = {
  // { view: new | reviewed | all, type, platform, search, page, pageSize } -> { items, total, page, pageSize, counts }
  list: (query) => apiFetch("/api/v1/feedback", { query }),
  // The same filters, as a CSV download
  exportCsv: (query) => apiDownload("/api/v1/feedback", { query: { ...query, format: "csv", page: undefined, pageSize: undefined }, filename: `feedback-${new Date().toISOString().slice(0, 10)}.csv` }),
  // { reviewed }
  review: (id, reviewed) => apiFetch(`/api/v1/feedback/${id}`, { method: "PATCH", body: { reviewed } }),
  // Several at once: { ids, reviewed } -> { updated }
  reviewMany: (ids, reviewed = true) => apiFetch("/api/v1/feedback/review", { method: "POST", body: { ids, reviewed } }),
};
