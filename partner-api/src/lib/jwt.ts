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

// ---------------------------------------------------------------- applicants (no login)

// After confirming their email with a code, applicants work on their application with this token: it names the
// company only, and works on the /apply endpoints only (its own audience)
const APPLICANT_AUDIENCE = "cleany-applicant";

export async function signApplicantToken(companyId: string, email: string, hours: number) {
  const expiresIn = hours * 60 * 60;
  const token = await new SignJWT({ email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(companyId)
    .setIssuer(ISSUER)
    .setAudience(APPLICANT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${expiresIn}s`)
    .sign(secret());
  return { token, expiresIn };
}

/** Returns { companyId, email }, or throws 401 TOKEN_EXPIRED / TOKEN_INVALID. */
export async function verifyApplicantToken(token: string) {
  try {
    const { payload } = await jwtVerify(token, secret(), { issuer: ISSUER, audience: APPLICANT_AUDIENCE, algorithms: ["HS256"] });
    if (!payload.sub || typeof payload.email !== "string") throw Errors.tokenInvalid();
    return { companyId: payload.sub, email: payload.email };
  } catch (error) {
    if (error instanceof joseErrors.JWTExpired) throw Errors.tokenExpired();
    throw Errors.tokenInvalid();
  }
}

// ---------------------------------------------------------------- team members (the Team app's employee sign-in)

// A team member's token works on the /staff endpoints only (its own audience): never on the company logins' ones
const STAFF_AUDIENCE = "cleany-staff";

export async function signStaffToken(staffId: string, sessionFamily: string) {
  const expiresIn = env().ACCESS_TOKEN_MINUTES * 60;
  const token = await new SignJWT({ sid: sessionFamily })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(staffId)
    .setIssuer(ISSUER)
    .setAudience(STAFF_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${expiresIn}s`)
    .sign(secret());
  return { token, expiresIn };
}

/** Returns { staffId, sessionFamily }, or throws 401 TOKEN_EXPIRED / TOKEN_INVALID. */
export async function verifyStaffToken(token: string) {
  try {
    const { payload } = await jwtVerify(token, secret(), { issuer: ISSUER, audience: STAFF_AUDIENCE, algorithms: ["HS256"] });
    if (!payload.sub || typeof payload.sid !== "string") throw Errors.tokenInvalid();
    return { staffId: payload.sub, sessionFamily: payload.sid };
  } catch (error) {
    if (error instanceof joseErrors.JWTExpired) throw Errors.tokenExpired();
    throw Errors.tokenInvalid();
  }
}
