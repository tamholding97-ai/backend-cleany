import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Locale } from "@/config/constants";
import { env } from "@/config/env";
import { isUniqueViolation, withTransaction, type Queryable } from "@/lib/db";
import type { ClientInfo } from "@/lib/client-info";
import { AppError, Errors } from "@/lib/errors";
import { verifyAppleIdentityToken } from "@/lib/apple";
import { verifyGoogleIdToken } from "@/lib/google";
import { acceptLegal, assertLegalCurrent } from "@/modules/legal/legal";
import { signAccessToken } from "@/lib/jwt";
import { assertChannelAvailable, deliverOtp, maskDestination, type OtpChannel, type OtpPurpose, fixedSmsCode } from "@/lib/otp-delivery";
import { hashPassword, verifyPassword } from "@/lib/password";
import { hitRateLimit, resetRateLimit } from "@/lib/rate-limit";
import { hashResetCode, hashToken, newRefreshToken, newResetCode, sameHash } from "@/lib/secrets";
import { deactivateMemberDevices } from "@/modules/devices/devices.repository";
import { getProfile } from "@/modules/profile/profile.service";
import {
  countFailedOtp,
  findFamilyDeviceId,
  findMemberByAppleSub,
  findMemberByEmail,
  findMemberByGoogleSub,
  findMemberById,
  findMemberByPhone,
  findMemberConflict,
  insertAppMember,
  insertOtp,
  insertSession,
  insertSignIn,
  linkAppleAccount,
  linkGoogleAccount,
  lockLatestOtp,
  lockMemberCredentials,
  lockSessionByHash,
  markContactVerified,
  markOtpChecked,
  setMemberContact,
  markOtpVerified,
  markSignedIn,
  otpSendStats,
  revokeFamily,
  revokeMemberSessions,
  revokeSession,
  setMemberPassword,
  type OtpRow,
} from "./auth.repository";
import type { AuthMember, AuthResult, AuthTokens, MemberCredentials, TwoFactorChallenge } from "./auth.types";
import { newChallengeToken, sha256 } from "@/lib/totp";
import { saveChallenge } from "@/modules/two-factor/two-factor.repository";
import { confirmEmailMail } from "./auth.emails";
import { sendMail, isMailConfigured } from "@/lib/mailer";
import { db, queryOne } from "@/lib/db";
import type {
  ChangePasswordBody,
  ContactInput,
  AppleBody,
  GoogleBody,
  LoginBody,
  RegisterBody,
  ResetPasswordBody,
  VerifyCodeBody,
  ContactChangeVerifyBody,
} from "./auth.validation";

// Every one-time code is valid for 1 minute; "resend" is possible after the same minute
const OTP_MINUTES = 1;
const OTP_MAX_TRIES = 5;
/** After forgot password step 2, the new password may be set for 10 minutes */
const RESET_WINDOW_SECONDS = 10 * 60;
const OTP_RESEND_SECONDS = 60;
const OTP_MAX_PER_HOUR = 5;
/** The email confirmation (a link and a code in one email) works for a day: people open emails later */
const EMAIL_CONFIRM_MINUTES = 24 * 60;
const MINUTE = 60_000;

const emailTaken = () => new AppError("EMAIL_ALREADY_EXISTS", "An account with this email already exists");
const phoneTaken = () => new AppError("PHONE_ALREADY_EXISTS", "An account with this mobile number already exists");
// Wrong or unknown email / mobile number / password: one answer, without saying which part is wrong
const invalidCredentials = () => new AppError("INVALID_CREDENTIALS", "Invalid credentials. Please check your details and try again.");
const otpInvalid = () => new AppError("OTP_INVALID", "The code is wrong. Check it, or request a new one.");
const otpExpired = () => new AppError("OTP_EXPIRED", "The OTP has expired. Please try again.");
const suspended = () => new AppError("ACCOUNT_SUSPENDED", "This account is suspended. Please contact support.");
const refreshInvalid = () => new AppError("REFRESH_TOKEN_INVALID", "Refresh token is invalid. Please sign in again.", 401);

function limit(key: string, max: number, windowMinutes: number) {
  if (hitRateLimit(key, max, windowMinutes * MINUTE)) throw Errors.tooManyAttempts();
}

/** Unique index -> error, for sign-ups that race past the checks. */
function conflictError(error: unknown) {
  const index = isUniqueViolation(error) ? (error as { constraint?: string }).constraint : undefined;
  if (index === "members_email_unique") return emailTaken();
  if (index === "members_phone_unique") return phoneTaken();
  if (index === "members_google_sub_unique") {
    return new AppError("GOOGLE_ACCOUNT_MISMATCH", "This Google account is already linked to another member");
  }
  return error;
}

// ---------------------------------------------------------------- email or mobile number

interface Contact {
  channel: OtpChannel;
  /** lower-case email, or the phone as "+digits" */
  destination: string;
  email: string | null;
  phone: string | null;
}

