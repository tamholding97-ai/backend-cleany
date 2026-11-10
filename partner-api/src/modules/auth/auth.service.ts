import { env } from "@/config/env";
import { INVITE_LINK_DAYS, LOGIN_LOCK_MINUTES, LOGIN_MAX_FAILURES, RESET_LINK_DAYS, SIGNUP_CODE_MINUTES, SIGNUP_CODE_TRIES, SIGNUP_SENDS_PER_DAY } from "@/config/constants";
import type { ClientInfo } from "@/lib/client-info";
import { isUniqueViolation, withTransaction } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { signAccessToken } from "@/lib/jwt";
import { isMailConfigured, sendMail } from "@/lib/mailer";
import { hashPassword, verifyPassword } from "@/lib/password";
import { hitRateLimit } from "@/lib/rate-limit";
import { loadAccount } from "@/modules/account/account.service";
import * as repo from "./auth.repository";
import { accountExistsEmail, resetLinkEmail, signupCodeEmail } from "./auth.emails";
import type { Tokens } from "./auth.types";

// Company logins: sign up (email + password, then the 6-digit code emailed to that address), sign in,
// refresh, sign out, forgot / reset password. The rules of the Team app:
//  - the answers never say whether an email already has a login (its owner gets an email instead);
//  - only the device that started a sign-up can finish it (its `signup` handle), 15 minutes, 5 tries,
//    3 codes a day; a new sign-up for the same email replaces the earlier one;
//  - a company that applied on the website gets its new login linked when the code is right.

const dev = () => process.env.NODE_ENV !== "production" && !isMailConfigured();
/** In development without a mail server the code also comes back (and goes to the log), so sign-up works locally */
const devExtra = (value: string, what: string, email: string) => {
  if (!dev()) return {};
  console.info(`[partner-api] (development) ${what} for ${email}: ${value}`);
  return what === "code" ? { devCode: value } : { devLink: value };
};

// Links in emails open the dashboard (admin.cleany.qa), where companies sign in too
const dashboardUrl = (lang: string, path: string) => `${env().DASHBOARD_URL.replace(/\/$/, "")}/${lang}${path}`;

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

// ---------------------------------------------------------------- sign-up

export async function register(input: { email: string; password: string; lang: "en" | "ar" }, origin: Origin) {
  if (hitRateLimit(`register:ip:${origin.ip}`, 10, 60 * 60_000)) throw Errors.tooManyAttempts();
  if ((await repo.codesSentToday(input.email)) >= SIGNUP_SENDS_PER_DAY) throw Errors.tooManyAttempts();

  const handle = repo.newToken(32);
  const existing = await repo.findUserByEmail(input.email);
  if (existing) {
    // The same answer as a new sign-up; the owner of the email is told instead
    await sendMail(accountExistsEmail(input.email, dashboardUrl(existing.lang, "/login?as=company"), existing.lang));
    return { verify: true, email: input.email, signup: handle, expiresInMinutes: SIGNUP_CODE_MINUTES };
  }

  const code = repo.newCode();
  await repo.createSignup({ email: input.email, passwordHash: await hashPassword(input.password), lang: input.lang, handle, code, minutes: SIGNUP_CODE_MINUTES, ip: origin.ip });
  await sendMail(signupCodeEmail(input.email, code, SIGNUP_CODE_MINUTES, input.lang));
  return { verify: true, email: input.email, signup: handle, expiresInMinutes: SIGNUP_CODE_MINUTES, ...devExtra(code, "code", input.email) };
}

export async function resend(input: { email: string; signup: string }) {
  const signup = await repo.findSignup(input.email, input.signup);
  // Without the matching handle nothing happens (and the answer is the same)
  if (!signup) return { ok: true };
  if ((await repo.codesSentToday(input.email)) >= SIGNUP_SENDS_PER_DAY) throw Errors.tooManyAttempts();
  const code = repo.newCode();
  await repo.renewSignupCode(signup.id, code, SIGNUP_CODE_MINUTES);
  await sendMail(signupCodeEmail(signup.email, code, SIGNUP_CODE_MINUTES, signup.lang));
  return { ok: true, ...devExtra(code, "code", signup.email) };
}

