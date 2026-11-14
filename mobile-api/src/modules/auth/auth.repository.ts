import { db, queryOne, type Queryable } from "@/lib/db";
import type { MemberStatus } from "@/config/constants";
import type { MemberCredentials } from "./auth.types";

const PHONE_KEY = (column: string) => `regexp_replace(${column}, '[^0-9+]', '', 'g')`;
const CREDENTIALS = `SELECT id, name, email, phone, status, password_hash, must_change_password, google_sub, apple_sub, two_factor_enabled FROM members`;

// ---------------------------------------------------------------- members

/**
 * The member of an access token and whether its sign-in is still on (its session family has a live refresh token):
 * signed out on that device, or everywhere, ends it at once. `sessionId` null: ended.
 */
export async function findSignedInMember(id: string, family: string) {
  const row = await queryOne<{ id: string; name: string; email: string | null; status: MemberStatus; must_change_password: boolean; session_id: string | null }>(
    `SELECT m.id, m.name, m.email, m.status, m.must_change_password,
            (SELECT s.id FROM member_sessions s WHERE s.family_id = $2 AND s.member_id = m.id AND s.revoked_at IS NULL AND s.expires_at > now()
              ORDER BY s.created_at DESC LIMIT 1) AS session_id
       FROM members m WHERE m.id = $1`,
    [id, family],
  );
  return row && { id: row.id, name: row.name, email: row.email, status: row.status, mustChangePassword: row.must_change_password, sessionId: row.session_id };
}

/** When the device was last seen (at most once a minute), and its app version if it changed */
export async function touchSession(sessionId: string, client: { platform: string | null; appVersion: string | null; model: string | null }) {
  await db.query(
    `UPDATE member_sessions SET last_seen_at = now(), platform = COALESCE($2, platform), app_version = COALESCE($3, app_version), device_model = COALESCE($4, device_model)
      WHERE id = $1 AND (last_seen_at IS NULL OR last_seen_at < now() - interval '1 minute' OR app_version IS DISTINCT FROM COALESCE($3, app_version))`,
    [sessionId, client.platform, client.appVersion, client.model],
  );
}

export async function findAuthMemberById(id: string) {
  const row = await queryOne<{ id: string; name: string; email: string | null; status: MemberStatus; must_change_password: boolean }>(
    `SELECT id, name, email, status, must_change_password FROM members WHERE id = $1`,
    [id],
  );
  return row && { id: row.id, name: row.name, email: row.email, status: row.status, mustChangePassword: row.must_change_password };
}

/** The member with this email, in any status except deleted (a deleted account's email is free again). */
export function findMemberByEmail(email: string, q: Queryable = db) {
  return queryOne<MemberCredentials>(`${CREDENTIALS} WHERE lower(email) = lower($1) AND status <> 'deleted'`, [email], q);
}

/** The current member with this mobile number ("+974 5512-3344" = "+97455123344"). */
export function findMemberByPhone(phone: string, q: Queryable = db) {
  return queryOne<MemberCredentials>(
    `${CREDENTIALS} WHERE phone IS NOT NULL AND ${PHONE_KEY("phone")} = ${PHONE_KEY("$1")} AND status <> 'deleted'`,
    [phone],
    q,
  );
}

export function findMemberById(id: string, q: Queryable = db) {
  return queryOne<MemberCredentials>(`${CREDENTIALS} WHERE id = $1`, [id], q);
}

/** The current member linked to this Google account (a deleted account no longer holds it). */
export function findMemberByGoogleSub(sub: string, q: Queryable = db) {
  return queryOne<MemberCredentials>(`${CREDENTIALS} WHERE google_sub = $1 AND status <> 'deleted'`, [sub], q);
}

export function findMemberByAppleSub(sub: string, q: Queryable = db) {
  return queryOne<MemberCredentials>(`${CREDENTIALS} WHERE apple_sub = $1 AND status <> 'deleted'`, [sub], q);
}

export function lockMemberCredentials(id: string, q: Queryable) {
  return queryOne<MemberCredentials>(`${CREDENTIALS} WHERE id = $1 FOR UPDATE`, [id], q);
}

/** Whether a member (not deleted) already has this email / phone. */
export async function findMemberConflict(email: string | null, phone: string | null, q: Queryable = db) {
  const row = await queryOne<{ email: boolean; phone: boolean }>(
    `SELECT bool_or($1::text IS NOT NULL AND lower(email) = lower($1)) AS email,
            bool_or($2::text IS NOT NULL AND ${PHONE_KEY("phone")} = ${PHONE_KEY("$2")}) AS phone
     FROM members
     WHERE status <> 'deleted'
       AND (($1::text IS NOT NULL AND lower(email) = lower($1)) OR ($2::text IS NOT NULL AND ${PHONE_KEY("phone")} = ${PHONE_KEY("$2")}))`,
    [email, phone],
    q,
  );
  return { email: Boolean(row?.email), phone: Boolean(row?.phone) };
}

