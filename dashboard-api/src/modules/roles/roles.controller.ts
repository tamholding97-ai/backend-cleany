import { audit } from "@/lib/audit";
import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { addRole, deleteRole, editRole, getRoles } from "./roles.service";
import { createRoleBody, listRolesQuery, updateRoleBody } from "./roles.validation";

// GET /api/v1/roles?status=active|inactive  (both when left out; deleted roles never)
export const list = route(async ({ req, locale }) => ok(await getRoles(locale, parseQuery(req, listRolesQuery).status)), {
  permission: "roles.view",
});

// POST /api/v1/roles  { nameEn, nameAr, descriptionEn?, descriptionAr?, isActive?, copyPermissionsFrom? }
export const create = route(
  async ({ req, user, locale }) => {
    const role = await addRole(await parseBody(req, createRoleBody), user.id, locale);
    await audit(req, user.id, { action: "role.create", entityType: "role", entityId: role.id, summary: role.name });
    return created(role);
  },
  { permission: "roles.manage" },
);

// PATCH /api/v1/roles/:id  { nameEn?, nameAr?, descriptionEn?, descriptionAr?, isActive? }
export const update = route<{ id: string }>(
  async ({ req, params, user, locale }) => {
    const body = await parseBody(req, updateRoleBody);
    const role = await editRole(params.id, body, user.id, locale);
    await audit(req, user.id, { action: "role.update", entityType: "role", entityId: params.id, summary: role.name, changes: Object.fromEntries(Object.entries(body).map(([k, v]) => [k, [null, v]])) });
    return ok(role);
  },
  { permission: "roles.manage" },
);

// DELETE /api/v1/roles/:id  -> hidden, kept in the database (only when no admin has the role)
export const remove = route<{ id: string }>(
  async ({ req, params, user }) => {
    const result = await deleteRole(params.id, user.id);
    await audit(req, user.id, { action: "role.delete", entityType: "role", entityId: params.id });
    return ok(result);
  },
  { permission: "roles.manage" },
);
