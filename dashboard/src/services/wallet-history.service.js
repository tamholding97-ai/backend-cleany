import { apiBlob, apiFetch } from "@/lib/api-client";
import { companyBlob, companyFetch } from "@/lib/company-api-client";

// A company's wallet history: the company's own (the Companies API: its Wallet page), or any company's for
// Cleany's team (the Dashboard API: Partners -> a company -> Wallet), with the same shapes, so the panel is shared.
// { month, kind, wallet, status, page, pageSize } -> { months: [{ month, in, out, count }], items, total, page, pageSize, pages }

export const companyWalletHistory = {
  key: ["wallet-history", "own"],
  list: (query) => companyFetch("/api/v1/wallets/history", { query }),
  // The printable receipt (HTML), as a blob
  receipt: (id) => companyBlob(`/api/v1/wallets/history/${id}/receipt`),
};

export const adminWalletHistory = (companyId) => ({
  key: ["wallet-history", companyId],
  list: (query) => apiFetch(`/api/v1/companies/${companyId}/wallet/history`, { query }),
  receipt: (id) => apiBlob(`/api/v1/companies/${companyId}/wallet/history/${id}/receipt`),
  // { amount (+ credit, − debit), category? (empty: the main wallet), reason } -> { id, ref }
  adjust: (body) => apiFetch(`/api/v1/companies/${companyId}/wallet/adjustments`, { method: "POST", body }),
});
