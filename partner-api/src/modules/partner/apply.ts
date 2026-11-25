import { z } from "zod";
import { canSignIn } from "@cleany/rules/partners";
import { ownerSetupLink } from "@cleany/server/company-owner";
import { APPLICANT_TOKEN_HOURS, SIGNUP_CODE_MINUTES, SIGNUP_CODE_TRIES, SIGNUP_SENDS_PER_DAY } from "@/config/constants";
import { isUniqueViolation, queryOne, withTransaction, type Queryable } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { signApplicantToken } from "@/lib/jwt";
import { sendMail } from "@/lib/mailer";
import { hitRateLimit } from "@/lib/rate-limit";
import { created, ok } from "@/lib/response";
import { applicantRoute, parseBody, publicRoute } from "@/middleware/route";
import { applyCodeEmail, hasLoginEmail } from "@/modules/auth/auth.emails";
import * as repo from "@/modules/auth/auth.repository";
import { applyResendBody, applyStartBody, applyVerifyBody } from "@/modules/auth/auth.validation";
import { dashboardUrl, devExtra } from "@/modules/auth/auth.service";
import { addDocument, applicationOptions, loadApplication, partnerTerms, removeDocument, replyBody, replyToCleany, saveApplication, saveBody, submitApplication, submitBody } from "./application";
import { loadCompany, wrongStep } from "./company";
import { readForm } from "./files";
import { emailWelcome, later, welcomeLink } from "./notify";

// Applying to the partner program without a login (the website's partner page, cleany.qa/partner, and the Team
// app). The applicant confirms their email with a 6-digit code (15 minutes, 5 tries, 5 codes a day; only the
// device that asked can use it, by its `handle`) and gets a token for their application (24 hours: then a new
// code). The same email opens the same application again, from any device: to finish it, to answer Cleany's
// questions, or to apply again after a decline. The company's first login comes with Cleany's approval: an
// emailed link to set the owner's password (sent again from here if it ran out). An email that already has a
// login that signs in gets an email saying so instead of a code (the answer doesn't tell).

/** A login with this email that signs in now (its company approved, or Cleany's own) */
function signingInLogin(email: string, q?: Queryable) {
  return queryOne<{ lang: "en" | "ar"; kind: string; partner_status: Parameters<typeof canSignIn>[0] }>(
    `SELECT u.lang, c.kind, c.partner_status FROM company_users u
       JOIN companies c ON c.id = u.company_id AND c.deleted_at IS NULL
      WHERE lower(u.email) = lower($1) AND u.status = 'active'`,
    [email],
    q,
  ).then((row) => (row && (row.kind !== "partner" || canSignIn(row.partner_status)) ? row : null));
}

/** The company this email applies for: its application, or the company of one of its logins (declined, or approved and waiting for its password) */
function applyingCompany(email: string, q: Queryable) {
  return queryOne<{ id: string }>(
    `SELECT c.id FROM companies c
      WHERE c.kind = 'partner' AND c.deleted_at IS NULL
        AND (lower(c.contact_email) = lower($1)
             OR EXISTS (SELECT 1 FROM company_users u WHERE u.company_id = c.id AND lower(u.email) = lower($1) AND u.status <> 'removed'))
      ORDER BY c.created_at DESC
      LIMIT 1`,
    [email],
    q,
  );
}

/** A new partner company, a draft its application fills in: its contact email is the one just confirmed */
async function newApplication(email: string, lang: "en" | "ar", source: "website" | "team_app", q: Queryable) {
  const fees = await queryOne<{ value: { default_commission_pct?: number; default_settlement_days?: number } }>(`SELECT value FROM platform_settings WHERE key = 'fees'`, [], q);
  const row = await queryOne<{ id: string }>(
    `INSERT INTO companies (kind, ref, contact_email, lang, source, commission_pct, settlement_days)
     VALUES ('partner', 'CP-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('company_ref_seq')::text, 4, '0'),
             lower($1), $2, $3, $4, $5)
     RETURNING id`,
    [email, lang, source, fees?.value.default_commission_pct ?? 15, fees?.value.default_settlement_days ?? 14],
    q,
  );
  return row!.id;
}

