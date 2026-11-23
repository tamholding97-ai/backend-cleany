import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { z } from "zod";
import { pdfHeaders } from "@cleany/server/agreement-pdf";
import {
  agreementDocument,
  agreementUpdate,
  canMove,
  companyNotice,
  formatIban,
  isQatarIban,
  isSwift,
  normalizeIban,
  type AgreementDocument,
  type AgreementTerms,
} from "@cleany/rules/partners";
import { PARTNER_KIT } from "@cleany/rules/kits";
import { toNumber } from "@cleany/rules/money";
import { agreementParts } from "@cleany/server/agreement-parts";
import { agreementAttachment, signedAgreementPdf } from "@/lib/agreement-pdf";
import { db, queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import type { AuthUser } from "@/modules/auth/auth.types";
import { toIso } from "@/utils/validation";
import { addEvent } from "./events";
import { assertPartner, loadCompany, wrongStep, type CompanyRow } from "./company";
import { ATTACHMENT_COLUMNS, savePrivateFile, type AttachmentRow } from "./files";
import { emailTeam, later, noticeCompany } from "./notify";

// The Cleany Partnership Agreement, signed online by the company (Documents & agreement). Cleany's team sends it
// with the company's terms; the company reads it, fills in the signatory, company and bank details (a Qatari
// IBAN) and signs with a finger or a mouse. What it signed is kept as it was, with a fingerprint (SHA-256) of the
// text, the details and the signature, who signed, when and from where. Cleany's team then verifies it, or asks
// for corrections (the company signs again).

interface AgreementRow {
  id: string;
  version: number;
  status: "sent" | "signed" | "corrections" | "verified" | "void";
  commission_pct: string;
  settlement_days: number;
  notice_days: number;
  term_months: number;
  start_date: string;
  message: string | null;
  sent_at: Date;
  signatory_name: string | null;
  signatory_title: string | null;
  legal_name: string | null;
  cr_number: string | null;
  address: string | null;
  bank_name: string | null;
  account_name: string | null;
  iban: string | null;
  swift: string | null;
  document: AgreementDocument | null;
  signed_at: Date | null;
  signed_by_name: string | null;
  corrections_note: string | null;
  corrections_at: Date | null;
  verified_at: Date | null;
}

const AGREEMENT_SELECT = `
  SELECT g.id, g.version, g.status, g.commission_pct, g.settlement_days, g.notice_days, g.term_months, to_char(g.start_date, 'YYYY-MM-DD') AS start_date,
         g.message, g.sent_at, g.signatory_name, g.signatory_title, g.legal_name, g.cr_number, g.address, g.bank_name, g.account_name, g.iban, g.swift,
         g.document, g.signed_at, u.name AS signed_by_name, g.corrections_note, g.corrections_at, g.verified_at
    FROM company_agreements g
    LEFT JOIN company_users u ON u.id = g.signed_by`;

const termsOf = (g: AgreementRow): AgreementTerms => ({
  commissionPct: toNumber(g.commission_pct) ?? 0,
  settlementDays: g.settlement_days,
  noticeDays: g.notice_days,
  termMonths: g.term_months,
  startDate: g.start_date,
});

/** Today in Qatar: "2026-11-10" */
export const qatarToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Qatar" });

/** The company's address for the agreement: its street address and city, as the application gave them */
const companyAddress = (c: CompanyRow) => {
  const city = PARTNER_KIT.cities.find((x) => x.k === c.city);
  return [c.address.trim(), city && city.k !== "other" ? city.en : ""].filter(Boolean).join(", ");
};

/**
 * The agreement's text for this company: as it was signed, or (before that) with today's details. Mart step 6: its
 * services (none for a company that only runs a shop) and, when it runs a shop, the Cleany Mart annex (only ever in
 * what it signs: a copy kept without its text has none).
 */
async function documentFor(g: AgreementRow, c: CompanyRow, q?: Queryable) {
  if (g.document) return g.document;
  const parts = await agreementParts(q ?? db, c.id);
  return agreementDocument({
    terms: termsOf(g),
    party: { legalName: g.legal_name ?? c.legal_name, crNumber: g.cr_number ?? c.cr_number ?? "", address: g.address ?? companyAddress(c) },
    services: parts.services,
    areas: parts.areas,
    shops: g.status === "verified" ? [] : parts.shops,
    date: g.signed_at ? g.signed_at.toLocaleDateString("en-CA", { timeZone: "Asia/Qatar" }) : qatarToday(),
  });
}

async function signatureOf(agreementId: string, q?: Queryable) {
  return queryOne<AttachmentRow>(
    `SELECT ${ATTACHMENT_COLUMNS} FROM attachments WHERE owner_type = 'company_agreement' AND owner_id = $1 AND purpose = 'signature' AND status = 'active'`,
    [agreementId],
    q,
  );
}

async function loadAgreement(user: AuthUser) {
  const c = await loadCompany(user.companyId);
  const rows = await queryRows<AgreementRow>(`${AGREEMENT_SELECT} WHERE g.company_id = $1 ORDER BY g.sent_at DESC`, [c.id]);
  // The one in progress, else the one in force, else the latest
  const current = rows.find((r) => ["sent", "signed", "corrections"].includes(r.status)) ?? rows.find((r) => r.status === "verified") ?? null;
  const signature = current ? await signatureOf(current.id) : null;
  const update = agreementUpdate(c.partner_status);
  return {
    partnerStatus: c.partner_status,
    agreement: current
      ? {
          id: current.id,
          /** sent: to sign · signed: with Cleany to verify · corrections: sign again · verified: in force */
          status: current.status,
          version: current.version,
          terms: termsOf(current),
          /** Cleany's message with the agreement */
          message: current.message,
          sentAt: toIso(current.sent_at),
          /** What the company filled in (before signing: its application's details, to check) */
          details: {
            signatoryName: current.signatory_name ?? c.contact_name,
            signatoryTitle: current.signatory_title ?? c.contact_title,
            legalName: current.legal_name ?? c.legal_name,
            crNumber: current.cr_number ?? c.cr_number ?? "",
            address: current.address ?? companyAddress(c),
            bankName: current.bank_name ?? "",
            accountName: current.account_name ?? c.legal_name,
            iban: current.iban ? formatIban(current.iban) : "",
            swift: current.swift ?? "",
          },
          document: await documentFor(current, c),
          signedAt: toIso(current.signed_at),
          signedBy: current.signed_by_name,
          verifiedAt: toIso(current.verified_at),
          corrections: current.status === "corrections" ? { note: current.corrections_note, at: toIso(current.corrections_at) } : null,
          /** The signature's picture (GET /api/v1/files/:id) */
          signature: signature ? { id: signature.id } : null,
          canSign: (current.status === "sent" || current.status === "corrections") && (canMove("sign", c.partner_status) || update),
          /** Mart step 6: an updated agreement (the Cleany Mart annex, new terms); the one in force stays until Cleany verifies this one */
          update: update && current.status !== "verified",
        }
      : null,
    /** Earlier agreements (replaced, or no longer in force) */
    history: rows
      .filter((r) => r !== current)
      .map((r) => ({ id: r.id, status: r.status, terms: termsOf(r), sentAt: toIso(r.sent_at), signedAt: toIso(r.signed_at), verifiedAt: toIso(r.verified_at) })),
  };
}

// GET /api/v1/agreement -> { partnerStatus, agreement: { status, terms, details, document, canSign… } | null, history }
export const getRoute = route(async ({ user }) => ok(await loadAgreement(user)), { empty: { agreement: null, history: [] } });

// ---------------------------------------------------------------- signing it

const text = (min: number, max: number, what: string) => z.string().trim().min(min, `${what} is required`).max(max);
const signBody = z.object({
  signatoryName: text(2, 100, "The signatory's name"),
  signatoryTitle: text(2, 80, "The signatory's position"),
  legalName: text(2, 160, "The company's legal name"),
  crNumber: z.string().trim().regex(/^[0-9]{3,12}(\/[0-9]{1,4})?$/, "Invalid CR number"),
  address: text(5, 300, "The company's address"),
  bankName: text(2, 100, "The bank"),
  accountName: text(2, 160, "The account name"),
  iban: z.string().trim().max(40),
  swift: z.string().trim().max(20).optional().default(""),
  /** The drawn signature: a PNG as a data URL */
  signature: z.string().max(600_000),
  accept: z.literal(true, { errorMap: () => ({ message: "Agree to the agreement to sign it" }) }),
});

/** The drawn signature, checked: a PNG of a sensible size */
async function readSignature(dataUrl: string) {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  const body = match ? Buffer.from(match[1], "base64") : null;
  if (!body || body.length < 100 || body.length > 400_000) throw new AppError("SIGNATURE_INVALID", "Sign in the box first");
  const meta = await sharp(body)
    .metadata()
    .catch(() => null);
  if (meta?.format !== "png" || !meta.width || !meta.height || meta.width < 100 || meta.height < 40 || meta.width > 4000 || meta.height > 2000) {
    throw new AppError("SIGNATURE_INVALID", "Sign in the box first");
  }
  return body;
}

// POST /api/v1/agreement/sign { signatoryName, signatoryTitle, legalName, crNumber, address, bankName, accountName, iban, swift?,
//   signature (PNG data URL), accept: true } -> the agreement (signed: Cleany's team verifies it). Mart step 6: an updated
//   agreement is signed the same way; the company's status stays and the one in force stays until Cleany verifies it.
export const signRoute = route(async ({ req, user, ip, userAgent }) => {
  const body = await parseBody(req, signBody, { iban: "IBAN_INVALID", crNumber: "CR_INVALID", accept: "CONSENT_REQUIRED" });
  const iban = normalizeIban(body.iban);
  if (!isQatarIban(iban)) throw new AppError("IBAN_INVALID", "Check the IBAN: a Qatari IBAN has 29 characters and starts with QA");
  const swift = body.swift.toUpperCase();
  if (swift && !isSwift(swift)) throw new AppError("SWIFT_INVALID", "Check the SWIFT code: 8 or 11 letters and digits");
  const png = await readSignature(body.signature);

  const out = await withTransaction(async (tx) => {
    const c = await loadCompany(user.companyId, tx, true);
    assertPartner(c);
    const g = await queryOne<AgreementRow>(`${AGREEMENT_SELECT} WHERE g.company_id = $1 AND g.status IN ('sent', 'corrections') FOR UPDATE OF g`, [c.id], tx);
    if (!g) throw new AppError("AGREEMENT_NOT_FOUND", "There's no agreement to sign");
    const update = agreementUpdate(c.partner_status);
    if (!canMove("sign", c.partner_status) && !update) throw wrongStep();

    const day = qatarToday();
    const parts = await agreementParts(tx, c.id);
    const document = agreementDocument({
      terms: termsOf(g),
      party: { legalName: body.legalName, crNumber: body.crNumber, address: body.address },
      services: parts.services,
      areas: parts.areas,
      shops: parts.shops,
      date: day,
    });
    const details = {
      signatoryName: body.signatoryName,
      signatoryTitle: body.signatoryTitle,
      legalName: body.legalName,
      crNumber: body.crNumber,
      address: body.address,
      bankName: body.bankName,
      accountName: body.accountName,
      iban,
      swift: swift || null,
    };
    // The fingerprint of what was signed: the text, the details and the signature
    const sha = (v: string | Buffer) => createHash("sha256").update(v).digest("hex");
    const hash = sha(JSON.stringify({ document, details, terms: termsOf(g), signature: sha(png), day }));

    // A new signature replaces the one that needed corrections
    await tx.query(`UPDATE attachments SET status = 'removed', removed_at = now() WHERE owner_type = 'company_agreement' AND owner_id = $1 AND purpose = 'signature' AND status = 'active'`, [g.id]);
    await savePrivateFile(tx, { name: "signature.png", body: png }, { ownerType: "company_agreement", ownerId: g.id, purpose: "signature", originalName: "signature.png", user }, `companies/${c.id}/agreements`);
    await tx.query(
      `UPDATE company_agreements
          SET status = 'signed', signatory_name = $2, signatory_title = $3, legal_name = $4, cr_number = $5, address = $6, bank_name = $7,
              account_name = $8, iban = $9, swift = $10, document = $11, document_hash = $12, signed_by = $13, signed_at = now(), signed_ip = $14,
              signed_user_agent = $15, review_started_at = NULL
        WHERE id = $1`,
      [g.id, details.signatoryName, details.signatoryTitle, details.legalName, details.crNumber, details.address, details.bankName, details.accountName,
        details.iban, details.swift, JSON.stringify(document), hash, user.id, ip, userAgent?.slice(0, 500) ?? null],
    );
    if (!update) await tx.query(`UPDATE companies SET partner_status = 'contract_submitted', partner_status_at = now() WHERE id = $1`, [c.id]);
    await addEvent(tx, user, {
      companyId: c.id,
      kind: "agreement_signed",
      data: { agreementId: g.id, signatory: details.signatoryName, again: g.status === "corrections", ...(update ? { update: true } : {}) },
    });
    // The company's copy of what it signed goes with its email
    const email = await noticeCompany(tx, c.id, companyNotice("agreement_signed"), { agreementId: g.id }, agreementAttachment(g.id));
    return { c, email };
  });
  later(out.email, () => emailTeam("agreement_signed", { companyId: out.c.id, company: out.c.name_en || out.c.legal_name, ref: out.c.ref }));
  return ok(await loadAgreement(user));
});

// ---------------------------------------------------------------- the signed copy

// GET /api/v1/agreement/pdf?id= -> the signed agreement as a PDF (the current one, or one of the company's earlier ones)
export const pdfRoute = route(async ({ req, user }) => {
  const id = req.nextUrl.searchParams.get("id");
  const one = Boolean(id && /^[0-9a-f-]{36}$/i.test(id));
  const g = await queryOne<{ id: string }>(
    one
      ? `SELECT id FROM company_agreements WHERE id = $2 AND company_id = $1 AND signed_at IS NOT NULL`
      : `SELECT id FROM company_agreements WHERE company_id = $1 AND signed_at IS NOT NULL
          ORDER BY (status IN ('signed', 'corrections', 'verified')) DESC, signed_at DESC LIMIT 1`,
    one ? [user.companyId, id] : [user.companyId],
  );
  if (!g) throw new AppError("AGREEMENT_NOT_SIGNED", "There's no signed agreement yet");
  const pdf = await signedAgreementPdf(g.id);
  return new NextResponse(new Uint8Array(pdf.body), { headers: pdfHeaders(pdf.filename, pdf.body.length) });
});