/** Exactly one of email / phone identifies the member. */
function contactOf(input: ContactInput): Contact {
  if (Boolean(input.email) === Boolean(input.phone)) {
    throw new AppError("EMAIL_OR_PHONE_REQUIRED", "Enter either an email or a mobile number");
  }
  return input.email
    ? { channel: "email", destination: input.email.toLowerCase(), email: input.email.toLowerCase(), phone: null }
    : { channel: "sms", destination: input.phone!, email: null, phone: input.phone! };
}

/**
 * Sign-up: a mobile number, an email, or both. With both, the code goes to the mobile number and the email is kept
 * unconfirmed (confirmed afterwards by the link or the code in its own email: sendEmailConfirmation).
 */
function registrationContact(input: ContactInput): { contact: Contact; laterEmail: string | null } {
  if (input.phone) return { contact: contactOf({ phone: input.phone }), laterEmail: input.email ? input.email.toLowerCase() : null };
  return { contact: contactOf(input), laterEmail: null };
}

/** Sign-up step 2: the code went to the mobile number when one was given (the app may send the email again too) */
const registrationCodeContact = (input: ContactInput): Contact => (input.phone ? contactOf({ phone: input.phone }) : contactOf(input));

const findMemberByContact = (contact: Contact, q?: Queryable) =>
  contact.email ? findMemberByEmail(contact.email, q) : findMemberByPhone(contact.phone!, q);

/** What the app shows after a code is sent ("sent to mo***@example.com"). */
const sentAnswer = (contact: Contact, resendAfterSeconds = OTP_RESEND_SECONDS) => ({
  otpSent: true,
  channel: contact.channel,
  destination: maskDestination(contact.channel, contact.destination),
  expiresInSeconds: OTP_MINUTES * 60,
  resendAfterSeconds,
});

/**
 * Creates a code (replacing earlier ones for the same purpose and address) and sends it. Asking
 * again within the resend wait (a double tap, or "resend" too early) sends nothing and answers the
 * same, with the seconds left, so the app just keeps showing "code sent".
 */
async function sendCode(input: {
  purpose: OtpPurpose;
  contact: Contact;
  memberId: string | null;
  name: string | null;
  payload?: Record<string, unknown>;
  ip: string;
  locale: Locale;
  /** Android SMS Retriever hash, added at the end of the SMS */
  appSignature?: string;
}) {
  const { purpose, contact } = input;
  // No SMS gateway yet: the fixed code (SMS_FIXED_CODE) for codes by phone
  const code = (contact.channel === "sms" && fixedSmsCode()) || newResetCode();
  const id = randomUUID();
  const waitSeconds = await withTransaction(async (tx) => {
    const stats = await otpSendStats(purpose, contact.destination, tx);
    if (stats.sinceLast !== null && stats.sinceLast < OTP_RESEND_SECONDS) return OTP_RESEND_SECONDS - stats.sinceLast;
    if (stats.lastHour >= OTP_MAX_PER_HOUR) throw Errors.tooManyAttempts();
    await insertOtp(
      {
        id,
        purpose,
        channel: contact.channel,
        destination: contact.destination,
        memberId: input.memberId,
        payload: input.payload ?? {},
        codeHash: hashResetCode(id, code),
        minutes: OTP_MINUTES,
        ip: input.ip,
      },
      tx,
    );
    return 0;
  });
  if (waitSeconds > 0) return sentAnswer(contact, waitSeconds);
  await deliverOtp({
    channel: contact.channel,
    to: contact.destination,
    name: input.name,
    code,
    minutes: OTP_MINUTES,
    purpose,
    locale: input.locale,
    appSignature: input.appSignature,
  });
  return sentAnswer(contact);
}

/**
 * Checks a code against the latest one sent for this purpose and address: OTP_EXPIRED once its
 * minute is up, OTP_INVALID when it's wrong (counted: the 5th wrong try erases the code), already
 * used or replaced. A used code is erased, so it works once. `consume: false` only checks it (forgot
 * password, step 2): the same code is then sent again with the new password, which may be up to 10
 * minutes later (`afterCheck`).
 */
async function useCode(purpose: OtpPurpose, contact: Contact, code: string, { consume = true, afterCheck = false } = {}): Promise<OtpRow> {
  const result = await withTransaction(async (tx) => {
    const otp = await lockLatestOtp(purpose, contact.destination, tx);
    if (!otp || !otp.code_hash || otp.attempts >= OTP_MAX_TRIES) return { error: otpInvalid() };
    if (otp.expired && !(afterCheck && otp.checked_recently)) return { error: otpExpired() };
    if (!sameHash(otp.code_hash, hashResetCode(otp.id, code))) {
      await countFailedOtp(otp.id, OTP_MAX_TRIES, tx);
      return { error: otpInvalid() };
    }
    if (consume) await markOtpVerified(otp.id, tx);
    else await markOtpChecked(otp.id, tx);
    return { otp };
  });
  if ("error" in result) throw result.error;
  return result.otp;
}

