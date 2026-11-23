import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { pdfHeaders } from "@cleany/server/agreement-pdf";
import { ownerSetupLink } from "@cleany/server/company-owner";
import { PARTNER_KIT } from "@cleany/rules/kits";
import { applicationGaps, companyNotice, CR_NUMBER } from "@cleany/rules/partners";
import { signedAgreementPdf } from "@/lib/agreement-pdf";
import { audit } from "@/lib/audit";
import { isUniqueViolation, queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { normalizePhone } from "@/utils/validation";
import { addEvent, companyLabel, dashboardPage, emailNotice, emailWelcome, later, loadCompany, requireAny } from "./common";
import { loadDetail } from "./detail";

// What Cleany's team does to a company beyond its application's steps:
//  - its signed agreement as a PDF (the same copy the company downloads and gets by email);
//  - changing its contact email: the new address confirms it from an emailed link (the Companies API's
//    POST /api/v1/auth/confirm-email), and only then does it change; the old address is told;
//  - adding a company (Super admin and Admin: companies.add): an invitation to apply on the website, or a company
//    added directly, approved (its owner gets the welcome email to set a password; the agreement comes next).

const VIEW = ["applications.view", "companies.view"];
const MANAGE = ["applications.manage", "companies.manage"];

// ---------------------------------------------------------------- the signed agreement's PDF

// GET /api/v1/companies/:id/agreement/pdf?agreementId= -> the PDF (the current signed agreement, or an earlier one)
export const agreementPdfRoute = route<{ id: string }>(async ({ req, params, user }) => {
  requireAny(user, VIEW);
  const c = await loadCompany(params.id);
  const id = req.nextUrl.searchParams.get("agreementId");
  const one = Boolean(id && /^[0-9a-f-]{36}$/i.test(id));
  const g = await queryOne<{ id: string }>(
    one
      ? `SELECT id FROM company_agreements WHERE id = $2 AND company_id = $1 AND signed_at IS NOT NULL`
      : `SELECT id FROM company_agreements WHERE company_id = $1 AND signed_at IS NOT NULL
          ORDER BY (status IN ('signed', 'corrections', 'verified')) DESC, signed_at DESC LIMIT 1`,
    one ? [c.id, id] : [c.id],
  );
  if (!g) throw new AppError("AGREEMENT_NOT_SIGNED", "This company hasn't signed an agreement yet");
  const pdf = await signedAgreementPdf(g.id);
  return new NextResponse(new Uint8Array(pdf.body), { headers: pdfHeaders(pdf.filename, pdf.body.length) });
});

// ---------------------------------------------------------------- the contact email

/** How long the link that confirms a new email works */
export const EMAIL_CHANGE_DAYS = 3;

const email = z.string().trim().toLowerCase().max(200).email("Enter a valid email");
const changeBody = z.object({ email, reason: z.string().trim().max(500).optional() });

/** No other company has this address (as its contact, or one of its logins) */
export async function assertEmailFree(q: Queryable, address: string, companyId: string | null) {
  const taken = await queryOne(
    `SELECT 1 FROM companies WHERE lower(contact_email) = $1 AND ($2::uuid IS NULL OR id <> $2) AND deleted_at IS NULL
     UNION ALL
     SELECT 1 FROM company_users WHERE lower(email) = $1 AND ($2::uuid IS NULL OR company_id <> $2) AND status <> 'removed'
     LIMIT 1`,
    [address, companyId],
    q,
  );
  if (taken) throw new AppError("EMAIL_IN_USE", "This email is already used by another company on Cleany");
}

// POST /api/v1/companies/:id/contact-email { email, reason? } -> the company page (the new address gets a link to
//   confirm it; a change already waiting is replaced)
export const requestEmailChangeRoute = route<{ id: string }>(async ({ req, params, user }) => {
  requireAny(user, MANAGE);
  const body = await parseBody(req, changeBody);
  const token = randomBytes(32).toString("base64url");
  const c = await withTransaction(async (tx) => {
    const c = await loadCompany(params.id, tx, true);
    if (c.contact_email.toLowerCase() === body.email) throw new AppError("EMAIL_SAME", "This is already the company's contact email");
    await assertEmailFree(tx, body.email, c.id);
    await tx.query(`UPDATE company_email_changes SET cancelled_at = now() WHERE company_id = $1 AND confirmed_at IS NULL AND cancelled_at IS NULL`, [c.id]);
    await tx.query(
      `INSERT INTO company_email_changes (company_id, old_email, new_email, reason, token_hash, expires_at, requested_by)
       VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6), $7)`,
      [c.id, c.contact_email, body.email, body.reason || null, createHash("sha256").update(token).digest("hex"), EMAIL_CHANGE_DAYS, user.id],
    );
    // The team's own step (the company sees the change once it's confirmed)
    await addEvent(tx, user, { companyId: c.id, kind: "email_change_requested", message: body.reason || null, data: { from: c.contact_email, to: body.email }, internal: true });
    return c;
  });
  later(() =>
    emailNotice(body.email, c.lang, companyNotice("email_confirm", { days: EMAIL_CHANGE_DAYS }), (lang) => `${dashboardPage(lang, "/company/confirm-email")}?token=${encodeURIComponent(token)}`),
  );
  await audit(req, user.id, { action: "company.email_change", entityType: "company", entityId: c.id, summary: `${companyLabel(c)}: ${c.contact_email || "—"} → ${body.email}` });
  return ok(await loadDetail(c.id));
});

// DELETE /api/v1/companies/:id/contact-email -> the company page (the change waiting is cancelled: its link stops)
export const cancelEmailChangeRoute = route<{ id: string }>(async ({ req, params, user }) => {
  requireAny(user, MANAGE);
  const c = await withTransaction(async (tx) => {
    const c = await loadCompany(params.id, tx, true);
    const ch = await queryOne<{ new_email: string }>(
      `UPDATE company_email_changes SET cancelled_at = now() WHERE company_id = $1 AND confirmed_at IS NULL AND cancelled_at IS NULL RETURNING new_email`,
      [c.id],
      tx,
    );
    if (!ch) throw new AppError("NO_EMAIL_CHANGE", "There's no email change waiting");
    await addEvent(tx, user, { companyId: c.id, kind: "email_change_cancelled", data: { to: ch.new_email }, internal: true });
    return c;
  });
  await audit(req, user.id, { action: "company.email_change_cancel", entityType: "company", entityId: c.id, summary: companyLabel(c) });
  return ok(await loadDetail(c.id));
});

// ---------------------------------------------------------------- adding a company

const kitKeys = (list: Array<{ k: string }>) => list.map((o) => o.k) as [string, ...string[]];
const text = (max: number) => z.string().trim().max(max);
const time = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, "Use HH:MM");
const lang = z.enum(["en", "ar"]).default("en");
const message = z.string().trim().max(1000).optional();

