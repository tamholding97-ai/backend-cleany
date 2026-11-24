import { apiBlob, apiFetch } from "@/lib/api-client";

// The partner program, as Cleany's team runs it (dashboard-api/src/modules/partners): applications, the
// companies' pages and the steps on them, bank transfers to check, and the program's and wallets' settings.
export const partnersService = {
  // { tab: waiting | company | declined | all, q } -> { applications, counts }
  applications: (query) => apiFetch("/api/v1/applications", { query }),
  // { tab: all | ready | profiles | active | waiting | suspended, q } -> { companies, counts }
  companies: (query) => apiFetch("/api/v1/companies", { query }),
  // -> { company, stage, info, checklist, visible, application, categories, areas, agreement, agreementHistory, profile, services, wallets, logins, can }
  company: (id) => apiFetch(`/api/v1/companies/${id}`),
  // -> { events } (newest first, the team's notes included)
  timeline: (id) => apiFetch(`/api/v1/companies/${id}/timeline`),
  note: ({ id, text }) => apiFetch(`/api/v1/companies/${id}/notes`, { method: "POST", body: { text } }),
  /**
   * A step on the company page -> the page as it is now. `step`: review · request-info · approve · decline · agreement ·
   * agreement/review · agreement/verify · agreement/corrections · profile/publish · profile/return · activate · suspend · reinstate
   */
  step: ({ id, step, body }) => apiFetch(`/api/v1/companies/${id}/${step}`, { method: "POST", body: body ?? {} }),
  // { commissionPct, settlementDays, reason }
  terms: ({ id, ...body }) => apiFetch(`/api/v1/companies/${id}/terms`, { method: "PUT", body }),
  // { categories, message? }
  categories: ({ id, ...body }) => apiFetch(`/api/v1/companies/${id}/categories`, { method: "PUT", body }),
  // -> { applications, companies, transfers, documents }: what waits for the team (the menu's badges)
  counts: () => apiFetch("/api/v1/partners/counts"),
  // -> { notifyEmails, defaultTerms }
  settings: () => apiFetch("/api/v1/partners/settings"),
  saveSettings: (body) => apiFetch("/api/v1/partners/settings", { method: "PUT", body }),
  // { status: pending | decided | all, companyId? } -> { transfers, counts: { pending } }
  transfers: (query) => apiFetch("/api/v1/transfers", { query }),
  confirmTransfer: (id) => apiFetch(`/api/v1/transfers/${id}/confirm`, { method: "POST", body: {} }),
  rejectTransfer: ({ id, reason }) => apiFetch(`/api/v1/transfers/${id}/reject`, { method: "POST", body: { reason } }),
  // -> { activationAmount, minDeposit, maxPendingTransfers, lowBalance, methods, bank: { bank, name, iban, swift } }
  walletSettings: () => apiFetch("/api/v1/wallets/settings"),
  // Mart delivery 8: -> { totals, companies: [{ company, shops, cards, bank, lastPayout }], recent }
  payouts: () => apiFetch("/api/v1/payouts"),
  // { companyId, amount, reference, paidOn, note? } -> { payout, cards }
  recordPayout: (body) => apiFetch("/api/v1/payouts", { method: "POST", body }),
  saveWalletSettings: (body) => apiFetch("/api/v1/wallets/settings", { method: "PUT", body }),
  // A company's private file (a document, its agreement's signature, a transfer slip) -> Blob
  file: (id) => apiBlob(`/api/v1/files/${id}`),
  // Cleany Mart step 6: a document the team adds ({ id, kind: cr · trade · profile · license · other, file, expiresOn }) or
  // removes (delivery 7: the CR certificate and the trade licence come with their last valid day, YYYY-MM-DD)
  addDocument: ({ id, kind, file, expiresOn, number }) => {
    const form = new FormData();
    form.set("kind", kind);
    if (expiresOn) form.set("expiresOn", expiresOn);
    // After delivery 8: the trade licence's number (optional)
    if (number) form.set("number", number);
    form.set("file", file);
    return apiFetch(`/api/v1/companies/${id}/documents`, { method: "POST", body: form });
  },
  // Delivery 7, Partners -> Documents: { tab: review | expiring | expired | missing, kind?, q?, page, pageSize } -> { items, counts, total, today }
  documents: (query) => apiFetch("/api/v1/partners/documents", { query }),
  // A renewal the company sent: { companyId, docId, decision: approve | reject, note?, expiresOn?, number? } -> { companyId, expiring }
  reviewDocument: ({ companyId, docId, ...body }) => apiFetch(`/api/v1/companies/${companyId}/documents/${docId}/review`, { method: "POST", body }),
  // The last valid day of a CR certificate or trade licence in force: { companyId, docId, expiresOn: YYYY-MM-DD | null }
  setDocumentDate: ({ companyId, docId, expiresOn }) => apiFetch(`/api/v1/companies/${companyId}/documents/${docId}/expiry`, { method: "PUT", body: { expiresOn } }),
  // After delivery 8: the trade licence's number, added or corrected: { companyId, docId, number | null } -> { id, kind, number }
  setLicenceNumber: ({ companyId, docId, number }) => apiFetch(`/api/v1/companies/${companyId}/documents/${docId}/number`, { method: "PUT", body: { number } }),
  removeDocument: ({ id, documentId }) => apiFetch(`/api/v1/companies/${id}/documents/${documentId}`, { method: "DELETE" }),
  // The signed agreement as a PDF (the current one, or `agreementId`) -> Blob
  agreementPdf: (id, agreementId) => apiBlob(`/api/v1/companies/${id}/agreement/pdf${agreementId ? `?agreementId=${agreementId}` : ""}`),
  // { email, reason? } -> the company page (the new address confirms it from an emailed link)
  changeEmail: ({ id, ...body }) => apiFetch(`/api/v1/companies/${id}/contact-email`, { method: "POST", body }),
  cancelEmailChange: ({ id }) => apiFetch(`/api/v1/companies/${id}/contact-email`, { method: "DELETE" }),
  // { mode: invite, email, legalName?, nameEn?, nameAr?, contactName?, lang, message? } or { mode: direct, …the application } -> the company page
  addCompany: (body) => apiFetch("/api/v1/companies", { method: "POST", body }),
  // { message? } -> the company page (the invitation emailed again)
  resendInvite: ({ id, ...body }) => apiFetch(`/api/v1/companies/${id}/invite`, { method: "POST", body }),
};
