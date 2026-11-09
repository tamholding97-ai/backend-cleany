import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "@/config/env";
import { AppError } from "./errors";

// Google signs ID tokens with rotating keys published at GOOGLE_JWKS_URL; jose caches them.
let jwks: { url: string; set: ReturnType<typeof createRemoteJWKSet> } | null = null;
function keySet() {
  const url = env().GOOGLE_JWKS_URL;
  if (jwks?.url !== url) jwks = { url, set: createRemoteJWKSet(new URL(url)) };
  return jwks.set;
}

export interface GoogleIdentity {
  sub: string; // Google's permanent id for the account
  email: string;
  emailVerified: boolean;
  name: string | null;
}

/**
 * Verifies a Google ID token from the app (Google Sign-In on Android / iOS): Google's signature,
 * issuer, expiry, and that it was issued for one of our GOOGLE_CLIENT_IDS.
 */
export async function verifyGoogleIdToken(idToken: string): Promise<GoogleIdentity> {
  const clientIds = env().GOOGLE_CLIENT_IDS;
  if (clientIds.length === 0) throw new AppError("GOOGLE_SIGN_IN_DISABLED", "Google sign-in isn't set up on the server");
  try {
    const { payload } = await jwtVerify(idToken, keySet(), {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: clientIds,
      algorithms: ["RS256"],
    });
    if (!payload.sub || typeof payload.email !== "string") throw new Error("missing sub/email");
    return {
      sub: payload.sub,
      email: payload.email.toLowerCase(),
      emailVerified: payload.email_verified === true || payload.email_verified === "true",
      name: typeof payload.name === "string" ? payload.name : null,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("GOOGLE_TOKEN_INVALID", "Google sign-in failed: the ID token is invalid or expired");
  }
}
