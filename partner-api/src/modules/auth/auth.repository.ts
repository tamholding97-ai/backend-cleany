import { createHash, createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import { env } from "@/config/env";
import { queryOne, queryRows, type Queryable, db } from "@/lib/db";
import type { AuthUser, CompanyUserRow, SessionRow, SignupRow } from "./auth.types";

// The SQL for sign-up, sign-in and sessions. Secrets (tokens, handles, codes) are only ever stored hashed.

/** sha256 of a random token (refresh tokens, sign-up handles, emailed links) */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
/** A new random token, URL-safe */
export const newToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
/** A 6-digit code */
export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
/** A code is stored as an HMAC tied to its sign-up, keyed with this API's secret */
export const hashCode = (signupId: string, code: string) => createHmac("sha256", env().JWT_SECRET).update(`${signupId}:${code}`).digest("hex");

// ---------------------------------------------------------------- logins

const USER_COLUMNS = `id, company_id, email, name, phone, role, status, password_hash, email_verified_at, failed_logins, locked_until, lang`;

export function findUserByEmail(email: string, q: Queryable = db) {
  return queryOne<CompanyUserRow>(`SELECT ${USER_COLUMNS} FROM company_users WHERE lower(email) = lower($1) AND status <> 'removed'`, [email], q);
}

export function findUserById(id: string, q: Queryable = db) {
  return queryOne<CompanyUserRow>(`SELECT ${USER_COLUMNS} FROM company_users WHERE id = $1`, [id], q);
}

/** The login behind an access token, its company, and whether the sign-in it came from is still on */
export async function findAuthUser(id: string, sessionFamily: string): Promise<AuthUser | null> {
  const row = await queryOne<{
    id: string;
    company_id: string;
    email: string;
    name: string;
    role: AuthUser["role"];
    status: AuthUser["status"];
    lang: AuthUser["lang"];
    session_active: boolean;
    kind: AuthUser["companyKind"];
    partner_status: AuthUser["partnerStatus"];
    account_status: AuthUser["accountStatus"];
  }>(
    `SELECT u.id, u.company_id, u.email, u.name, u.role, u.status, u.lang, c.kind, c.partner_status, c.account_status,
            EXISTS (SELECT 1 FROM company_user_sessions s
                     WHERE s.family_id = $2 AND s.company_user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > now()) AS session_active
       FROM company_users u
       JOIN companies c ON c.id = u.company_id AND c.deleted_at IS NULL
      WHERE u.id = $1`,
    [id, sessionFamily],
  );
  if (!row) return null;
  return {
    id: row.id,
    companyId: row.company_id,
    email: row.email,
    name: row.name,
    role: row.role,
    status: row.status,
    lang: row.lang,
    sessionFamily,
    sessionActive: row.session_active,
    companyKind: row.kind,
    partnerStatus: row.partner_status,
    accountStatus: row.account_status,
  };
}

export async function recordFailedLogin(id: string, maxFailures: number, lockMinutes: number) {
  await db.query(
    `UPDATE company_users
        SET failed_logins = failed_logins + 1,
            locked_until = CASE WHEN failed_logins + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE locked_until END
      WHERE id = $1`,
    [id, maxFailures, lockMinutes],
  );
}

export async function recordLogin(id: string) {
  await db.query(`UPDATE company_users SET failed_logins = 0, locked_until = NULL, last_login_at = now() WHERE id = $1`, [id]);
}

// ---------------------------------------------------------------- sign-ups (before the email is confirmed)

/** How many codes this email was sent in the last 24 hours */
export async function codesSentToday(email: string) {
  const row = await queryOne<{ n: string }>(
    `SELECT COALESCE(SUM(sends), 0) AS n FROM company_signups WHERE lower(email) = lower($1) AND created_at > now() - interval '24 hours'`,
    [email],
  );
  return Number(row?.n ?? 0);
}

/** A new sign-up for this email (the earlier ones stop working). Returns its id. */
export async function createSignup(input: { email: string; passwordHash: string; lang: string; handle: string; code: string; minutes: number; ip: string }) {
  const id = randomUUID();
  await db.query(`UPDATE company_signups SET superseded_at = now() WHERE lower(email) = lower($1) AND verified_at IS NULL AND superseded_at IS NULL`, [input.email]);
  await db.query(
    `INSERT INTO company_signups (id, email, password_hash, lang, handle_hash, code_hash, expires_at, requested_ip)
     VALUES ($1, lower($2), $3, $4, $5, $6, now() + make_interval(mins => $7), $8)`,
    [id, input.email, input.passwordHash, input.lang, hashToken(input.handle), hashCode(id, input.code), input.minutes, input.ip],
  );
  return id;
}

/** The live sign-up this device started (its handle), for this email */
export function findSignup(email: string, handle: string, q: Queryable = db) {
  return queryOne<SignupRow>(
    `SELECT id, email, password_hash, lang, code_hash, attempts, sends, expires_at, verified_at, superseded_at
       FROM company_signups
      WHERE handle_hash = $1 AND lower(email) = lower($2) AND verified_at IS NULL AND superseded_at IS NULL`,
    [hashToken(handle), email],
    q,
  );
}

/** A sign-up waiting for its code (for "sign in before entering the code") */
export function findPendingSignup(email: string) {
  return queryOne<SignupRow>(
    `SELECT id, email, password_hash, lang, code_hash, attempts, sends, expires_at, verified_at, superseded_at
       FROM company_signups
      WHERE lower(email) = lower($1) AND verified_at IS NULL AND superseded_at IS NULL AND created_at > now() - interval '7 days'
      ORDER BY created_at DESC LIMIT 1`,
    [email],
  );
}

export async function countWrongCode(id: string) {
  const row = await queryOne<{ attempts: number }>(`UPDATE company_signups SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts`, [id]);
  return row?.attempts ?? 0;
}

/** A new code for the same sign-up */
export async function renewSignupCode(id: string, code: string, minutes: number) {
  await db.query(
    `UPDATE company_signups SET code_hash = $2, attempts = 0, sends = sends + 1, expires_at = now() + make_interval(mins => $3) WHERE id = $1`,
    [id, hashCode(id, code), minutes],
  );
}

/** A new handle (and code) for a sign-up: when the login is tried before the code */
export async function reissueSignup(id: string, handle: string, code: string, minutes: number) {
  await db.query(
    `UPDATE company_signups SET handle_hash = $2, code_hash = $3, attempts = 0, sends = sends + 1, expires_at = now() + make_interval(mins => $4) WHERE id = $1`,
    [id, hashToken(handle), hashCode(id, code), minutes],
  );
}

// ---------------------------------------------------------------- companies and logins made at sign-up

/** A company that applied on the website with this email and has no login yet: the new login joins it */
export function findWebsiteApplication(email: string, q: Queryable) {
  return queryOne<{ id: string }>(
    `SELECT c.id FROM companies c
      WHERE lower(c.contact_email) = lower($1) AND c.kind = 'partner' AND c.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM company_users u WHERE u.company_id = c.id AND u.status <> 'removed')
      ORDER BY c.created_at LIMIT 1`,
    [email],
    q,
  );
}

/** A new partner company, still a draft (its application fills it in) */
export async function createDraftCompany(email: string, lang: string, source: "dashboard" | "team_app", q: Queryable) {
  const fees = await queryOne<{ value: { default_commission_pct?: number; default_settlement_days?: number } }>(
    `SELECT value FROM platform_settings WHERE key = 'fees'`,
    [],
    q,
  );
  const row = await queryOne<{ id: string }>(
    `INSERT INTO companies (kind, ref, contact_email, lang, source, commission_pct, settlement_days)
     VALUES ('partner', 'CP-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('company_ref_seq')::text, 4, '0'),
             lower($1), $2, $5, $3, $4)
     RETURNING id`,
    [email, lang, fees?.value.default_commission_pct ?? 15, fees?.value.default_settlement_days ?? 14, source],
    q,
  );
  return row!.id;
}

export async function createOwner(input: { companyId: string; email: string; passwordHash: string; lang: string }, q: Queryable) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO company_users (company_id, email, role, status, password_hash, password_changed_at, email_verified_at, lang)
     VALUES ($1, lower($2), 'owner', 'active', $3, now(), now(), $4)
     RETURNING id`,
    [input.companyId, input.email, input.passwordHash, input.lang],
    q,
  );
  return row!.id;
}

export function markSignupVerified(id: string, q: Queryable) {
  return q.query(`UPDATE company_signups SET verified_at = now() WHERE id = $1`, [id]);
}

// ---------------------------------------------------------------- sessions (refresh tokens)

export async function createSession(input: { userId: string; familyId?: string; client: "web" | "app"; deviceId: string | null; days: number; ip: string; userAgent: string | null }, q: Queryable = db) {
  const token = newToken(48);
  const familyId = input.familyId ?? randomUUID();
  const row = await queryOne<{ id: string; expires_at: Date }>(
    `INSERT INTO company_user_sessions (company_user_id, family_id, token_hash, client, device_id, expires_at, ip, user_agent)
     VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6), $7, $8)
     RETURNING id, expires_at`,
    [input.userId, familyId, hashToken(token), input.client, input.deviceId, input.days, input.ip, input.userAgent?.slice(0, 500) ?? null],
    q,
  );
  return { id: row!.id, token, familyId, expiresAt: row!.expires_at };
}

export function findSessionByToken(token: string, q: Queryable = db) {
  return queryOne<SessionRow>(
    `SELECT id, company_user_id, family_id, expires_at, revoked_at, revoked_reason FROM company_user_sessions WHERE token_hash = $1 FOR UPDATE`,
    [hashToken(token)],
    q,
  );
}

export function revokeSession(id: string, reason: string, replacedBy: string | null, q: Queryable = db) {
  return q.query(`UPDATE company_user_sessions SET revoked_at = now(), revoked_reason = $2, replaced_by = $3, last_used_at = now() WHERE id = $1`, [id, reason, replacedBy]);
}

export function revokeFamily(familyId: string, reason: string, q: Queryable = db) {
  return q.query(`UPDATE company_user_sessions SET revoked_at = now(), revoked_reason = $2 WHERE family_id = $1 AND revoked_at IS NULL`, [familyId, reason]);
}

/** Every sign-in of a login, except `keepFamily` when given */
export function revokeAllSessions(userId: string, reason: string, keepFamily: string | null = null, q: Queryable = db) {
  return q.query(
    `UPDATE company_user_sessions SET revoked_at = now(), revoked_reason = $2
      WHERE company_user_id = $1 AND revoked_at IS NULL AND ($3::uuid IS NULL OR family_id <> $3::uuid)`,
    [userId, reason, keepFamily],
  );
}

// ---------------------------------------------------------------- emailed links (password reset, invitations)

export async function createLinkToken(userId: string, kind: "reset" | "invite", days: number) {
  const token = newToken(32);
  await db.query(`UPDATE company_user_tokens SET superseded_at = now() WHERE company_user_id = $1 AND kind = $2 AND used_at IS NULL AND superseded_at IS NULL`, [userId, kind]);
  await db.query(
    `INSERT INTO company_user_tokens (company_user_id, kind, token_hash, expires_at) VALUES ($1, $2, $3, now() + make_interval(days => $4))`,
    [userId, kind, hashToken(token), days],
  );
  return token;
}

export function findLinkToken(token: string, kind: "reset" | "invite", q: Queryable) {
  return queryOne<{ id: string; company_user_id: string }>(
    `SELECT id, company_user_id FROM company_user_tokens
      WHERE token_hash = $1 AND kind = $2 AND used_at IS NULL AND superseded_at IS NULL AND expires_at > now()
      FOR UPDATE`,
    [hashToken(token), kind],
    q,
  );
}

/** An invitation that can still be accepted, with its login, company and who sent it */
export function findInvitation(token: string) {
  return queryOne<{ email: string; name: string; role: "owner" | "manager"; company_ref: string; company_name_en: string; company_name_ar: string; invited_by_name: string | null }>(
    `SELECT u.email, u.name, u.role, c.ref AS company_ref, c.name_en AS company_name_en, c.name_ar AS company_name_ar, i.name AS invited_by_name
       FROM company_user_tokens t
       JOIN company_users u ON u.id = t.company_user_id AND u.status = 'invited'
       JOIN companies c ON c.id = u.company_id
       LEFT JOIN company_users i ON i.id = u.invited_by
      WHERE t.token_hash = $1 AND t.kind = 'invite' AND t.used_at IS NULL AND t.superseded_at IS NULL AND t.expires_at > now()`,
    [hashToken(token)],
  );
}

export function useLinkToken(id: string, q: Queryable) {
  return q.query(`UPDATE company_user_tokens SET used_at = now() WHERE id = $1`, [id]);
}

export function setPassword(userId: string, passwordHash: string, q: Queryable) {
  return q.query(
    `UPDATE company_users
        SET password_hash = $2, password_changed_at = now(), failed_logins = 0, locked_until = NULL,
            email_verified_at = COALESCE(email_verified_at, now()), status = CASE WHEN status = 'invited' THEN 'active' ELSE status END
      WHERE id = $1`,
    [userId, passwordHash],
  );
}

export const listActiveSessions = (userId: string) =>
  queryRows<{ family_id: string; client: string; created_at: Date }>(
    `SELECT DISTINCT ON (family_id) family_id, client, created_at FROM company_user_sessions WHERE company_user_id = $1 AND revoked_at IS NULL ORDER BY family_id, created_at DESC`,
    [userId],
  );