// ---------------------------------------------------------------- confirming the email

// POST /api/v1/apply/start { email, lang } -> { verify, email, handle, expiresInMinutes } (the code is emailed)
export const startRoute = publicRoute(async ({ req, ip }) => {
  const body = await parseBody(req, applyStartBody);
  if (hitRateLimit(`apply:ip:${ip}`, 10, 60 * 60_000)) throw Errors.tooManyAttempts();
  if ((await repo.codesSentToday(body.email)) >= SIGNUP_SENDS_PER_DAY) throw Errors.tooManyAttempts();
  const handle = repo.newToken(32);
  const code = repo.newCode();
  // Counted like a code either way (the daily limit), so the "you have a login" email can't be sent endlessly
  await repo.createSignup({ email: body.email, lang: body.lang, handle, code, minutes: SIGNUP_CODE_MINUTES, ip });
  const answer = { verify: true, email: body.email, handle, expiresInMinutes: SIGNUP_CODE_MINUTES };
  const login = await signingInLogin(body.email);
  if (login) {
    await sendMail(hasLoginEmail(body.email, dashboardUrl(login.lang, "/login?as=company"), login.lang));
    return ok(answer);
  }
  await sendMail(applyCodeEmail(body.email, code, SIGNUP_CODE_MINUTES, body.lang));
  return ok({ ...answer, ...devExtra(code, "code", body.email) });
});

// POST /api/v1/apply/resend { email, handle } -> { ok } (a new code for the same request)
export const resendRoute = publicRoute(async ({ req }) => {
  const body = await parseBody(req, applyResendBody);
  const signup = await repo.findSignup(body.email, body.handle);
  // Without the matching handle nothing happens (and the answer is the same)
  if (!signup || (await signingInLogin(body.email))) return ok({ ok: true });
  if ((await repo.codesSentToday(body.email)) >= SIGNUP_SENDS_PER_DAY) throw Errors.tooManyAttempts();
  const code = repo.newCode();
  await repo.renewSignupCode(signup.id, code, SIGNUP_CODE_MINUTES);
  await sendMail(applyCodeEmail(signup.email, code, SIGNUP_CODE_MINUTES, signup.lang));
  return ok({ ok: true, ...devExtra(code, "code", signup.email) });
});

