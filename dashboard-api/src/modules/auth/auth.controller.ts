import { parseBody, publicRoute, route } from "@/middleware/route";
import { clientIp } from "@/lib/locale";
import { ok } from "@/lib/response";
import { acceptInvite as activateInvite, changePassword as changeMyPassword, forgotPassword as sendResetLink, login as loginUser, me as currentUser, resetPassword as setNewPassword } from "./auth.service";
import { acceptInviteBody, changePasswordBody, forgotPasswordBody, loginBody, resetPasswordBody } from "./auth.validation";

const NEW_PASSWORD = { newPassword: "WEAK_PASSWORD" };

// POST /api/v1/auth/login  { email, password }
export const login = publicRoute(async ({ req }) => {
  const body = await parseBody(req, loginBody);
  return ok(await loginUser(body, clientIp(req)));
});

// GET /api/v1/auth/me  -> the signed-in admin, their role and permission keys
export const me = route(async ({ user, locale }) => ok(await currentUser(user, locale)));

// POST /api/v1/auth/change-password  { currentPassword, newPassword }  (signed in)
// -> { passwordChanged, accessToken, … }: other sessions end, this one continues with the new token
export const changePassword = route(async ({ req, user }) =>
  ok(await changeMyPassword(user, await parseBody(req, changePasswordBody, NEW_PASSWORD))),
);

// POST /api/v1/auth/forgot-password  { email }  -> always { sent: true }; active admins get a link by email
export const forgotPassword = publicRoute(async ({ req, locale }) =>
  ok(await sendResetLink(await parseBody(req, forgotPasswordBody), clientIp(req), locale)),
);

// POST /api/v1/auth/reset-password  { token, newPassword }  -> { passwordReset: true }, then sign in
export const resetPassword = publicRoute(async ({ req }) =>
  ok(await setNewPassword(await parseBody(req, resetPasswordBody, NEW_PASSWORD), clientIp(req))),
);

// POST /api/v1/auth/accept-invite  { token, newPassword }  -> { accepted: true }; the admin is active, then signs in
export const acceptInvite = publicRoute(async ({ req }) =>
  ok(await activateInvite(await parseBody(req, acceptInviteBody, NEW_PASSWORD), clientIp(req))),
);
