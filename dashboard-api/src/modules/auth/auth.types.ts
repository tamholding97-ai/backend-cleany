import type { UserRow } from "@/modules/users/users.types";

/** The signed-in admin, loaded fresh on every authenticated request. */
export interface AuthUser extends UserRow {
  permissions: string[];
  password_changed_at: Date | null;
}

export interface LoginResult {
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  user: { id: string; name: string; email: string };
}
