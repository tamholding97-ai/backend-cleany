import { errorMessage } from "@/i18n/messages";
import { created, ok, okWith } from "@/lib/response";
import { parseBody, parseQuery, publicRoute, route } from "@/middleware/route";
import * as service from "./auth.service";
import { acceptInviteBody, forgotBody, inviteQuery, loginBody, logoutBody, PASSWORD_CODES, refreshBody, registerBody, resendBody, resetBody, verifyBody } from "./auth.validation";

// POST /api/v1/auth/register { email, password, lang } -> { verify, email, signup, expiresInMinutes }
export const registerRoute = publicRoute(async ({ req, ip, userAgent, client }) => {
  const body = await parseBody(req, registerBody, PASSWORD_CODES);
  return ok(await service.register(body, { ip, userAgent, client }));
});

// POST /api/v1/auth/verify { email, code, signup } -> tokens + account (the login is made now)
export const verifyRoute = publicRoute(async ({ req, ip, userAgent, client }) => {
  const body = await parseBody(req, verifyBody);
  return created(await service.verify(body, { ip, userAgent, client }));
});

// POST /api/v1/auth/resend { email, signup } -> { ok }
export const resendRoute = publicRoute(async ({ req }) => {
  const body = await parseBody(req, resendBody);
  return ok(await service.resend(body));
});

// POST /api/v1/auth/login { email, password } -> tokens + account, or EMAIL_UNVERIFIED with a new sign-up handle
export const loginRoute = publicRoute(async ({ req, ip, userAgent, client, locale }) => {
  const body = await parseBody(req, loginBody);
  const result = await service.login(body, { ip, userAgent, client });
  if ("unverified" in result) {
    const { unverified: _unverified, ...data } = result;
    return okWith(data, "EMAIL_UNVERIFIED", errorMessage("EMAIL_UNVERIFIED", locale, "Confirm your email first"));
  }
  return ok(result);
});

// POST /api/v1/auth/refresh { refreshToken } -> new tokens
export const refreshRoute = publicRoute(async ({ req, ip, userAgent, client }) => {
  const body = await parseBody(req, refreshBody);
  return ok(await service.refresh(body, { ip, userAgent, client }));
});

// POST /api/v1/auth/logout { everywhere? } -> { ok }
export const logoutRoute = route(async ({ req, user }) => {
  const text = await req.text();
  const body = logoutBody.parse(text ? JSON.parse(text) : {});
  return ok(await service.logout(user.id, user.sessionFamily, Boolean(body.everywhere)));
});

// POST /api/v1/auth/forgot-password { email } -> { ok } (always)
export const forgotRoute = publicRoute(async ({ req, ip, userAgent, client }) => {
  const body = await parseBody(req, forgotBody);
  return ok(await service.forgotPassword(body, { ip, userAgent, client }));
});

// POST /api/v1/auth/reset-password { token, password } -> tokens + account
export const resetRoute = publicRoute(async ({ req, ip, userAgent, client }) => {
  const body = await parseBody(req, resetBody, PASSWORD_CODES);
  return ok(await service.resetPassword(body, { ip, userAgent, client }));
});

// GET /api/v1/auth/invite?token= -> { email, name, role, company, invitedBy } (the invitation, before it is accepted)
export const invitationRoute = publicRoute(async ({ req }) => {
  const { token } = parseQuery(req, inviteQuery);
  return ok(await service.invitation(token));
});

// POST /api/v1/auth/accept-invite { token, name, password } -> tokens + account (the colleague is signed in)
export const acceptInviteRoute = publicRoute(async ({ req, ip, userAgent, client }) => {
  const body = await parseBody(req, acceptInviteBody, PASSWORD_CODES);
  return ok(await service.acceptInvite(body, { ip, userAgent, client }));
});
