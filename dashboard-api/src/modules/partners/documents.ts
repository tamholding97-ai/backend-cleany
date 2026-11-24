import { randomUUID } from "node:crypto";
import { z } from "zod";
import { DOCUMENT_TABS, DOCUMENT_TEXT, documentExpires, documentNotice, EXPIRING_DOCUMENTS, type DocumentTab, type ExpiringDocument } from "@cleany/rules/documents";
import { PARTNER_KIT } from "@cleany/rules/kits";
import { BEFORE_APPROVAL, DOCUMENT_KINDS, DOCUMENT_LIMITS, documentKind, documentPurpose } from "@cleany/rules/partners";
import { checkExpiry, checkLicenceNumber, documentInForce, expiringDocuments, expiryOf, setDocumentDate, setLicenceNumber, todayInQatar } from "@cleany/server/documents";
import { DOCUMENT_MIME, sniffDocument } from "@cleany/server/files";
import { audit } from "@/lib/audit";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { datedKey, putPrivate } from "@/lib/storage";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { addEvent, companyLabel, later, loadCompany, noticeCompany, requireAny } from "./common";

// Cleany Mart step 6: Cleany's team adds a company's documents (its CR certificate, its trade licence, its company
// profile…), for a company it added itself (Cleany Shop -> Shops -> Add shop with a new company) or one that sent
// them another way. A company adds its own while its application can be changed (the Companies API). Private files:
// the team opens them from the company's page.

const MANAGE = ["applications.manage", "shop.add"];
/** Delivery 7: reviewing a renewal, correcting a date (Partners -> Documents, the company's page) */
const REVIEW = ["applications.manage", "companies.manage", "shop.add"];

// POST /api/v1/companies/:id/documents (multipart: kind = cr · trade · profile · license · other; file: a PDF, JPG, PNG or WebP up
//   to 10 MB; expiresOn: the CR certificate's and trade licence's last valid day, YYYY-MM-DD, needed for them; number: the trade
//   licence's, optional) -> 201 { id, kind, name, mimeType, sizeBytes, uploadedBy, createdAt, expiresOn, number }. One CR
//   certificate, trade licence and company profile each (a new one replaces it); 12 at most · FILE_REQUIRED · FILE_TOO_LARGE ·
//   FILE_NOT_ALLOWED · TOO_MANY_FILES · EXPIRY_REQUIRED · EXPIRY_INVALID · EXPIRY_PAST (before 2000) · EXPIRY_TOO_FAR ·
//   NUMBER_INVALID · NUMBER_NOT_TAKEN
export const addDocumentRoute = route<{ id: string }>(async ({ req, params, user }) => {
  requireAny(user, MANAGE);
  const form = await req.formData().catch(() => null);
  if (!form) throw new AppError("INVALID_REQUEST", "Send the file as multipart/form-data");
  const kind = String(form.get("kind") ?? "");
  const spec = PARTNER_KIT.doc_kinds.find((d) => d.k === kind);
  if (!spec) throw new AppError("VALIDATION_ERROR", `kind: ${DOCUMENT_KINDS.join(", ")}`);
  // Delivery 7: the CR certificate and the trade licence come with their date
  const expiresOn = documentExpires(kind) ? checkExpiry(form.get("expiresOn"), "cleany", true) : null;
  // After delivery 8: the trade licence's number (optional)
  const number = checkLicenceNumber(form.get("number"), kind);
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new AppError("FILE_REQUIRED", "Choose the file");
  if (file.size > DOCUMENT_LIMITS.maxMb * 1024 * 1024) throw new AppError("FILE_TOO_LARGE", `The file is too big. The limit is ${DOCUMENT_LIMITS.maxMb} MB.`);
  const body = Buffer.from(await file.arrayBuffer());
  const type = sniffDocument(body);
  if (!type || !DOCUMENT_LIMITS.types.includes(type)) throw new AppError("FILE_NOT_ALLOWED", "Upload a PDF or a picture (JPG, PNG or WebP).");
  const purpose = documentPurpose(kind);
  const name = file.name.slice(0, 255) || `${kind}.${type}`;
  let label = "";
  const saved = await withTransaction(async (tx) => {
    const c = await loadCompany(params.id, tx, true);
    label = companyLabel(c);
    const docs = await queryRows<{ purpose: string }>(
      `SELECT purpose FROM attachments WHERE owner_type = 'company' AND owner_id = $1 AND status = 'active' AND purpose LIKE 'doc\\_%'`,
      [c.id],
      tx,
    );
    const replacing = !spec.multiple && docs.some((d) => d.purpose === purpose);
    if (!replacing && docs.length >= DOCUMENT_LIMITS.maxFiles) throw new AppError("TOO_MANY_FILES", `Up to ${DOCUMENT_LIMITS.maxFiles} documents: remove one first`);
    if (!spec.multiple) {
      await tx.query(
        `UPDATE attachments SET status = 'removed', removed_at = now(), removed_by = $3 WHERE owner_type = 'company' AND owner_id = $1 AND purpose = $2 AND status = 'active'`,
        [c.id, purpose, user.id],
      );
    }
    const id = randomUUID();
    const key = `${datedKey(`companies/${c.id}`, id)}.${type}`;
    await putPrivate(key, body);
    const row = await queryOne<{ id: string; created_at: Date }>(
      `INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, storage, storage_key, variants, created_by)
       VALUES ($1, 'company', $2, $3, $4, $5, $6, 'private_local', $7, '{}', $8) RETURNING id, created_at`,
      [id, c.id, purpose, name, DOCUMENT_MIME[type], body.length, key, user.id],
      tx,
    );
    if (expiresOn) await setDocumentDate(tx, c.id, id, kind as ExpiringDocument, expiresOn);
    if (number) await setLicenceNumber(tx, c.id, id, number);
    await addEvent(tx, user, { companyId: c.id, kind: "document_added", data: { documentId: id, kind, name, ...(expiresOn ? { expiresOn } : {}), ...(number ? { number } : {}) } });
    return row!;
  });
  await audit(req, user.id, {
    action: "company.document_add",
    entityType: "company",
    entityId: params.id,
    summary: `${label}: ${kind} · ${name}${expiresOn ? ` · ${expiresOn}` : ""}${number ? ` · No. ${number}` : ""}`,
  });
  return created({ id: saved.id, kind, name, mimeType: DOCUMENT_MIME[type], sizeBytes: body.length, uploadedBy: user.name || user.email, createdAt: saved.created_at.toISOString(), expiresOn, number });
});

