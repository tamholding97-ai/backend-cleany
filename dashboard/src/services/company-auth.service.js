import { companyFetch } from "@/lib/company-api-client";

// The Companies API's sign-in (partner-api/src/modules/auth). There's no sign-up: companies apply on the website.
export const companyAuthService = {
  // -> tokens + account (NOT_APPROVED_YET / COMPANY_DECLINED: the company's logins can't sign in now)
  login: (email, password) => companyFetch("/api/v1/auth/login", { method: "POST", body: { email, password } }),
  logout: (everywhere = false) => companyFetch("/api/v1/auth/logout", { method: "POST", body: { everywhere } }),
  forgotPassword: (email) => companyFetch("/api/v1/auth/forgot-password", { method: "POST", body: { email } }),
  // -> tokens + account
  resetPassword: (token, password) => companyFetch("/api/v1/auth/reset-password", { method: "POST", body: { token, password } }),
  // The new contact email Cleany's team set, confirmed from the emailed link -> { email, company, applying }
  confirmEmail: (token) => companyFetch("/api/v1/auth/confirm-email", { method: "POST", body: { token } }),
  me: () => companyFetch("/api/v1/me"),
  updateMe: (body) => companyFetch("/api/v1/me", { method: "PATCH", body }),
  changePassword: (currentPassword, newPassword) => companyFetch("/api/v1/me/password", { method: "POST", body: { currentPassword, newPassword } }),
  // After delivery 8: Email notices, the shop notices this login also gets by email -> { email, items }
  emails: () => companyFetch("/api/v1/me/emails"),
  setEmail: (key, enabled) => companyFetch("/api/v1/me/emails", { method: "PATCH", body: { key, enabled } }),
};