const inviteBody = z.object({
  mode: z.literal("invite"),
  email,
  legalName: text(160).default(""),
  nameEn: text(120).default(""),
  nameAr: text(120).default(""),
  contactName: text(100).default(""),
  lang,
  message,
});

const directBody = z.object({
  mode: z.literal("direct"),
  lang,
  message,
  legalName: text(160),
  nameEn: text(120),
  nameAr: text(120).default(""),
  crNumber: text(40).default(""),
  companyType: z.enum(kitKeys(PARTNER_KIT.company_types)).nullable().default(null),
  address: text(300),
  city: z.union([z.literal(""), z.enum(kitKeys(PARTNER_KIT.cities))]),
  website: z.union([z.literal(""), z.string().trim().max(200).regex(/^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/\S*)?$/i, "Invalid website")]).default(""),
  contactName: text(100),
  contactTitle: text(80).default(""),
  contactPhone: text(30)
    .transform(normalizePhone)
    .refine((v) => v === "" || /^\+?\d{7,15}$/.test(v), "Invalid phone number"),
  contactEmail: email,
  contactQid: text(20)
    .transform((v) => v.replace(/\s+/g, ""))
    .default(""),
  categories: z.array(text(60).min(1)).max(20),
  servicesOther: text(300).default(""),
  areas: z.array(text(60).min(1)).max(60),
  employees: z.enum(kitKeys(PARTNER_KIT.employees)).nullable().default(null),
  hours: z.object({ days: z.enum(kitKeys(PARTNER_KIT.days)).optional(), from: time.optional(), to: time.optional() }).default({}),
  emergency: z.enum(kitKeys(PARTNER_KIT.emergency)).nullable().default(null),
});

