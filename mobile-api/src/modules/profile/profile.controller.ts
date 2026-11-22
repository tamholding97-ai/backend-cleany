import { requestOrigin } from "@/lib/client-info";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { confirmContactChange, confirmEmailWithCode, resendEmailConfirmation, sendContactChangeCode } from "@/modules/auth/auth.service";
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
// Add or change the mobile number: a code is sent to the NEW number (valid 3 minutes). Nothing changes yet.
export const phoneCode = route(async ({ req, member, locale, ip }) => {
  const body = await parseBody(req, contactChangeBody, { phone: "NOT_QATAR_MOBILE" });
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
// Change the email (also the sign-in): a code is sent to the NEW email (valid 3 minutes). Nothing changes yet.
export const emailCode = route(async ({ req, member, locale, ip }) => {
  const body = await parseBody(req, contactChangeBody);
  if (!body.email || body.phone) throw new AppError("VALIDATION_ERROR", "Send the new email");
  return ok(await sendContactChangeCode(member, { email: body.email }, ip, locale));
});

// POST /api/v1/profile/email/verify  (signed in)
//   { email, code }: the code sent to a NEW email (POST /profile/email) -> the profile (with the new email, verified)
//   { code }: the code in the confirmation email after signing up with a mobile number and an email -> the profile
//   (emailVerified: true). The same email's button does it too (GET /auth/confirm-email).
export const emailVerify = route(async ({ req, member, locale }) => {
  const body = await parseBody(req, contactChangeVerifyBody);
  if (body.phone) throw new AppError("VALIDATION_ERROR", "Send the email and the code, or the code only");
  if (body.email) await confirmContactChange(member, { email: body.email, code: body.code });
  else await confirmEmailWithCode(member, body.code);
  return ok(await getProfile(member.id, locale));
});

// POST /api/v1/profile/email/resend  (signed in)  -> { emailSent, destination, expiresInSeconds, resendAfterSeconds }
// "Send email again": a new confirmation email (a button and a code, valid a day) for the account's unconfirmed email.
// NO_EMAIL / EMAIL_ALREADY_CONFIRMED; asked again within a minute, nothing is sent (resendAfterSeconds says how long).
export const emailResend = route(async ({ req, member, locale, ip }) => ok(await resendEmailConfirmation(member, ip, locale, requestOrigin(req))));
