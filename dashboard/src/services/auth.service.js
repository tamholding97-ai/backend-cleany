import { apiFetch } from "@/lib/api-client";

export const authService = {
  // -> { accessToken, … } or, with two-step verification on, { twoFactorRequired, challengeToken, expiresInSeconds }
  login: (email, password) => apiFetch("/api/v1/auth/login", { method: "POST", body: { email, password } }),
  // The code from the authenticator app (or a backup code) after the password -> { accessToken, …, backupCodesLeft }
  verifyTwoFactor: (challengeToken, code) => apiFetch("/api/v1/auth/2fa/verify", { method: "POST", body: { challengeToken, code } }),
  me: () => apiFetch("/api/v1/auth/me"),
  changePassword: (currentPassword, newPassword) =>
    apiFetch("/api/v1/auth/change-password", { method: "POST", body: { currentPassword, newPassword } }),
  forgotPassword: (email) => apiFetch("/api/v1/auth/forgot-password", { method: "POST", body: { email } }),
  acceptInvite: (token, newPassword) => apiFetch("/api/v1/auth/accept-invite", { method: "POST", body: { token, newPassword } }),
  resetPassword: (token, newPassword) => apiFetch("/api/v1/auth/reset-password", { method: "POST", body: { token, newPassword } }),
  // Two-step verification for the signed-in admin
  twoFactorSetup: () => apiFetch("/api/v1/auth/2fa/setup", { method: "POST", body: {} }),
  twoFactorEnable: (code) => apiFetch("/api/v1/auth/2fa/enable", { method: "POST", body: { code } }),
  twoFactorDisable: (password) => apiFetch("/api/v1/auth/2fa/disable", { method: "POST", body: { password } }),
  newBackupCodes: (password) => apiFetch("/api/v1/auth/2fa/backup-codes", { method: "POST", body: { password } }),
};
