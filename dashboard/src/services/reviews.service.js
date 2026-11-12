import { apiFetch } from "@/lib/api-client";
import { companyFetch } from "@/lib/company-api-client";

// Customers' reviews of their visits. Cleany's team (the Dashboard API: Customers -> Reviews) moderates every
// company's; a company (the Companies API: its Reviews page) reads its own and replies.
export const reviewsService = {
  // { status: all | pending_moderation | published | hidden, companyId, rating, q, page, pageSize } -> { items, total, page, pageSize, counts }
  list: (query) => apiFetch("/api/v1/reviews", { query }),
  // { id, status: published | hidden } -> the review
  moderate: ({ id, status }) => apiFetch(`/api/v1/reviews/${id}`, { method: "PATCH", body: { status } }),
};

export const companyReviewsService = {
  // { rating, unanswered, page, pageSize } -> { average, count, spread, unanswered, items, total, page, pageSize, pages }
  list: (query) => companyFetch("/api/v1/reviews", { query }),
  // { id, reply } (empty removes it) -> the review
  reply: ({ id, reply }) => companyFetch(`/api/v1/reviews/${id}/reply`, { method: "PUT", body: { reply } }),
};
