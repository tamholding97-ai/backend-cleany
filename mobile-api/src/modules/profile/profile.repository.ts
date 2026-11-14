import { db, queryOne, type Queryable } from "@/lib/db";

const PHONE_KEY = (column: string) => `regexp_replace(${column}, '[^0-9+]', '', 'g')`;

/** Whether another current member already has this mobile number. */
export async function phoneTakenByOther(memberId: string, phone: string) {
  const row = await queryOne<{ taken: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM members
       WHERE id <> $1 AND status <> 'deleted' AND phone IS NOT NULL AND ${PHONE_KEY("phone")} = ${PHONE_KEY("$2")}
     ) AS taken`,
    [memberId, phone],
  );
  return Boolean(row?.taken);
}

/** The member deletes their own account: status "deleted" (their email and number become free again). */
export async function markClosedByMember(memberId: string, reason: string | null, q: Queryable) {
  await q.query(
    `UPDATE members
     SET status = 'deleted', status_changed_at = now(), status_changed_by = NULL,
         closed_by_member_at = now(), close_reason = $2
     WHERE id = $1`,
    [memberId, reason],
  );
}

export async function updateProfile(memberId: string, changes: { name?: string; phone?: string }) {
  // A new number isn't verified yet
  await db.query(
    `UPDATE members
     SET name = COALESCE($2, name), phone = COALESCE($3, phone),
         phone_verified_at = CASE WHEN $3::text IS NOT NULL AND ${PHONE_KEY("phone")} IS DISTINCT FROM ${PHONE_KEY("$3")}
                                  THEN NULL ELSE phone_verified_at END
     WHERE id = $1`,
    [
    memberId,
    changes.name ?? null,
    changes.phone ?? null,
    ],
  );
}
import type { ProfileRow } from "./profile.types";

export function findProfileRow(memberId: string, q: Queryable = db) {
  return queryOne<ProfileRow>(
    `SELECT m.id, m.name, m.email, m.phone, m.status, m.source, m.must_change_password, (m.password_hash IS NOT NULL) AS has_password,
            (m.google_sub IS NOT NULL) AS google_linked, (m.apple_sub IS NOT NULL) AS apple_linked, m.two_factor_enabled,
            (m.email_verified_at IS NOT NULL) AS email_verified, (m.phone_verified_at IS NOT NULL) AS phone_verified, m.last_login_at, m.created_at,
            p.id AS photo_id, p.created_at AS photo_at
     FROM members m
     LEFT JOIN attachments p ON p.owner_type = 'member' AND p.owner_id = m.id AND p.purpose = 'avatar' AND p.status = 'active'
     WHERE m.id = $1`,
    [memberId],
    q,
  );
}