const addBody = z.discriminatedUnion("mode", [inviteBody, directBody]);

async function assertKnown(table: "service_categories" | "service_areas", keys: string[], q: Queryable) {
  if (!keys.length) return;
  const rows = await queryRows<{ key: string }>(`SELECT key FROM ${table} WHERE key = ANY($1::text[]) AND is_active`, [keys], q);
  if (rows.length !== new Set(keys).size) {
    throw table === "service_categories" ? new AppError("CATEGORY_NOT_FOUND", "This category isn't in Cleany's catalogue") : new AppError("AREA_NOT_FOUND", "This area isn't one Cleany serves");
  }
}

/** A new partner company's row (its reference, and the default terms) */
export async function insertCompany(q: Queryable, values: Record<string, unknown>) {
  const fees = await queryOne<{ value: { default_commission_pct?: number; default_settlement_days?: number } }>(`SELECT value FROM platform_settings WHERE key = 'fees'`, [], q);
  const cols = Object.keys(values);
  const row = await queryOne<{ id: string }>(
    `INSERT INTO companies (kind, ref, source, commission_pct, settlement_days, ${cols.join(", ")})
     VALUES ('partner', 'CP-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('company_ref_seq')::text, 4, '0'), 'dashboard', $1, $2,
             ${cols.map((_, i) => `$${i + 3}`).join(", ")})
     RETURNING id`,
    [fees?.value.default_commission_pct ?? 15, fees?.value.default_settlement_days ?? 14, ...Object.values(values)],
    q,
  );
  return row!.id;
}

const inviteEmail = (to: string, lang: "en" | "ar", note: string | null) => () => emailNotice(to, lang, companyNotice("invited", { email: to, message: note }));