export async function verify(input: { email: string; code: string; signup: string }, origin: Origin) {
  if (hitRateLimit(`verify:ip:${origin.ip}`, 30, 15 * 60_000)) throw Errors.tooManyAttempts();
  const signup = await repo.findSignup(input.email, input.signup);
  if (!signup) throw Errors.badCode();
  if (signup.attempts >= SIGNUP_CODE_TRIES) throw Errors.tooManyAttempts();
  if (signup.expires_at <= new Date()) throw Errors.codeExpired();
  if (repo.hashCode(signup.id, input.code) !== signup.code_hash) {
    const attempts = await repo.countWrongCode(signup.id);
    if (attempts >= SIGNUP_CODE_TRIES) throw Errors.tooManyAttempts();
    throw Errors.badCode();
  }

  try {
    return await withTransaction(async (client) => {
      // A login made meanwhile with the same email (very rare) wins
      if (await repo.findUserByEmail(signup.email, client)) throw Errors.badCode();
      const company = await repo.findWebsiteApplication(signup.email, client);
      // Where it came from: the Team app sends its platform; the dashboard's sign-up doesn't
      const source = origin.client.platform ? "team_app" : "dashboard";
      const companyId = company?.id ?? (await repo.createDraftCompany(signup.email, signup.lang, source, client));
      const userId = await repo.createOwner({ companyId, email: signup.email, passwordHash: signup.password_hash, lang: signup.lang }, client);
      await repo.markSignupVerified(signup.id, client);
      const tokens = await signIn(userId, origin, client);
      return { userId, tokens, linked: Boolean(company) };
    }).then(async ({ userId, tokens, linked }) => ({ ...tokens, linkedToApplication: linked, account: await loadAccount(userId) }));
  } catch (error) {
    if (isUniqueViolation(error)) throw Errors.badCode();
    throw error;
  }
}

// ---------------------------------------------------------------- sign-in, refresh, sign-out

export async function login(input: { email: string; password: string }, origin: Origin) {
  if (hitRateLimit(`login:ip:${origin.ip}`, 30, 15 * 60_000) || hitRateLimit(`login:email:${input.email}`, 10, 15 * 60_000)) {
    throw Errors.tooManyAttempts();
  }
  const user = await repo.findUserByEmail(input.email);

  if (!user) {
    // Signed up but never entered the code: the right password sends a new code to the same screen
    const pending = await repo.findPendingSignup(input.email);
    if (pending && (await verifyPassword(input.password, pending.password_hash))) {
      if ((await repo.codesSentToday(input.email)) >= SIGNUP_SENDS_PER_DAY) throw Errors.tooManyAttempts();
      const handle = repo.newToken(32);
      const code = repo.newCode();
      await repo.reissueSignup(pending.id, handle, code, SIGNUP_CODE_MINUTES);
      await sendMail(signupCodeEmail(pending.email, code, SIGNUP_CODE_MINUTES, pending.lang));
      return { unverified: true as const, verify: true, email: pending.email, signup: handle, expiresInMinutes: SIGNUP_CODE_MINUTES, ...devExtra(code, "code", pending.email) };
    }
    if (!pending) await verifyPassword(input.password, null); // the same time either way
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
    if (!user || user.status !== "active") {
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
  // The same answer whether or not the email has a login
  if (!user || user.status === "suspended") return { ok: true };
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
    await repo.setPassword(user.id, passwordHash, client);
    await repo.useLinkToken(link.id, client);
    await repo.revokeAllSessions(user.id, "password_changed", null, client);
    return user.id;
  });
  const tokens = await signIn(userId, origin);
  return { ...tokens, account: await loadAccount(userId) };
}

// ---------------------------------------------------------------- invitations (Account -> Users)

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
  };
}

/** Accepts an invitation: the colleague's name and password, and signs in (the link proves the email) */
export async function acceptInvite(input: { token: string; name: string; password: string }, origin: Origin) {
  if (hitRateLimit(`invite:ip:${origin.ip}`, 20, 15 * 60_000)) throw Errors.tooManyAttempts();
  const passwordHash = await hashPassword(input.password);
  const userId = await withTransaction(async (client) => {
    const link = await repo.findLinkToken(input.token, "invite", client);
    if (!link) throw Errors.badLink();
    const user = await repo.findUserById(link.company_user_id, client);
    if (!user || user.status !== "invited") throw Errors.badLink();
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
