import { createHash, randomBytes } from "node:crypto";
import type { Locale } from "@/config/constants";
import { env } from "@/config/env";
import { withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { signAccessToken } from "@/lib/jwt";
import { sendMail, type MailResult } from "@/lib/mailer";
import { hashPassword, verifyPassword } from "@/lib/password";
import { hitRateLimit, resetRateLimit } from "@/lib/rate-limit";
import { findUserById } from "@/modules/users/users.repository";
import { presentUser } from "@/modules/users/users.service";
import type { UserRow } from "@/modules/users/users.types";
import { inviteEmail, resetLinkEmail } from "./auth.emails";
import {
  activateUser,
  findLoginCandidate,
  findPasswordHash,
  findUsableReset,
  insertPasswordReset,
  markResetUsed,
  recordLogin,
  setPassword,
} from "./auth.repository";
import type { AuthUser, LoginResult } from "./auth.types";
import { backupCodesLeft, challengeFor, twoFactorRequired } from "./two-factor";
import type { AcceptInviteBody, ChangePasswordBody, ForgotPasswordBody, LoginBody, ResetPasswordBody } from "./auth.validation";

const MAX_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000;

const invalidCredentials = () => new AppError("INVALID_CREDENTIALS", "Invalid email or password");

export async function login({ email, password }: LoginBody, clientIp: string): Promise<LoginResult | Awaited<ReturnType<typeof challengeFor>>> {
  // Limit per email+IP and per IP, so one address can't hammer many accounts
  const keys = [`login:${clientIp}:${email}`, `login-ip:${clientIp}`];
  const limited = [hitRateLimit(keys[0], MAX_ATTEMPTS, WINDOW_MS), hitRateLimit(keys[1], MAX_ATTEMPTS * 5, WINDOW_MS)];
  if (limited.some(Boolean)) {
    throw new AppError("TOO_MANY_ATTEMPTS", "Too many sign-in attempts. Try again later.");
  }

  const user = await findLoginCandidate(email);
  // Always runs bcrypt, even for unknown emails, so timing doesn't reveal which accounts exist
  const valid = await verifyPassword(password, user?.password_hash);
  if (!user || !valid) throw invalidCredentials();
  if (user.status === "suspended") throw new AppError("ACCOUNT_SUSPENDED", "Account is suspended");
  if (user.status !== "active") throw invalidCredentials();

  resetRateLimit(keys[0]);
  // Two-step verification on: the code next (POST /auth/2fa/verify), no tokens yet
  if (user.two_factor_enabled) return challengeFor(user.id);
  await recordLogin(user.id);
  const { token, expiresIn } = await signAccessToken(user.id);
  return {
    accessToken: token,
    tokenType: "Bearer",
    expiresIn,
    user: { id: user.id, name: user.name, email: user.email },
  };
}

export async function me(user: AuthUser, locale: Locale) {
  const required = await twoFactorRequired();
  return {
    ...presentUser(user, locale),
    permissions: user.permissions,
    /** Settings require two-step verification and this admin hasn't set it up: the dashboard opens the setup */
    twoFactorSetupRequired: required && !user.two_factor_enabled,
    backupCodesLeft: user.two_factor_enabled ? await backupCodesLeft(user.id) : null,
  };
}

// ---------------------------------------------------------------- passwords

const RESET_MINUTES = 30;
const INVITE_HOURS = 48;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const dashboardUrl = () => (env().DASHBOARD_URL ?? env().CORS_ORIGINS[0] ?? "").replace(/\/$/, "");

/**
 * Emails an invited admin a link to set their password (valid 48 hours), replacing earlier links.
 * Returns whether the email went out; the admin who invited them sees that.
 */
export async function sendInviteLink(
  user: { id: string; name: string; email: string; roleEn: string; roleAr: string },
  invitedBy: { id: string; name: string } | null,
  locale: Locale,
): Promise<MailResult> {
  const token = randomBytes(32).toString("base64url");
  await insertPasswordReset({
    userId: user.id,
    tokenHash: sha256(token),
    ip: null,
    minutes: INVITE_HOURS * 60,
    purpose: "invite",
    sentBy: invitedBy?.id ?? null,
  });
  const link = `${dashboardUrl()}/${locale}/accept-invite?token=${encodeURIComponent(token)}`;
  const result = await sendMail(
    inviteEmail({ name: user.name, email: user.email, link, hours: INVITE_HOURS, invitedBy: invitedBy?.name ?? null, roleEn: user.roleEn, roleAr: user.roleAr }),
  );
  if (!result.sent) console.warn(`[auth] invite for ${user.email} not sent (${result.reason})`);
  return result;
}

/** The signed-in admin changes their password. Other sessions end; this one gets a new token. */
export async function changePassword(user: AuthUser, input: ChangePasswordBody) {
  const key = `change-password:${user.id}`;
  if (hitRateLimit(key, 10, WINDOW_MS)) throw new AppError("TOO_MANY_ATTEMPTS", "Too many attempts. Try again later.");
  const current = await findPasswordHash(user.id);
  if (!(await verifyPassword(input.currentPassword, current?.password_hash))) {
    throw new AppError("CURRENT_PASSWORD_INCORRECT", "Current password is incorrect");
  }
  if (input.currentPassword === input.newPassword) {
    throw new AppError("PASSWORD_UNCHANGED", "The new password must be different from the current one");
  }
  await setPassword(user.id, await hashPassword(input.newPassword));
  resetRateLimit(key);
  // Issued after password_changed_at's second, so it outlives the sign-out of older tokens
  await new Promise((resolve) => setTimeout(resolve, 1000 - (Date.now() % 1000) + 5));
  const { token, expiresIn } = await signAccessToken(user.id);
  return { passwordChanged: true, accessToken: token, tokenType: "Bearer" as const, expiresIn };
}

/**
 * Emails a reset link to an active admin. Always the same answer, so it can't be used to find
 * out which emails have accounts.
 */
export async function forgotPassword(input: ForgotPasswordBody, clientIp: string, locale: Locale) {
  const limited = [hitRateLimit(`forgot:${clientIp}`, 10, WINDOW_MS), hitRateLimit(`forgot:${input.email}`, 3, WINDOW_MS)];
  if (limited.some(Boolean)) throw new AppError("TOO_MANY_ATTEMPTS", "Too many attempts. Try again later.");

  const user = await findLoginCandidate(input.email);
  // An invited admin whose link expired gets a fresh invite instead
  if (user && user.status === "invited") {
    const full = await findUserById(user.id);
    if (full) await sendInviteLink(inviteeOf(full), null, locale);
    return { sent: true };
  }
  if (user && user.status === "active") {
    const token = randomBytes(32).toString("base64url");
    await insertPasswordReset({ userId: user.id, tokenHash: sha256(token), ip: clientIp, minutes: RESET_MINUTES });
    const link = `${dashboardUrl()}/${locale}/reset-password?token=${encodeURIComponent(token)}`;
    const result = await sendMail(resetLinkEmail({ name: user.name, email: user.email, link, minutes: RESET_MINUTES }));
    if (!result.sent) console.warn(`[auth] reset link for ${user.email} not sent (${result.reason})`);
  }
  return { sent: true };
}

/** Sets a new password from the emailed link. Every session of that admin ends. */
export async function resetPassword(input: ResetPasswordBody, clientIp: string) {
  if (hitRateLimit(`reset:${clientIp}`, 20, WINDOW_MS)) throw new AppError("TOO_MANY_ATTEMPTS", "Too many attempts. Try again later.");
  const newHash = await hashPassword(input.newPassword);
  await withTransaction(async (tx) => {
    const reset = await findUsableReset(sha256(input.token), tx);
    if (!reset || reset.purpose !== "reset" || reset.status !== "active") {
      throw new AppError("RESET_LINK_INVALID", "This link has expired or was already used. Ask for a new one.");
    }
    await markResetUsed(reset.id, tx);
    await setPassword(reset.user_id, newHash, tx);
  });
  return { passwordReset: true };
}

/** The invited admin sets their first password from the emailed link and becomes active. */
export async function acceptInvite(input: AcceptInviteBody, clientIp: string) {
  if (hitRateLimit(`accept-invite:${clientIp}`, 20, WINDOW_MS)) throw new AppError("TOO_MANY_ATTEMPTS", "Too many attempts. Try again later.");
  const newHash = await hashPassword(input.newPassword);
  await withTransaction(async (tx) => {
    const invite = await findUsableReset(sha256(input.token), tx);
    if (!invite || invite.purpose !== "invite" || invite.status !== "invited") {
      throw new AppError("INVITE_LINK_INVALID", "This invitation has expired or was already used. Ask for a new one.");
    }
    await markResetUsed(invite.id, tx);
    await setPassword(invite.user_id, newHash, tx);
    await activateUser(invite.user_id, tx);
  });
  return { accepted: true };
}

/** What an invite email needs about the invited admin. */
export function inviteeOf(row: UserRow) {
  return { id: row.id, name: row.name, email: row.email, roleEn: row.role_name_en ?? "", roleAr: row.role_name_ar ?? row.role_name_en ?? "" };
}
