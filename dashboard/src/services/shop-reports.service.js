import { apiBlob, apiFetch } from "@/lib/api-client";
import { companyBlob, companyFetch } from "@/lib/company-api-client";

// The shop's reports (Cleany Mart, delivery 7, part 3): Cleany's team, every shop or one (dashboard-api
// …/shop/reports.ts), and a shop's company, its own shops (partner-api …/shop/reports.ts). The same calls on both:
// report(query) -> the report; orders(query) -> { orders, total, page, pageSize, pages }; file(query & { format, lang })
// -> the Excel or PDF as a Blob. query: { from, to, store?, branch?, method?, driver?, product?, category?, employee? }
const search = (query) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  return p.toString();
};

export const shopReportsService = {
  team: {
    report: (query) => apiFetch("/api/v1/shop/reports", { query }),
    orders: (query) => apiFetch("/api/v1/shop/reports/orders", { query }),
    file: (query) => apiBlob(`/api/v1/shop/reports/file?${search(query)}`),
  },
  company: {
    report: (query) => companyFetch("/api/v1/shop/reports", { query }),
    orders: (query) => companyFetch("/api/v1/shop/reports/orders", { query }),
    file: (query) => companyBlob(`/api/v1/shop/reports/file?${search(query)}`),
  },
};
