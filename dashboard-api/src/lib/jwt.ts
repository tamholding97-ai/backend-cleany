import { SignJWT, errors as joseErrors, jwtVerify } from "jose";
import { env } from "@/config/env";
import { Errors } from "./errors";

const ISSUER = "cleany-dashboard-api";
const AUDIENCE = "cleany-dashboard";

const secret = () => new TextEncoder().encode(env().JWT_SECRET);

export async function signAccessToken(userId: string) {
  const expiresIn = env().JWT_EXPIRES_MINUTES * 60;
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${expiresIn}s`)
    .sign(secret());
  return { token, expiresIn };
}

/** Returns the user id and when the token was issued (seconds), or throws 401 TOKEN_EXPIRED / TOKEN_INVALID. */
export async function verifyAccessToken(token: string): Promise<{ userId: string; issuedAt: number }> {
  try {
    const { payload } = await jwtVerify(token, secret(), {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ["HS256"],
    });
    if (!payload.sub || typeof payload.iat !== "number") throw Errors.tokenInvalid();
    return { userId: payload.sub, issuedAt: payload.iat };
  } catch (error) {
    if (error instanceof joseErrors.JWTExpired) throw Errors.tokenExpired();
    throw Errors.tokenInvalid();
  }
}