/**
 * A member who signed up in the app: active right away. `verified` is the email or number they just
 * proved they own (a code, or Google / Apple).
 */
export async function insertAppMember(
  input: {
    name: string;
    email: string | null;
    phone: string | null;
    passwordHash: string | null;
    googleSub: string | null;
    appleSub?: string | null;
    /** The email or number just proved (a code, or Google / Apple); null: neither (Apple without an email) */
    verified: "email" | "phone" | null;
  },
  q: Queryable = db,
) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO members (name, email, phone, status, source, password_hash, must_change_password, google_sub, apple_sub, password_changed_at,
                          email_verified_at, phone_verified_at)
     VALUES ($1, lower($2), $3, 'active', 'mobile_app', $4, false, $5, $7, CASE WHEN $4::text IS NULL THEN NULL ELSE now() END,
             CASE WHEN $6 = 'email' THEN now() END, CASE WHEN $6 = 'phone' THEN now() END)
     RETURNING id`,
    [input.name, input.email, input.phone, input.passwordHash, input.googleSub, input.verified, input.appleSub ?? null],
    q,
  );
  return row!.id;
}

export async function linkAppleAccount(memberId: string, appleSub: string, q: Queryable = db) {
  await q.query(`UPDATE members SET apple_sub = $2, email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1`, [memberId, appleSub]);
}

export async function linkGoogleAccount(memberId: string, googleSub: string, q: Queryable = db) {
  await q.query(`UPDATE members SET google_sub = $2, email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1`, [
    memberId,
    googleSub,
  ]);
}

/** The member entered a code sent to their email / number. */
export async function markContactVerified(memberId: string, channel: "email" | "sms", q: Queryable = db) {
  const column = channel === "email" ? "email_verified_at" : "phone_verified_at";
  await q.query(`UPDATE members SET ${column} = COALESCE(${column}, now()) WHERE id = $1`, [memberId]);
}

// ---------------------------------------------------------------- one-time codes

export interface OtpRow {
  id: string;
  member_id: string | null;
  payload: { name?: string; passwordHash?: string; acceptedLegal?: { terms?: number; privacy?: number }; email?: string; link?: string };
  /** null once the code was used or locked out (erased: it can't be used again) */
  code_hash: string | null;
  attempts: number;
  /** Past its expiry time */
  expired: boolean;
  /** Forgot password step 2 checked it in the last RESET_WINDOW minutes (the new password may be set) */
  checked_recently: boolean;
  /** Seconds until it expires (0 once expired) */
  expires_in: number;
}

/** Seconds since the last code to this address for this purpose, and how many in the last hour. */
export async function otpSendStats(purpose: string, destination: string, q: Queryable = db) {
  // One request at a time per purpose + address (until the caller's transaction ends), so two taps
  // arriving together can't both send a code
  await q.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`otp:${purpose}:${destination}`]);
  const row = await queryOne<{ since_last: number | null; last_hour: number }>(
    `SELECT EXTRACT(EPOCH FROM now() - max(created_at))::int AS since_last,
            count(*) FILTER (WHERE created_at > now() - interval '1 hour')::int AS last_hour
     FROM member_otps WHERE purpose = $1 AND destination = $2 AND created_at > now() - interval '1 hour'`,
    [purpose, destination],
    q,
  );
  return { sinceLast: row?.since_last ?? null, lastHour: row?.last_hour ?? 0 };
}

/** A new code replaces the earlier unused ones for the same purpose and address. */
export async function insertOtp(
  input: {
    id: string;
    purpose: string;
    channel: "email" | "sms";
    destination: string;
    memberId: string | null;
    payload: Record<string, unknown>;
    codeHash: string;
    minutes: number;
    ip: string;
  },
  q: Queryable,
) {
  await q.query(
    `UPDATE member_otps SET superseded_at = now()
     WHERE purpose = $1 AND destination = $2 AND verified_at IS NULL AND superseded_at IS NULL`,
    [input.purpose, input.destination],
  );
  await q.query(
    `INSERT INTO member_otps (id, purpose, channel, destination, member_id, payload, code_hash, requested_ip, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + make_interval(mins => $9))`,
    [input.id, input.purpose, input.channel, input.destination, input.memberId, JSON.stringify(input.payload), input.codeHash, input.ip, input.minutes],
  );
}

/** The latest code for this purpose and address that can still be used. */
/** The latest unused code for this purpose and address, whether or not it has expired. */
export function lockLatestOtp(purpose: string, destination: string, q: Queryable) {
  return queryOne<OtpRow>(
    `SELECT id, member_id, payload, code_hash, attempts, expires_at <= now() AS expired,
            GREATEST(0, EXTRACT(EPOCH FROM expires_at - now()))::int AS expires_in,
            checked_at > now() - interval '10 minutes' IS TRUE AS checked_recently
     FROM member_otps
     WHERE purpose = $1 AND destination = $2 AND verified_at IS NULL AND superseded_at IS NULL
     ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
    [purpose, destination],
    q,
  );
}

