import { okWith } from "@/lib/response";
import { successMessage } from "@/i18n/messages";
import { parseBody, publicRoute, route } from "@/middleware/route";
import { disableTwoFactor, enableTwoFactor, setupTwoFactor, verifyTwoFactor } from "./two-factor.service";
import { disableTwoFactorBody, enableTwoFactorBody, verifyTwoFactorBody } from "./two-factor.validation";

// Two-factor authentication. Every 2FA error is a 400 with its own code (never a 401, which the
// app reads as "signed out"). Successes carry code "OK" and a message in the member's language.
// Request and response bodies here are never logged (secrets, codes, tokens).

const CODE_FIELDS = { code: "INVALID_TWO_FACTOR_CODE", backupCode: "INVALID_TWO_FACTOR_CODE" };

// POST /api/v1/auth/2fa/setup  (signed in)  {}  -> { secret, otpauthUri }
export const setup = route(async ({ member, locale }) =>
  okWith(await setupTwoFactor(member.id), "OK", successMessage("TWO_FACTOR_SETUP", locale)),
);

// POST /api/v1/auth/2fa/enable  (signed in)  { code }  -> { backupCodes } (shown once)
export const enable = route(async ({ req, member, locale }) => {
  const { code } = await parseBody(req, enableTwoFactorBody, CODE_FIELDS);
  return okWith(await enableTwoFactor(member.id, code), "OK", successMessage("TWO_FACTOR_ENABLED", locale));
});

// POST /api/v1/auth/2fa/verify  (no auth)  { challengeToken, code | backupCode }  -> tokens + profile
export const verify = publicRoute(async (ctx) => {
  const body = await parseBody(ctx.req, verifyTwoFactorBody, CODE_FIELDS);
  const request = { ip: ctx.ip, userAgent: ctx.userAgent, client: ctx.client };
  return okWith(await verifyTwoFactor(body, request, ctx.locale), "OK", successMessage("SIGNED_IN", ctx.locale));
});

// POST /api/v1/auth/2fa/disable  (signed in)  { code | backupCode }  -> null
export const disable = route(async ({ req, member, locale }) => {
  const body = await parseBody(req, disableTwoFactorBody, CODE_FIELDS);
  return okWith(await disableTwoFactor(member.id, body), "OK", successMessage("TWO_FACTOR_DISABLED", locale));
});
