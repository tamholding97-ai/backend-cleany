import { companyFetch } from "@/lib/company-api-client";

// The Companies API's sign-up and sign-in (partner-api/src/modules/auth)
export const companyAuthService = {
  // { email, password, lang } -> { verify, email, signup, expiresInMinutes, devCode? }
  register: (body) => companyFetch("/api/v1/auth/register", { method: "POST", body }),
  // { email, code, signup } -> tokens + account (the login is made now)
  verify: (body) => companyFetch("/api/v1/auth/verify", { method: "POST", body }),
  resend: (body) => companyFetch("/api/v1/auth/resend", { method: "POST", body }),
  // -> { data: tokens + account, code: null } or { data: { verify, email, signup… }, code: "EMAIL_UNVERIFIED" }
  login: (email, password) => companyFetch("/api/v1/auth/login", { method: "POST", body: { email, password }, withCode: true }),
  logout: (everywhere = false) => companyFetch("/api/v1/auth/logout", { method: "POST", body: { everywhere } }),
  forgotPassword: (email) => companyFetch("/api/v1/auth/forgot-password", { method: "POST", body: { email } }),
  // -> tokens + account
  resetPassword: (token, password) => companyFetch("/api/v1/auth/reset-password", { method: "POST", body: { token, password } }),
  me: () => companyFetch("/api/v1/me"),
  updateMe: (body) => companyFetch("/api/v1/me", { method: "PATCH", body }),
  changePassword: (currentPassword, newPassword) => companyFetch("/api/v1/me/password", { method: "POST", body: { currentPassword, newPassword } }),
};
