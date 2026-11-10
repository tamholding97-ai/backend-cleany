import { env } from "@/config/env";
import { INVITE_LINK_DAYS, LOGIN_LOCK_MINUTES, LOGIN_MAX_FAILURES, RESET_LINK_DAYS } from "@/config/constants";
import type { ClientInfo } from "@/lib/client-info";
import { withTransaction } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { signAccessToken } from "@/lib/jwt";
import { isMailConfigured, sendMail } from "@/lib/mailer";
import { hashPassword, verifyPassword } from "@/lib/password";
import { hitRateLimit } from "@/lib/rate-limit";
import { loadAccount } from "@/modules/account/account.service";
import * as repo from "./auth.repository";
import { resetLinkEmail } from "./auth.emails";
import type { Tokens } from "./auth.types";

// Company logins: sign in, refresh, sign out, forgot / reset password, invitations. There is no sign-up: a
// company applies without a login (modules/partner/apply.ts) and gets its owner's login when Cleany approves it
// (an emailed link to set the password, accepted like a colleague's invitation). Its logins sign in from then on,
// unless it is declined. The answers never say whether an email has a login.

const dev = () => process.env.NODE_ENV !== "production" && !isMailConfigured();
/** In development without a mail server the link also comes back (and goes to the log), so it works locally */
export const devExtra = (value: string, what: "code" | "link", email: string) => {
  if (!dev()) return {};
  console.info(`[partner-api] (development) ${what} for ${email}: ${value}`);
  return what === "code" ? { devCode: value } : { devLink: value };
};

// Links in emails open the dashboard (admin.cleany.qa), where companies sign in too
export const dashboardUrl = (lang: string, path: string) => `${env().DASHBOARD_URL.replace(/\/$/, "")}/${lang}${path}`;

/** Why the company's logins can't sign in now, or null (logins come with the approval; a declined company's stop) */
async function companyRefusal(companyId: string) {
  const reason = await repo.companyLoginRefusal(companyId);
  if (reason === "not_approved") return new AppError("NOT_APPROVED_YET", "Your company's application is still with Cleany: you'll get an email to set your login once it's approved");
  if (reason === "declined") return new AppError("COMPANY_DECLINED", "Your company's application wasn't approved, so its logins can't sign in");
  return null;
}

interface Origin {
  ip: string;
  userAgent: string | null;
  client: ClientInfo;
}

/** Signs a login in: a new sign-in (session family) with its refresh token, and the account */
async function signIn(userId: string, origin: Origin, q?: Parameters<typeof repo.createSession>[1]) {
  const session = await repo.createSession(
    {
      userId,
      client: origin.client.platform ? "app" : "web",
      deviceId: origin.client.deviceId,
      days: env().REFRESH_TOKEN_DAYS,
      ip: origin.ip,
      userAgent: origin.userAgent,
    },
    q,
  );
  const access = await signAccessToken(userId, session.familyId);
  const tokens: Tokens = { accessToken: access.token, expiresIn: access.expiresIn, refreshToken: session.token, refreshExpiresAt: session.expiresAt.toISOString() };
  return tokens;
}

// ---------------------------------------------------------------- sign-in, refresh, sign-out

export async function login(input: { email: string; password: string }, origin: Origin) {
  if (hitRateLimit(`login:ip:${origin.ip}`, 30, 15 * 60_000) || hitRateLimit(`login:email:${input.email}`, 10, 15 * 60_000)) {
    throw Errors.tooManyAttempts();
  }
  const user = await repo.findUserByEmail(input.email);
  if (!user) {
    await verifyPassword(input.password, null); // the same time either way
    throw Errors.invalidCredentials();
  }

  if (user.locked_until && user.locked_until > new Date()) throw Errors.tooManyAttempts();
  const ok = await verifyPassword(input.password, user.password_hash);
  if (!ok) {
    await repo.recordFailedLogin(user.id, LOGIN_MAX_FAILURES, LOGIN_LOCK_MINUTES);
    throw Errors.invalidCredentials();
  }
  if (user.status === "suspended") throw new AppError("ACCOUNT_SUSPENDED", "This login is suspended");
  if (user.status !== "active") throw Errors.invalidCredentials();
  // The password was right: the company's own reason can be said
  const refusal = await companyRefusal(user.company_id);
  if (refusal) throw refusal;

  await repo.recordLogin(user.id);
  const tokens = await signIn(user.id, origin);
  return { ...tokens, account: await loadAccount(user.id) };
}

