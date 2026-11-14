import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { label } from "@/i18n/messages";
import type { Queryable } from "@/lib/db";
import { toIso } from "@/utils/validation";
import { isUniqueViolation } from "@/lib/db";
import { findProfileRow, markClosedByMember, phoneTakenByOther, updateProfile } from "./profile.repository";
import type { CloseAccountBody, UpdateProfileBody } from "./profile.validation";
import { withTransaction } from "@/lib/db";
import { Errors } from "@/lib/errors";
import { verifyPassword } from "@/lib/password";
import { hitRateLimit } from "@/lib/rate-limit";
import { lockMemberCredentials, revokeMemberSessions } from "@/modules/auth/auth.repository";
import type { AuthMember } from "@/modules/auth/auth.types";
import { deactivateMemberDevices } from "@/modules/devices/devices.repository";
import { pendingLegal } from "@/modules/legal/legal";
import type { Profile, ProfileRow } from "./profile.types";

export function presentProfile(row: ProfileRow, locale: Locale): Profile {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    emailVerified: row.email_verified,
    phoneVerified: row.phone_verified,
    status: row.status,
    statusLabel: label("status", row.status, locale),
    source: row.source,
    sourceLabel: label("source", row.source, locale),
    mustChangePassword: row.must_change_password,
    hasPassword: row.has_password,
    googleLinked: row.google_linked,
    appleLinked: row.apple_linked,
    twoFactorEnabled: row.two_factor_enabled,
    lastLoginAt: toIso(row.last_login_at),
    createdAt: toIso(row.created_at),
    photo: row.photo_id && row.photo_at ? { url: `/api/v1/profile/photo?v=${row.photo_id}`, updatedAt: row.photo_at.toISOString() } : null,
  };
}

export async function getProfile(memberId: string, locale: Locale, q?: Queryable) {
  const row = await findProfileRow(memberId, q);
  if (!row) throw new AppError("MEMBER_NOT_FOUND", "Member not found");
  // Terms / Privacy versions still to accept: the app shows them before anything else when not empty
  return { ...presentProfile(row, locale), legalPending: await pendingLegal(memberId, locale) };
}

const phoneTaken = () => new AppError("PHONE_ALREADY_EXISTS", "An account with this mobile number already exists");

/** The member changes their name and / or mobile number. */
export async function editProfile(memberId: string, changes: UpdateProfileBody, locale: Locale) {
  // A new number must be confirmed with a code (the same number again is fine)
  if (changes.phone) {
    const current = await findProfileRow(memberId);
    const key = (v: string | null | undefined) => (v ?? "").replace(/[^0-9+]/g, "");
    if (key(current?.phone) !== key(changes.phone)) {
      throw new AppError("PHONE_CHANGE_NEEDS_CODE", "Confirm the new mobile number with the code sent to it");
    }
    changes = { ...changes, phone: undefined };
  }
  if (changes.phone && (await phoneTakenByOther(memberId, changes.phone))) throw phoneTaken();
  try {
    await updateProfile(memberId, changes);
  } catch (error) {
    if (isUniqueViolation(error) && (error as { constraint?: string }).constraint === "members_phone_unique") throw phoneTaken();
    throw error;
  }
  return getProfile(memberId, locale);
}

/**
 * The member deletes their account in the app. Nothing is removed from the database: the member
 * becomes "deleted" (their email and number can be used for a new account), every sign-in ends
 * and their devices stop getting notifications. The password is asked again when the account has
 * one, so a stolen or forgotten-open phone can't delete it.
 */
export async function closeAccount(auth: AuthMember, input: CloseAccountBody) {
  if (hitRateLimit(`close-account:${auth.id}`, 5, 15 * 60_000)) throw Errors.tooManyAttempts();
  await withTransaction(async (tx) => {
    const member = await lockMemberCredentials(auth.id, tx);
    if (!member) throw Errors.tokenInvalid();
    if (member.password_hash) {
      if (!input.password) throw new AppError("PASSWORD_REQUIRED", "Enter your password to delete your account");
      if (!(await verifyPassword(input.password, member.password_hash))) {
        throw new AppError("CURRENT_PASSWORD_INCORRECT", "Current password is incorrect");
      }
    }
    await markClosedByMember(member.id, input.reason || null, tx);
    await revokeMemberSessions(member.id, "account_closed", tx);
    await deactivateMemberDevices(member.id, "account_closed", tx);
  });
  return { deleted: true };
}