// POST /api/v1/companies { mode: invite, email, legalName?, nameEn?, nameAr?, contactName?, lang, message? }
//   -> 201 the company page: invited to apply on the website (its application, started, waits for it)
// POST /api/v1/companies { mode: direct, …the application's fields, lang, message? }
//   -> 201 the company page: added, approved (its owner gets the welcome email); the agreement comes next
export const addCompanyRoute = route(
  async ({ req, user }) => {
    const body = await parseBody(req, addBody, { email: "EMAIL_INVALID", contactEmail: "EMAIL_INVALID", crNumber: "CR_INVALID" });
    let id: string;
    let after: (() => Promise<unknown>) | null = null;
    try {
      id = await withTransaction(async (tx) => {
        if (body.mode === "invite") {
          await assertEmailFree(tx, body.email, null);
          const id = await insertCompany(tx, {
            contact_email: body.email,
            legal_name: body.legalName,
            name_en: body.nameEn,
            name_ar: body.nameAr,
            contact_name: body.contactName,
            lang: body.lang,
          });
          await addEvent(tx, user, { companyId: id, kind: "invited", message: body.message || null, data: { email: body.email } });
          after = inviteEmail(body.email, body.lang, body.message || null);
          return id;
        }

        const fields = {
          legalName: body.legalName,
          nameEn: body.nameEn,
          nameAr: body.nameAr,
          crNumber: body.crNumber,
          companyType: body.companyType,
          address: body.address,
          city: body.city,
          website: body.website,
          contactName: body.contactName,
          contactTitle: body.contactTitle,
          contactPhone: body.contactPhone,
          contactEmail: body.contactEmail,
          contactQid: body.contactQid,
          categories: [...new Set(body.categories)],
          servicesOther: body.servicesOther,
          areas: [...new Set(body.areas)],
          employees: body.employees,
          hours: body.hours,
          emergency: body.emergency,
        };
        const gaps = applicationGaps(fields);
        if (gaps.length) throw new AppError("APPLICATION_INCOMPLETE", `Still missing: ${gaps.join(", ")}`);
        await assertKnown("service_categories", fields.categories, tx);
        await assertKnown("service_areas", fields.areas, tx);
        await assertEmailFree(tx, fields.contactEmail, null);
        const id = await insertCompany(tx, {
          legal_name: fields.legalName,
          name_en: fields.nameEn,
          name_ar: fields.nameAr,
          cr_number: fields.crNumber || null,
          company_type: fields.companyType,
          address: fields.address,
          city: fields.city,
          website: fields.website,
          contact_name: fields.contactName,
          contact_title: fields.contactTitle,
          contact_phone: fields.contactPhone,
          contact_email: fields.contactEmail,
          contact_qid: fields.contactQid || null,
          categories: fields.categories,
          services_other: fields.servicesOther,
          areas: fields.areas,
          employees: fields.employees,
          hours: JSON.stringify(fields.hours),
          emergency: fields.emergency,
          lang: body.lang,
          partner_status: "approved",
        });
        await tx.query(`UPDATE companies SET partner_status_at = now(), applied_at = now(), submitted_at = now() WHERE id = $1`, [id]);
        await addEvent(tx, user, { companyId: id, kind: "added_by_cleany" });
        await addEvent(tx, user, { companyId: id, kind: "approved", message: body.message || null });
        // Its bell keeps "approved"; its owner's email is the welcome, with the link to set the password
        await tx.query(
          `INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, 'approved', $2, $3, $4, $5, '{}')`,
          (() => {
            const n = companyNotice("approved", { message: body.message || null });
            const withMessage = (lang: "en" | "ar") => (n.message ? `${n.body[lang]}\n\n${n.message}` : n.body[lang]);
            return [id, n.title.en, n.title.ar, withMessage("en"), withMessage("ar")];
          })(),
        );
        const owner = await ownerSetupLink(tx, id);
        after = owner ? () => emailWelcome(owner, body.message || null) : null;
        return id;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const detail = String((error as { constraint?: string }).constraint ?? "");
        if (detail.includes("cr")) throw new AppError("CR_TAKEN", "A company with this CR number is already on Cleany");
        throw new AppError("EMAIL_IN_USE", "This email is already used by another company on Cleany");
      }
      throw error;
    }
    later(after);
    const detail = await loadDetail(id);
    await audit(req, user.id, {
      action: body.mode === "invite" ? "company.invite" : "company.add",
      entityType: "company",
      entityId: id,
      summary: `${companyLabel({ name_en: detail.company.nameEn, legal_name: detail.company.legalName, ref: detail.company.ref })}${body.mode === "invite" ? `: invited ${body.email}` : ": added, approved"}`,
    });
    return created(detail);
  },
  { permission: "companies.add" },
);

// POST /api/v1/companies/:id/invite { message? } -> the company page (the invitation emailed again, while it hasn't applied)
export const resendInviteRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, z.object({ message }));
    const c = await withTransaction(async (tx) => {
      const c = await loadCompany(params.id, tx, true);
      if (c.partner_status !== "draft" || c.source !== "dashboard") throw new AppError("WRONG_STEP", "This company isn't waiting for an invitation");
      if (!c.contact_email) throw new AppError("EMAIL_INVALID", "This company has no email to invite");
      await addEvent(tx, user, { companyId: c.id, kind: "invited", message: body.message || null, data: { email: c.contact_email, again: true } });
      return c;
    });
    later(inviteEmail(c.contact_email, c.lang, body.message || null));
    await audit(req, user.id, { action: "company.invite", entityType: "company", entityId: c.id, summary: `${companyLabel(c)}: invited ${c.contact_email} again` });
    return ok(await loadDetail(c.id));
  },
  { permission: "companies.add" },
);

