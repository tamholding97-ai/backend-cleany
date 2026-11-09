import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import { env } from "@/config/env";
import { SUPER_ADMIN_ROLE } from "@/config/constants";
import { audit } from "@/lib/audit";
import { queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { signAccessToken } from "@/lib/jwt";
import { verifyPassword } from "@/lib/password";
import { hitRateLimit } from "@/lib/rate-limit";
import { ok } from "@/lib/response";
import { parseBody, publicRoute, route } from "@/middleware/route";
import { assertTwoFactorAvailable, decryptSecret, encryptSecret, hashBackupCode, newBackupCodes, newTotpSecret, otpauthUri, verifyTotp } from "@/lib/totp";
import { isUuid } from "@/utils/validation";
import { recordLogin } from "./auth.repository";

// Two-step verification for admins: a 6-digit code from an authenticator app (Google / Microsoft
// Authenticator…) after the password, or one of 10 single-use backup codes. Turned on by each admin
// (Account -> Two-step verification); the super admin can require it for everyone (Settings): then
// an admin without it can only set it up until they do (TWO_FACTOR_SETUP_REQUIRED on everything else).

const CHALLENGE_MINUTES = 5;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const secret = () => new TextEncoder().encode(`${env().JWT_SECRET}:two-factor`);

/** After the password: a short-lived token that only /auth/2fa/verify accepts. */
export async function challengeFor(userId: string) {
  const token = await new SignJWT({ purpose: "2fa" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${CHALLENGE_MINUTES}m`)
    .sign(secret());
  return { twoFactorRequired: true as const, challengeToken: token, expiresInSeconds: CHALLENGE_MINUTES * 60 };
}

let requiredCache: { at: number; value: boolean } | null = null;
/** Settings: every admin must use two-step verification (read at most every 30 seconds). */
export async function twoFactorRequired() {
  if (requiredCache && Date.now() - requiredCache.at < 30_000) return requiredCache.value;
  const row = await queryOne<{ required: boolean }>(`SELECT require_admin_two_factor AS required FROM settings WHERE id = 1`).catch(() => null);
  requiredCache = { at: Date.now(), value: Boolean(row?.required) };
  return requiredCache.value;
}

interface TwoFactorRow {
  id: string;
  name: string;
  email: string;
  status: string;
  password_hash: string | null;
  two_factor_enabled: boolean;
  two_factor_secret: string | null;
  two_factor_last_step: string | null;
  two_factor_failed_attempts: number;
  two_factor_locked_until: Date | null;
}
const lockRow = (id: string, q: Parameters<typeof queryOne>[2]) =>
  queryOne<TwoFactorRow>(
    `SELECT id, name, email, status, password_hash, two_factor_enabled, two_factor_secret, two_factor_last_step::text, two_factor_failed_attempts, two_factor_locked_until
     FROM users WHERE id = $1 FOR UPDATE`,
    [id],
    q,
  );

const codeBody = z.object({ code: z.string().trim().min(6, "Enter the 6-digit code").max(20) });
const invalidCode = () => new AppError("TWO_FACTOR_CODE_INVALID", "That code isn't right. Check your authenticator app and try again.");

// POST /api/v1/auth/2fa/verify { challengeToken, code } -> the same as a sign-in (accessToken, user)
// `code`: the 6-digit code, or a backup code (e.g. 7KQ2-9XMA; each works once)
export const verifyRoute = publicRoute(async ({ req }) => {
  const body = await parseBody(req, codeBody.extend({ challengeToken: z.string().min(20).max(2000) }));
  let userId: string;
  try {
    const { payload } = await jwtVerify(body.challengeToken, secret(), { algorithms: ["HS256"] });
    if (payload.purpose !== "2fa" || !payload.sub) throw new Error();
    userId = payload.sub;
  } catch {
    throw new AppError("TWO_FACTOR_CHALLENGE_EXPIRED", "The sign-in took too long. Please sign in again.", 401);
  }
  if (hitRateLimit(`2fa:${userId}`, 20, 15 * 60_000)) throw new AppError("TOO_MANY_ATTEMPTS", "Too many attempts. Try again later.");
  const result = await withTransaction(async (tx) => {
    const u = await lockRow(userId, tx);
    if (!u || u.status !== "active" || !u.two_factor_enabled || !u.two_factor_secret) throw new AppError("TWO_FACTOR_CHALLENGE_EXPIRED", "Please sign in again.", 401);
    if (u.two_factor_locked_until && u.two_factor_locked_until > new Date()) {
      throw new AppError("TWO_FACTOR_LOCKED", `Too many wrong codes. Try again in ${LOCK_MINUTES} minutes.`);
    }
    const step = verifyTotp(decryptSecret(u.two_factor_secret), body.code, u.two_factor_last_step === null ? null : Number(u.two_factor_last_step));
    let usedBackup = false;
    if (step === null) {
      const backup = await queryOne<{ id: string }>(
        `UPDATE user_two_factor_backup_codes SET used_at = now()
         WHERE id = (SELECT id FROM user_two_factor_backup_codes WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL AND revoked_at IS NULL LIMIT 1)
         RETURNING id`,
        [u.id, hashBackupCode(body.code)],
        tx,
      );
      if (!backup) {
        // The 5th wrong code locks it for a while (and the count starts again)
        const failures = u.two_factor_failed_attempts + 1;
        const lock = failures >= MAX_FAILURES;
        await tx.query(
          `UPDATE users SET two_factor_failed_attempts = $2::int,
                  two_factor_locked_until = CASE WHEN $3::boolean THEN now() + make_interval(mins => $4::int) END WHERE id = $1`,
          [u.id, lock ? 0 : failures, lock, LOCK_MINUTES],
        );
        return { error: invalidCode() };
      }
      usedBackup = true;
    }
    await tx.query(
      `UPDATE users SET two_factor_failed_attempts = 0, two_factor_locked_until = NULL, two_factor_last_step = COALESCE($2, two_factor_last_step) WHERE id = $1`,
      [u.id, step],
    );
    return { user: u, usedBackup };
  });
  // Failed attempts are counted even though the code was wrong (saved above, before failing)
  if ("error" in result && result.error) throw result.error;
  const u = result.user!;
  await recordLogin(u.id);
  const { token, expiresIn } = await signAccessToken(u.id);
  const left = result.usedBackup
    ? ((await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM user_two_factor_backup_codes WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`, [u.id]))?.n ?? 0)
    : null;
  return ok({ accessToken: token, tokenType: "Bearer", expiresIn, user: { id: u.id, name: u.name, email: u.email }, backupCodesLeft: left });
});

