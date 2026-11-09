import { db, queryRows, type Queryable } from "@/lib/db";
import type { PermissionRow } from "./permissions.types";

export function listPermissions(q: Queryable = db) {
  return queryRows<PermissionRow>(
    `SELECT key, group_key, name_en, name_ar FROM permissions ORDER BY sort_order, key`,
    [],
    q,
  );
}

export function listRolePermissions(q: Queryable = db) {
  return queryRows<{ role_id: string; permission_key: string }>(
    `SELECT rp.role_id, rp.permission_key
     FROM role_permissions rp JOIN permissions p ON p.key = rp.permission_key
     ORDER BY p.sort_order`,
    [],
    q,
  );
}

export async function replaceRolePermissions(roleId: string, keys: string[], q: Queryable) {
  await q.query(`DELETE FROM role_permissions WHERE role_id = $1`, [roleId]);
  if (keys.length === 0) return;
  await q.query(
    `INSERT INTO role_permissions (role_id, permission_key)
     SELECT $1, unnest($2::text[])
     ON CONFLICT DO NOTHING`,
    [roleId, keys],
  );
}
