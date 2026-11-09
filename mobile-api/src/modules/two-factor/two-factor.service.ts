import type { Locale } from "@/config/constants";
import { withTransaction, type Queryable } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { hitRateLimit } from "@/lib/rate-limit";
import {
  assertTwoFactorAvailable,
  decryptSecret,
  encryptSecret,
  hashBackupCode,
  newBackupCodes,
  newTotpSecret,
  otpauthUri,
  sha256,
  verifyTotp,
} from "@/lib/totp";
import { findMemberById } from "@/modules/auth/auth.repository";
import { finishSignIn, inactiveError, recordSignIn, type SignInMethod, type SignInRequest } from "@/modules/auth/auth.service";
import {
  acceptStep,
  clearChallenge,
  countFailure,
  findByChallenge,
  insertBackupCodes,
  lockByChallenge,
  lockTwoFactor,
  markDisabled,
  markEnabled,
  resetFailures,
  revokeBackupCodes,
  saveSecret,
  useBackupCode,
  type TwoFactorState,
} from "./two-factor.repository";
import type { DisableTwoFactorBody, VerifyTwoFactorBody } from "./two-factor.validation";

// Two-factor authentication (TOTP) for members: setup -> enable (first code, 10 backup codes) ->
// every sign-in asks for a code (/auth/2fa/verify) -> disable. Every 2FA error is a 400.

const invalidCode = () => new AppError("INVALID_TWO_FACTOR_CODE", "The code is wrong. Check your authenticator app and try again.");
const challengeExpired = () => new AppError("TWO_FACTOR_CHALLENGE_EXPIRED", "This sign-in has expired. Please sign in again.");
const alreadyEnabled = () => new AppError("TWO_FACTOR_ALREADY_ENABLED", "Two-factor authentication is already on.");
const notEnabled = () => new AppError("TWO_FACTOR_NOT_ENABLED", "Two-factor authentication is off.");

/** What a check inside the transaction found: done, an error, or a wrong code (member id). */
type Outcome<T> = { ok: T } | { error: AppError } | { wrong: string };

/**
 * Runs a code check in a transaction. A wrong code is counted after it (so the count is kept even
 * though the answer is an error); the 5th wrong code within 15 minutes locks 2FA for 15 minutes.
 */
async function withCodeCheck<T>(work: (q: Queryable) => Promise<Outcome<T>>): Promise<T> {
  const result = await withTransaction(work);
  if ("error" in result) throw result.error;
  if ("wrong" in result) throw (await countFailure(result.wrong)) ? Errors.tooManyAttempts() : invalidCode();
  return result.ok;
}

/** A current authenticator code (its step is remembered, so it works once) or an unused backup code. */
async function secondFactorOk(state: TwoFactorState, input: { code?: string; backupCode?: string }, q: Queryable) {
  if (input.backupCode) {
    const used = await useBackupCode(state.id, hashBackupCode(input.backupCode), q);
    if (used) await resetFailures(state.id, q);
    return used;
  }
  if (!state.two_factor_secret || !input.code) return false;
  const lastStep = state.two_factor_last_step === null ? null : Number(state.two_factor_last_step);
  const step = verifyTotp(decryptSecret(state.two_factor_secret), input.code, lastStep);
  if (step === null) return false;
  await acceptStep(state.id, step, q);
  return true;
}

/** Setup: a new secret (not live until enabled; replaces an earlier one) and the otpauth:// URI for the QR. */
export async function setupTwoFactor(memberId: string) {
  assertTwoFactorAvailable();
  const secret = newTotpSecret();
  const state = await withTransaction(async (tx) => {
    const current = await lockTwoFactor(memberId, tx);
    if (!current) throw Errors.tokenInvalid();
    if (current.two_factor_enabled) throw alreadyEnabled();
    await saveSecret(memberId, encryptSecret(secret), tx);
    return current;
  });
  return { secret, otpauthUri: otpauthUri(secret, state.email ?? state.phone ?? "member") };
}