/** A new access token for a refresh token. The refresh token is replaced each time; reusing an old one ends the sign-in. */
export async function refresh(input: { refreshToken: string }, origin: Origin) {
  if (hitRateLimit(`refresh:ip:${origin.ip}`, 120, 60_000)) throw Errors.tooManyAttempts();
  // Problems are returned, not thrown, so what the transaction ended (a reused token's sign-in) is kept
  const outcome = await withTransaction(async (client): Promise<{ tokens: Tokens } | { problem: "ended" | "suspended" }> => {
    const session = await repo.findSessionByToken(input.refreshToken, client);
    if (!session) return { problem: "ended" };
    if (session.revoked_at) {
      // An old refresh token used again: someone may have copied it. End the whole sign-in.
      if (session.revoked_reason === "rotated") await repo.revokeFamily(session.family_id, "reuse_detected", client);
      return { problem: "ended" };
    }
    if (session.expires_at <= new Date()) return { problem: "ended" };
    const user = await repo.findUserById(session.company_user_id, client);
    if (!user || user.status !== "active" || (await repo.companyLoginRefusal(user.company_id, client))) {
      await repo.revokeFamily(session.family_id, "account_blocked", client);
      return { problem: user?.status === "suspended" ? "suspended" : "ended" };
    }
    const next = await repo.createSession(
      {
        userId: user.id,
        familyId: session.family_id,
        client: origin.client.platform ? "app" : "web",
        deviceId: origin.client.deviceId,
        days: env().REFRESH_TOKEN_DAYS,
        ip: origin.ip,
        userAgent: origin.userAgent,
      },
      client,
    );
    await repo.revokeSession(session.id, "rotated", next.id, client);
    const access = await signAccessToken(user.id, session.family_id);
    return { tokens: { accessToken: access.token, expiresIn: access.expiresIn, refreshToken: next.token, refreshExpiresAt: next.expiresAt.toISOString() } };
  });
  if ("problem" in outcome) throw outcome.problem === "suspended" ? Errors.accountSuspended() : Errors.sessionEnded();
  return outcome.tokens;
}

/** Signs out this sign-in, or every sign-in of the login (`everywhere`) */
export async function logout(userId: string, sessionFamily: string, everywhere: boolean) {
  if (everywhere) await repo.revokeAllSessions(userId, "logout_all");
  else await repo.revokeFamily(sessionFamily, "logout");
  return { ok: true };
}

// ---------------------------------------------------------------- forgot / reset password

export async function forgotPassword(input: { email: string }, origin: Origin) {
  if (hitRateLimit(`forgot:ip:${origin.ip}`, 10, 60 * 60_000) || hitRateLimit(`forgot:email:${input.email}`, 3, 60 * 60_000)) {
    throw Errors.tooManyAttempts();
  }
  const user = await repo.findUserByEmail(input.email);
  // The same answer whether or not the email has a login (or its company lets it in)
  if (!user || user.status === "suspended" || (await repo.companyLoginRefusal(user.company_id))) return { ok: true };
  const token = await repo.createLinkToken(user.id, "reset", RESET_LINK_DAYS);
  const link = dashboardUrl(user.lang, `/company/reset-password?token=${encodeURIComponent(token)}`);
  await sendMail(resetLinkEmail(user.email, link, RESET_LINK_DAYS, user.lang));
  return { ok: true, ...devExtra(link, "link", user.email) };
}

/** Sets the new password from the emailed link, ends every other sign-in, and signs in */
export async function resetPassword(input: { token: string; password: string }, origin: Origin) {
  if (hitRateLimit(`reset:ip:${origin.ip}`, 20, 15 * 60_000)) throw Errors.tooManyAttempts();
  const passwordHash = await hashPassword(input.password);
  const userId = await withTransaction(async (client) => {
    const link = await repo.findLinkToken(input.token, "reset", client);
    if (!link) throw Errors.badLink();
    const user = await repo.findUserById(link.company_user_id, client);
    if (!user || user.status === "removed" || user.status === "suspended") throw Errors.badLink();
    if (await repo.companyLoginRefusal(user.company_id, client)) throw Errors.badLink();
    await repo.setPassword(user.id, passwordHash, client);
    await repo.useLinkToken(link.id, client);
    await repo.revokeAllSessions(user.id, "password_changed", null, client);
    return user.id;
  });
  const tokens = await signIn(userId, origin);
  return { ...tokens, account: await loadAccount(userId) };
}

// ---------------------------------------------------------------- invitations (Account -> Users) and the owner's welcome

/** How long invitation links last */
export const INVITE_DAYS = INVITE_LINK_DAYS;

/** Who an invitation is for, for the page that accepts it (BAD_LINK when it is used, replaced or out of date) */
export async function invitation(token: string) {
  const row = await repo.findInvitation(token);
  if (!row) throw Errors.badLink();
  return {
    email: row.email,
    name: row.name,
    role: row.role,
    company: { ref: row.company_ref, nameEn: row.company_name_en, nameAr: row.company_name_ar },
    invitedBy: row.invited_by_name,
    /** The company's first login, made when Cleany approved it (no one invited it): "Welcome to Cleany" */
    welcome: row.role === "owner" && !row.invited_by,
  };
}

/** Accepts an invitation (or the owner's welcome): the name and password, and signs in (the link proves the email) */
export async function acceptInvite(input: { token: string; name: string; password: string }, origin: Origin) {
  if (hitRateLimit(`invite:ip:${origin.ip}`, 20, 15 * 60_000)) throw Errors.tooManyAttempts();
  const passwordHash = await hashPassword(input.password);
  const userId = await withTransaction(async (client) => {
    const link = await repo.findLinkToken(input.token, "invite", client);
    if (!link) throw Errors.badLink();
    const user = await repo.findUserById(link.company_user_id, client);
    if (!user || user.status !== "invited") throw Errors.badLink();
    if (await repo.companyLoginRefusal(user.company_id, client)) throw Errors.badLink();
    await client.query(
      `UPDATE company_users SET name = $2, password_hash = $3, password_changed_at = now(), email_verified_at = now(), status = 'active' WHERE id = $1`,
      [user.id, input.name, passwordHash],
    );
    await repo.useLinkToken(link.id, client);
    return user.id;
  });
  await repo.recordLogin(userId);
  const tokens = await signIn(userId, origin);
  return { ...tokens, account: await loadAccount(userId) };
}
