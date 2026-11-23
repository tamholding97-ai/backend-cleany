import { randomUUID } from "node:crypto";
import { BOOKING_KIT } from "@cleany/rules/kits";
import type { Queryable } from "./db";
import { AppError } from "./errors";
import { processImage } from "./images";
import { datedKey } from "./storage";

// The photos and videos a customer sends with a booking request (step 5 of the booking form: up to 6 files, a picture
// up to 10 MB, a video up to 40 MB, 100 MB in all: BOOKING_KIT.limits), and the team's photos of the job (the site
// visit's inspection, and when finishing the work: up to 4 each). Kept private (the `attachments` table, owner_type
// 'booking', purpose 'customer_file', 'inspection_photo' or 'finish_photo'): the customer sees them on the booking, the
// company on the order, its team member on the job,
// Cleany's team in the dashboard. Pictures are cleaned and resized to WebP; videos are kept as sent. A shop order's
// delivery photos are kept the same way (owner_type 'shop_order', purpose 'delivery_photo'), and a return's photos of
// the problem (Mart delivery 7: owner_type 'shop_return', purpose 'return_photo').

const MB = 1024 * 1024;
const L = BOOKING_KIT.limits as unknown as { files: number; image_mb: number; total_mb: number };
/** Photos only (decided 15 November: customers no longer send videos; the earlier ones still open) */
export const BOOKING_FILE_LIMITS = { files: L.files, imageBytes: L.image_mb * MB, totalBytes: L.total_mb * MB };

/** Until the work starts: after that, a photo of the problem helps nobody */
const OPEN = ["received", "reviewing", "visit_approval", "visit_approved", "visit_scheduled", "inspected", "quote_sent", "quote_accepted", "confirmed", "assigned"];
export const canAddBookingFiles = (status: string) => OPEN.includes(status);

export interface BookingFile {
  id: string;
  /** image (WebP) · video (as sent: MP4, MOV or WebM) */
  kind: "image" | "video";
  name: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  createdAt: string;
}

/** A video's type from its first bytes (not its name): MP4 / M4V and MOV (an `ftyp` box), WebM (EBML) */
export function videoType(body: Buffer): string | null {
  if (body.length >= 12 && body.subarray(4, 8).toString("latin1") === "ftyp") return body.subarray(8, 10).toString("latin1") === "qt" ? "video/quicktime" : "video/mp4";
  if (body.length >= 4 && body[0] === 0x1a && body[1] === 0x45 && body[2] === 0xdf && body[3] === 0xa3) return "video/webm";
  return null;
}

/**
 * What a booking's file is: the customer's (with the request) or the team's (the inspection, the finished work); a shop
 * order's: the photos when it's delivered; a return's: the customer's photos of the problem
 */
export type BookingFilePurpose = "customer_file" | "inspection_photo" | "finish_photo" | "delivery_photo" | "return_photo";
/** Whose files: a booking's, a Cleany Shop order's or a return's */
export type FileOwner = "booking" | "shop_order" | "shop_return";
const FOLDER: Record<FileOwner, string> = { booking: "bookings", shop_order: "shop-orders", shop_return: "shop-returns" };

/** The booking's (or shop order's) files of one kind (the customer's by default), in the order sent */
export async function listBookingFiles(q: Queryable, bookingId: string, purpose: BookingFilePurpose = "customer_file", owner: FileOwner = "booking"): Promise<BookingFile[]> {
  const rows = (
    await q.query<{ id: string; original_name: string; mime_type: string; size_bytes: number; width: number | null; height: number | null; created_at: Date }>(
      `SELECT id, original_name, mime_type, size_bytes, width, height, created_at FROM attachments
        WHERE owner_type = $3 AND owner_id = $1 AND purpose = $2 AND status = 'active' ORDER BY sort_order, created_at`,
      [bookingId, purpose, owner],
    )
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    kind: r.mime_type.startsWith("video/") ? "video" : "image",
    name: r.original_name,
    mimeType: r.mime_type,
    sizeBytes: r.size_bytes,
    width: r.width,
    height: r.height,
    createdAt: r.created_at.toISOString(),
  }));
}

