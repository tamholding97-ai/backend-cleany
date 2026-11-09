import { SUPER_ADMIN_ROLE, type Locale } from "@/config/constants";
import { withTransaction, type Queryable } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { localized } from "@/lib/locale";
import { listRoles } from "@/modules/roles/roles.repository";
import { presentRole } from "@/modules/roles/roles.service";
import { listPermissions, listRolePermissions, replaceRolePermissions } from "./permissions.repository";
import type { PermissionMatrix } from "./permissions.types";

async function buildMatrix(q?: Queryable): Promise<PermissionMatrix> {
  const [roles, permissions, assignments] = await Promise.all([listRoles(q), listPermissions(q), listRolePermissions(q)]);
  const allKeys = permissions.map((p) => p.key);
  const matrix: PermissionMatrix = Object.fromEntries(roles.map((r) => [r.id, r.key === SUPER_ADMIN_ROLE ? allKeys : []]));
  for (const { role_id, permission_key } of assignments) {
    const role = roles.find((r) => r.id === role_id);
    if (role && role.key !== SUPER_ADMIN_ROLE) matrix[role_id].push(permission_key);
  }
  return matrix;
}

export async function getPermissions(locale: Locale) {
  const [permissions, roles, matrix] = await Promise.all([listPermissions(), listRoles(), buildMatrix()]);
  return {
    permissions: permissions.map((p) => ({
      key: p.key,
      group: p.group_key,
      name: localized(p as unknown as Record<string, unknown>, "name", locale),
    })),
    roles: roles.map((r) => presentRole(r, locale)),
    matrix,
  };
}

/** Saves the roles present in `matrix`; roles left out keep their permissions. */
export async function saveMatrix(matrix: PermissionMatrix) {
  return withTransaction(async (tx) => {
    const [roles, permissions] = await Promise.all([listRoles(tx), listPermissions(tx)]);
    const allKeys = new Set(permissions.map((p) => p.key));

    for (const [roleId, keys] of Object.entries(matrix)) {
      const role = roles.find((r) => r.id === roleId);
      if (!role) throw new AppError("ROLE_NOT_FOUND", "Role not found");
      const unknown = keys.find((k) => !allKeys.has(k));
      if (unknown) throw Errors.validation(`Unknown permission: ${unknown}`);
      if (role.key === SUPER_ADMIN_ROLE) {
        if (new Set(keys).size !== allKeys.size) throw Errors.notAllowed("Super admin must keep every permission");
        continue;
      }
      await replaceRolePermissions(roleId, [...new Set(keys)], tx);
    }
    return { matrix: await buildMatrix(tx) };
  });
}
