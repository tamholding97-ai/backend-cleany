import { type ClientInfo, requestOrigin } from "@/lib/client-info";
import { created, ok, okWith } from "@/lib/response";
import { successMessage } from "@/i18n/messages";
import type { Locale } from "@/config/constants";
import { parseBody, publicRoute, route } from "@/middleware/route";
import { confirmEmailPage } from "./auth.emails";
import {
  changePassword,
  confirmEmailWithLink,
  forgotPassword,
  appleSignIn,
  googleSignIn,
  login,
  logout,
  refresh,
  register,
  resetPassword,
  sendLoginCode,
  verifyResetCode,
  verifyLoginCode,
  verifyRegistration,
} from "./auth.service";
import {
  changePasswordBody,
  contactBody,
  appleBody,
  googleBody,
  loginBody,
  refreshBody,
  registerBody,
  resetPasswordBody,
  verifyCodeBody,
} from "./auth.validation";

// Field -> its own error code. A badly written email / mobile number answers INVALID_CREDENTIALS
// (the same as an unknown one, without the reason); a weak password says so.
const CONTACT_CODES = { email: "INVALID_CREDENTIALS", phone: "INVALID_CREDENTIALS" };
const REGISTER_CODES = { ...CONTACT_CODES, phone: "NOT_QATAR_MOBILE", password: "WEAK_PASSWORD" };
const NEW_PASSWORD_CODES = { ...CONTACT_CODES, newPassword: "WEAK_PASSWORD" };

/** A sign-in answer: tokens, or (2FA on) code TWO_FACTOR_REQUIRED with a challenge and no tokens. */
const signInReply = (result: object, locale: Locale) =>
  "twoFactorRequired" in result ? okWith(result, "TWO_FACTOR_REQUIRED", successMessage("TWO_FACTOR_REQUIRED", locale)) : ok(result);

/** The request details a sign-in records. */
const signInRequest = (ctx: { req: Request; ip: string; userAgent: string | null; client: ClientInfo }, body: { deviceName?: string }) => ({
  ip: ctx.ip,
  userAgent: ctx.userAgent,
  client: ctx.client,
  deviceName: body.deviceName,
  origin: requestOrigin(ctx.req),
});

// Every body identifies the member by `email` OR `phone` (exactly one).

// POST /api/v1/auth/register  { name, email | phone, password }  -> code sent (no account yet)
export const registerRoute = publicRoute(async ({ req, ip, locale }) =>
  ok(await register(await parseBody(req, registerBody, REGISTER_CODES), ip, locale)),
);

// POST /api/v1/auth/register/verify  { email | phone, code, deviceName? }  -> 201 tokens + profile
export const verifyRegistrationRoute = publicRoute(async (ctx) => {
  const body = await parseBody(ctx.req, verifyCodeBody, CONTACT_CODES);
  return created(await verifyRegistration(body, signInRequest(ctx, body), ctx.locale));
});

// POST /api/v1/auth/login  { email | phone, password, deviceName? }  -> tokens + profile
export const loginRoute = publicRoute(async (ctx) => {
  const body = await parseBody(ctx.req, loginBody, CONTACT_CODES);
  return signInReply(await login(body, signInRequest(ctx, body), ctx.locale), ctx.locale);
});

// POST /api/v1/auth/otp/send  { email | phone }  -> code sent (same answer without an account)
export const sendLoginCodeRoute = publicRoute(async ({ req, ip, locale }) =>
  ok(await sendLoginCode(await parseBody(req, contactBody, CONTACT_CODES), ip, locale)),
);

// POST /api/v1/auth/otp/verify  { email | phone, code, deviceName? }  -> tokens + profile
export const verifyLoginCodeRoute = publicRoute(async (ctx) => {
  const body = await parseBody(ctx.req, verifyCodeBody, CONTACT_CODES);
  return signInReply(await verifyLoginCode(body, signInRequest(ctx, body), ctx.locale), ctx.locale);
});

// POST /api/v1/auth/google  { idToken, deviceName? }  -> tokens + profile + isNewMember
export const googleRoute = publicRoute(async (ctx) => {
  const body = await parseBody(ctx.req, googleBody);
  return signInReply(await googleSignIn(body, signInRequest(ctx, body), ctx.locale), ctx.locale);
});

// POST /api/v1/auth/apple  { identityToken, name?, deviceName?, acceptedLegal? }  -> tokens + profile + isNewMember
export const appleRoute = publicRoute(async (ctx) => {
  const body = await parseBody(ctx.req, appleBody);
  return signInReply(await appleSignIn(body, signInRequest(ctx, body), ctx.locale), ctx.locale);
});

// POST /api/v1/auth/refresh  { refreshToken }  -> new tokens (the old refresh token stops working)
export const refreshRoute = publicRoute(async ({ req }) => ok(await refresh((await parseBody(req, refreshBody)).refreshToken)));

// POST /api/v1/auth/logout  { refreshToken }
export const logoutRoute = publicRoute(async ({ req, client }) => ok(await logout((await parseBody(req, refreshBody)).refreshToken, client)));

// POST /api/v1/auth/forgot-password  { email | phone }  -> code sent (same answer without an account)
export const forgotPasswordRoute = publicRoute(async ({ req, ip, locale }) =>
  ok(await forgotPassword(await parseBody(req, contactBody, CONTACT_CODES), ip, locale)),
);

// POST /api/v1/auth/forgot-password/verify  { email | phone, code }  -> code is right (not used yet)
export const verifyResetCodeRoute = publicRoute(async ({ req, ip }) =>
  ok(await verifyResetCode(await parseBody(req, verifyCodeBody, CONTACT_CODES), ip)),
);

// POST /api/v1/auth/reset-password  { email | phone, code, newPassword }
export const resetPasswordRoute = publicRoute(async ({ req, ip }) =>
  ok(await resetPassword(await parseBody(req, resetPasswordBody, NEW_PASSWORD_CODES), ip)),
);

// POST /api/v1/auth/change-password  (signed in)  { currentPassword, newPassword }
export const changePasswordRoute = route(async ({ req, member, client }) =>
  ok(await changePassword(member, await parseBody(req, changePasswordBody, NEW_PASSWORD_CODES), client)),
);

// GET /api/v1/auth/confirm-email?token=…  (the button in the confirmation email) -> an HTML page: confirmed, expired
// (send it again from the app: POST /profile/email/resend) or not valid. Works once; a second click says confirmed.
export const confirmEmailRoute = publicRoute(
  async ({ req }) => {
    const result = await confirmEmailWithLink(req.nextUrl.searchParams.get("token") ?? "");
    return new Response(confirmEmailPage(result), {
      status: result === "confirmed" ? 200 : 400,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
    });
  },
  { skipMaintenance: true, skipVersionCheck: true },
);
