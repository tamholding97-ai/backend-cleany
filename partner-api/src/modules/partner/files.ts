import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { DOCUMENT_LIMITS } from "@cleany/rules/partners";
import { DOCUMENT_MIME, privateFileHeaders, sniffDocument } from "@cleany/server/files";
import { queryOne, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { MAX_UPLOAD_BYTES, processImage } from "@/lib/images";
import { datedKey, getPrivate, mediaUrl, putObject, putPrivate, storageDriver } from "@/lib/storage";
import { route } from "@/middleware/route";
import { toIso } from "@/utils/validation";
import type { Actor } from "./events";

// The files a company uploads:
//  - private (documents, its agreement's signature, transfer slips): kept as they are in PRIVATE_UPLOADS_DIR,
//    their type read from their first bytes (PDF, JPG, PNG or WebP only), and read back only through
//    GET /api/v1/files/:id (the company's own) and the Dashboard API (Cleany's team);
//  - public pictures (the profile's logo and cover, service photos): resized to WebP like the dashboard's.
// One row per file in `attachments`; a replaced or removed file is marked removed, never deleted.

/** The form of a multipart request (INVALID_REQUEST when it isn't one) */
export async function readForm(req: NextRequest) {
  try {
    return await req.formData();
  } catch {
    throw new AppError("INVALID_REQUEST", "Send the file as multipart/form-data");
  }
}

/** The `file` field of a form: a non-empty file within the size limit */
export function formFile(form: FormData, field = "file", maxBytes = MAX_UPLOAD_BYTES) {
  const file = form.get(field);
  if (!(file instanceof File) || file.size === 0) throw new AppError("FILE_REQUIRED", "Choose the file");
  if (file.size > maxBytes) throw new AppError("FILE_TOO_LARGE", `The file is too big. The limit is ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  return file;
}

export interface AttachmentRow {
  id: string;
  owner_type: string;
  owner_id: string;
  purpose: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  storage: string;
  storage_key: string;
  variants: Record<string, { key: string; width: number; height: number }>;
  company_user_id: string | null;
  created_at: Date;
}

export const ATTACHMENT_COLUMNS = `id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage, storage_key, variants,
  company_user_id, created_at`;

/** Marks the owner's current file for a purpose removed (a single purpose: logo, doc_cr…) */
export function removeCurrent(q: Queryable, ownerType: string, ownerId: string, purpose: string) {
  return q.query(
    `UPDATE attachments SET status = 'removed', removed_at = now() WHERE owner_type = $1 AND owner_id = $2 AND purpose = $3 AND status = 'active'`,
    [ownerType, ownerId, purpose],
  );
}

interface NewFile {
  ownerType: string;
  ownerId: string;
  purpose: string;
  originalName: string;
  /** Who uploaded it (company_user_id: null for an applicant without a login) */
  user: Actor;
}

/** A private file (a document, a slip): checked by its content and kept as it is. Returns its row. */
export async function savePrivateFile(q: Queryable, file: { name: string; body: Buffer }, input: NewFile, folder: string) {
  const type = sniffDocument(file.body);
  if (!type || !DOCUMENT_LIMITS.types.includes(type)) throw new AppError("FILE_NOT_ALLOWED", "Upload a PDF or a picture (JPG, PNG or WebP).");
  const id = randomUUID();
  const key = `${datedKey(folder, id)}.${type}`;
  await putPrivate(key, file.body);
  return insertAttachment(q, { ...input, id, mimeType: DOCUMENT_MIME[type], sizeBytes: file.body.length, storage: "private_local", storageKey: key, variants: {}, width: null, height: null });
}

/** A public picture (a logo, a cover, a service photo): resized to WebP in three widths. Returns its row. */
export async function savePicture(q: Queryable, body: Buffer, input: NewFile, folder: string) {
  const image = await processImage(body);
  const id = randomUUID();
  const base = datedKey(folder, id);
  const variants: AttachmentRow["variants"] = {};
  for (const v of image.variants) {
    const key = `${base}-${v.name}.webp`;
    await putObject(key, v.body);
    variants[v.name] = { key, width: v.width, height: v.height };
  }
  return insertAttachment(q, { ...input, id, mimeType: "image/webp", sizeBytes: body.length, storage: storageDriver(), storageKey: base, variants, width: image.width, height: image.height });
}

async function insertAttachment(
  q: Queryable,
  a: NewFile & { id: string; mimeType: string; sizeBytes: number; storage: string; storageKey: string; variants: AttachmentRow["variants"]; width: number | null; height: number | null },
) {
  const row = await queryOne<AttachmentRow>(
    `INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage, storage_key, variants, company_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     RETURNING ${ATTACHMENT_COLUMNS}`,
    [a.id, a.ownerType, a.ownerId, a.purpose, a.originalName.slice(0, 255), a.mimeType, a.sizeBytes, a.width, a.height, a.storage, a.storageKey, JSON.stringify(a.variants), a.user.id],
    q,
  );
  return row!;
}

/** A public picture's addresses (WebP, about 400 / 900 / 1600 px wide) */
export function presentPicture(row: AttachmentRow | null | undefined) {
  if (!row) return null;
  const url = (name: string) => (row.variants[name] ? mediaUrl(row.variants[name].key) : null);
  return { id: row.id, small: url("small"), medium: url("medium"), large: url("large"), width: row.width, height: row.height };
}
export type Picture = NonNullable<ReturnType<typeof presentPicture>>;

/** A private file as the company's pages list it (opened with GET /api/v1/files/:id) */
export function presentFile(row: AttachmentRow) {
  return { id: row.id, name: row.original_name, mimeType: row.mime_type, sizeBytes: row.size_bytes, createdAt: toIso(row.created_at) };
}

// ---------------------------------------------------------------- reading a private file

/** Whether the attachment is one of the company's own private files */
const OWNED = `
  (a.owner_type = 'company' AND a.owner_id = $2)
  OR (a.owner_type = 'company_agreement' AND EXISTS (SELECT 1 FROM company_agreements g WHERE g.id = a.owner_id AND g.company_id = $2))
  OR (a.owner_type = 'wallet_tx' AND EXISTS (SELECT 1 FROM wallet_tx t WHERE t.id = a.owner_id AND t.company_id = $2))`;

// GET /api/v1/files/:id -> the file (one of the company's documents, its agreement's signature, a transfer slip)
export const fileRoute = route<{ id: string }>(async ({ params, user }) => {
  const row = z.string().uuid().safeParse(params.id).success
    ? await queryOne<AttachmentRow>(
        `SELECT ${ATTACHMENT_COLUMNS} FROM attachments a WHERE a.id = $1 AND a.status = 'active' AND a.storage = 'private_local' AND (${OWNED})`,
        [params.id, user.companyId],
      )
    : null;
  const body = row ? await getPrivate(row.storage_key) : null;
  if (!row || !body) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
  return new NextResponse(new Uint8Array(body), { headers: privateFileHeaders(row.mime_type, row.original_name, body.length) });
});
