import { apiFetch } from "@/lib/api-client";
import { companyFetch } from "@/lib/company-api-client";

// The change log (delivery 7, part 4): a company's own (the Companies API: its Change log page, owner and managers),
// or any company's for Cleany's team (the Dashboard API: Partners -> a company -> Change log), with the same shapes,
// so the panel is shared. { q, area, by, store, from, to, page, pageSize } -> { items, total, page, pageSize, pages, people }

export const companyChangeLog = {
  key: ["change-log", "own"],
  list: (query) => companyFetch("/api/v1/change-log", { query }),
};

export const adminChangeLog = (companyId) => ({
  key: ["change-log", companyId],
  list: (query) => apiFetch(`/api/v1/companies/${companyId}/change-log`, { query }),
});
