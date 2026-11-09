import { randomUUID } from "node:crypto";
import { withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { MAX_UPLOAD_BYTES, processImage, type ProcessedImage } from "@/lib/images";
import { mediaUrl, putObject, storageDriver } from "@/lib/storage";
import { requirePermission } from "@/middleware/auth.middleware";
import type { AuthUser } from "@/modules/auth/auth.types";
import { isUuid } from "@/utils/validation";
import { OWNERS } from "./owners";
import {
  countActive,
  findActive,
  insertAttachment,
  listActiveFor,
  markRemoved,
  ownerExists,
  removeCurrentSingle,
  type AttachmentRow,
  type OwnerType,
  type Purpose,
} from "./attachments.repository";

// Pictures (and PDFs where allowed) for the owners in ./owners: who can have which kinds, and the
// permission needed. Pictures are resized to WebP (small 400, medium 900, large 1600 px wide, never
// larger than the upload); files go to storage (lib/storage), one row per file in `attachments`.
// Nothing is deleted: a replaced or removed file is marked removed.

const PDF = "application/pdf";
const DEFAULT_MAX = 10;

export function presentAttachment(row: AttachmentRow) {
  const url = (name: string) => (row.variants[name] ? mediaUrl(row.variants[name].key) : null);
  const isPdf = row.mime_type === PDF;
  return {
    id: row.id,
    purpose: row.purpose,
    /** "image/webp", or "application/pdf" for a menu uploaded as a PDF */
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    width: row.width,
    height: row.height,
    originalName: row.original_name,
    /** The file to open: the PDF, or the largest picture */
    url: isPdf ? mediaUrl(row.storage_key) : url("large") ?? url("medium") ?? url("small"),
    /** WebP: small (400 px wide), medium (900), large (1600); never larger than the upload. null for a PDF */
    urls: isPdf ? null : { small: url("small"), medium: url("medium"), large: url("large") },
  };
}

export type Picture = ReturnType<typeof presentAttachment>;
/** An owner's files by purpose: single ones as one (or null), the others as a list */
export type Pictures = Record<string, Picture | Picture[] | null>;

/** Pictures of many owners at once: ownerId -> { cover, photo, gallery: [...] … }. */
export async function picturesFor(ownerType: OwnerType, ownerIds: string[]) {
  const purposes = OWNERS[ownerType]?.purposes ?? {};
  const empty = () => Object.fromEntries(Object.entries(purposes).map(([p, rule]) => [p, rule.single ? null : []])) as Pictures;
  const rows = await listActiveFor(ownerType, ownerIds);
  const out = new Map<string, Pictures>();
  for (const id of ownerIds) out.set(id, empty());
  for (const row of rows) {
    const entry = out.get(row.owner_id);
    if (!entry) continue;
    const current = entry[row.purpose];
    if (Array.isArray(current)) current.push(presentAttachment(row));
    else entry[row.purpose] = presentAttachment(row);
  }
  return out;
}

export async function uploadAttachment(form: FormData, user: AuthUser) {
  const ownerType = String(form.get("ownerType") ?? "") as OwnerType;
  const ownerId = String(form.get("ownerId") ?? "");
  const purpose = String(form.get("purpose") ?? "") as Purpose;
  const file = form.get("file");
  const owner = Object.hasOwn(OWNERS, ownerType) ? OWNERS[ownerType] : null;
  if (!owner) throw new AppError("VALIDATION_ERROR", `ownerType: ${Object.keys(OWNERS).join(", ")}`);
  const rule = Object.hasOwn(owner.purposes, purpose) ? owner.purposes[purpose] : null;
  if (!rule) throw new AppError("VALIDATION_ERROR", `purpose: ${Object.keys(owner.purposes).join(" or ")}`);
  requirePermission(user, owner.permission);
  if (!isUuid(ownerId) || !(await ownerExists(ownerType, ownerId))) {
    throw new AppError("ATTACHMENT_OWNER_NOT_FOUND", "What this picture is for doesn't exist anymore");
  }
  if (!(file instanceof File) || file.size === 0) throw new AppError("FILE_REQUIRED", rule.pdf ? "Choose the file" : "Choose a picture");
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new AppError("FILE_TOO_LARGE", rule.pdf ? "The file is too big. The limit is 10 MB." : "The picture is too big. The limit is 10 MB.");
  }
  const max = rule.max ?? DEFAULT_MAX;
  if (!rule.single && (await countActive(ownerType, ownerId, purpose)) >= max) {
    throw new AppError("GALLERY_FULL", `Up to ${max} files. Remove one first.`);
  }

  const body = Buffer.from(await file.arrayBuffer());
  // A PDF (where allowed) is checked by its content and kept as it is; everything else is a picture
  const pdf = Boolean(rule.pdf) && body.subarray(0, 5).toString("latin1") === "%PDF-";
  const image = pdf
    ? null
    : await processImage(body).catch((error) => {
        if (rule.pdf && error instanceof AppError && error.code === "FILE_NOT_IMAGE") {
          throw new AppError("FILE_NOT_ALLOWED", "Upload a PDF or a picture (JPG, PNG or WebP).");
        }
        throw error;
      });
  const stored = await storeFile(owner.folder, ownerType, image ?? body);
  const row = await withTransaction(async (tx) => {
    if (rule.single) await removeCurrentSingle(ownerType, ownerId, purpose, user.id, tx);
    return insertAttachment({ ...stored, ownerId, purpose, originalName: file.name.slice(0, 255), sizeBytes: file.size }, user.id, tx);
  });
  return presentAttachment(row!);
}

/** Puts a processed picture (its WebP widths) or a PDF in storage; the attachment row is still to insert. */
async function storeFile(folder: string, ownerType: OwnerType, file: ProcessedImage | Buffer) {
  const id = randomUUID();
  const now = new Date();
  let storageKey = `${folder}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${id}`;
  const variants: AttachmentRow["variants"] = {};
  const pdf = Buffer.isBuffer(file);
  if (pdf) {
    storageKey = `${storageKey}.pdf`;
    await putObject(storageKey, file);
  } else {
    for (const v of file.variants) {
      const key = `${storageKey}-${v.name}.webp`;
      await putObject(key, v.body);
      variants[v.name] = { key, width: v.width, height: v.height };
    }
  }
  return {
    id,
    ownerType,
    mimeType: pdf ? PDF : "image/webp",
    width: pdf ? null : file.width,
    height: pdf ? null : file.height,
    storage: storageDriver(),
    storageKey,
    variants,
  };
}

export async function removeAttachment(id: string, user: AuthUser) {
  const row = isUuid(id) ? await findActive(id) : null;
  if (!row) throw new AppError("ATTACHMENT_NOT_FOUND", "This picture was already removed");
  requirePermission(user, OWNERS[row.owner_type]?.permission ?? "settings.manage");
  await markRemoved(id, user.id);
  return { id, removed: true };
}