/** One of the booking's (or shop order's) files, to send back (FILE_NOT_FOUND when it isn't this one's) */
export async function bookingFileFor(q: Queryable, bookingId: string, fileId: string, owner: FileOwner = "booking") {
  const r = /^[0-9a-f-]{36}$/i.test(fileId)
    ? (
        await q.query<{ storage_key: string; mime_type: string; original_name: string }>(
          `SELECT storage_key, mime_type, original_name FROM attachments WHERE id = $1 AND owner_type = $3 AND owner_id = $2 AND status = 'active'`,
          [fileId, bookingId, owner],
        )
      ).rows[0]
    : null;
  if (!r) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
  return r;
}

/** The file as an HTTP answer (private: never cached by a shared cache) */
export function fileResponse(file: { mime_type: string; original_name: string }, body: Buffer) {
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": file.mime_type,
      "Content-Length": String(body.length),
      "Content-Disposition": `inline; filename="${file.original_name.replace(/[^\w.-]/g, "_")}"`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}

/**
 * Adds photos to a booking: each checked by its content, within the limits counting the ones already there.
 * TOO_MANY_FILES · FILE_TOO_LARGE (a photo) · FILES_TOO_LARGE (the total) · MEDIA_NOT_ALLOWED (not a photo: a video too).
 */
export async function addBookingFiles(
  q: Queryable,
  bookingId: string,
  files: { name: string; body: Buffer }[],
  putPrivate: (key: string, body: Buffer) => Promise<unknown>,
) {
  const have = (
    await q.query<{ n: number; bytes: string | null }>(
      `SELECT count(*)::int AS n, sum(size_bytes) AS bytes FROM attachments WHERE owner_type = 'booking' AND owner_id = $1 AND purpose = 'customer_file' AND status = 'active'`,
      [bookingId],
    )
  ).rows[0];
  if (!files.length) throw new AppError("VALIDATION_ERROR", "files: send at least one file");
  if (have.n + files.length > BOOKING_FILE_LIMITS.files) throw new AppError("TOO_MANY_FILES", `Up to ${BOOKING_FILE_LIMITS.files} photos for a booking`);
  let total = Number(have.bytes ?? 0);
  // Check them all first, so a bad one saves none
  const ready: { mime: string; name: string; body: Buffer; width: number | null; height: number | null }[] = [];
  for (const f of files) {
    if (videoType(f.body)) throw new AppError("MEDIA_NOT_ALLOWED", "Send photos (JPG, PNG or WebP): videos aren't taken any more");
    if (f.body.length > BOOKING_FILE_LIMITS.imageBytes) throw new AppError("FILE_TOO_LARGE", `A photo can be up to ${L.image_mb} MB`);
    let image;
    try {
      image = await processImage(f.body);
    } catch {
      // iPhone HEIC photos (HEVC) can't be decoded here: the apps send them as JPEG
      throw new AppError("MEDIA_NOT_ALLOWED", "Send photos (JPG, PNG or WebP)");
    }
    const best = image.variants.find((v) => v.name === "large") ?? image.variants[image.variants.length - 1];
    ready.push({ mime: "image/webp", name: f.name.replace(/\.[^.]+$/, "") + ".webp", body: best.body, width: best.width, height: best.height });
    total += ready[ready.length - 1].body.length;
    if (total > BOOKING_FILE_LIMITS.totalBytes) throw new AppError("FILES_TOO_LARGE", `Up to ${L.total_mb} MB of photos for a booking`);
  }
  for (const [i, f] of ready.entries()) {
    const id = randomUUID();
    const ext = f.mime === "image/webp" ? "webp" : f.mime === "video/webm" ? "webm" : f.mime === "video/quicktime" ? "mov" : "mp4";
    const key = `${datedKey("bookings", id)}.${ext}`;
    await putPrivate(key, f.body);
    await q.query(
      `INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage, storage_key, variants, sort_order)
       VALUES ($1, 'booking', $2, 'customer_file', $3, $4, $5, $6, $7, 'private_local', $8, '{}', $9)`,
      [id, bookingId, (f.name || `file-${have.n + i + 1}.${ext}`).slice(0, 200), f.mime, f.body.length, f.width, f.height, key, have.n + i],
    );
  }
  return listBookingFiles(q, bookingId);
}