// DELETE /api/v1/companies/:id/documents/:docId -> { id, removed: true } (kept, marked removed) · DOCUMENT_NOT_FOUND
export const removeDocumentRoute = route<{ id: string; docId: string }>(async ({ req, params, user }) => {
  requireAny(user, MANAGE);
  let label = "";
  let kind = "";
  await withTransaction(async (tx) => {
    const c = await loadCompany(params.id, tx, true);
    label = companyLabel(c);
    const doc = /^[0-9a-f-]{36}$/i.test(params.docId)
      ? await queryOne<{ id: string; purpose: string; original_name: string }>(
          `SELECT id, purpose, original_name FROM attachments WHERE id = $1 AND owner_type = 'company' AND owner_id = $2 AND status = 'active' AND purpose LIKE 'doc\\_%'`,
          [params.docId, c.id],
          tx,
        )
      : null;
    if (!doc) throw new AppError("DOCUMENT_NOT_FOUND", "This document doesn't exist");
    kind = documentKind(doc.purpose);
    await tx.query(`UPDATE attachments SET status = 'removed', removed_at = now(), removed_by = $2 WHERE id = $1`, [doc.id, user.id]);
    await addEvent(tx, user, { companyId: c.id, kind: "document_removed", data: { documentId: doc.id, kind, name: doc.original_name } });
  });
  await audit(req, user.id, { action: "company.document_remove", entityType: "company", entityId: params.id, summary: `${label}: ${kind}` });
  return ok({ id: params.docId, removed: true });
});

// ---------------------------------------------------------------- documents that expire (delivery 7)

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const UUID = /^[0-9a-f-]{36}$/i;

export const reviewBody = z
  .object({
    /** approve: it becomes the document in force · reject: the one in force stays, the company sends it again */
    decision: z.enum(["approve", "reject"]),
    /** For the company: why (needed to reject) */
    note: z.preprocess(blank, z.string().trim().max(500).optional()),
    /** approve: the date as the document shows it, when the company's was wrong (YYYY-MM-DD) */
    expiresOn: z.preprocess(blank, z.string().trim().max(20).optional()),
    /** approve, a trade licence: its number as the licence shows it, when the company's was wrong or missing */
    number: z.preprocess(blank, z.string().trim().max(60).optional()),
  })
  .refine((b) => b.decision === "approve" || Boolean(b.note), { message: "Write why, for the company", path: ["note"] });

