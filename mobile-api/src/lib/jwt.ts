import { SignJWT, errors as joseErrors, jwtVerify } from "jose";
import { env } from "@/config/env";
import { Errors } from "./errors";

// Mobile tokens can't be used on the Dashboard API (different issuer, audience and secret) and vice versa.
const ISSUER = "cleany-mobile-api";
const AUDIENCE = "cleany-mobile";

const secret = () => new TextEncoder().encode(env().JWT_SECRET);

/** `sessionFamily` ties the access token to the sign-in it came from (so a password change can keep it). */
export async function signAccessToken(memberId: string, sessionFamily: string) {
  const expiresIn = env().ACCESS_TOKEN_MINUTES * 60;
  const token = await new SignJWT({ sid: sessionFamily })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(memberId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${expiresIn}s`)
    .sign(secret());
  return { token, expiresIn };
}

/** Returns { memberId, sessionFamily }, or throws 401 TOKEN_EXPIRED / TOKEN_INVALID. */
export async function verifyAccessToken(token: string) {
  try {
    const { payload } = await jwtVerify(token, secret(), { issuer: ISSUER, audience: AUDIENCE, algorithms: ["HS256"] });
    if (!payload.sub || typeof payload.sid !== "string") throw Errors.tokenInvalid();
    return { memberId: payload.sub, sessionFamily: payload.sid };
  } catch (error) {
    if (error instanceof joseErrors.JWTExpired) throw Errors.tokenExpired();
    throw Errors.tokenInvalid();
  }
}
