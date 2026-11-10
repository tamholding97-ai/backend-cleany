import { companyBlob, companyFetch } from "@/lib/company-api-client";

const form = (fields) => {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) if (value !== undefined && value !== null && value !== "") body.set(key, value);
  return body;
};

// The partner program, as the company goes through it (partner-api/src/modules/partner, users, wallets/transfers):
// its application and documents, the agreement it signs online, its public profile, its colleagues' logins, bank
// transfers into its wallet, its timeline and its bell.
export const companyPartnerService = {
  // -> { categories, areas, companyTypes, cities, employees, days, emergency, documents, upload, team }
  options: () => companyFetch("/api/v1/application/options"),
  // -> { status, stage, info, editable, canSubmit, application, documents, gaps, request, declined… }
  application: () => companyFetch("/api/v1/application"),
  saveApplication: (body) => companyFetch("/api/v1/application", { method: "PUT", body }),
  // -> the document { id, name, kind, mimeType, sizeBytes… }
  uploadDocument: ({ kind, file }) => companyFetch("/api/v1/application/documents", { method: "POST", body: form({ kind, file }) }),
  removeDocument: (id) => companyFetch(`/api/v1/application/documents/${id}`, { method: "DELETE" }),
  submit: () => companyFetch("/api/v1/application/submit", { method: "POST", body: { consent: true } }),
  // { message, documentIds }
  reply: (body) => companyFetch("/api/v1/application/reply", { method: "POST", body }),

  // -> { partnerStatus, agreement: { status, terms, details, document, canSign… } | null, history }
  agreement: () => companyFetch("/api/v1/agreement"),
  // { signatoryName, signatoryTitle, legalName, crNumber, address, bankName, accountName, iban, swift, signature (PNG data URL), accept }
  sign: (body) => companyFetch("/api/v1/agreement/sign", { method: "POST", body }),

  // -> { status, editable, published, profile, live, pending, pictures, contact, categories, services, note, gaps, canSubmit, options… }
  profile: () => companyFetch("/api/v1/profile"),
  saveProfile: (body) => companyFetch("/api/v1/profile", { method: "PUT", body }),
  uploadPicture: ({ purpose, file }) => companyFetch(`/api/v1/profile/pictures/${purpose}`, { method: "POST", body: form({ file }) }),
  removePicture: (purpose) => companyFetch(`/api/v1/profile/pictures/${purpose}`, { method: "DELETE" }),
  submitProfile: () => companyFetch("/api/v1/profile/submit", { method: "POST", body: {} }),
  discardProfile: () => companyFetch("/api/v1/profile/discard", { method: "POST", body: {} }),

  // -> { events } (newest first)
  timeline: () => companyFetch("/api/v1/timeline"),
  // -> { notices, unread, more }
  notices: () => companyFetch("/api/v1/notices", { query: { limit: 20 } }),
  readAllNotices: () => companyFetch("/api/v1/notices/read-all", { method: "POST", body: {} }),

  // The owner: -> { users }
  users: () => companyFetch("/api/v1/users"),
  // { email, name, role } -> { user, devLink? }
  invite: (body) => companyFetch("/api/v1/users", { method: "POST", body }),
  updateUser: ({ id, ...body }) => companyFetch(`/api/v1/users/${id}`, { method: "PATCH", body }),
  removeUser: (id) => companyFetch(`/api/v1/users/${id}`, { method: "DELETE" }),
  resendInvite: (id) => companyFetch(`/api/v1/users/${id}/resend`, { method: "POST", body: {} }),
  // The invitation page (signed out): -> { email, name, role, company, invitedBy }
  invitation: (token) => companyFetch("/api/v1/auth/invite", { query: { token } }),
  // { token, name, password } -> tokens + account
  acceptInvite: (body) => companyFetch("/api/v1/auth/accept-invite", { method: "POST", body }),

  // -> { settings: { activationAmount, minDeposit, maxDeposit, maxPending, methods, bank }, canSend, cantSend, pending, transfers }
  transfers: () => companyFetch("/api/v1/wallets/transfers"),
  // The owner: { amount, reference, note, slip (File) } -> { transfer, …transfers }
  sendTransfer: ({ amount, reference, note, slip }) => companyFetch("/api/v1/wallets/transfers", { method: "POST", body: form({ amount, reference, note, slip }) }),

  // A partner's service photo waits for Cleany -> the service
  uploadServicePhoto: ({ id, file }) => companyFetch(`/api/v1/services/${id}/photo`, { method: "POST", body: form({ file }) }),
  removeServicePhoto: (id) => companyFetch(`/api/v1/services/${id}/photo`, { method: "DELETE" }),

  // The company's private file (a document, the agreement's signature, a transfer slip) -> Blob
  file: (id) => companyBlob(`/api/v1/files/${id}`),
};