/** A wrong try; at `maxTries` the code is erased (locked out for good). */
export async function countFailedOtp(id: string, maxTries: number, q: Queryable) {
  await q.query(
    `UPDATE member_otps SET attempts = attempts + 1, code_hash = CASE WHEN attempts + 1 >= $2 THEN NULL ELSE code_hash END WHERE id = $1`,
    [id, maxTries],
  );
}

/** Used: the code (and any sign-up details kept with it) is erased, so it works only once. */
export async function markOtpVerified(id: string, q: Queryable) {
  // The email confirmation keeps its button's hash (nothing else in it), so a later click still says "confirmed"
  await q.query(`UPDATE member_otps SET verified_at = now(), code_hash = NULL, payload = CASE WHEN purpose = 'confirm_email' THEN payload ELSE '{}' END WHERE id = $1`, [id]);
}

/** Forgot password step 2: the code was right; the new password may be set in the next 10 minutes. */
export async function markOtpChecked(id: string, q: Queryable) {
  await q.query(`UPDATE member_otps SET checked_at = COALESCE(checked_at, now()) WHERE id = $1`, [id]);
}

/** A new mobile number or email the member confirmed with a code (so it's verified). */
export async function setMemberContact(memberId: string, channel: "email" | "sms", value: string, q: Queryable) {
  if (channel === "email") {
    await q.query(`UPDATE members SET email = $2, email_verified_at = now() WHERE id = $1`, [memberId, value]);
  } else {
    await q.query(`UPDATE members SET phone = $2, phone_verified_at = now() WHERE id = $1`, [memberId, value]);
  }
}

export async function markSignedIn(memberId: string, q: Queryable = db) {
  await q.query(`UPDATE members SET last_login_at = now(), last_active_at = now() WHERE id = $1`, [memberId]);
}

/** Last activity for the dashboard; written at most once a minute per member. */
export async function markActive(memberId: string) {
  await db.query(
    `UPDATE members SET last_active_at = now()
     WHERE id = $1 AND (last_active_at IS NULL OR last_active_at < now() - interval '1 minute')`,
    [memberId],
  );
}

/** New password chosen by the member: the temporary-password flag clears. */
export async function setMemberPassword(memberId: string, passwordHash: string, q: Queryable) {
  await q.query(
    `UPDATE members SET password_hash = $2, must_change_password = false, password_changed_at = now() WHERE id = $1`,
    [memberId, passwordHash],
  );
}

// ---------------------------------------------------------------- sign-in history