/** Enable: the first code from the app proves it's set up. Returns 10 backup codes, shown once. */
export async function enableTwoFactor(memberId: string, code: string) {
  assertTwoFactorAvailable();
  const backupCodes = newBackupCodes();
  await withCodeCheck(async (tx) => {
    const state = await lockTwoFactor(memberId, tx);
    if (!state) return { error: Errors.tokenInvalid() };
    if (state.two_factor_enabled) return { error: alreadyEnabled() };
    if (state.locked) return { error: Errors.tooManyAttempts() };
    if (!state.two_factor_secret) return { error: invalidCode() }; // setup wasn't called first
    const step = verifyTotp(decryptSecret(state.two_factor_secret), code, null);
    if (step === null) return { wrong: state.id };
    await markEnabled(memberId, step, tx);
    await revokeBackupCodes(memberId, tx); // codes from an earlier time stop working
    await insertBackupCodes(memberId, backupCodes.map(hashBackupCode), tx);
    return { ok: true };
  });
  return { backupCodes };
}

/** Disable (signed in): a current code or a backup code. Clears the secret; backup codes stop working. */
export async function disableTwoFactor(memberId: string, input: DisableTwoFactorBody) {
  assertTwoFactorAvailable();
  await withCodeCheck(async (tx) => {
    const state = await lockTwoFactor(memberId, tx);
    if (!state) return { error: Errors.tokenInvalid() };
    if (!state.two_factor_enabled) return { error: notEnabled() };
    if (state.locked) return { error: Errors.tooManyAttempts() };
    if (!(await secondFactorOk(state, input, tx))) return { wrong: state.id };
    await markDisabled(memberId, null, tx);
    return { ok: true };
  });
  return null;
}

const methodOf = (context: { method?: string }): SignInMethod =>
  (["password", "google", "otp"].includes(context.method ?? "") ? context.method : "password") as SignInMethod;

/**
 * Sign-in, step 2 when 2FA is on: the challenge from /auth/login, /auth/otp/verify or /auth/google
 * plus a code (or a backup code). A challenge works once, for 5 minutes. On success the answer is
 * the same as a normal sign-in (tokens + profile).
 */
export async function verifyTwoFactor(input: VerifyTwoFactorBody, req: SignInRequest, locale: Locale) {
  if (hitRateLimit(`2fa-verify:${req.ip}`, 60, 15 * 60_000)) throw Errors.tooManyAttempts();
  assertTwoFactorAvailable();
  const challengeHash = sha256(input.challengeToken);
  let context: { method?: string; deviceName?: string | null } = {};
  let memberId: string;
  try {
    memberId = await withCodeCheck<string>(async (tx) => {
      const state = await lockByChallenge(challengeHash, tx);
      if (!state || state.challenge_expired || !state.two_factor_enabled) return { error: challengeExpired() };
      context = state.two_factor_challenge_context ?? {};
      const blocked = inactiveError(state.status);
      if (blocked) {
        await clearChallenge(state.id, tx); // committed: the answer below is returned, not thrown, here
        return { error: blocked };
      }
      if (state.locked) return { error: Errors.tooManyAttempts() };
      if (!(await secondFactorOk(state, input, tx))) return { wrong: state.id };
      await clearChallenge(state.id, tx); // works once
      return { ok: state.id };
    });
  } catch (error) {
    // Wrong code / locked: kept in the sign-in history (the challenge still names the member)
    if (error instanceof AppError && error.code !== "TWO_FACTOR_CHALLENGE_EXPIRED") {
      const member = await findByChallenge(challengeHash);
      if (member) {
        await recordSignIn(req, { method: methodOf(context), memberId: member.id, email: member.email, phone: member.phone, success: false, failureCode: error.code });
      }
    }
    throw error;
  }
  const member = memberId ? await findMemberById(memberId) : null;
  if (!member) throw challengeExpired();
  const blocked = inactiveError(member.status);
  if (blocked) throw blocked;
  return finishSignIn(member, methodOf(context), { ...req, deviceName: context.deviceName ?? req.deviceName }, locale);
}
