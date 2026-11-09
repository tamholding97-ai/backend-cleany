import { SUPER_ADMIN_ROLE, type Locale } from "@/config/constants";
import { isUniqueViolation, withTransaction } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { presentRole } from "@/modules/roles/roles.service";
import { findAssignableRole } from "@/modules/roles/roles.repository";
import { isUuid, toIso } from "@/utils/validation";
import { invalidatePasswordLinks } from "@/modules/auth/auth.repository";
import { inviteeOf, sendInviteLink } from "@/modules/auth/auth.service";
import type { MailResult } from "@/lib/mailer";
import {
  countOtherActiveSuperAdmins,
  findUserById,
  insertActiveUser,
  insertInvitedUser,
  setUserPassword,
  listUsers,
  updateUser,
} from "./users.repository";
import type { User, UserRow } from "./users.types";
import type { AddUserBody, CreateUserBody, ListUsersQuery, SetUserPasswordBody, UpdateUserBody } from "./users.validation";
import { hashPassword } from "@/lib/password";

const userNotFound = () => new AppError("USER_NOT_FOUND", "User not found");
const roleNotFound = () => new AppError("ROLE_NOT_FOUND", "Role not found");

export function presentUser(row: UserRow, locale: Locale): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    roleId: row.role_id,
    status: row.status,
    createdAt: toIso(row.created_at),
    lastLoginAt: toIso(row.last_login_at),
    twoFactorEnabled: Boolean(row.two_factor_enabled),
    role:
      row.role_id && row.role_key
        ? presentRole(
            {
              id: row.role_id,
              key: row.role_key,
              name_en: row.role_name_en ?? "",
              name_ar: row.role_name_ar ?? "",
              description_en: row.role_description_en ?? "",
              description_ar: row.role_description_ar ?? "",
              status: row.role_status ?? "active",
            },
            locale,
          )
        : null,
  };
}

export async function getUsers(query: ListUsersQuery, locale: Locale) {
  // An unknown role id simply matches nothing
  if (query.roleId && !isUuid(query.roleId)) return { items: [], total: 0, page: query.page, pageSize: query.pageSize };
  const { rows, total } = await listUsers(query);
  return { items: rows.map((row) => presentUser(row, locale)), total, page: query.page, pageSize: query.pageSize };
}

const emailTaken = () => new AppError("EMAIL_ALREADY_EXISTS", "Email already exists");

/** Whether the invite email went out: `error` is not_configured (no SMTP) or failed. */
const deliveryOf = (result: MailResult) => (result.sent ? { sent: true, error: null } : { sent: false, error: result.reason });

/** Adds an invited admin and emails them a link to set their password. */
export async function inviteUser(input: CreateUserBody, invitedBy: { id: string; name: string }, locale: Locale) {
  if (!isUuid(input.roleId) || !(await findAssignableRole(input.roleId))) throw roleNotFound();
  let id: string;
  try {
    id = await insertInvitedUser(input);
  } catch (error) {
    if (isUniqueViolation(error)) throw emailTaken();
    throw error;
  }
  const row = (await findUserById(id))!;
  const delivery = deliveryOf(await sendInviteLink(inviteeOf(row), invitedBy, locale));
  return { ...presentUser(row, locale), inviteDelivery: delivery };
}

/** "Add admin": an active admin with the password the super admin chose; nothing is emailed. */
export async function addUser(input: AddUserBody, locale: Locale) {
  if (!isUuid(input.roleId) || !(await findAssignableRole(input.roleId))) throw roleNotFound();
  const passwordHash = await hashPassword(input.password);
  try {
    const id = await insertActiveUser({ name: input.name, email: input.email, roleId: input.roleId, passwordHash });
    return presentUser((await findUserById(id))!, locale);
  } catch (error) {
    if (isUniqueViolation(error)) throw emailTaken();
    throw error;
  }
}

/**
 * Super admin sets a new password for another admin (e.g. they forgot it and email isn't an
 * option). They're signed out everywhere; unused reset / invite links stop working; an invited
 * admin becomes active. Your own password goes through "Change password" (it asks for the current one).
 */
export async function setAdminPassword(actorId: string, id: string, input: SetUserPasswordBody, locale: Locale) {
  if (!isUuid(id)) throw userNotFound();
  if (id === actorId) throw Errors.notAllowed("Use Change password for your own password");
  const passwordHash = await hashPassword(input.password);
  await withTransaction(async (tx) => {
    if (!(await findUserById(id, tx))) throw userNotFound();
    await setUserPassword(id, passwordHash, tx);
    await invalidatePasswordLinks(id, tx);
  });
  return presentUser((await findUserById(id))!, locale);
}

/** A new invite link for an admin who hasn't set their password yet (the old link stops working). */
export async function resendInvite(id: string, invitedBy: { id: string; name: string }, locale: Locale) {
  if (!isUuid(id)) throw userNotFound();
  const row = await findUserById(id);
  if (!row) throw userNotFound();
  if (row.status !== "invited") throw Errors.notAllowed("This admin has already accepted the invitation");
  const delivery = deliveryOf(await sendInviteLink(inviteeOf(row), invitedBy, locale));
  return { ...presentUser(row, locale), inviteDelivery: delivery };
}

export async function changeUser(actor: { id: string; name: string }, id: string, changes: UpdateUserBody, locale: Locale) {
  if (!isUuid(id)) throw userNotFound();
  // Name and email can be corrected for anyone, including yourself; status and role not for yourself
  if (id === actor.id && (changes.status || changes.roleId)) throw Errors.notAllowed("You cannot change your own status or role");
  if (changes.roleId && !isUuid(changes.roleId)) throw roleNotFound();

  let emailChanged = false;
  let wasInvited = false;
  await withTransaction(async (tx) => {
    const user = await findUserById(id, tx);
    if (!user) throw userNotFound();
    emailChanged = changes.email !== undefined && changes.email.toLowerCase() !== user.email.toLowerCase();
    wasInvited = user.status === "invited";

    let newRoleKey = user.role_key;
    if (changes.roleId) {
      const role = await findAssignableRole(changes.roleId, tx);
      if (!role) throw roleNotFound();
      newRoleKey = role.key;
    }
    if (changes.status === "active" && user.status === "invited") {
      throw Errors.notAllowed("Invited admins become active when they accept their invite");
    }

    // Never leave the system without an active super admin
    const losesSuperAdmin =
      user.role_key === SUPER_ADMIN_ROLE &&
      user.status === "active" &&
      (newRoleKey !== SUPER_ADMIN_ROLE || changes.status === "suspended");
    if (losesSuperAdmin && (await countOtherActiveSuperAdmins(id, tx)) === 0) {
      throw Errors.notAllowed("At least one active admin with full access must remain");
    }

    await updateUser(id, changes, tx).catch((error) => {
      throw isUniqueViolation(error) ? emailTaken() : error;
    });
    // Links sent to the old address stop working
    if (emailChanged) await invalidatePasswordLinks(id, tx);
  });

  const row = (await findUserById(id))!;
  // An invited admin with a new address gets the invite there
  if (emailChanged && wasInvited) {
    return { ...presentUser(row, locale), inviteDelivery: deliveryOf(await sendInviteLink(inviteeOf(row), actor, locale)) };
  }
  return presentUser(row, locale);
}
