import type { NextRequest } from "next/server";
import { readClientInfo } from "@/lib/client-info";
import { AppError, Errors } from "@/lib/errors";
import { verifyAccessToken } from "@/lib/jwt";
import { findSignedInMember, touchSession } from "@/modules/auth/auth.repository";
import { inactiveError } from "@/modules/auth/auth.service";
import type { AuthMember } from "@/modules/auth/auth.types";

/**
 * Verifies the bearer access token and loads the member. The status and the sign-in are read on every request, so
 * suspending a member in the dashboard, or signing a device out (here or from another device), takes effect at once
 * (SESSION_ENDED, 401). The device's "last seen" is kept for the signed-in devices list.
 */
export async function authenticate(req: NextRequest): Promise<AuthMember> {
  const header = req.headers.get("authorization") ?? "";
  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) throw Errors.authRequired();

  const { memberId, sessionFamily } = await verifyAccessToken(token);
  const member = await findSignedInMember(memberId, sessionFamily);
  if (!member) throw Errors.tokenInvalid();
  // Only active members can use the app; a change in the dashboard takes effect immediately
  const blocked = inactiveError(member.status, 401);
  if (blocked) throw blocked;
  if (!member.sessionId) throw new AppError("SESSION_ENDED", "You were signed out on this device. Please sign in again.", 401);
  const client = readClientInfo(req);
  void touchSession(member.sessionId, client).catch((error) => console.error("[mobile-api] session last seen", error));
  const { sessionId: _sessionId, ...rest } = member;
  return { ...rest, sessionFamily };
}