export async function insertSignIn(
  row: {
    memberId: string | null;
    email: string | null;
    phone?: string | null;
    method: "password" | "google" | "apple" | "register" | "otp";
    success: boolean;
    failureCode?: string | null;
    sessionFamilyId?: string | null;
    deviceId: string | null;
    platform: string | null;
    appVersion: string | null;
    locale: string | null;
    ip: string | null;
    userAgent: string | null;
  },
  q: Queryable = db,
) {
  await q.query(
    `INSERT INTO member_sign_ins (member_id, email_attempted, phone_attempted, method, success, failure_code, session_family_id,
                                  device_id, platform, app_version, locale, ip, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [
      row.memberId,
      row.email,
      row.phone ?? null,
      row.method,
      row.success,
      row.failureCode ?? null,
      row.sessionFamilyId ?? null,
      row.deviceId,
      row.platform,
      row.appVersion,
      row.locale,
      row.ip,
      row.userAgent?.slice(0, 500) ?? null,
    ],
  );
}

// ---------------------------------------------------------------- sessions (refresh tokens)

export async function insertSession(
  input: {
    memberId: string;
    familyId: string;
    tokenHash: string;
    deviceName?: string | null;
    deviceId?: string | null;
    platform?: string | null;
    appVersion?: string | null;
    model?: string | null;
    lastSeenAt?: Date | null;
    days: number;
  },
  q: Queryable = db,
) {
  const row = await queryOne<{ id: string; expires_at: Date }>(
    `INSERT INTO member_sessions (member_id, family_id, token_hash, device_name, device_id, platform, app_version, device_model, last_seen_at, expires_at)
     VALUES ($1, $2, $3, $4, $5, $7, $8, $9, COALESCE($10, now()), now() + make_interval(days => $6))
     RETURNING id, expires_at`,
    [
      input.memberId,
      input.familyId,
      input.tokenHash,
      input.deviceName ?? null,
      input.deviceId ?? null,
      input.days,
      input.platform ?? null,
      input.appVersion ?? null,
      input.model ?? null,
      input.lastSeenAt ?? null,
    ],
    q,
  );
  return row!;
}

export function lockSessionByHash(tokenHash: string, q: Queryable) {
  return queryOne<{
    id: string;
    member_id: string;
    family_id: string;
    device_name: string | null;
    device_id: string | null;
    platform: string | null;
    app_version: string | null;
    device_model: string | null;
    last_seen_at: Date | null;
    expired: boolean;
    revoked_at: Date | null;
    revoked_reason: string | null;
  }>(
    `SELECT id, member_id, family_id, device_name, device_id, platform, app_version, device_model, last_seen_at, expires_at <= now() AS expired, revoked_at, revoked_reason
     FROM member_sessions WHERE token_hash = $1 FOR UPDATE`,
    [tokenHash],
    q,
  );
}

export async function revokeSession(id: string, reason: string, q: Queryable, replacedBy: string | null = null) {
  await q.query(
    `UPDATE member_sessions SET revoked_at = now(), revoked_reason = $2, replaced_by = $3, last_used_at = now()
     WHERE id = $1 AND revoked_at IS NULL`,
    [id, reason, replacedBy],
  );
}

export async function revokeFamily(familyId: string, reason: string, q: Queryable) {
  await q.query(`UPDATE member_sessions SET revoked_at = now(), revoked_reason = $2 WHERE family_id = $1 AND revoked_at IS NULL`, [familyId, reason]);
}

/** The device a sign-in (session family) came from, if the app sent X-Device-Id. */
export async function findFamilyDeviceId(familyId: string, q: Queryable) {
  const row = await queryOne<{ device_id: string | null }>(
    `SELECT device_id FROM member_sessions WHERE family_id = $1 AND device_id IS NOT NULL ORDER BY created_at DESC LIMIT 1`,
    [familyId],
    q,
  );
  return row?.device_id ?? null;
}

/** Signs the member out everywhere, optionally except the session family they're using now. */
export async function revokeMemberSessions(memberId: string, reason: string, q: Queryable, exceptFamily: string | null = null) {
  await q.query(
    `UPDATE member_sessions SET revoked_at = now(), revoked_reason = $2
     WHERE member_id = $1 AND revoked_at IS NULL AND ($3::uuid IS NULL OR family_id <> $3)`,
    [memberId, reason, exceptFamily],
  );
}

// ---------------------------------------------------------------- password reset codes

/** Older unused codes stop working when a new one is requested. */
export async function supersedeResetCodes(memberId: string, q: Queryable) {
  await q.query(
    `UPDATE member_password_resets SET superseded_at = now() WHERE member_id = $1 AND used_at IS NULL AND superseded_at IS NULL`,
    [memberId],
  );
}

export async function insertResetCode(input: { id: string; memberId: string; codeHash: string; minutes: number }, q: Queryable) {
  await q.query(
    `INSERT INTO member_password_resets (id, member_id, code_hash, expires_at) VALUES ($1, $2, $3, now() + make_interval(mins => $4))`,
    [input.id, input.memberId, input.codeHash, input.minutes],
  );
}

/** The member's latest code that can still be used. */
export function lockActiveResetCode(memberId: string, q: Queryable) {
  return queryOne<{ id: string; code_hash: string; attempts: number }>(
    `SELECT id, code_hash, attempts FROM member_password_resets
     WHERE member_id = $1 AND used_at IS NULL AND superseded_at IS NULL AND expires_at > now()
     ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
    [memberId],
    q,
  );
}

export async function countFailedResetAttempt(id: string, q: Queryable) {
  await q.query(`UPDATE member_password_resets SET attempts = attempts + 1 WHERE id = $1`, [id]);
}

export async function markResetCodeUsed(id: string, q: Queryable) {
  await q.query(`UPDATE member_password_resets SET used_at = now() WHERE id = $1`, [id]);
}