// ---------------------------------------------------------------- tokens

/** Starts a new sign-in (session family) or continues one (refresh), returning fresh tokens. */
async function issueTokens(
  memberId: string,
  options: { familyId?: string; deviceName?: string | null; deviceId?: string | null; platform?: string | null; appVersion?: string | null; model?: string | null; lastSeenAt?: Date | null },
  q: Queryable,
): Promise<AuthTokens & { sessionId: string; familyId: string }> {
  const familyId = options.familyId ?? randomUUID();
  const refreshToken = newRefreshToken();
  const session = await insertSession(
    {
      memberId,
      familyId,
      tokenHash: hashToken(refreshToken),
      deviceName: options.deviceName,
      deviceId: options.deviceId,
      platform: options.platform,
      appVersion: options.appVersion,
      model: options.model,
      lastSeenAt: options.lastSeenAt,
      days: env().REFRESH_TOKEN_DAYS,
    },
    q,
  );
  const access = await signAccessToken(memberId, familyId);
  const now = Date.now();
  const refreshExpires = new Date(session.expires_at);
  return {
    sessionId: session.id,
    familyId,
    tokenType: "Bearer",
    accessToken: access.token,
    expiresIn: access.expiresIn,
    refreshToken,
    refreshTokenExpiresAt: refreshExpires.toISOString(),
    refreshTokenExpiresIn: Math.max(0, Math.round((refreshExpires.getTime() - now) / 1000)),
    serverTime: new Date(now).toISOString(),
  };
}

/** Who is signing in from where. */
export interface SignInRequest {
  ip: string;
  userAgent: string | null;
  client: ClientInfo;
  deviceName?: string;
  /** Where the request came to (for the email's button when PUBLIC_API_URL isn't set) */
  origin?: string | null;
}

export type SignInMethod = "password" | "google" | "apple" | "register" | "otp";

/** Records a sign-in attempt in member_sign_ins (device, platform, app version, language). */
export function recordSignIn(
  req: SignInRequest,
  row: {
    method: SignInMethod;
    memberId: string | null;
    email: string | null;
    phone?: string | null;
    success: boolean;
    failureCode?: string;
    familyId?: string;
  },
  q?: Queryable,
) {
  return insertSignIn(
    {
      memberId: row.memberId,
      email: row.email,
      phone: row.phone,
      method: row.method,
      success: row.success,
      failureCode: row.failureCode,
      sessionFamilyId: row.familyId,
      deviceId: req.client.deviceId,
      platform: req.client.platform,
      appVersion: req.client.appVersion,
      locale: req.client.locale,
      ip: req.ip,
      userAgent: req.userAgent,
    },
    q,
  );
}

/**
 * First factor passed. With two-factor authentication on (not at sign-up), no tokens yet: a
 * challenge (5 minutes, used once) for /auth/2fa/verify. Otherwise the member is signed in.
 */
async function signIn(member: MemberCredentials, method: SignInMethod, req: SignInRequest, locale: Locale): Promise<AuthResult | TwoFactorChallenge> {
  if (member.two_factor_enabled && method !== "register") {
    const challengeToken = newChallengeToken();
    await saveChallenge(member.id, sha256(challengeToken), { method, deviceName: req.deviceName ?? null });
    return { twoFactorRequired: true, challengeToken, expiresInSeconds: 300 };
  }
  return finishSignIn(member, method, req, locale);
}

/** Issues tokens and records the sign-in (also the last step of a two-factor sign-in). */
export async function finishSignIn(member: MemberCredentials, method: SignInMethod, req: SignInRequest, locale: Locale): Promise<AuthResult> {
  const tokens = await withTransaction(async (tx) => {
    const issued = await issueTokens(
      member.id,
      { deviceName: req.deviceName, deviceId: req.client.deviceId, platform: req.client.platform, appVersion: req.client.appVersion, model: req.client.model },
      tx,
    );
    await markSignedIn(member.id, tx);
    await recordSignIn(req, { method, memberId: member.id, email: member.email, phone: member.phone, success: true, familyId: issued.familyId }, tx);
    return issued;
  });
  const { sessionId: _sessionId, familyId: _familyId, ...publicTokens } = tokens;
  const profile = await getProfile(member.id, locale);
  return { ...publicTokens, mustChangePassword: profile.mustChangePassword, member: profile };
}

/** Only active members can sign in; the others are told why. */
function assertCanSignIn(member: MemberCredentials) {
  const error = inactiveError(member.status);
  if (error) throw error;
}

/** Why a member who isn't active can't sign in (null when they can). `status` is 400 at sign-in, 401 on tokens. */
export function inactiveError(status: string, httpStatus: 400 | 401 = 400) {
  switch (status) {
    case "active":
      return null;
    case "suspended":
      return new AppError("ACCOUNT_SUSPENDED", "This account is suspended. Please contact support.", httpStatus);
    case "deactivated":
      return new AppError("ACCOUNT_DEACTIVATED", "This account has been deactivated. Please contact us.", httpStatus);
    case "deleted":
      return new AppError("ACCOUNT_DELETED", "This account was deleted.", httpStatus);
    default:
      return new AppError("ACCOUNT_NOT_ACTIVE", "This account isn't active yet. Please contact us.", httpStatus);
  }
}