// POST /api/v1/auth/2fa/setup (signed in) -> { secret, otpauthUri }   a new secret, not on until /enable
export const setupRoute = route(async ({ user }) => {
  assertTwoFactorAvailable();
  if (user.two_factor_enabled) throw new AppError("TWO_FACTOR_ALREADY_ON", "Two-step verification is already on");
  const newSecret = newTotpSecret();
  await queryOne(`UPDATE users SET two_factor_secret = $2, two_factor_last_step = NULL WHERE id = $1`, [user.id, encryptSecret(newSecret)]);
  return ok({ secret: newSecret, otpauthUri: otpauthUri(newSecret, user.email) });
});

/** 10 new backup codes (the old ones stop working): shown once */
async function freshBackupCodes(userId: string, q: Parameters<typeof queryOne>[2]) {
  const codes = newBackupCodes();
  await q!.query(`UPDATE user_two_factor_backup_codes SET revoked_at = now() WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`, [userId]);
  await q!.query(
    `INSERT INTO user_two_factor_backup_codes (user_id, code_hash) SELECT $1, unnest($2::text[])`,
    [userId, codes.map(hashBackupCode)],
  );
  return codes;
}

// POST /api/v1/auth/2fa/enable { code } (signed in) -> { enabled: true, backupCodes }   the code from the app proves it's set up
export const enableRoute = route(async ({ req, user }) => {
  const { code } = await parseBody(req, codeBody);
  const codes = await withTransaction(async (tx) => {
    const u = await lockRow(user.id, tx);
    if (!u?.two_factor_secret || u.two_factor_enabled) throw new AppError("TWO_FACTOR_SETUP_FIRST", "Start the setup first");
    const step = verifyTotp(decryptSecret(u.two_factor_secret), code, null);
    if (step === null) throw invalidCode();
    await tx.query(`UPDATE users SET two_factor_enabled = true, two_factor_last_step = $2, two_factor_changed_at = now() WHERE id = $1`, [user.id, step]);
    return freshBackupCodes(user.id, tx);
  });
  await audit(req, user.id, { action: "user.twoFactorOn", entityType: "user", entityId: user.id, summary: user.email });
  return ok({ enabled: true, backupCodes: codes });
});

