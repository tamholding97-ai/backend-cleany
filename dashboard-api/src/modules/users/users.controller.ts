import { audit } from "@/lib/audit";
import { csvResponse } from "@/lib/csv";
import { queryRows } from "@/lib/db";
import { requirePermission } from "@/middleware/auth.middleware";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { created, ok } from "@/lib/response";
import { USER_SELECT } from "./users.repository";
import { addUser, changeUser, getUsers, inviteUser, resendInvite, setAdminPassword } from "./users.service";
import { addUserBody, createUserBody, listUsersQuery, setUserPasswordBody, updateUserBody } from "./users.validation";
import type { UserRow } from "./users.types";

// GET /api/v1/users?page&pageSize&search&roleId&status   (?format=csv: every admin as a download)
export const list = route(
  async ({ req, locale, user }) => {
    if (req.nextUrl.searchParams.get("format") === "csv") {
      const rows = await queryRows<UserRow>(`${USER_SELECT} ORDER BY lower(u.name)`);
      await audit(req, user.id, { action: "user.export", entityType: "user", summary: `${rows.length} rows` });
      return csvResponse(`admins-${new Date().toISOString().slice(0, 10)}`, ["Name", "Email", "Role", "Status", "Two-step", "Last sign-in", "Added"], rows.map((r) => [
        r.name,
        r.email,
        locale === "ar" ? (r.role_name_ar ?? r.role_name_en) : r.role_name_en,
        r.status,
        r.two_factor_enabled ? "on" : "off",
        r.last_login_at,
        r.created_at,
      ]));
    }
    return ok(await getUsers(parseQuery(req, listUsersQuery), locale));
  },
  { permission: "users.view" },
);

// POST /api/v1/users  { name, email, roleId }  -> invited admin, emailed a link to set their password
// (+ inviteDelivery: whether the email went out)
export const create = route(
  async ({ req, locale, user }) => {
    const body = await parseBody(req, createUserBody, { email: "INVALID_EMAIL" });
    const result = await inviteUser(body, { id: user.id, name: user.name }, locale);
    await audit(req, user.id, { action: "user.invite", entityType: "user", entityId: result.id, summary: `${body.name} <${body.email}>` });
    return created(result);
  },
  { permission: "users.create" },
);

// POST /api/v1/users/add  { name, email, roleId, password }  -> active admin (201), nothing emailed.
// Super admin only by default (users.addDirect).
export const add = route(
  async ({ req, locale, user }) => {
    const body = await parseBody(req, addUserBody, { email: "INVALID_EMAIL", password: "WEAK_PASSWORD" });
    const result = await addUser(body, locale);
    await audit(req, user.id, { action: "user.add", entityType: "user", entityId: result.id, summary: `${body.name} <${body.email}>` });
    return created(result);
  },
  { permission: "users.addDirect" },
);

// POST /api/v1/users/:id/password  { password }  -> that admin's new password; they're signed out everywhere.
// Super admin only by default (users.addDirect); not for your own account.
export const setPassword = route<{ id: string }>(
  async ({ req, params, locale, user }) => {
    const result = await setAdminPassword(user.id, params.id, await parseBody(req, setUserPasswordBody, { password: "WEAK_PASSWORD" }), locale);
    await audit(req, user.id, { action: "user.setPassword", entityType: "user", entityId: params.id, summary: result.email });
    return ok(result);
  },
  { permission: "users.addDirect" },
);

// POST /api/v1/users/:id/invite  -> a new invite link for an admin who hasn't accepted yet
export const reinvite = route<{ id: string }>(
  async ({ req, params, locale, user }) => {
    const result = await resendInvite(params.id, { id: user.id, name: user.name }, locale);
    await audit(req, user.id, { action: "user.reinvite", entityType: "user", entityId: params.id, summary: result.email });
    return ok(result);
  },
  { permission: "users.create" },
);

// PATCH /api/v1/users/:id  { status?, roleId?, name?, email? }
export const update = route<{ id: string }>(async ({ req, params, locale, user }) => {
  const body = await parseBody(req, updateUserBody, { email: "INVALID_EMAIL" });
  // Suspending is its own permission; role, name and email changes need users.edit
  if (body.status) requirePermission(user, "users.suspend");
  if (body.roleId || body.name || body.email) requirePermission(user, "users.edit");
  const result = await changeUser({ id: user.id, name: user.name }, params.id, body, locale);
  const changed = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined).map(([k, v]) => [k, [null, v]])) as Record<string, [unknown, unknown]>;
  await audit(req, user.id, { action: body.status ? `user.${body.status === "suspended" ? "suspend" : "activate"}` : "user.update", entityType: "user", entityId: params.id, summary: result.email, changes: changed });
  return ok(result);
});
