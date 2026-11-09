import type { NextRequest } from "next/server";
import { audit, diff } from "@/lib/audit";
import { isUniqueViolation, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { toIso } from "@/utils/validation";
import { findMember, listMembers, lockMemberStatus, revokeMemberSessions, setMemberStatus, turnOffMemberTwoFactor, updateMember } from "./members.repository";
import type { MemberRow } from "./members.types";
import type { ListMembersQuery, MemberStatusChange, UpdateMemberBody } from "./members.validation";

// App users ("members"; the dashboard can call them something else, see the project's spec): the list
// (search, filters, sort, CSV), one member, editing their details, and their status. Members sign up
// in the app (Mobile API); nothing about them is ever deleted here: suspend (temporary block),
// deactivate (can't sign in, email and phone stay reserved), activate again. Each change goes in the
// audit log.

export const presentMember = (r: MemberRow) => ({
  id: r.id,
  name: r.name,
  email: r.email,
  phone: r.phone,
  /** active · suspended (temporary block) · deactivated (by an admin) · deleted (by the member, in the app) */
  status: r.status,
  /** mobile_app (signed up in the app) · admin (added from the dashboard) */
  source: r.source,
  mustChangePassword: r.must_change_password,
  twoFactorEnabled: r.two_factor_enabled,
  /** How they can sign in besides the password / code */
  linked: { google: r.google, apple: r.apple },
  emailVerifiedAt: toIso(r.email_verified_at),
  phoneVerifiedAt: toIso(r.phone_verified_at),
  lastLoginAt: toIso(r.last_login_at),
  /** The last signed-in request from the app */
  lastActiveAt: toIso(r.last_active_at),
  timeOnAppSeconds: Number(r.app_time_seconds),
  statusChangedAt: toIso(r.status_changed_at),
  statusChangedBy: r.status_changed_by ? { id: r.status_changed_by, name: r.status_changed_by_name ?? "" } : null,
  /** The member deleted their account in the app (and why, if they said) */
  closedByMember: r.status === "deleted" && Boolean(r.closed_by_member_at),
  closeReason: r.close_reason,
  createdAt: r.created_at.toISOString(),
});

const notFound = () => new AppError("MEMBER_NOT_FOUND", "Member not found");

const conflict = (error: unknown) => {
  const index = isUniqueViolation(error) ? (error as { constraint?: string }).constraint : undefined;
  if (index === "members_email_unique") return new AppError("MEMBER_EMAIL_EXISTS", "Another member has this email");
  if (index === "members_phone_unique") return new AppError("MEMBER_PHONE_EXISTS", "Another member has this mobile number");
  return error;
};

export async function getMembers(q: ListMembersQuery) {
  const { rows, total } = await listMembers(q);
  return { items: rows.map(presentMember), total, page: q.page, pageSize: q.pageSize };
}

export async function getMember(id: string) {
  const row = await findMember(id);
  if (!row) throw notFound();
  return presentMember(row);
}

export async function changeMember(req: NextRequest, id: string, body: UpdateMemberBody, adminId: string) {
  if (!body.email && !body.phone) throw new AppError("EMAIL_OR_PHONE_REQUIRED", "Enter an email or a mobile number");
  const before = await findMember(id);
  if (!before) throw notFound();
  if (before.status === "deleted") throw new AppError("MEMBER_DELETED", "This member deleted their account");
  await updateMember(id, body).catch((e) => {
    throw conflict(e);
  });
  await audit(req, adminId, { action: "member.update", entityType: "member", entityId: id, summary: body.name, changes: diff(before, body, ["name", "email", "phone"]) });
  return getMember(id);
}

/** Suspended and deactivated members are signed out of the app at their next request. */
export async function changeMemberStatus(req: NextRequest, id: string, status: MemberStatusChange, adminId: string) {
  await withTransaction(async (tx) => {
    const member = await lockMemberStatus(id, tx);
    if (!member) throw notFound();
    if (member.status === status) return;
    if (member.status === "deleted") throw new AppError("MEMBER_DELETED", "This member deleted their account; they can sign up again");
    await setMemberStatus(id, status, adminId, tx).catch((e) => {
      throw conflict(e);
    });
    if (status !== "active") await revokeMemberSessions(id, tx);
    const action = status === "active" ? "activate" : status === "suspended" ? "suspend" : "deactivate";
    await audit(req, adminId, { action: `member.${action}`, entityType: "member", entityId: id, summary: member.name, changes: { status: [member.status, status] } }, tx);
  });
  return getMember(id);
}

/** Turns off the member's two-step verification (lost phone and backup codes, after checking who they are). */
export async function disableMemberTwoFactor(req: NextRequest, id: string, adminId: string) {
  const row = await turnOffMemberTwoFactor(id, adminId);
  if (!row) {
    await getMember(id); // MEMBER_NOT_FOUND first
    throw new AppError("TWO_FACTOR_NOT_ENABLED", "Two-step verification is already off for this member");
  }
  await audit(req, adminId, { action: "member.twoFactorOff", entityType: "member", entityId: id, summary: row.name });
  return getMember(id);
}
