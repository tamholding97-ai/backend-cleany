import type { NextRequest } from "next/server";
import { Errors } from "@/lib/errors";
import { verifyAccessToken } from "@/lib/jwt";
import { findAuthUser } from "@/modules/auth/auth.repository";
import type { AuthUser } from "@/modules/auth/auth.types";

/**
 * Verifies the bearer access token and loads the login with its company. Read on every request, so a
 * suspended login, a removed colleague or a signed-out session stops working at once.
 */
export async function authenticate(req: NextRequest): Promise<AuthUser> {
  const header = req.headers.get("authorization") ?? "";
  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) throw Errors.authRequired();

  const { companyUserId, sessionFamily } = await verifyAccessToken(token);
  const user = await findAuthUser(companyUserId, sessionFamily);
  if (!user) throw Errors.tokenInvalid();
  if (!user.sessionActive) throw Errors.sessionEnded();
  if (user.status === "suspended") throw Errors.accountSuspended();
  if (user.status !== "active") throw Errors.tokenInvalid();
  return user;
}
