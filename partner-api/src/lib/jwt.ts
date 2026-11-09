import { SignJWT, errors as joseErrors, jwtVerify } from "jose";
import { env } from "@/config/env";
import { Errors } from "./errors";

// Company logins' tokens can't be used on the other APIs (different issuer, audience and secret), and theirs
// can't be used here.
const ISSUER = "cleany-partner-api";
const AUDIENCE = "cleany-partner";

const secret = () => new TextEncoder().encode(env().JWT_SECRET);

/** `sessionFamily` ties the access token to the sign-in it came from (signing out ends both). */
export async function signAccessToken(companyUserId: string, sessionFamily: string) {
  const expiresIn = env().ACCESS_TOKEN_MINUTES * 60;
  const token = await new SignJWT({ sid: sessionFamily })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(companyUserId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${expiresIn}s`)
    .sign(secret());
  return { token, expiresIn };
}

/** Returns { companyUserId, sessionFamily }, or throws 401 TOKEN_EXPIRED / TOKEN_INVALID. */
export async function verifyAccessToken(token: string) {
  try {
    const { payload } = await jwtVerify(token, secret(), { issuer: ISSUER, audience: AUDIENCE, algorithms: ["HS256"] });
    if (!payload.sub || typeof payload.sid !== "string") throw Errors.tokenInvalid();
    return { companyUserId: payload.sub, sessionFamily: payload.sid };
  } catch (error) {
    if (error instanceof joseErrors.JWTExpired) throw Errors.tokenExpired();
    throw Errors.tokenInvalid();
  }
}