// POST /api/v1/apply/verify { email, code, handle } -> 201 { token, expiresIn, application } (a new application, or
// this email's: the token opens it for 24 hours)
export const verifyRoute = publicRoute(async ({ req, ip, client }) => {
  const body = await parseBody(req, applyVerifyBody);
  if (hitRateLimit(`apply-verify:ip:${ip}`, 30, 15 * 60_000)) throw Errors.tooManyAttempts();
  const signup = await repo.findSignup(body.email, body.handle);
  if (!signup) throw Errors.badCode();
  if (signup.attempts >= SIGNUP_CODE_TRIES) throw Errors.tooManyAttempts();
  if (signup.expires_at <= new Date()) throw Errors.codeExpired();
  if (repo.hashCode(signup.id, body.code) !== signup.code_hash) {
    if ((await repo.countWrongCode(signup.id)) >= SIGNUP_CODE_TRIES) throw Errors.tooManyAttempts();
    throw Errors.badCode();
  }
  let companyId: string;
  try {
    companyId = await withTransaction(async (tx) => {
      // The code proves the email: now it can be said that it has a login
      if (await signingInLogin(signup.email, tx)) throw new AppError("HAS_LOGIN", "This email already has a login to a Cleany partner dashboard: sign in there instead");
      const id = (await applyingCompany(signup.email, tx))?.id ?? (await newApplication(signup.email, signup.lang, client.platform ? "team_app" : "website", tx));
      await repo.markSignupVerified(signup.id, tx);
      return id;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw Errors.badCode();
    throw error;
  }
  const token = await signApplicantToken(companyId, signup.email, APPLICANT_TOKEN_HOURS);
  return created({ token: token.token, expiresIn: token.expiresIn, application: await loadApplication(companyId) });
});

// ---------------------------------------------------------------- the application (Authorization: Bearer <applicant token>)

// GET /api/v1/apply/options -> the categories and areas to pick from, the kit's lists, the documents and their limits
export const optionsRoute = publicRoute(async () => ok(await applicationOptions()));

// GET /api/v1/apply/terms -> { version, titleEn, titleAr, bodyEn, bodyAr, publishedAt } (no sign-in): the Partner terms in
// force, for the website's page and the form · TERMS_NOT_FOUND before any is published
export const termsRoute = publicRoute(async () => {
  const terms = await partnerTerms();
  if (!terms) throw new AppError("TERMS_NOT_FOUND", "There are no Partner terms yet");
  return ok(terms);
});

// GET /api/v1/apply/application -> { ref, status, stage, info, editable, canSubmit, application, documents, gaps, request, declined, login }
export const getRoute = applicantRoute(async ({ applicant }) => ok(await loadApplication(applicant.companyId)));

// PUT /api/v1/apply/application { any of its fields } -> the application (saved as it is: nothing is sent)
export const saveRoute = applicantRoute(async ({ req, applicant }) => {
  const body = await parseBody(req, saveBody);
  await saveApplication(applicant.companyId, body);
  return ok(await loadApplication(applicant.companyId));
});

// POST /api/v1/apply/documents (multipart: kind = cr · trade · profile · license · other, file: PDF, JPG, PNG or WebP up
// to 10 MB; expiresOn: the CR certificate's or trade licence's last valid day, YYYY-MM-DD, optional) -> 201 the document
// (with expiresOn). Every document is optional · EXPIRY_INVALID · EXPIRY_PAST · EXPIRY_TOO_FAR
export const uploadDocumentRoute = applicantRoute(async ({ req, applicant }) => {
  const form = await readForm(req);
  return created(await addDocument(applicant.companyId, applicant, form));
});

// DELETE /api/v1/apply/documents/:id -> { id } (while the application can be changed)
export const removeDocumentRoute = applicantRoute<{ id: string }>(async ({ params, applicant }) => {
  if (!z.string().uuid().safeParse(params.id).success) throw new AppError("DOCUMENT_NOT_FOUND", "This document doesn't exist");
  await removeDocument(applicant.companyId, applicant, params.id);
  return ok({ id: params.id });
});

// POST /api/v1/apply/submit { consent: true, termsVersion } -> the application (sent: Cleany's partnerships team reviews it)
// · APPLICATION_INCOMPLETE (gaps: the QID, the CR certificate and the trade licence too) · TERMS_OUTDATED
export const submitRoute = applicantRoute(async ({ req, applicant }) => {
  const body = await parseBody(req, submitBody, { consent: "CONSENT_REQUIRED" });
  await submitApplication(applicant.companyId, applicant, body.termsVersion);
  return ok(await loadApplication(applicant.companyId));
});

// POST /api/v1/apply/reply { message, documentIds? } -> the application (back with Cleany's team)
export const replyRoute = applicantRoute(async ({ req, applicant }) => {
  const body = await parseBody(req, replyBody);
  await replyToCleany(applicant.companyId, applicant, body);
  return ok(await loadApplication(applicant.companyId));
});

// POST /api/v1/apply/welcome -> { sent: true } (approved: the link to set the owner's password, emailed again;
// the earlier one stops) or { sent: false, login: "active" } (the password is set: sign in on the dashboard)
export const welcomeRoute = applicantRoute(async ({ applicant }) => {
  if (hitRateLimit(`welcome:${applicant.companyId}`, 3, 60 * 60_000)) throw Errors.tooManyAttempts();
  const c = await loadCompany(applicant.companyId);
  if (!canSignIn(c.partner_status)) throw wrongStep();
  let owner;
  try {
    owner = await withTransaction((tx) => ownerSetupLink(tx, c.id));
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("EMAIL_TAKEN", "This email already has a Cleany company login");
    throw error;
  }
  if (!owner) return ok({ sent: false, login: "active" });
  later(() => emailWelcome(owner));
  return ok({ sent: true, ...devExtra(welcomeLink(owner, owner.lang), "link", owner.email) });
});