// POST /api/v1/companies/:id/documents/:docId/review { decision: approve|reject, note?, expiresOn?, number? } -> { companyId,
//   expiring } (approved: the renewal becomes the CR certificate or trade licence in force, with its date and (a trade
//   licence) its number; rejected: the one in force stays and the company reads why. The company is told: its bell and an
//   email.) · RENEWAL_NOT_FOUND (none waiting) · EXPIRY_INVALID · EXPIRY_PAST · EXPIRY_TOO_FAR · NUMBER_INVALID ·
//   NUMBER_NOT_TAKEN
export const reviewRoute = route<{ id: string; docId: string }>(async ({ req, params, user }) => {
  requireAny(user, REVIEW);
  const b = await parseBody(req, reviewBody);
  const corrected = b.decision === "approve" ? checkExpiry(b.expiresOn, "cleany", false) : null;
  let label = "";
  let summary = "";
  let tell: Awaited<ReturnType<typeof noticeCompany>> = null;
  await withTransaction(async (tx) => {
    const c = await loadCompany(params.id, tx, true);
    label = companyLabel(c);
    const r = UUID.test(params.docId)
      ? await queryOne<{ id: string; original_name: string; kind: ExpiringDocument; expires_on: string; licence_no: string | null }>(
          `SELECT a.id, a.original_name, d.kind, to_char(d.expires_on, 'YYYY-MM-DD') AS expires_on, d.licence_no
             FROM attachments a JOIN company_documents d ON d.attachment_id = a.id
            WHERE a.id = $1 AND a.owner_type = 'company' AND a.owner_id = $2 AND a.status = 'active' AND d.status = 'pending'
            FOR UPDATE OF a, d`,
          [params.docId, c.id],
          tx,
        )
      : null;
    if (!r) throw new AppError("RENEWAL_NOT_FOUND", "There's no renewal waiting here: it was reviewed, or sent again");
    const data = { documentId: r.id, kind: r.kind, name: r.original_name };
    if (b.decision === "approve") {
      const expiresOn = corrected ?? r.expires_on;
      const number = b.number !== undefined ? checkLicenceNumber(b.number, r.kind) : r.licence_no;
      // The one in force goes; the renewal takes its place
      await tx.query(
        `UPDATE attachments SET status = 'removed', removed_at = now(), removed_by = $3 WHERE owner_type = 'company' AND owner_id = $1 AND purpose = $2 AND status = 'active'`,
        [c.id, documentPurpose(r.kind), user.id],
      );
      await tx.query(`UPDATE attachments SET purpose = $2 WHERE id = $1`, [r.id, documentPurpose(r.kind)]);
      await tx.query(
        `UPDATE company_documents SET status = 'approved', expires_on = $2::date, licence_no = $4, reviewed_by = $3, reviewed_at = now(), updated_at = now() WHERE attachment_id = $1`,
        [r.id, expiresOn, user.id, number],
      );
      await addEvent(tx, user, {
        companyId: c.id,
        kind: "document_renewed",
        data: { ...data, expiresOn, ...(expiresOn !== r.expires_on ? { sentDate: r.expires_on } : {}), ...(number ? { number } : {}), ...(number !== r.licence_no ? { sentNumber: r.licence_no } : {}) },
      });
      tell = await noticeCompany(tx, c.id, documentNotice("document_renewed", { document: r.kind, expiresOn }), data);
      summary = `${r.kind} renewal approved · ${expiresOn}${number ? ` · No. ${number}` : ""}`;
    } else {
      await tx.query(`UPDATE attachments SET status = 'removed', removed_at = now(), removed_by = $2 WHERE id = $1`, [r.id, user.id]);
      await tx.query(`UPDATE company_documents SET status = 'rejected', review_note = $2, reviewed_by = $3, reviewed_at = now(), updated_at = now() WHERE attachment_id = $1`, [
        r.id,
        b.note,
        user.id,
      ]);
      await addEvent(tx, user, { companyId: c.id, kind: "document_renewal_rejected", message: b.note, data: { ...data, expiresOn: r.expires_on } });
      tell = await noticeCompany(tx, c.id, documentNotice("document_rejected", { document: r.kind, expiresOn: r.expires_on, message: b.note }), data);
      summary = `${r.kind} renewal rejected (${b.note})`;
    }
  });
  later(tell);
  await audit(req, user.id, { action: b.decision === "approve" ? "company.document_renewed" : "company.document_rejected", entityType: "company", entityId: params.id, summary: `${label}: ${summary}` });
  return ok({ companyId: params.id, expiring: await expiringDocuments(db, params.id) });
});

export const dateBody = z.object({
  /** The last valid day, YYYY-MM-DD, as the document shows it (from 2000); null: not known (Date missing) */
  expiresOn: z.string().trim().max(20).nullable(),
});