// ---------------------------------------------------------------- Cleany Mart step 6: a company that only runs a shop

/** A new company added with its shop (Cleany Shop -> Shops -> Add shop): its details and its owner (the contact person) */
export const shopCompanyBody = z.object({
  legalName: text(160).min(2, "Write the company's legal name"),
  nameEn: text(120).min(1, "Write the company's name"),
  nameAr: text(120).default(""),
  crNumber: text(40)
    .default("")
    .refine((v) => v === "" || CR_NUMBER.test(v), "Invalid CR number"),
  address: text(300).default(""),
  city: z.union([z.literal(""), z.enum(kitKeys(PARTNER_KIT.cities))]).default(""),
  contactName: text(100).min(2, "Write the contact person's name"),
  contactTitle: text(80).default(""),
  contactPhone: text(30)
    .transform(normalizePhone)
    .refine((v) => v === "" || /^\+?\d{7,15}$/.test(v), "Invalid phone number"),
  /** The owner's login: the welcome email goes here, with the link to set the password */
  contactEmail: email,
  lang,
  /** A note in the welcome email */
  message,
});

/**
 * A company that only runs a shop, added by Cleany's super admin with its shop: approved without an application (it
 * offers no cleaning services: no services profile, an agreement without the services' clauses). Its owner (the
 * contact person) gets the welcome email to set the password once the transaction is done (`welcome`). EMAIL_IN_USE ·
 * CR_TAKEN, from the caller's unique violations (see addCompanyRoute).
 */
export async function createShopCompany(tx: Queryable, user: Parameters<typeof addEvent>[1], body: z.infer<typeof shopCompanyBody>) {
  await assertEmailFree(tx, body.contactEmail, null);
  const id = await insertCompany(tx, {
    legal_name: body.legalName,
    name_en: body.nameEn,
    name_ar: body.nameAr,
    cr_number: body.crNumber || null,
    address: body.address,
    city: body.city,
    contact_name: body.contactName,
    contact_title: body.contactTitle,
    contact_phone: body.contactPhone,
    contact_email: body.contactEmail,
    lang: body.lang,
    partner_status: "approved",
    offers_services: false,
  });
  await tx.query(`UPDATE companies SET partner_status_at = now(), applied_at = now(), submitted_at = now() WHERE id = $1`, [id]);
  await addEvent(tx, user, { companyId: id, kind: "added_by_cleany", data: { shop: true } });
  await addEvent(tx, user, { companyId: id, kind: "approved", message: body.message || null });
  const n = companyNotice("approved", { message: body.message || null });
  const withMessage = (l: "en" | "ar") => (n.message ? `${n.body[l]}\n\n${n.message}` : n.body[l]);
  await tx.query(`INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, 'approved', $2, $3, $4, $5, '{}')`, [
    id,
    n.title.en,
    n.title.ar,
    withMessage("en"),
    withMessage("ar"),
  ]);
  const owner = await ownerSetupLink(tx, id);
  return { id, welcome: owner ? () => emailWelcome(owner, body.message || null) : null };
}

/** The unique violations of adding a company: its CR number or its email taken */
export function companyTaken(error: unknown): never {
  if (isUniqueViolation(error)) {
    const detail = String((error as { constraint?: string }).constraint ?? "");
    if (detail.includes("cr")) throw new AppError("CR_TAKEN", "A company with this CR number is already on Cleany");
    throw new AppError("EMAIL_IN_USE", "This email is already used by another company on Cleany");
  }
  throw error;
}
