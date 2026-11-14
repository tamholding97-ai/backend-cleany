import { companyBlob, companyFetch } from "@/lib/company-api-client";

// The company's orders (the Companies API: partner-api/src/modules/partner/orders.ts), the same for a partner and
// Cleany's own company: the list by tab, one order, who can do it, and each step (answering the order as it is now).
export const ordersService = {
  // { tab: new | upcoming | active | past, q } -> { orders, counts }
  list: (query) => companyFetch("/api/v1/orders", { query }),
  // -> { order, lines, team, payments, events, can }
  get: (id) => companyFetch(`/api/v1/orders/${id}`),
  // -> { needed, members: [{ id, name, nameAr, jobTitle, free, reason }] }
  candidates: (id) => companyFetch(`/api/v1/orders/${id}/candidates`),
  // The 45-minute site visit at start: -> { start, end, members: [{ id, name, free, reason }] }
  visitCandidates: (id, start) => companyFetch(`/api/v1/orders/${id}/visit-candidates`, { query: { start } }),
  // step: accept { start } · assign { staffIds } · on-the-way · arrived · start · checklist { done } · finish · payment { method, amount } · unable { reason }
  step: ({ id, step, body }) => companyFetch(`/api/v1/orders/${id}/${step}`, { method: "POST", body: body ?? {} }),
  // The customer's photo or video sent with the request (files[].url), as a Blob
  file: (url) => companyBlob(url),
};
