import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "@/config/env";
import { AppError } from "./errors";

// Sign in with Apple: Apple signs identity tokens with rotating keys published at APPLE_JWKS_URL (jose
// caches them). The token's audience is the app's bundle ID (iOS) or the Services ID (web / Android).
let jwks: { url: string; set: ReturnType<typeof createRemoteJWKSet> } | null = null;
function keySet() {
  const url = env().APPLE_JWKS_URL;
  if (jwks?.url !== url) jwks = { url, set: createRemoteJWKSet(new URL(url)) };
  return jwks.set;
}

export interface AppleIdentity {
  /** Apple's permanent id for the person, for this app */
  sub: string;
  /** Only when the person shares it; may be a private relay address (…@privaterelay.appleid.com) */
  email: string | null;
  emailVerified: boolean;
}

/**
 * Verifies an identity token from the app (Sign in with Apple): Apple's signature, issuer, expiry,
 * and that it was issued for one of our APPLE_CLIENT_IDS.
 */
export async function verifyAppleIdentityToken(identityToken: string): Promise<AppleIdentity> {
  const clientIds = env().APPLE_CLIENT_IDS;
  if (clientIds.length === 0) throw new AppError("APPLE_SIGN_IN_DISABLED", "Sign in with Apple isn't set up on the server");
  try {
    const { payload } = await jwtVerify(identityToken, keySet(), { issuer: "https://appleid.apple.com", audience: clientIds, algorithms: ["RS256"] });
    if (!payload.sub) throw new Error("missing sub");
    const email = typeof payload.email === "string" ? payload.email.toLowerCase() : null;
    return { sub: payload.sub, email, emailVerified: Boolean(email) && (payload.email_verified === true || payload.email_verified === "true") };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("APPLE_TOKEN_INVALID", "Sign in with Apple failed: the identity token is invalid or expired");
  }
}
