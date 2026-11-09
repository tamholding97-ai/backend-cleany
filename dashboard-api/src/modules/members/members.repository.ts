import { CSV_MAX_ROWS } from "@/lib/csv";
import { queryOne, queryRows, type Queryable } from "@/lib/db";
import { anyTextFilter, dateRangeFilter } from "@/utils/sql-filters";
import { isUuid } from "@/utils/validation";
import { SEGMENT_SQL } from "./member-segments";
import type { MemberRow } from "./members.types";
import type { ListMembersQuery, MemberStatusChange, UpdateMemberBody } from "./members.validation";

const SELECT = `
  SELECT m.id, m.name, m.email, m.phone, m.status, m.source, m.must_change_password, m.two_factor_enabled,
         m.google_sub IS NOT NULL AS google, m.apple_sub IS NOT NULL AS apple, m.email_verified_at, m.phone_verified_at,
         m.last_login_at, m.last_active_at, m.app_time_seconds::text, m.status_changed_at, m.status_changed_by,
         u.name AS status_changed_by_name, m.closed_by_member_at, m.close_reason, m.created_at
  FROM members m LEFT JOIN users u ON u.id = m.status_changed_by`;

const SORT_SQL: Record<ListMembersQuery["sortBy"], string> = {
  name: "lower(m.name)",
  status: "m.status",
  source: "m.source",
  lastActive: "m.last_active_at",
  timeOnApp: "m.app_time_seconds",
  createdAt: "m.created_at",
};

function listWhere(q: ListMembersQuery) {
  const f = { where: [] as string[], values: [] as unknown[] };
  anyTextFilter(f, { name: "m.name", email: "m.email", phone: "m.phone" }, q.search);
  if (q.status) {
    f.values.push(q.status);
    f.where.push(`m.status = $${f.values.length}`);
  } else {
    // Deactivated and deleted members only show when asked for
    f.where.push(`m.status NOT IN ('deactivated', 'deleted')`);
  }
  if (q.source) {
    f.values.push(q.source);
    f.where.push(`m.source = $${f.values.length}`);
  }
  if (q.segment) f.where.push(`(${SEGMENT_SQL[q.segment]})`);
  dateRangeFilter(f, "m.created_at", q.dateFrom, q.dateTo);
  return { sql: f.where.length ? `WHERE ${f.where.join(" AND ")}` : "", values: f.values };
}

const orderBy = (q: ListMembersQuery) => `${SORT_SQL[q.sortBy]} ${q.sortDir === "asc" ? "ASC" : "DESC"} NULLS LAST, m.id`;

/** One page of the filtered list, and how many there are in all. */
export async function listMembers(q: ListMembersQuery) {
  const { sql, values } = listWhere(q);
  const [rows, total] = await Promise.all([
    queryRows<MemberRow>(`${SELECT} ${sql} ORDER BY ${orderBy(q)} LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`, values),
    queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM members m ${sql}`, values),
  ]);
  return { rows, total: total?.n ?? 0 };
}

/** The whole filtered list for a CSV download (up to CSV_MAX_ROWS). */
export async function listMembersForExport(q: ListMembersQuery) {
  const { sql, values } = listWhere(q);
  return queryRows<MemberRow>(`${SELECT} ${sql} ORDER BY ${orderBy(q)} LIMIT ${CSV_MAX_ROWS}`, values);
}

export async function findMember(id: string, q?: Queryable) {
  return isUuid(id) ? queryOne<MemberRow>(`${SELECT} WHERE m.id = $1`, [id], q) : null;
}

export async function updateMember(id: string, body: UpdateMemberBody) {
  await queryOne(`UPDATE members SET name = $2, email = $3, phone = $4 WHERE id = $1`, [id, body.name, body.email, body.phone]);
}

/** The member's current status, locked for the rest of the transaction. */
export async function lockMemberStatus(id: string, tx: Queryable) {
  return isUuid(id)
    ? queryOne<{ status: string; name: string; email: string | null; phone: string | null }>(`SELECT status, name, email, phone FROM members WHERE id = $1 FOR UPDATE`, [id], tx)
    : null;
}

export async function setMemberStatus(id: string, status: MemberStatusChange, adminId: string, tx: Queryable) {
  await tx.query(`UPDATE members SET status = $2, status_changed_at = now(), status_changed_by = $3 WHERE id = $1`, [id, status, adminId]);
}

/** Their sign-ins end now (the app asks them to sign in, and is told why). */
export async function revokeMemberSessions(id: string, tx: Queryable) {
  await tx.query(`UPDATE member_sessions SET revoked_at = now(), revoked_reason = 'account_blocked' WHERE member_id = $1 AND revoked_at IS NULL`, [id]);
}

/** Turns two-step verification off; null when the member doesn't exist or has it off already. */
export async function turnOffMemberTwoFactor(id: string, adminId: string) {
  if (!isUuid(id)) return null;
  const row = await queryOne<{ name: string }>(
    `UPDATE members SET two_factor_enabled = false, two_factor_secret = NULL, two_factor_last_step = NULL, two_factor_failed_attempts = 0,
            two_factor_locked_until = NULL, two_factor_changed_at = now(), two_factor_changed_by = $2
     WHERE id = $1 AND two_factor_enabled RETURNING name`,
    [id, adminId],
  );
  if (row) await queryOne(`UPDATE member_two_factor_backup_codes SET revoked_at = now() WHERE member_id = $1 AND used_at IS NULL AND revoked_at IS NULL`, [id]);
  return row;
}
