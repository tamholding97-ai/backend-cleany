import type { Role } from "@/modules/roles/roles.types";
import type { USER_STATUSES } from "@/config/constants";

export type UserStatus = (typeof USER_STATUSES)[number];

/** A users row joined with its role (see USER_SELECT). */
export interface UserRow {
  id: string;
  name: string;
  email: string;
  status: UserStatus;
  role_id: string | null;
  created_at: Date;
  last_login_at: Date | null;
  two_factor_enabled: boolean;
  role_key: string | null;
  role_name_en: string | null;
  role_name_ar: string | null;
  role_description_en: string | null;
  role_description_ar: string | null;
  role_status: "active" | "inactive" | "deleted" | null;
}

/** What the API returns for an admin. Never includes the password hash. */
export interface User {
  id: string;
  name: string;
  email: string;
  roleId: string | null;
  status: UserStatus;
  createdAt: string | null;
  lastLoginAt: string | null;
  /** Two-step verification is on */
  twoFactorEnabled: boolean;
  role: Role | null;
}
