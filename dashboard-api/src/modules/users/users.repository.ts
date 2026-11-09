import { db, queryOne, queryRows, type Queryable } from "@/lib/db";
import { SUPER_ADMIN_ROLE } from "@/config/constants";
import { likePattern } from "@/utils/validation";
import type { UserRow, UserStatus } from "./users.types";

export const USER_SELECT = `
  SELECT u.id, u.name, u.email, u.status, u.role_id, u.created_at, u.last_login_at, u.two_factor_enabled,
         r.key AS role_key, r.name_en AS role_name_en, r.name_ar AS role_name_ar,
         r.description_en AS role_description_en, r.description_ar AS role_description_ar, r.status AS role_status
  FROM users u
  LEFT JOIN roles r ON r.id = u.role_id`;

interface ListFilters {
  page: number;
  pageSize: number;
  search?: string;
  roleId?: string;
  status?: UserStatus;
}

export async function listUsers({ page, pageSize, search, roleId, status }: ListFilters) {
  const where: string[] = [];
  const values: unknown[] = [];
  if (search) {
    values.push(likePattern(search));
    where.push(`(u.name ILIKE $${values.length} OR u.email ILIKE $${values.length})`);
  }
  if (roleId) {
    values.push(roleId);
    where.push(`u.role_id = $${values.length}`);
  }
  if (status) {
    values.push(status);
    where.push(`u.status = $${values.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const total = await queryOne<{ count: number }>(`SELECT count(*)::int AS count FROM users u ${whereSql}`, values);
  values.push(pageSize, (page - 1) * pageSize);
  const rows = await queryRows<UserRow>(
    `${USER_SELECT} ${whereSql}
     ORDER BY u.created_at DESC, u.id
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return { rows, total: total?.count ?? 0 };
}

export function findUserById(id: string, q: Queryable = db) {
  return queryOne<UserRow>(`${USER_SELECT} WHERE u.id = $1`, [id], q);
}

export async function insertInvitedUser(input: { name: string; email: string; roleId: string }) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO users (name, email, role_id, status) VALUES ($1, $2, $3, 'invited') RETURNING id`,
    [input.name, input.email, input.roleId],
  );
  return row!.id;
}

/** An admin added with a password: active right away. */
export async function insertActiveUser(input: { name: string; email: string; roleId: string; passwordHash: string }) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO users (name, email, role_id, status, password_hash, password_changed_at)
     VALUES ($1, lower($2), $3, 'active', $4, now()) RETURNING id`,
    [input.name, input.email, input.roleId, input.passwordHash],
  );
  return row!.id;
}

/**
 * A new password set by the super admin: the admin's earlier sign-ins end (password_changed_at),
 * and an invited admin becomes active.
 */
export async function setUserPassword(id: string, passwordHash: string, q: Queryable = db) {
  await q.query(
    `UPDATE users SET password_hash = $2, password_changed_at = now(),
                      status = CASE WHEN status = 'invited' THEN 'active' ELSE status END
     WHERE id = $1`,
    [id, passwordHash],
  );
}

export async function updateUser(
  id: string,
  changes: { status?: UserStatus; roleId?: string; name?: string; email?: string },
  q: Queryable = db,
) {
  await q.query(
    `UPDATE users SET status = COALESCE($2, status), role_id = COALESCE($3, role_id), name = COALESCE($4, name),
                      email = COALESCE(lower($5), email)
     WHERE id = $1`,
    [id, changes.status ?? null, changes.roleId ?? null, changes.name ?? null, changes.email ?? null],
  );
}

/** Active super admins other than `exceptUserId`, locked so two requests can't both remove the last one. */
export async function countOtherActiveSuperAdmins(exceptUserId: string, q: Queryable) {
  const rows = await queryRows<{ id: string }>(
    `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
     WHERE r.key = $1 AND u.status = 'active' AND u.id <> $2
     FOR UPDATE OF u`,
    [SUPER_ADMIN_ROLE, exceptUserId],
    q,
  );
  return rows.length;
}
