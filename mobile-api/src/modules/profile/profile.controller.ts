import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { confirmContactChange, sendContactChangeCode } from "@/modules/auth/auth.service";
import { contactChangeBody, contactChangeVerifyBody } from "@/modules/auth/auth.validation";
import { parseBody, route } from "@/middleware/route";
import { closeAccount, editProfile, getProfile } from "./profile.service";
import { closeAccountBody, updateProfileBody } from "./profile.validation";

// GET /api/v1/profile  (signed in)
export const get = route(async ({ member, locale }) => ok(await getProfile(member.id, locale)), { empty: null });

// PATCH /api/v1/profile  (signed in)  { name? }  (a new phone / email: POST /profile/phone or /profile/email with a code)
export const update = route(async ({ req, member, locale }) => ok(await editProfile(member.id, await parseBody(req, updateProfileBody), locale)));

// DELETE /api/v1/profile  (signed in)  { confirm: true, password?, reason? }  -> { deleted: true }
// Closes the account (never erased): signed out everywhere; the app should clear its tokens.
export const remove = route(async ({ req, member }) =>
  ok(await closeAccount(member, await parseBody(req, closeAccountBody, { password: "CURRENT_PASSWORD_INCORRECT" }))),
);

// POST /api/v1/profile/phone  (signed in)  { phone, appSignature? }  -> { otpSent, channel, destination, expiresInSeconds, resendAfterSeconds }
// Add or change the mobile number: a code is sent to the NEW number (valid 1 minute). Nothing changes yet.
export const phoneCode = route(async ({ req, member, locale, ip }) => {
  const body = await parseBody(req, contactChangeBody);
  if (!body.phone || body.email) throw new AppError("VALIDATION_ERROR", "Send the new phone");
  return ok(await sendContactChangeCode(member, { phone: body.phone, appSignature: body.appSignature }, ip, locale));
});

// POST /api/v1/profile/phone/verify  (signed in)  { phone, code }  -> the profile (with the new number, verified)
export const phoneVerify = route(async ({ req, member, locale }) => {
  const body = await parseBody(req, contactChangeVerifyBody);
  if (!body.phone || body.email) throw new AppError("VALIDATION_ERROR", "Send the new phone and the code");
  await confirmContactChange(member, { phone: body.phone, code: body.code });
  return ok(await getProfile(member.id, locale));
});

// POST /api/v1/profile/email  (signed in)  { email }  -> { otpSent, ... }
// Change the email (also the sign-in): a code is sent to the NEW email (valid 1 minute). Nothing changes yet.
export const emailCode = route(async ({ req, member, locale, ip }) => {
  const body = await parseBody(req, contactChangeBody);
  if (!body.email || body.phone) throw new AppError("VALIDATION_ERROR", "Send the new email");
  return ok(await sendContactChangeCode(member, { email: body.email }, ip, locale));
});

// POST /api/v1/profile/email/verify  (signed in)  { email, code }  -> the profile (with the new email, verified)
export const emailVerify = route(async ({ req, member, locale }) => {
  const body = await parseBody(req, contactChangeVerifyBody);
  if (!body.email || body.phone) throw new AppError("VALIDATION_ERROR", "Send the new email and the code");
  await confirmContactChange(member, { email: body.email, code: body.code });
  return ok(await getProfile(member.id, locale));
});
