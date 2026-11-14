import { apiFetch } from "@/lib/api-client";
import { companyFetch } from "@/lib/company-api-client";

// Reports: every company's (dashboard-api/src/modules/reports) and a company's own (partner-api …/partner/reports).
// { from, to, companyId?, category? } -> { period, scope, current, previous, timeline, bookings, payments, cancellations, companies, shop }
export const reportsService = {
  all: (query) => apiFetch("/api/v1/reports", { query }),
  company: (query) => companyFetch("/api/v1/reports", { query }),
};
