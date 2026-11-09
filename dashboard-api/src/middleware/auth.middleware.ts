import type { NextRequest } from "next/server";
import { Errors, AppError } from "@/lib/errors";
import { verifyAccessToken } from "@/lib/jwt";
import { findAuthUserById } from "@/modules/auth/auth.repository";
import type { AuthUser } from "@/modules/auth/auth.types";

/**
 * Verifies the bearer token and loads the admin with their current permissions.
 * Permissions are read from the database on every request, so role changes apply immediately.
 */
export async function authenticate(req: NextRequest): Promise<AuthUser> {
  const header = req.headers.get("authorization") ?? "";
  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) throw Errors.authRequired();

  const { userId, issuedAt } = await verifyAccessToken(token);
  const user = await findAuthUserById(userId);
  if (!user) throw Errors.tokenInvalid();
  // Signed in before the password was last changed or reset: that session is over
  if (user.password_changed_at && issuedAt < Math.floor(user.password_changed_at.getTime() / 1000)) {
    throw Errors.tokenInvalid();
  }
  if (user.status === "suspended") throw new AppError("ACCOUNT_SUSPENDED", "Account is suspended", 401);
  if (user.status !== "active") throw Errors.tokenInvalid();
  return user;
}

export function hasPermission(user: AuthUser, permission?: string | string[]): boolean {
  if (!permission) return true;
  const needed = Array.isArray(permission) ? permission : [permission];
  return needed.every((key) => user.permissions.includes(key));
}

export function requirePermission(user: AuthUser, permission: string | string[]) {
  if (!hasPermission(user, permission)) throw Errors.permissionDenied();
}
