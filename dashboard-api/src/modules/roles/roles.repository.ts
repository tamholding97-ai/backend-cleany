import { queryOne, queryRows, type Queryable, db } from "@/lib/db";
import { SUPER_ADMIN_ROLE } from "@/config/constants";
import type { RoleRow, RoleStatus } from "./roles.types";

const ROLE_COLUMNS = "r.id, r.key, r.name_en, r.name_ar, r.description_en, r.description_ar, r.status";

/** Every role that isn't deleted (the permissions matrix shows active and inactive ones). */
export function listRoles(q: Queryable = db) {
  return queryRows<RoleRow>(`SELECT ${ROLE_COLUMNS} FROM roles r WHERE r.status <> 'deleted' ORDER BY r.sort_order, r.name_en`, [], q);
}

export function listRolesWithCounts(status?: Exclude<RoleStatus, "deleted">) {
  return queryRows<RoleRow & { user_count: number; permission_count: number }>(
    `SELECT ${ROLE_COLUMNS},
            (SELECT count(*)::int FROM users u WHERE u.role_id = r.id) AS user_count,
            CASE WHEN r.key = $1 THEN (SELECT count(*)::int FROM permissions)
                 ELSE (SELECT count(*)::int FROM role_permissions rp WHERE rp.role_id = r.id) END AS permission_count
     FROM roles r
     WHERE ${status ? "r.status = $2" : "r.status <> 'deleted'"}
     ORDER BY r.sort_order, r.name_en`,
    status ? [SUPER_ADMIN_ROLE, status] : [SUPER_ADMIN_ROLE],
  );
}

/** A role that isn't deleted. */
export function findRoleById(id: string, q: Queryable = db) {
  return queryOne<RoleRow>(`SELECT ${ROLE_COLUMNS} FROM roles r WHERE r.id = $1 AND r.status <> 'deleted'`, [id], q);
}

/** A role that can be given to an admin: active only. */
export function findAssignableRole(id: string, q: Queryable = db) {
  return queryOne<RoleRow>(`SELECT ${ROLE_COLUMNS} FROM roles r WHERE r.id = $1 AND r.status = 'active'`, [id], q);
}

export function lockRole(id: string, q: Queryable) {
  return queryOne<RoleRow & { user_count: number }>(
    `SELECT ${ROLE_COLUMNS}, (SELECT count(*)::int FROM users u WHERE u.role_id = r.id) AS user_count
     FROM roles r WHERE r.id = $1 AND r.status <> 'deleted' FOR UPDATE`,
    [id],
    q,
  );
}

/** Whether a key is taken (by any role, deleted ones included: keys are never reused). */
export async function roleKeyExists(key: string, q: Queryable = db) {
  const row = await queryOne<{ taken: boolean }>(`SELECT EXISTS (SELECT 1 FROM roles WHERE key = $1) AS taken`, [key], q);
  return Boolean(row?.taken);
}

export async function insertRole(
  values: { key: string; nameEn: string; nameAr: string; descriptionEn: string; descriptionAr: string; isActive: boolean },
  userId: string,
  q: Queryable = db,
) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO roles (key, name_en, name_ar, description_en, description_ar, status, updated_by, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, (SELECT COALESCE(max(sort_order), 0) + 10 FROM roles))
     RETURNING id`,
    [values.key, values.nameEn, values.nameAr, values.descriptionEn, values.descriptionAr, values.isActive ? "active" : "inactive", userId],
    q,
  );
  return row!.id;
}

/** Gives a new role the same permissions as another one. */
export async function copyRolePermissions(fromRoleId: string, toRoleId: string, q: Queryable) {
  await q.query(
    `INSERT INTO role_permissions (role_id, permission_key)
     SELECT $2, permission_key FROM role_permissions WHERE role_id = $1
     ON CONFLICT DO NOTHING`,
    [fromRoleId, toRoleId],
  );
}

const COLUMNS: Record<string, string> = { nameEn: "name_en", nameAr: "name_ar", descriptionEn: "description_en", descriptionAr: "description_ar" };

export async function updateRole(id: string, changes: Record<string, unknown>, userId: string, q: Queryable) {
  const sets: string[] = [];
  const values: unknown[] = [id, userId];
  for (const [field, value] of Object.entries(changes)) {
    if (value === undefined || !COLUMNS[field]) continue;
    values.push(value);
    sets.push(`${COLUMNS[field]} = $${values.length}`);
  }
  if (sets.length === 0) return;
  await q.query(`UPDATE roles SET ${sets.join(", ")}, updated_by = $2 WHERE id = $1`, values);
}

export async function setRoleStatus(id: string, status: RoleStatus, userId: string, q: Queryable) {
  await q.query(`UPDATE roles SET status = $2, updated_by = $3 WHERE id = $1`, [id, status, userId]);
}
