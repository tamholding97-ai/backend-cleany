import type { MemberStatus } from "@/config/constants";

export interface ProfileRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  status: MemberStatus;
  source: "mobile_app" | "admin";
  must_change_password: boolean;
  has_password: boolean;
  google_linked: boolean;
  apple_linked: boolean;
  two_factor_enabled: boolean;
  email_verified: boolean;
  phone_verified: boolean;
  last_login_at: Date | null;
  created_at: Date;
  /** The profile photo (attachments, owner_type 'member', purpose 'avatar', private) */
  photo_id: string | null;
  photo_at: Date | null;
}

/** What the app shows for the signed-in member. */
export interface Profile {
  id: string;
  name: string;
  /** Null for members who signed up with a mobile number only */
  email: string | null;
  phone: string | null;
  /** A code sent to it was entered (or Google / Apple confirmed the email) */
  emailVerified: boolean;
  phoneVerified: boolean;
  /** active (only active members can sign in) | suspended | deactivated | deleted */
  status: MemberStatus;
  /** The status in the member's language, for display */
  statusLabel: string;
  source: "mobile_app" | "admin";
  sourceLabel: string;
  mustChangePassword: boolean;
  hasPassword: boolean;
  googleLinked: boolean;
  appleLinked: boolean;
  /** Two-step verification (authenticator app) is on: sign-in asks for a code */
  twoFactorEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string | null;
  /** The profile photo: load `url` with the member's token (it changes with each new photo); null without one */
  photo: { url: string; updatedAt: string } | null;
}
