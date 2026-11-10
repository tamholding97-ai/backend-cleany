import { ok } from "@/lib/response";
import { parseBody, parseQuery, publicRoute, route } from "@/middleware/route";
import * as service from "./auth.service";
import { acceptInviteBody, forgotBody, inviteQuery, loginBody, logoutBody, PASSWORD_CODES, refreshBody, resetBody } from "./auth.validation";

// There is no sign-up: companies apply without a login (POST /api/v1/apply/start…) and get their owner's login
// when Cleany approves them.

// POST /api/v1/auth/login { email, password } -> tokens + account (NOT_APPROVED_YET / COMPANY_DECLINED: the company's
// logins can't sign in now)
export const loginRoute = publicRoute(async ({ req, ip, userAgent, client }) => {
  const body = await parseBody(req, loginBody);
  return ok(await service.login(body, { ip, userAgent, client }));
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

// GET /api/v1/auth/invite?token= -> { email, name, role, company, invitedBy, welcome } (an invitation, or the owner's
// welcome after Cleany's approval, before it is accepted)
export const invitationRoute = publicRoute(async ({ req }) => {
  const { token } = parseQuery(req, inviteQuery);
  return ok(await service.invitation(token));
});

// POST /api/v1/auth/accept-invite { token, name, password } -> tokens + account (signed in)
export const acceptInviteRoute = publicRoute(async ({ req, ip, userAgent, client }) => {
  const body = await parseBody(req, acceptInviteBody, PASSWORD_CODES);
  return ok(await service.acceptInvite(body, { ip, userAgent, client }));
});
