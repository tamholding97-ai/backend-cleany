import { randomUUID } from "node:crypto";
import { PARTNER_KIT } from "@cleany/rules/kits";
import { DOCUMENT_KINDS, DOCUMENT_LIMITS, documentKind, documentPurpose } from "@cleany/rules/partners";
import { DOCUMENT_MIME, sniffDocument } from "@cleany/server/files";
import { audit } from "@/lib/audit";
import { queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { datedKey, putPrivate } from "@/lib/storage";
import { route } from "@/middleware/route";
import { addEvent, companyLabel, loadCompany, requireAny } from "./common";

// Cleany Mart step 6: Cleany's team adds a company's documents (its CR certificate, its trade licence, its company
// profile…), for a company it added itself (Cleany Shop -> Shops -> Add shop with a new company) or one that sent
// them another way. A company adds its own while its application can be changed (the Companies API). Private files:
// the team opens them from the company's page.

const MANAGE = ["applications.manage", "shop.add"];

// POST /api/v1/companies/:id/documents (multipart: kind = cr · trade · profile · license · other; file: a PDF, JPG, PNG or WebP up
//   to 10 MB) -> 201 { id, kind, name, mimeType, sizeBytes, uploadedBy, createdAt }. One CR certificate, trade licence and company
//   profile each (a new one replaces it); 12 at most · FILE_REQUIRED · FILE_TOO_LARGE · FILE_NOT_ALLOWED · TOO_MANY_FILES
export const addDocumentRoute = route<{ id: string }>(async ({ req, params, user }) => {
  requireAny(user, MANAGE);
  const form = await req.formData().catch(() => null);
  if (!form) throw new AppError("INVALID_REQUEST", "Send the file as multipart/form-data");
  const kind = String(form.get("kind") ?? "");
  const spec = PARTNER_KIT.doc_kinds.find((d) => d.k === kind);
  if (!spec) throw new AppError("VALIDATION_ERROR", `kind: ${DOCUMENT_KINDS.join(", ")}`);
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
    await addEvent(tx, user, { companyId: c.id, kind: "document_added", data: { documentId: id, kind, name } });
    return row!;
  });
  await audit(req, user.id, { action: "company.document_add", entityType: "company", entityId: params.id, summary: `${label}: ${kind} · ${name}` });
  return created({ id: saved.id, kind, name, mimeType: DOCUMENT_MIME[type], sizeBytes: body.length, uploadedBy: user.name || user.email, createdAt: saved.created_at.toISOString() });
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
