import { apiFetch } from "@/lib/api-client";

// The Companies API's sign-up and sign-in (partner-api/src/modules/auth)
export const authService = {
  // { email, password, lang } -> { verify, email, signup, expiresInMinutes, devCode? }
  register: (body) => apiFetch("/api/v1/auth/register", { method: "POST", body }),
  // { email, code, signup } -> tokens + account (the login is made now)
  verify: (body) => apiFetch("/api/v1/auth/verify", { method: "POST", body }),
  resend: (body) => apiFetch("/api/v1/auth/resend", { method: "POST", body }),
  // -> { data: tokens + account, code: null } or { data: { verify, email, signup… }, code: "EMAIL_UNVERIFIED" }
  login: (email, password) => apiFetch("/api/v1/auth/login", { method: "POST", body: { email, password }, withCode: true }),
  logout: (everywhere = false) => apiFetch("/api/v1/auth/logout", { method: "POST", body: { everywhere } }),
  forgotPassword: (email) => apiFetch("/api/v1/auth/forgot-password", { method: "POST", body: { email } }),
  // -> tokens + account
  resetPassword: (token, password) => apiFetch("/api/v1/auth/reset-password", { method: "POST", body: { token, password } }),
  me: () => apiFetch("/api/v1/me"),
  updateMe: (body) => apiFetch("/api/v1/me", { method: "PATCH", body }),
  changePassword: (currentPassword, newPassword) => apiFetch("/api/v1/me/password", { method: "POST", body: { currentPassword, newPassword } }),
};