// ---------------------------------------------------------------- register

/**
 * Sign-up, step 1: name, an email OR a mobile number, and a password. Sends a 6-digit code to the
 * email / number; nothing is created until the code is entered (step 2). Sending again (after
 * `resendAfterSeconds`) replaces the code.
 */
export async function register(input: RegisterBody, ip: string, locale: Locale) {
  limit(`register:${ip}`, 60, 10);
  const { contact, laterEmail } = registrationContact(input);
  assertChannelAvailable(contact.channel);
  await assertLegalCurrent(input.acceptedLegal);
  const taken = await findMemberConflict(contact.email ?? laterEmail, contact.phone);
  if (taken.email) throw emailTaken();
  if (taken.phone) throw phoneTaken();
  const passwordHash = await hashPassword(input.password);
  return sendCode({
    purpose: "register",
    contact,
    memberId: null,
    name: input.name,
    payload: { name: input.name, passwordHash, acceptedLegal: input.acceptedLegal, ...(laterEmail ? { email: laterEmail } : {}) },
    ip,
    locale,
    appSignature: input.appSignature,
  });
}

/**
 * Sign-up, step 2: the code. Creates the member, active right away, and signs them in.
 */
export async function verifyRegistration(input: VerifyCodeBody, req: SignInRequest, locale: Locale) {
  limit(`register-verify:${req.ip}`, 60, 10);
  const contact = registrationCodeContact(input);
  const otp = await useCode("register", contact, input.code);
  const { name, passwordHash } = otp.payload;
  if (!name || !passwordHash) throw otpInvalid();
  // Signed up with a mobile number and an email: the email is kept, unconfirmed until its link or code
  const laterEmail = contact.channel === "sms" && typeof otp.payload.email === "string" ? otp.payload.email : null;

  const memberId = await insertAppMember({
    name,
    email: contact.email ?? laterEmail,
    phone: contact.phone,
    passwordHash,
    googleSub: null,
    verified: contact.channel === "email" ? "email" : "phone",
  }).catch((error) => {
    throw conflictError(error);
  });
  if (otp.payload.acceptedLegal) await acceptLegal(memberId, otp.payload.acceptedLegal, req.client, req.ip);
  // Never blocks the sign-up: the customer can send it again from the profile (POST /profile/email/resend)
  if (laterEmail) await sendEmailConfirmation({ memberId, email: laterEmail, name, ip: req.ip, locale, origin: req.origin }).catch((error) => console.error("[mobile-api] email confirmation", (error as Error).message));
  const member = (await findMemberById(memberId))!;
  return signIn(member, "register", req, locale);
}

// ---------------------------------------------------------------- confirming the email (a link or a code)

const linkSecret = (token: string) => createHash("sha256").update(token).digest("hex");
const emailContact = (email: string): Contact => ({ channel: "email", destination: email, email, phone: null });

/** Where the email's button opens: this API's confirmation page (PUBLIC_API_URL, else the address the request came to) */
function confirmLink(otpId: string, secret: string, origin?: string | null) {
  const base = (env().PUBLIC_API_URL ?? origin ?? `http://localhost:${process.env.PORT ?? 4130}`).replace(/\/$/, "");
  return `${base}/api/v1/auth/confirm-email?token=${otpId}.${secret}`;
}

/**
 * The email's confirmation: one email with a button (the link) and a 6-digit code, valid a day. A new one replaces the
 * earlier ones; asking again within a minute sends nothing (the answer says how long to wait).
 */
async function sendEmailConfirmation(input: { memberId: string; email: string; name: string | null; ip: string; locale: Locale; origin?: string | null }) {
  const contact = emailContact(input.email);
  const code = newResetCode();
  const secret = randomBytes(24).toString("base64url");
  const id = randomUUID();
  const waitSeconds = await withTransaction(async (tx) => {
    const stats = await otpSendStats("confirm_email", contact.destination, tx);
    if (stats.sinceLast !== null && stats.sinceLast < OTP_RESEND_SECONDS) return OTP_RESEND_SECONDS - stats.sinceLast;
    if (stats.lastHour >= OTP_MAX_PER_HOUR) throw Errors.tooManyAttempts();
    await insertOtp(
      { id, purpose: "confirm_email", channel: "email", destination: contact.destination, memberId: input.memberId, payload: { link: linkSecret(secret) }, codeHash: hashResetCode(id, code), minutes: EMAIL_CONFIRM_MINUTES, ip: input.ip },
      tx,
    );
    return 0;
  });
  const answer = (resendAfterSeconds: number) => ({ emailSent: true, destination: maskDestination("email", contact.destination), expiresInSeconds: EMAIL_CONFIRM_MINUTES * 60, resendAfterSeconds });
  if (waitSeconds > 0) return answer(waitSeconds);
  const link = confirmLink(id, secret, input.origin);
  if (!isMailConfigured()) {
    if (process.env.NODE_ENV === "production") throw new AppError("OTP_DELIVERY_UNAVAILABLE", "Emails can't be sent right now.");
    console.info(`[otp] (development, no SMTP) confirm_email for ${contact.destination}: code ${code}, link ${link}`);
  } else {
    const sent = await sendMail(confirmEmailMail({ to: contact.destination, name: input.name, code, link, hours: EMAIL_CONFIRM_MINUTES / 60, locale: input.locale }));
    if (!sent.sent) throw new AppError("OTP_DELIVERY_FAILED", "The email couldn't be sent. Please try again.");
  }
  return answer(OTP_RESEND_SECONDS);
}