const passwordBody = z.object({ password: z.string().min(1, "Enter your password").max(200) });
async function checkPassword(userId: string, password: string) {
  const row = await queryOne<{ password_hash: string | null }>(`SELECT password_hash FROM users WHERE id = $1`, [userId]);
  if (!(await verifyPassword(password, row?.password_hash))) throw new AppError("CURRENT_PASSWORD_INCORRECT", "The password isn't right");
}

// POST /api/v1/auth/2fa/disable { password } (signed in) -> { enabled: false }
export const disableRoute = route(async ({ req, user }) => {
  const { password } = await parseBody(req, passwordBody);
  await checkPassword(user.id, password);
  await turnOff(user.id);
  await audit(req, user.id, { action: "user.twoFactorOff", entityType: "user", entityId: user.id, summary: user.email });
  return ok({ enabled: false, requiredBySettings: await twoFactorRequired() });
});

// POST /api/v1/auth/2fa/backup-codes { password } (signed in) -> { backupCodes }   new codes, the old ones stop working
export const backupCodesRoute = route(async ({ req, user }) => {
  const { password } = await parseBody(req, passwordBody);
  await checkPassword(user.id, password);
  if (!user.two_factor_enabled) throw new AppError("TWO_FACTOR_NOT_ENABLED", "Two-step verification is off");
  const codes = await withTransaction((tx) => freshBackupCodes(user.id, tx));
  await audit(req, user.id, { action: "user.backupCodes", entityType: "user", entityId: user.id, summary: user.email });
  return ok({ backupCodes: codes });
});

async function turnOff(userId: string) {
  await withTransaction(async (tx) => {
    await tx.query(
      `UPDATE users SET two_factor_enabled = false, two_factor_secret = NULL, two_factor_last_step = NULL, two_factor_failed_attempts = 0,
              two_factor_locked_until = NULL, two_factor_changed_at = now() WHERE id = $1`,
      [userId],
    );
    await tx.query(`UPDATE user_two_factor_backup_codes SET revoked_at = now() WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`, [userId]);
  });
}

// POST /api/v1/users/:id/two-factor/disable (super admin) -> { enabled: false }   an admin who lost their phone and codes
export const resetForUserRoute = route<{ id: string }>(async ({ req, params, user }) => {
  if (user.role_key !== SUPER_ADMIN_ROLE) throw Errors.permissionDenied();
  const target = isUuid(params.id) ? await queryOne<{ email: string; on: boolean }>(`SELECT email, two_factor_enabled AS on FROM users WHERE id = $1`, [params.id]) : null;
  if (!target) throw new AppError("USER_NOT_FOUND", "Admin not found");
  if (!target.on) throw new AppError("TWO_FACTOR_NOT_ENABLED", "Two-step verification is already off for this admin");
  await turnOff(params.id);
  await audit(req, user.id, { action: "user.twoFactorReset", entityType: "user", entityId: params.id, summary: target.email });
  return ok({ enabled: false });
});

/** How many backup codes the admin has left (for the account page). */
export async function backupCodesLeft(userId: string) {
  const rows = await queryRows<{ n: number }>(`SELECT count(*)::int AS n FROM user_two_factor_backup_codes WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`, [userId]);
  return rows[0]?.n ?? 0;
}
