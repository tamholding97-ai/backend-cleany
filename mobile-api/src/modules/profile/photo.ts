import { randomUUID } from "node:crypto";
import { fileResponse } from "@cleany/server/booking-files";
import { MAX_UPLOAD_BYTES, squarePicture } from "@cleany/server/images";
import { queryOne, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { datedKey, getPrivate, putPrivate } from "@/lib/storage";
import { route } from "@/middleware/route";
import { getProfile } from "./profile.service";

// The member's profile photo: one picture, turned the right way up and cropped square (512 × 512 WebP), kept private
// (only the member sees it, with their token). A new one replaces the old.

type Upload = { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> };

// POST /api/v1/profile/photo (multipart/form-data, `photo`: a JPG, PNG or WebP up to 10 MB) -> the profile (with `photo`)
//   FILE_REQUIRED · FILE_TOO_LARGE · FILE_NOT_ALLOWED (not a picture we can read: send iPhone photos as JPEG)
export const uploadRoute = route(async ({ req, member, locale }) => {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new AppError("INVALID_REQUEST", "Send the photo as multipart/form-data, in `photo`");
  }
  const f = form.get("photo");
  if (!f || typeof f === "string") throw new AppError("FILE_REQUIRED", "Choose a photo");
  const file = f as unknown as Upload;
  if (file.size > MAX_UPLOAD_BYTES) throw new AppError("FILE_TOO_LARGE", "A photo can be up to 10 MB");
  const picture = await squarePicture(Buffer.from(await file.arrayBuffer())).catch(() => {
    throw new AppError("FILE_NOT_ALLOWED", "Send a photo (JPG, PNG or WebP)");
  });
  const id = randomUUID();
  const key = `${datedKey("members", id)}.webp`;
  await putPrivate(key, picture.body);
  await withTransaction(async (tx) => {
    await tx.query(`UPDATE attachments SET status = 'removed', removed_at = now() WHERE owner_type = 'member' AND owner_id = $1 AND purpose = 'avatar' AND status = 'active'`, [member.id]);
    await tx.query(
      `INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage, storage_key, variants)
       VALUES ($1, 'member', $2, 'avatar', 'photo.webp', 'image/webp', $3, $4, $5, 'private_local', $6, '{}')`,
      [id, member.id, picture.body.length, picture.width, picture.height, key],
    );
  });
  return ok(await getProfile(member.id, locale));
});

// DELETE /api/v1/profile/photo -> the profile (no photo)
export const removeRoute = route(async ({ member, locale }) => {
  await queryOne(`UPDATE attachments SET status = 'removed', removed_at = now() WHERE owner_type = 'member' AND owner_id = $1 AND purpose = 'avatar' AND status = 'active'`, [member.id]);
  return ok(await getProfile(member.id, locale));
});

// GET /api/v1/profile/photo (?v= from the profile's url, to refresh a cached copy) -> the photo (image/webp) · FILE_NOT_FOUND
export const fileRoute = route(async ({ member }) => {
  const row = await queryOne<{ storage_key: string; mime_type: string; original_name: string }>(
    `SELECT storage_key, mime_type, original_name FROM attachments WHERE owner_type = 'member' AND owner_id = $1 AND purpose = 'avatar' AND status = 'active'`,
    [member.id],
  );
  const body = row ? await getPrivate(row.storage_key) : null;
  if (!row || !body) throw new AppError("FILE_NOT_FOUND", "There's no profile photo");
  return fileResponse(row, body);
});
