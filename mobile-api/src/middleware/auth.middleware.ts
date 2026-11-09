import type { NextRequest } from "next/server";
import { Errors } from "@/lib/errors";
import { verifyAccessToken } from "@/lib/jwt";
import { findAuthMemberById } from "@/modules/auth/auth.repository";
import { inactiveError } from "@/modules/auth/auth.service";
import type { AuthMember } from "@/modules/auth/auth.types";

/**
 * Verifies the bearer access token and loads the member. The status is read on every request, so
 * suspending or deactivating a member in the dashboard takes effect immediately.
 */
export async function authenticate(req: NextRequest): Promise<AuthMember> {
  const header = req.headers.get("authorization") ?? "";
  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) throw Errors.authRequired();

  const { memberId, sessionFamily } = await verifyAccessToken(token);
  const member = await findAuthMemberById(memberId);
  if (!member) throw Errors.tokenInvalid();
  // Only active members can use the app; a change in the dashboard takes effect immediately
  const blocked = inactiveError(member.status, 401);
  if (blocked) throw blocked;
  return { ...member, sessionFamily };
}
