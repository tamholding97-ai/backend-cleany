import { z } from "zod";
import { documentExpires, EXPIRING_DOCUMENTS, renewalPurpose } from "@cleany/rules/documents";
import { DOCUMENT_LIMITS, documentKind, isApplying } from "@cleany/rules/partners";
import {
  checkExpiry,
  checkLicenceNumber,
  documentDates,
  documentInForce,
  documentNumbers,
  expiringDocuments,
  expiryOf,
  setDocumentDate,
  setLicenceNumber,
  todayInQatar,
  type ExpiringEntry,
} from "@cleany/server/documents";
import { db, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import type { AuthUser } from "@/modules/auth/auth.types";
import { listDocuments } from "./application";
import { addEvent } from "./events";
import { formFile, presentFile, readForm, removeCurrent, savePrivateFile, type AttachmentRow } from "./files";

// Documents & agreement -> Your documents (Cleany Mart, delivery 7, part 2; @cleany/rules/documents). The CR
// certificate and the trade licence carry the last day they're valid: the company is reminded 30 and 7 days before and
// on the day, and sends the renewed one here with its new date. The one in force stays until Cleany's team approves
// the new one; turned down, the company reads why and sends it again. A document sent before the dates came in has
// none ("Date missing"): the company adds it here once (then only Cleany's team corrects it). Owners and managers.
// After delivery 8, the trade licence's number the same way: given with the licence or its renewal, or added once.

/** The company's entries, with what it can do: send the renewed one (any time), add a missing date or licence number */
const withCan = (entries: ExpiringEntry[]) =>
  entries.map((e) => ({
    ...e,
    can: { renew: true, addDate: Boolean(e.current && !e.current.expiresOn), addNumber: Boolean(e.kind === "trade" && e.current && !e.current.number) },
  }));

/** The documents in force (each kind; the CR certificate and the trade licence with their date) */
async function present(rows: AttachmentRow[], today: string) {
  const ids = rows.filter((r) => documentExpires(documentKind(r.purpose))).map((r) => r.id);
  const [dates, numbers] = await Promise.all([documentDates(db, ids), documentNumbers(db, ids)]);
  return rows.map((r) => {
    const kind = documentKind(r.purpose);
    return {
      ...presentFile(r),
      kind,
      ...(documentExpires(kind) ? expiryOf(dates.get(r.id) ?? null, today) : { expiresOn: null, expiry: null, daysLeft: null }),
      /** After delivery 8: the trade licence's number (null: not given, or another kind) */
      number: numbers.get(r.id) ?? null,
    };
  });
}

async function load(user: AuthUser) {
  const today = todayInQatar();
  const [rows, entries] = await Promise.all([listDocuments(user.companyId), expiringDocuments(db, user.companyId, today)]);
  return { documents: await present(rows, today), expiring: withCan(entries), today };
}

// GET /api/v1/documents -> { documents: [{ id, kind, name, mimeType, sizeBytes, createdAt, expiresOn, expiry, daysLeft, number }],
//   expiring: [{ kind: cr|trade, current, renewal, can: { renew, addDate, addNumber } }], today } (number: the trade licence's)
//   expiry: missing · expired · expiring (within 30 days, its last day included) · valid (null: a document without a
//   date); renewal: the one sent, pending (Cleany's team reviews it) or rejected (note: why) since the one in force
export const listRoute = route(async ({ user }) => ok(await load(user)));

const kindSchema = z.enum(EXPIRING_DOCUMENTS);

// POST /api/v1/documents/renew (multipart: kind = cr · trade; file: a PDF, JPG, PNG or WebP up to 10 MB; expiresOn:
//   YYYY-MM-DD, after today; number: the trade licence's, optional, none: the one in force's) -> 201 { documents, expiring,
//   today } (the renewal is pending: Cleany's team reviews it; one sent before it replaces it) · EXPIRY_REQUIRED ·
//   EXPIRY_INVALID · EXPIRY_PAST · EXPIRY_TOO_FAR · NUMBER_INVALID · NUMBER_NOT_TAKEN · FILE_REQUIRED · FILE_TOO_LARGE ·
//   FILE_NOT_ALLOWED · APPLYING (still applying: the application takes its documents)
export const renewRoute = route(async ({ req, user }) => {
  if (isApplying(user.partnerStatus)) throw new AppError("APPLYING", "Change your documents in your application");
  const form = await readForm(req);
  const kind = kindSchema.safeParse(String(form.get("kind") ?? ""));
  if (!kind.success) throw new AppError("VALIDATION_ERROR", `kind: ${EXPIRING_DOCUMENTS.join(", ")}`);
  const expiresOn = checkExpiry(form.get("expiresOn"), "company", true)!;
  const given = checkLicenceNumber(form.get("number"), kind.data);
  const file = formFile(form, "file", DOCUMENT_LIMITS.maxMb * 1024 * 1024);
  const body = Buffer.from(await file.arrayBuffer());
  await withTransaction(async (tx) => {
    await tx.query(`SELECT id FROM companies WHERE id = $1 FOR UPDATE`, [user.companyId]);
    const purpose = renewalPurpose(kind.data);
    // One sent before (still waiting): replaced
    await tx.query(
      `UPDATE company_documents SET status = 'replaced', updated_at = now()
        WHERE status = 'pending' AND attachment_id IN (SELECT id FROM attachments WHERE owner_type = 'company' AND owner_id = $1 AND purpose = $2 AND status = 'active')`,
      [user.companyId, purpose],
    );
    await removeCurrent(tx, "company", user.companyId, purpose);
    const saved = await savePrivateFile(tx, { name: file.name, body }, { ownerType: "company", ownerId: user.companyId, purpose, originalName: file.name, user }, `companies/${user.companyId}`);
    // A trade licence's number: the one given, else the licence in force's (a renewal usually keeps it)
    const number =
      kind.data === "trade"
        ? (given ??
          (
            await tx.query<{ licence_no: string | null }>(
              `SELECT d.licence_no FROM attachments a JOIN company_documents d ON d.attachment_id = a.id
                WHERE a.owner_type = 'company' AND a.owner_id = $1 AND a.purpose = 'doc_trade' AND a.status = 'active'`,
              [user.companyId],
            )
          ).rows[0]?.licence_no ??
          null)
        : null;
    await tx.query(`INSERT INTO company_documents (attachment_id, company_id, kind, expires_on, status, licence_no) VALUES ($1, $2, $3, $4::date, 'pending', $5)`, [
      saved.id,
      user.companyId,
      kind.data,
      expiresOn,
      number,
    ]);
    await addEvent(tx, user, {
      companyId: user.companyId,
      kind: "document_renewal_sent",
      data: { documentId: saved.id, kind: kind.data, name: saved.original_name, expiresOn, ...(number ? { number } : {}) },
    });
  });
  return created(await load(user));
});

export const dateBody = z.object({ expiresOn: z.string().trim().max(20) });

// PUT /api/v1/documents/:id/expiry { expiresOn: YYYY-MM-DD, after today } -> { documents, expiring, today } (the date of a
//   CR certificate or trade licence in force that has none; once given, Cleany's team corrects it) · DOCUMENT_NOT_FOUND
//   · EXPIRY_SET · EXPIRY_INVALID · EXPIRY_PAST · EXPIRY_TOO_FAR
export const dateRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, dateBody);
  const expiresOn = checkExpiry(b.expiresOn, "company", true)!;
  await withTransaction(async (tx) => {
    const doc = await documentInForce(tx, user.companyId, params.id);
    if (doc.expires_on) throw new AppError("EXPIRY_SET", "This document has its date: send the renewed one, or ask Cleany's team to correct it");
    await setDocumentDate(tx, user.companyId, doc.id, doc.kind, expiresOn);
    await addEvent(tx, user, { companyId: user.companyId, kind: "document_date_set", data: { documentId: doc.id, kind: doc.kind, name: doc.original_name, expiresOn } });
  });
  return ok(await load(user));
});

export const numberBody = z.object({ number: z.string().trim().max(60) });

// PUT /api/v1/documents/:id/number { number } -> { documents, expiring, today } (after delivery 8: the number of the trade
//   licence in force that has none; once given, Cleany's team corrects it) · DOCUMENT_NOT_FOUND · NUMBER_SET ·
//   NUMBER_REQUIRED · NUMBER_INVALID · NUMBER_NOT_TAKEN (the CR certificate: its number is the company's CR number)
export const numberRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await parseBody(req, numberBody);
  await withTransaction(async (tx) => {
    const doc = await documentInForce(tx, user.companyId, params.id);
    const number = checkLicenceNumber(b.number, doc.kind, true)!;
    if (doc.licence_no) throw new AppError("NUMBER_SET", "This licence has its number: ask Cleany's team to correct it");
    await setLicenceNumber(tx, user.companyId, doc.id, number);
    await addEvent(tx, user, { companyId: user.companyId, kind: "document_number_set", data: { documentId: doc.id, kind: doc.kind, name: doc.original_name, number } });
  });
  return ok(await load(user));
});