// PUT /api/v1/companies/:id/documents/:docId/expiry { expiresOn: YYYY-MM-DD | null } -> { id, kind, expiresOn, expiry, daysLeft }
//   (adds or corrects the date of the company's CR certificate or trade licence in force; the reminders follow the new
//   date) · DOCUMENT_NOT_FOUND · EXPIRY_INVALID · EXPIRY_PAST (before 2000) · EXPIRY_TOO_FAR
export const dateRoute = route<{ id: string; docId: string }>(async ({ req, params, user }) => {
  requireAny(user, REVIEW);
  const b = await parseBody(req, dateBody);
  const expiresOn = b.expiresOn === null ? null : checkExpiry(b.expiresOn, "cleany", true);
  let label = "";
  const doc = await withTransaction(async (tx) => {
    const c = await loadCompany(params.id, tx, true);
    label = companyLabel(c);
    const d = await documentInForce(tx, c.id, params.docId);
    if (d.expires_on !== expiresOn) {
      await setDocumentDate(tx, c.id, d.id, d.kind, expiresOn);
      await addEvent(tx, user, { companyId: c.id, kind: "document_date_set", data: { documentId: d.id, kind: d.kind, name: d.original_name, expiresOn, before: d.expires_on } });
    }
    return d;
  });
  await audit(req, user.id, { action: "company.document_date", entityType: "company", entityId: params.id, summary: `${label}: ${doc.kind} · ${doc.expires_on ?? "no date"} -> ${expiresOn ?? "no date"}` });
  return ok({ id: doc.id, kind: doc.kind, ...expiryOf(expiresOn, todayInQatar()) });
});

export const numberBody = z.object({
  /** After delivery 8: the trade licence's number as the licence shows it; null: not known */
  number: z.string().trim().max(60).nullable(),
});

// PUT /api/v1/companies/:id/documents/:docId/number { number | null } -> { id, kind, number } (after delivery 8: adds or
//   corrects the number of the company's trade licence in force) · DOCUMENT_NOT_FOUND · NUMBER_REQUIRED · NUMBER_INVALID ·
//   NUMBER_NOT_TAKEN (the CR certificate: its number is the company's CR number)
export const numberRoute = route<{ id: string; docId: string }>(async ({ req, params, user }) => {
  requireAny(user, REVIEW);
  const b = await parseBody(req, numberBody);
  let label = "";
  let before: string | null = null;
  let number: string | null = null;
  const doc = await withTransaction(async (tx) => {
    const c = await loadCompany(params.id, tx, true);
    label = companyLabel(c);
    const d = await documentInForce(tx, c.id, params.docId);
    if (d.kind !== "trade") throw new AppError("NUMBER_NOT_TAKEN", "Only the trade licence has a number here (the CR number is the company's)");
    number = b.number === null ? null : checkLicenceNumber(b.number, d.kind, true);
    before = d.licence_no;
    if (before !== number) {
      await setLicenceNumber(tx, c.id, d.id, number);
      await addEvent(tx, user, { companyId: c.id, kind: "document_number_set", data: { documentId: d.id, kind: d.kind, name: d.original_name, number, before } });
    }
    return d;
  });
  await audit(req, user.id, { action: "company.document_number", entityType: "company", entityId: params.id, summary: `${label}: trade licence No. ${before ?? "none"} -> ${number ?? "none"}` });
  return ok({ id: doc.id, kind: doc.kind, number });
});

// ---------------------------------------------------------------- Partners -> Documents

/** Where a document belongs: a renewal waits for review; the ones in force go by their date */
const TAB_OF = `CASE WHEN a.purpose LIKE 'renew\\_%' THEN 'review'
                     WHEN d.expires_on IS NULL THEN 'missing'
                     WHEN d.expires_on < $1::date THEN 'expired'
                     WHEN d.expires_on <= $1::date + 30 THEN 'expiring'
                     ELSE 'valid' END`;

const ORDER: Record<DocumentTab, string> = {
  review: "x.created_at",
  expiring: "x.expires_day, x.company_name",
  expired: "x.expires_day, x.company_name",
  missing: "x.company_name, x.kind",
};

export const listQuery = z.object({
  /** review: renewals to review (the oldest first) · expiring: within 30 days (the soonest first) · expired · missing: no date yet */
  tab: z.preprocess(blank, z.enum(DOCUMENT_TABS).default("review")),
  /** cr · trade */
  kind: z.preprocess(blank, z.enum(EXPIRING_DOCUMENTS).optional()),
  /** The company's name, legal name, CR number or ref (after delivery 8: or the trade licence's number) */
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(20)),
});

