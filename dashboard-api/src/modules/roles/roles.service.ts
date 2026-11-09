import { SUPER_ADMIN_ROLE, type Locale } from "@/config/constants";
import { withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { localized } from "@/lib/locale";
import { isUuid } from "@/utils/validation";
import {
  copyRolePermissions,
  findRoleById,
  insertRole,
  listRolesWithCounts,
  lockRole,
  roleKeyExists,
  setRoleStatus,
  updateRole,
} from "./roles.repository";
import type { Role, RoleRow, RoleWithCounts } from "./roles.types";
import type { CreateRoleBody, UpdateRoleBody } from "./roles.validation";

const notFound = () => new AppError("ROLE_NOT_FOUND", "Role not found");
const protectedRole = () => new AppError("ROLE_PROTECTED", "The Super Admin role can't be changed");
const inUse = (count: number) =>
  new AppError("ROLE_IN_USE", `${count} admin(s) have this role. Give them another role first.`);

export function presentRole(row: RoleRow, locale: Locale): Role {
  const r = row as unknown as Record<string, unknown>;
  return {
    id: row.id,
    key: row.key,
    name: localized(r, "name", locale),
    description: localized(r, "description", locale),
    nameEn: row.name_en,
    nameAr: row.name_ar,
    descriptionEn: row.description_en,
    descriptionAr: row.description_ar,
    status: row.status,
    isActive: row.status === "active",
    isSystem: row.key === SUPER_ADMIN_ROLE,
  };
}

export async function getRoles(locale: Locale, status?: "active" | "inactive"): Promise<RoleWithCounts[]> {
  const rows = await listRolesWithCounts(status);
  return rows.map((row) => ({ ...presentRole(row, locale), userCount: row.user_count, permissionCount: row.permission_count }));
}

async function getRole(id: string, locale: Locale) {
  const role = (await getRoles(locale)).find((r) => r.id === id);
  if (!role) throw notFound();
  return role;
}

/** "Store Manager" -> "store_manager"; "_2", "_3"… when taken. */
async function newKey(nameEn: string) {
  const base = nameEn.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "role";
  let key = base;
  for (let n = 2; await roleKeyExists(key); n++) key = `${base}_${n}`;
  return key;
}

/** Adds a role; it can start with the permissions of another role. Permissions are set on the Permissions page. */
export async function addRole(input: CreateRoleBody, userId: string, locale: Locale) {
  if (input.copyPermissionsFrom && !(await findRoleById(input.copyPermissionsFrom))) throw notFound();
  const key = await newKey(input.nameEn);
  const id = await withTransaction(async (tx) => {
    const newId = await insertRole({ ...input, key }, userId, tx);
    if (input.copyPermissionsFrom) await copyRolePermissions(input.copyPermissionsFrom, newId, tx);
    return newId;
  });
  return getRole(id, locale);
}

/**
 * Edits a role's names and descriptions, or makes it active / inactive. An inactive role can't be
 * given to admins; a role that admins have can't be made inactive (move them first). The Super
 * Admin role can't be changed.
 */
export async function editRole(id: string, changes: UpdateRoleBody, userId: string, locale: Locale) {
  if (!isUuid(id)) throw notFound();
  await withTransaction(async (tx) => {
    const role = await lockRole(id, tx);
    if (!role) throw notFound();
    if (role.key === SUPER_ADMIN_ROLE) throw protectedRole();
    if (changes.isActive === false && role.status === "active" && role.user_count > 0) throw inUse(role.user_count);
    const { isActive, ...fields } = changes;
    await updateRole(id, fields, userId, tx);
    if (isActive !== undefined) await setRoleStatus(id, isActive ? "active" : "inactive", userId, tx);
  });
  return getRole(id, locale);
}

/** "Delete": the role disappears from the dashboard but stays in the database. Only when no admin has it. */
export async function deleteRole(id: string, userId: string) {
  if (!isUuid(id)) throw notFound();
  await withTransaction(async (tx) => {
    const role = await lockRole(id, tx);
    if (!role) throw notFound();
    if (role.key === SUPER_ADMIN_ROLE) throw protectedRole();
    if (role.user_count > 0) throw inUse(role.user_count);
    await setRoleStatus(id, "deleted", userId, tx);
  });
  return { deleted: true };
}
