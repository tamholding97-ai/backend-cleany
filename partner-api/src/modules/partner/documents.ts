import { z } from "zod";
import { documentExpires, EXPIRING_DOCUMENTS, renewalPurpose } from "@cleany/rules/documents";
import { DOCUMENT_LIMITS, documentKind, isApplying } from "@cleany/rules/partners";
import { checkExpiry, documentDates, documentInForce, expiringDocuments, expiryOf, setDocumentDate, todayInQatar, type ExpiringEntry } from "@cleany/server/documents";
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

/** The company's entries, with what it can do: send the renewed one (any time), add a missing date */
const withCan = (entries: ExpiringEntry[]) =>
  entries.map((e) => ({ ...e, can: { renew: true, addDate: Boolean(e.current && !e.current.expiresOn) } }));

/** The documents in force (each kind; the CR certificate and the trade licence with their date) */
async function present(rows: AttachmentRow[], today: string) {
  const dates = await documentDates(db, rows.filter((r) => documentExpires(documentKind(r.purpose))).map((r) => r.id));
  return rows.map((r) => {
    const kind = documentKind(r.purpose);
    return { ...presentFile(r), kind, ...(documentExpires(kind) ? expiryOf(dates.get(r.id) ?? null, today) : { expiresOn: null, expiry: null, daysLeft: null }) };
  });
}

async function load(user: AuthUser) {
  const today = todayInQatar();
  const [rows, entries] = await Promise.all([listDocuments(user.companyId), expiringDocuments(db, user.companyId, today)]);
  return { documents: await present(rows, today), expiring: withCan(entries), today };
}

// GET /api/v1/documents -> { documents: [{ id, kind, name, mimeType, sizeBytes, createdAt, expiresOn, expiry, daysLeft }],
//   expiring: [{ kind: cr|trade, current, renewal, can: { renew, addDate } }], today }
//   expiry: missing · expired · expiring (within 30 days, its last day included) · valid (null: a document without a
//   date); renewal: the one sent, pending (Cleany's team reviews it) or rejected (note: why) since the one in force
export const listRoute = route(async ({ user }) => ok(await load(user)));

const kindSchema = z.enum(EXPIRING_DOCUMENTS);

// POST /api/v1/documents/renew (multipart: kind = cr · trade; file: a PDF, JPG, PNG or WebP up to 10 MB; expiresOn:
//   YYYY-MM-DD, after today) -> 201 { documents, expiring, today } (the renewal is pending: Cleany's team reviews it; one sent
//   before it replaces it) · EXPIRY_REQUIRED · EXPIRY_INVALID · EXPIRY_PAST · EXPIRY_TOO_FAR · FILE_REQUIRED ·
//   FILE_TOO_LARGE · FILE_NOT_ALLOWED · APPLYING (still applying: the application takes its documents)
export const renewRoute = route(async ({ req, user }) => {
  if (isApplying(user.partnerStatus)) throw new AppError("APPLYING", "Change your documents in your application");
  const form = await readForm(req);
  const kind = kindSchema.safeParse(String(form.get("kind") ?? ""));
  if (!kind.success) throw new AppError("VALIDATION_ERROR", `kind: ${EXPIRING_DOCUMENTS.join(", ")}`);
  const expiresOn = checkExpiry(form.get("expiresOn"), "company", true)!;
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
    await tx.query(`INSERT INTO company_documents (attachment_id, company_id, kind, expires_on, status) VALUES ($1, $2, $3, $4::date, 'pending')`, [saved.id, user.companyId, kind.data, expiresOn]);
    await addEvent(tx, user, { companyId: user.companyId, kind: "document_renewal_sent", data: { documentId: saved.id, kind: kind.data, name: saved.original_name, expiresOn } });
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
