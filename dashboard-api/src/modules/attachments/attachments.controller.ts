import { NextResponse, type NextRequest } from "next/server";
import { audit } from "@/lib/audit";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { getObject } from "@/lib/storage";
import { route } from "@/middleware/route";
import { removeAttachment, uploadAttachment } from "./attachments.service";

// POST /api/v1/attachments  (multipart: file, ownerType, ownerId, purpose): the owners, their purposes and
// permissions are in ./owners. A "single" purpose (cover, logo, photo…) replaces the current file.
export const upload = route(async ({ req, user }) => {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new AppError("INVALID_REQUEST", "Send the picture as multipart/form-data");
  }
  const saved = await uploadAttachment(form, user);
  await audit(req, user.id, { action: "file.upload", entityType: String(form.get("ownerType") ?? ""), entityId: String(form.get("ownerId") ?? ""), summary: `${saved.purpose}: ${saved.originalName}` });
  return created(saved);
});

// DELETE /api/v1/attachments/:id  -> marked removed (kept)
export const remove = route<{ id: string }>(async ({ req, params, user }) => {
  const result = await removeAttachment(params.id, user);
  await audit(req, user.id, { action: "file.remove", entityType: "attachment", entityId: params.id });
  return ok(result);
});

// GET /media/<key>  -> the stored file (public). In production nginx serves /media/ straight from
// disk; this is for development and as a fallback.
export async function serve(_req: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  const key = ((await context.params).path ?? []).join("/");
  const body = await getObject(key);
  if (!body) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": key.endsWith(".webp") ? "image/webp" : key.endsWith(".pdf") ? "application/pdf" : "application/octet-stream",
      // Every upload gets a new name, so a file never changes
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "cross-origin",
      // Public files, read by the dashboard and the app's web version: like nginx in production
      "Access-Control-Allow-Origin": "*",
    },
  });
}