interface ListRow {
  id: string;
  company_id: string;
  ref: string;
  company_name: string;
  name_ar: string;
  partner_status: string;
  account_status: string;
  kind: ExpiringDocument;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: Date;
  expires_on: string | null;
  licence_no: string | null;
  current_id: string | null;
  current_expires_on: string | null;
}

// GET /api/v1/partners/documents?tab=review|expiring|expired|missing&kind&q&page&pageSize -> { items, counts, total, page,
//   pageSize, today }: the partner companies' CR certificates and trade licences (the companies that can sign in). Each item:
//   { id, kind, label, name, mimeType, sizeBytes, createdAt, expiresOn, expiry, daysLeft, number, company: { id, ref, nameEn, nameAr,
//   partnerStatus, accountStatus }, current } (a renewal's `current`: the one in force, with its date). The file opens with
//   GET /files/{id}; a renewal is reviewed, a date set, on the company's routes. After delivery 8: `number` (the trade
//   licence's), found by the search too.
export const listRoute = route(
  async ({ req }) => {
    const q = parseQuery(req, listQuery);
    const today = todayInQatar();
    const like = q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const base = `
      SELECT a.id, c.id AS company_id, c.ref, c.name_en AS company_name, c.name_ar, c.partner_status, c.account_status,
             regexp_replace(a.purpose, '^(doc|renew)_', '') AS kind, a.original_name, a.mime_type, a.size_bytes, a.created_at,
             to_char(d.expires_on, 'YYYY-MM-DD') AS expires_on, d.licence_no, d.expires_on AS expires_day, ${TAB_OF} AS tab
        FROM attachments a
        JOIN companies c ON c.id = a.owner_id AND c.kind = 'partner' AND c.deleted_at IS NULL AND NOT (c.partner_status = ANY($2::text[]))
        LEFT JOIN company_documents d ON d.attachment_id = a.id
       WHERE a.owner_type = 'company' AND a.status = 'active' AND a.purpose = ANY($3::text[])
         AND ($4::text IS NULL OR regexp_replace(a.purpose, '^(doc|renew)_', '') = $4)
         AND ($5::text IS NULL OR c.name_en ILIKE $5 OR c.name_ar ILIKE $5 OR c.legal_name ILIKE $5 OR c.ref ILIKE $5 OR c.cr_number ILIKE $5 OR d.licence_no ILIKE $5)`;
    const purposes = EXPIRING_DOCUMENTS.flatMap((k) => [`doc_${k}`, `renew_${k}`]);
    const args = [today, [...BEFORE_APPROVAL, "declined"], purposes, q.kind ?? null, like];
    const [rows, counts] = await Promise.all([
      queryRows<ListRow>(
        `WITH x AS (${base})
         SELECT x.*, cur.id AS current_id, to_char(cur.expires_on, 'YYYY-MM-DD') AS current_expires_on
           FROM x
           LEFT JOIN LATERAL (
             SELECT a2.id, d2.expires_on FROM attachments a2 LEFT JOIN company_documents d2 ON d2.attachment_id = a2.id
              WHERE x.tab = 'review' AND a2.owner_type = 'company' AND a2.owner_id = x.company_id AND a2.status = 'active' AND a2.purpose = 'doc_' || x.kind
           ) cur ON true
          WHERE x.tab = $6
          ORDER BY ${ORDER[q.tab]}
          LIMIT $7 OFFSET $8`,
        [...args, q.tab, q.pageSize, (q.page - 1) * q.pageSize],
      ),
      queryRows<{ tab: string; n: number }>(`WITH x AS (${base}) SELECT tab, count(*)::int AS n FROM x GROUP BY tab`, args),
    ]);
    const n = Object.fromEntries(DOCUMENT_TABS.map((t) => [t, counts.find((c) => c.tab === t)?.n ?? 0])) as Record<DocumentTab, number>;
    const items = rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      label: DOCUMENT_TEXT[r.kind],
      name: r.original_name,
      mimeType: r.mime_type,
      sizeBytes: r.size_bytes,
      createdAt: r.created_at.toISOString(),
      ...expiryOf(r.expires_on, today),
      /** After delivery 8: the trade licence's number (null: not given; the CR certificate: always) */
      number: r.licence_no,
      company: { id: r.company_id, ref: r.ref, nameEn: r.company_name, nameAr: r.name_ar || null, partnerStatus: r.partner_status, accountStatus: r.account_status },
      current: q.tab === "review" ? (r.current_id ? { id: r.current_id, ...expiryOf(r.current_expires_on, today) } : null) : undefined,
    }));
    return ok({ items, counts: n, total: n[q.tab], page: q.page, pageSize: q.pageSize, today });
  },
  { permission: "companies.view" },
);
