import { db, queryOne, queryRows, type Queryable } from "@/lib/db";

export interface TwoFactorState {
  id: string;
  email: string | null;
  phone: string | null;
  status: string;
  two_factor_enabled: boolean;
  two_factor_secret: string | null;
  two_factor_last_step: string | null; // BIGINT comes back as a string
  locked: boolean;
  challenge_expired: boolean;
  two_factor_challenge_context: { method?: string; deviceName?: string | null } | null;
}

const STATE = `
  SELECT id, email, phone, status, two_factor_enabled, two_factor_secret, two_factor_last_step::text AS two_factor_last_step,
         COALESCE(two_factor_locked_until > now(), false) AS locked,
         COALESCE(two_factor_challenge_expires_at <= now(), true) AS challenge_expired,
         two_factor_challenge_context
  FROM members`;

/** A member's 2FA state, locked for the rest of the transaction. */
export function lockTwoFactor(memberId: string, q: Queryable) {
  return queryOne<TwoFactorState>(`${STATE} WHERE id = $1 FOR UPDATE`, [memberId], q);
}

/** The member a sign-in challenge belongs to (by the token's hash), locked. */
export function lockByChallenge(challengeHash: string, q: Queryable) {
  return queryOne<TwoFactorState>(`${STATE} WHERE two_factor_challenge_hash = $1 FOR UPDATE`, [challengeHash], q);
}

/** Who a challenge belongs to (no lock), for recording a failed sign-in. */
export function findByChallenge(challengeHash: string) {
  return queryOne<{ id: string; email: string | null; phone: string | null }>(
    `SELECT id, email, phone FROM members WHERE two_factor_challenge_hash = $1`,
    [challengeHash],
  );
}

/** Setup: a new secret (encrypted), not live until enabled. Replaces an earlier one. */
export async function saveSecret(memberId: string, encryptedSecret: string, q: Queryable) {
  await q.query(`UPDATE members SET two_factor_secret = $2, two_factor_last_step = NULL WHERE id = $1`, [memberId, encryptedSecret]);
}

export async function markEnabled(memberId: string, step: number, q: Queryable) {
  await q.query(
    `UPDATE members SET two_factor_enabled = true, two_factor_last_step = $2, two_factor_changed_at = now(), two_factor_changed_by = NULL,
                        two_factor_failed_attempts = 0, two_factor_failed_since = NULL, two_factor_locked_until = NULL
     WHERE id = $1`,
    [memberId, step],
  );
}

/** Turns 2FA off: the secret and any pending challenge are cleared; `adminId` when an admin did it. */
export async function markDisabled(memberId: string, adminId: string | null, q: Queryable) {
  await q.query(
    `UPDATE members SET two_factor_enabled = false, two_factor_secret = NULL, two_factor_last_step = NULL,
                        two_factor_challenge_hash = NULL, two_factor_challenge_expires_at = NULL, two_factor_challenge_context = NULL,
                        two_factor_failed_attempts = 0, two_factor_failed_since = NULL, two_factor_locked_until = NULL,
                        two_factor_changed_at = now(), two_factor_changed_by = $2
     WHERE id = $1`,
    [memberId, adminId],
  );
  await revokeBackupCodes(memberId, q);
}

/** A correct authenticator code: remember its step (it can't be used again) and reset the counter. */
export async function acceptStep(memberId: string, step: number, q: Queryable) {
  await q.query(
    `UPDATE members SET two_factor_last_step = $2, two_factor_failed_attempts = 0, two_factor_failed_since = NULL, two_factor_locked_until = NULL
     WHERE id = $1`,
    [memberId, step],
  );
}

export async function resetFailures(memberId: string, q: Queryable) {
  await q.query(
    `UPDATE members SET two_factor_failed_attempts = 0, two_factor_failed_since = NULL, two_factor_locked_until = NULL WHERE id = $1`,
    [memberId],
  );
}

/**
 * A wrong code: counted within a 15-minute window; the 5th locks 2FA for 15 minutes. Returns
 * whether the member is now locked. Runs on its own (not in a transaction that is rolled back).
 */
export async function countFailure(memberId: string, q: Queryable = db) {
  const row = await queryOne<{ locked: boolean }>(
    `UPDATE members
     SET two_factor_failed_attempts = CASE WHEN two_factor_failed_since IS NULL OR two_factor_failed_since < now() - interval '15 minutes'
                                           THEN 1 ELSE two_factor_failed_attempts + 1 END,
         two_factor_failed_since    = CASE WHEN two_factor_failed_since IS NULL OR two_factor_failed_since < now() - interval '15 minutes'
                                           THEN now() ELSE two_factor_failed_since END
     WHERE id = $1
     RETURNING two_factor_failed_attempts >= 5 AS locked`,
    [memberId],
    q,
  );
  if (row?.locked) {
    await q.query(
      `UPDATE members SET two_factor_locked_until = now() + interval '15 minutes', two_factor_failed_attempts = 0, two_factor_failed_since = NULL
       WHERE id = $1`,
      [memberId],
    );
  }
  return Boolean(row?.locked);
}

// ---------------------------------------------------------------- challenges

/** A new sign-in challenge (replaces an older one): 5 minutes, used once. */
export async function saveChallenge(memberId: string, challengeHash: string, context: Record<string, unknown>, q: Queryable = db) {
  await q.query(
    `UPDATE members SET two_factor_challenge_hash = $2, two_factor_challenge_expires_at = now() + interval '5 minutes',
                        two_factor_challenge_context = $3
     WHERE id = $1`,
    [memberId, challengeHash, JSON.stringify(context)],
  );
}

export async function clearChallenge(memberId: string, q: Queryable) {
  await q.query(
    `UPDATE members SET two_factor_challenge_hash = NULL, two_factor_challenge_expires_at = NULL, two_factor_challenge_context = NULL
     WHERE id = $1`,
    [memberId],
  );
}

// ---------------------------------------------------------------- backup codes

export async function insertBackupCodes(memberId: string, hashes: string[], q: Queryable) {
  await q.query(
    `INSERT INTO member_two_factor_backup_codes (member_id, code_hash) SELECT $1, unnest($2::text[])`,
    [memberId, hashes],
  );
}

/** Marks an unused backup code as used; false when there's no such code. */
export async function useBackupCode(memberId: string, codeHash: string, q: Queryable) {
  const rows = await queryRows<{ id: string }>(
    `UPDATE member_two_factor_backup_codes SET used_at = now()
     WHERE id = (SELECT id FROM member_two_factor_backup_codes
                 WHERE member_id = $1 AND code_hash = $2 AND used_at IS NULL AND revoked_at IS NULL LIMIT 1)
     RETURNING id`,
    [memberId, codeHash],
    q,
  );
  return rows.length > 0;
}

export async function revokeBackupCodes(memberId: string, q: Queryable) {
  await q.query(
    `UPDATE member_two_factor_backup_codes SET revoked_at = now() WHERE member_id = $1 AND used_at IS NULL AND revoked_at IS NULL`,
    [memberId],
  );
}