// ---------------------------------------------------------------- the team's photos of the job

/** Up to 4 photos with the site visit's inspection, and up to 4 when finishing the work, 10 MB each (pictures only) */
export const JOB_PHOTO_LIMITS = { photos: 4, imageBytes: L.image_mb * MB };

/**
 * The photos a team member takes at a step (the inspection, finishing; a shop order's delivery): checked and saved; none
 * is saved when one is refused. TOO_MANY_PHOTOS · FILE_TOO_LARGE · FILE_NOT_ALLOWED (not a JPG, PNG or WebP picture).
 */
export async function addJobPhotos(
  q: Queryable,
  bookingId: string,
  purpose: Exclude<BookingFilePurpose, "customer_file">,
  files: { name: string; body: Buffer }[],
  putPrivate: (key: string, body: Buffer) => Promise<unknown>,
  owner: FileOwner = "booking",
) {
  if (!files.length) return [];
  const have = (await q.query<{ n: number }>(`SELECT count(*)::int AS n FROM attachments WHERE owner_type = $3 AND owner_id = $1 AND purpose = $2 AND status = 'active'`, [bookingId, purpose, owner])).rows[0].n;
  if (have + files.length > JOB_PHOTO_LIMITS.photos) throw new AppError("TOO_MANY_PHOTOS", `Up to ${JOB_PHOTO_LIMITS.photos} photos`);
  const ready: { name: string; body: Buffer; width: number; height: number }[] = [];
  for (const f of files) {
    if (f.body.length > JOB_PHOTO_LIMITS.imageBytes) throw new AppError("FILE_TOO_LARGE", `A photo can be up to ${L.image_mb} MB`);
    let image;
    try {
      image = await processImage(f.body);
    } catch {
      throw new AppError("FILE_NOT_ALLOWED", "Send photos (JPG, PNG or WebP)");
    }
    const best = image.variants.find((v) => v.name === "large") ?? image.variants[image.variants.length - 1];
    ready.push({ name: f.name.replace(/\.[^.]+$/, "") + ".webp", body: best.body, width: best.width, height: best.height });
  }
  for (const [i, f] of ready.entries()) {
    const id = randomUUID();
    const key = `${datedKey(FOLDER[owner], id)}.webp`;
    await putPrivate(key, f.body);
    await q.query(
      `INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage, storage_key, variants, sort_order)
       VALUES ($1, $10, $2, $3, $4, 'image/webp', $5, $6, $7, 'private_local', $8, '{}', $9)`,
      [id, bookingId, purpose, (f.name || `photo-${have + i + 1}.webp`).slice(0, 200), f.body.length, f.width, f.height, key, have + i, owner],
    );
  }
  return listBookingFiles(q, bookingId, purpose, owner);
}

/** A multipart request's text fields and its pictures (`photos`), or null when it isn't multipart (a JSON body) */
export async function readStepForm(req: Request): Promise<{ fields: Record<string, string>; photos: { name: string; body: Buffer }[] } | null> {
  if (!(req.headers.get("content-type") ?? "").includes("multipart/form-data")) return null;
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new AppError("INVALID_REQUEST", "Send the step as multipart/form-data (its fields and `photos`) or as JSON");
  }
  const fields: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") fields[k] = v;
  type Upload = { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> };
  const files = form.getAll("photos").flatMap((f) => (typeof f === "string" ? [] : [f as unknown as Upload])).filter((f) => f.size > 0);
  if (files.length > JOB_PHOTO_LIMITS.photos) throw new AppError("TOO_MANY_PHOTOS", `Up to ${JOB_PHOTO_LIMITS.photos} photos`);
  if (files.some((f) => f.size > JOB_PHOTO_LIMITS.imageBytes)) throw new AppError("FILE_TOO_LARGE", `A photo can be up to ${L.image_mb} MB`);
  return { fields, photos: await Promise.all(files.map(async (f) => ({ name: f.name, body: Buffer.from(await f.arrayBuffer()) }))) };
}