/** The member's email waiting to be confirmed, or why there's none */
async function unconfirmedEmail(memberId: string) {
  const m = await queryOne<{ email: string | null; confirmed: boolean; name: string | null }>(
    `SELECT lower(email) AS email, email_verified_at IS NOT NULL AS confirmed, name FROM members WHERE id = $1`,
    [memberId],
    db,
  );
  if (!m) throw Errors.tokenInvalid();
  if (!m.email) throw new AppError("NO_EMAIL", "There's no email on this account: add one with POST /profile/email");
  if (m.confirmed) throw new AppError("EMAIL_ALREADY_CONFIRMED", "This email is already confirmed");
  return { email: m.email, name: m.name };
}

/** Profile: "Send email again" -> { emailSent, destination, expiresInSeconds, resendAfterSeconds } */
export async function resendEmailConfirmation(member: AuthMember, ip: string, locale: Locale, origin?: string | null) {
  limit(`email-confirm:${member.id}`, 10, 15);
  const { email, name } = await unconfirmedEmail(member.id);
  return sendEmailConfirmation({ memberId: member.id, email, name, ip, locale, origin });
}

/** Profile: the 6-digit code from the confirmation email */
export async function confirmEmailWithCode(member: AuthMember, code: string) {
  limit(`email-confirm-verify:${member.id}`, 20, 15);
  const { email } = await unconfirmedEmail(member.id);
  const otp = await useCode("confirm_email", emailContact(email), code);
  if (otp.member_id !== member.id) throw otpInvalid();
  await markContactVerified(member.id, "email", db);
  return { confirmed: true };
}

/** The email's button (GET /auth/confirm-email?token=): "confirmed", "expired" (send it again from the app) or "invalid" */
export async function confirmEmailWithLink(token: string): Promise<"confirmed" | "expired" | "invalid"> {
  const [id, secret] = token.split(".");
  if (!id || !secret || !/^[0-9a-f-]{36}$/i.test(id)) return "invalid";
  return withTransaction(async (tx) => {
    const row = (
      await tx.query<{ member_id: string | null; destination: string; payload: { link?: string }; verified: boolean; expired: boolean }>(
        `SELECT member_id, destination, payload, verified_at IS NOT NULL AS verified, expires_at < now() AS expired
           FROM member_otps WHERE id = $1 AND purpose = 'confirm_email' FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!row || !row.member_id) return "invalid";
    if (!row.payload.link || !sameHash(row.payload.link, linkSecret(secret))) return "invalid";
    // A second click on the same button: already done
    if (row.verified) return "confirmed";
    if (row.expired) return "expired";
    // The member's email must still be this one (changed since: the old link does nothing)
    const changed = await tx.query(`UPDATE members SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1 AND lower(email) = $2`, [row.member_id, row.destination]);
    await markOtpVerified(id, tx);
    return changed.rowCount ? "confirmed" : "invalid";
  });
}

// ---------------------------------------------------------------- login

/** Email or mobile number + password. */
export async function login(input: LoginBody, req: SignInRequest, locale: Locale) {
  const contact = contactOf(input);
  const key = `login:${req.ip}:${contact.destination}`;
  let member: MemberCredentials | null = null;
  try {
    limit(key, 10, 15);
    member = await findMemberByContact(contact);
    // Always runs bcrypt, so a missing account takes as long as a wrong password
    const valid = await verifyPassword(input.password, member?.password_hash);
    if (!member || !valid) throw invalidCredentials();
    assertCanSignIn(member);
  } catch (error) {
    // Failed attempts are recorded too (wrong password, suspended, too many tries)
    if (error instanceof AppError) {
      await recordSignIn(req, {
        method: "password",
        memberId: member?.id ?? null,
        email: contact.email,
        phone: contact.phone,
        success: false,
        failureCode: error.code,
      });
    }
    throw error;
  }
  resetRateLimit(key);
  return signIn(member, "password", req, locale);
}

/**
 * Sign-in with a code, step 1: sends a 6-digit code to the email / number. An unknown email / number
 * and a member who can't sign in (suspended, deactivated...) get the same answer as when a code is sent,
 * but nothing is sent (step 2 then answers OTP_INVALID): nothing about an account is told before the member
 * proves it's theirs.
 */
export async function sendLoginCode(input: ContactInput, ip: string, locale: Locale) {
  limit(`otp:ip:${ip}`, 60, 15);
  const contact = contactOf(input);
  assertChannelAvailable(contact.channel);
  const member = await findMemberByContact(contact);
  if (!member || inactiveError(member.status)) return sentAnswer(contact);
  return sendCode({ purpose: "login", contact, memberId: member.id, name: member.name, ip, locale, appSignature: input.appSignature });
}

/** Sign-in with a code, step 2. */
export async function verifyLoginCode(input: VerifyCodeBody, req: SignInRequest, locale: Locale) {
  limit(`otp-verify:${req.ip}`, 60, 15);
  const contact = contactOf(input);
  let member: MemberCredentials | null = null;
  try {
    const otp = await useCode("login", contact, input.code);
    member = otp.member_id ? await findMemberById(otp.member_id) : null;
    if (!member || member.status === "deleted") throw otpInvalid();
    assertCanSignIn(member);
  } catch (error) {
    if (error instanceof AppError) {
      await recordSignIn(req, { method: "otp", memberId: member?.id ?? null, email: contact.email, phone: contact.phone, success: false, failureCode: error.code });
    }
    throw error;
  }
  await markContactVerified(member.id, contact.channel);
  return signIn(member, "otp", req, locale);
}

// ---------------------------------------------------------------- Google

/**
 * Google sign-in with the ID token from the phone. Signs in the member linked to that Google
 * account; otherwise links it to the member with the same (Google-verified) email; otherwise
 * creates a new member. `isNewMember` tells the app to show onboarding (e.g. ask for a phone number).
 */
export async function googleSignIn(input: GoogleBody, req: SignInRequest, locale: Locale) {
  limit(`google:${req.ip}`, 30, 10);
  await assertLegalCurrent(input.acceptedLegal);
  const google = await verifyGoogleIdToken(input.idToken);
  if (!google.emailVerified) throw new AppError("GOOGLE_EMAIL_NOT_VERIFIED", "This Google account's email isn't verified");

  let isNewMember = false;
  let member: MemberCredentials | null = await findMemberByGoogleSub(google.sub);
  if (member?.status === "deleted") member = null; // deleted account: start fresh below
  if (!member) {
    const byEmail = await findMemberByEmail(google.email);
    if (byEmail) {
      if (byEmail.google_sub && byEmail.google_sub !== google.sub) {
        throw new AppError("GOOGLE_ACCOUNT_MISMATCH", "This email is linked to a different Google account");
      }
      await linkGoogleAccount(byEmail.id, google.sub);
      member = { ...byEmail, google_sub: google.sub };
    } else {
      const fallbackName = google.email.split("@")[0];
      const name = (google.name ?? fallbackName).trim().slice(0, 100);
      await insertAppMember({
        name: name.length >= 2 ? name : fallbackName.padEnd(2, "_"),
        email: google.email,
        phone: null,
        passwordHash: null,
        googleSub: google.sub,
        verified: "email",
      }).catch((error) => {
        throw conflictError(error);
      });
      member = (await findMemberByGoogleSub(google.sub))!;
      isNewMember = true;
    }
  }
  try {
    assertCanSignIn(member);
  } catch (error) {
    await recordSignIn(req, { method: "google", memberId: member.id, email: member.email, success: false, failureCode: (error as AppError).code });
    throw error;
  }
  if (input.acceptedLegal) await acceptLegal(member.id, input.acceptedLegal, req.client, req.ip);
  return { ...(await signIn(member, "google", req, locale)), isNewMember };
}

// ---------------------------------------------------------------- Apple

/**
 * Sign in with Apple with the identity token from the phone. Signs in the member linked to that Apple
 * account; otherwise links it to the member with the same (Apple-verified) email; otherwise creates a
 * new member (Apple may hide the email: then the member has none until they add one). `isNewMember`
 * tells the app to show onboarding.
 */
export async function appleSignIn(input: AppleBody, req: SignInRequest, locale: Locale) {
  limit(`apple:${req.ip}`, 30, 10);
  await assertLegalCurrent(input.acceptedLegal);
  const apple = await verifyAppleIdentityToken(input.identityToken);
  let isNewMember = false;
  let member: MemberCredentials | null = await findMemberByAppleSub(apple.sub);
  if (!member) {
    const byEmail = apple.email && apple.emailVerified ? await findMemberByEmail(apple.email) : null;
    if (byEmail) {
      if (byEmail.apple_sub && byEmail.apple_sub !== apple.sub) {
        throw new AppError("APPLE_ACCOUNT_MISMATCH", "This email is linked to a different Apple account");
      }
      await linkAppleAccount(byEmail.id, apple.sub);
      member = { ...byEmail, apple_sub: apple.sub };
    } else {
      const fallbackName = apple.email?.split("@")[0] ?? "Member";
      const name = (input.name || fallbackName).trim().slice(0, 100);
      await insertAppMember({
        name: name.length >= 2 ? name : fallbackName.padEnd(2, "_"),
        email: apple.email,
        phone: null,
        passwordHash: null,
        googleSub: null,
        appleSub: apple.sub,
        verified: apple.email ? "email" : null,
      }).catch((error) => {
        throw conflictError(error);
      });
      member = (await findMemberByAppleSub(apple.sub))!;
      isNewMember = true;
    }
  }
  try {
    assertCanSignIn(member);
  } catch (error) {
    await recordSignIn(req, { method: "apple", memberId: member.id, email: member.email, success: false, failureCode: (error as AppError).code });
    throw error;
  }
  if (input.acceptedLegal) await acceptLegal(member.id, input.acceptedLegal, req.client, req.ip);
  return { ...(await signIn(member, "apple", req, locale)), isNewMember };
}

// ---------------------------------------------------------------- refresh / logout

/**
 * Swaps a refresh token for new tokens (rotation: the old refresh token stops working). Using an
 * old, already-rotated token again means it was probably copied: that whole sign-in is revoked.
 */
export async function refresh(refreshToken: string): Promise<AuthTokens> {
  const outcome = await withTransaction(async (tx) => {
    const session = await lockSessionByHash(hashToken(refreshToken), tx);
    if (!session) throw refreshInvalid();
    if (session.revoked_at) {
      if (session.revoked_reason === "rotated") {
        await revokeFamily(session.family_id, "reuse_detected", tx);
        return { error: new AppError("REFRESH_TOKEN_REUSED", "This refresh token was already used. Please sign in again.", 401) };
      }
      throw refreshInvalid();
    }
    if (session.expired) throw new AppError("REFRESH_TOKEN_EXPIRED", "Your session has expired. Please sign in again.", 401);

    const member = await lockMemberCredentials(session.member_id, tx);
    // Only active members stay signed in
    if (!member || member.status !== "active") {
      await revokeFamily(session.family_id, "account_blocked", tx);
      return { error: inactiveError(member?.status ?? "deleted", 401)! };
    }

    const next = await issueTokens(
      member.id,
      {
        familyId: session.family_id,
        deviceName: session.device_name,
        deviceId: session.device_id,
        platform: session.platform,
        appVersion: session.app_version,
        model: session.device_model,
        lastSeenAt: session.last_seen_at,
      },
      tx,
    );
    await revokeSession(session.id, "rotated", tx, next.sessionId);
    return { tokens: next };
  });
  // Revocations above must be saved before failing, so errors are thrown after the commit
  if ("error" in outcome && outcome.error) throw outcome.error;
  const { sessionId: _sessionId, familyId: _familyId, ...tokens } = outcome.tokens!;
  return tokens;
}

/**
 * Signs this device out: its refresh token stops working and the device stops getting push
 * notifications (the device from the sign-in, or X-Device-Id). Always succeeds.
 */
export async function logout(refreshToken: string, client: ClientInfo) {
  await withTransaction(async (tx) => {
    const session = await lockSessionByHash(hashToken(refreshToken), tx);
    if (!session || session.revoked_at) return;
    await revokeFamily(session.family_id, "logout", tx);
    const deviceId = session.device_id ?? client.deviceId;
    if (deviceId) await deactivateMemberDevices(session.member_id, "logout", tx, { deviceId });
  });
  return { loggedOut: true };
}

// ---------------------------------------------------------------- passwords

/**
 * Forgot password, step 1: sends a 6-digit code to the email or mobile number. The answer is the
 * same whether or not there is an account, so it can't be used to find out who is a member.
 */
/**
 * The member a password reset is for. Only members who can sign in can reset; an unknown email /
 * mobile number and one that can't (suspended, deactivated...) get the same INVALID_CREDENTIALS, so
 * nothing about an account is told to someone who hasn't proved it's theirs.
 */
/** The account a password reset is for; null when there's none (or it's closed or suspended) */
async function resetTarget(contact: Contact) {
  const member = await findMemberByContact(contact);
  return !member || inactiveError(member.status) ? null : member;
}

export async function forgotPassword(input: ContactInput, ip: string, locale: Locale) {
  limit(`forgot:ip:${ip}`, 60, 15);
  const contact = contactOf(input);
  assertChannelAvailable(contact.channel);
  const member = await resetTarget(contact);
  // No account: the same answer as when a code is sent, so the answer never tells which numbers have one (C134)
  if (!member) return { sent: true, ...sentAnswer(contact) };
  const answer = await sendCode({
    purpose: "reset_password",
    contact,
    memberId: member.id,
    name: member.name,
    ip,
    locale,
    appSignature: input.appSignature,
  });
  return { sent: true, ...answer };
}

/**
 * Forgot password, step 2: checks the code (within its minute; wrong tries are counted) without
 * using it, so the app can move on to the new-password screen. Step 3 (/auth/reset-password) sends
 * the same code again with the new password, within 10 minutes of this check (else OTP_EXPIRED).
 */
export async function verifyResetCode(input: ContactInput & { code: string }, ip: string) {
  limit(`reset:${ip}`, 60, 15);
  const contact = contactOf(input);
  // No account: answered as a wrong code
  if (!(await resetTarget(contact))) throw otpInvalid();
  await useCode("reset_password", contact, input.code, { consume: false });
  return { verified: true, expiresInSeconds: RESET_WINDOW_SECONDS };
}

/** Forgot password, step 2: the code and a new password. Signs out all devices. */
export async function resetPassword(input: ResetPasswordBody, ip: string) {
  limit(`reset:${ip}`, 60, 15);
  const contact = contactOf(input);
  if (!(await resetTarget(contact))) throw otpInvalid();
  const otp = await useCode("reset_password", contact, input.code, { afterCheck: true });
  if (!otp.member_id) throw otpInvalid();
  const newHash = await hashPassword(input.newPassword);
  await withTransaction(async (tx) => {
    await setMemberPassword(otp.member_id!, newHash, tx);
    await markContactVerified(otp.member_id!, contact.channel, tx);
    await revokeMemberSessions(otp.member_id!, "password_changed", tx);
    await deactivateMemberDevices(otp.member_id!, "signed_out", tx);
  });
  return { passwordReset: true };
}

/**
 * Signed-in member changes their password (also how a temporary password from an admin is
 * replaced). Other devices are signed out; this one stays signed in.
 */
export async function changePassword(auth: AuthMember, input: ChangePasswordBody, client: ClientInfo) {
  limit(`change-password:${auth.id}`, 10, 15);
  await withTransaction(async (tx) => {
    const member = await lockMemberCredentials(auth.id, tx);
    if (!member) throw Errors.tokenInvalid();
    if (!member.password_hash) {
      throw new AppError("NO_PASSWORD_SET", "This account has no password yet. Use forgot password to set one.");
    }
    if (!(await verifyPassword(input.currentPassword, member.password_hash))) {
      throw new AppError("CURRENT_PASSWORD_INCORRECT", "Current password is incorrect");
    }
    if (input.currentPassword === input.newPassword) {
      throw new AppError("PASSWORD_UNCHANGED", "The new password must be different from the current one");
    }
    await setMemberPassword(member.id, await hashPassword(input.newPassword), tx);
    await revokeMemberSessions(member.id, "password_changed", tx, auth.sessionFamily);
    // Signed-out devices stop getting notifications; this one keeps them
    const currentDevice = (await findFamilyDeviceId(auth.sessionFamily, tx)) ?? client.deviceId;
    await deactivateMemberDevices(member.id, "signed_out", tx, { exceptDeviceId: currentDevice });
  });
  return { passwordChanged: true, mustChangePassword: false };
}

// ---------------------------------------------------------------- new mobile number / email

/**
 * Profile: the member adds or changes their mobile number (or email). A code is sent to the NEW
 * number / email (1 minute); nothing changes until it's confirmed with confirmContactChange.
 */
export async function sendContactChangeCode(member: AuthMember, input: ContactInput, ip: string, locale: Locale) {
  limit(`contact-change:${member.id}`, 10, 15);
  const contact = contactOf(input);
  assertChannelAvailable(contact.channel);
  const current = await findMemberById(member.id);
  if (!current) throw Errors.tokenInvalid();
  const now = contact.channel === "email" ? current.email?.toLowerCase() : current.phone;
  // The same number written differently ("+974 5512-3344" = "+97455123344") is the same number
  const phoneKey = (value: string) => value.replace(/[^0-9+]/g, "");
  if (now && (contact.channel === "email" ? now === contact.destination : phoneKey(now) === phoneKey(contact.destination))) {
    throw new AppError("CONTACT_UNCHANGED", contact.channel === "email" ? "This is already your email" : "This is already your mobile number");
  }
  const other = await findMemberByContact(contact);
  if (other && other.id !== member.id) throw contact.email ? emailTaken() : phoneTaken();
  return sendCode({
    purpose: contact.channel === "email" ? "change_email" : "change_phone",
    contact,
    memberId: member.id,
    name: current.name,
    ip,
    locale,
    appSignature: input.appSignature,
  });
}

/** Profile: the code sent to the new number / email; when it's right, it's saved (and verified). */
export async function confirmContactChange(member: AuthMember, input: ContactChangeVerifyBody) {
  limit(`contact-change-verify:${member.id}`, 20, 15);
  const contact = contactOf(input);
  const otp = await useCode(contact.channel === "email" ? "change_email" : "change_phone", contact, input.code);
  if (otp.member_id !== member.id) throw otpInvalid();
  try {
    await withTransaction((tx) => setMemberContact(member.id, contact.channel, contact.destination, tx));
  } catch (error) {
    throw conflictError(error);
  }
  return { changed: contact.channel === "email" ? "email" : "phone" };
}
