import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { MAX_UPLOAD_BYTES, processImage } from "@cleany/server/images";
import { privateFileHeaders } from "@cleany/server/files";
import { queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { hitRateLimit } from "@/lib/rate-limit";
import { created, ok } from "@/lib/response";
import { datedKey, getPrivate, putPrivate } from "@/lib/storage";
import { parseQuery, route } from "@/middleware/route";
import { paged, pageQuery } from "@/utils/paging";

// A customer's support requests (the app's Help → Requests): about one of their bookings or not, a type, what
// happened, up to 4 photos and a phone to call back. Cleany's team answers in the dashboard (Operations -> Support
// requests); the customer reads the replies here and can add to the request (a resolved one opens again).
// Photos are private: cleaned of their metadata, resized, and read back only by the customer and Cleany's team.

const TYPES = ["booking", "team", "damage", "payment", "app", "account", "other"] as const;
const MAX_PHOTOS = 4;
const blank = (v: unknown) => (v === "" || v === null ? undefined : v);

const createBody = z.object({
  type: z.enum(TYPES),
  description: z.string().trim().min(5, "Tell us a little more").max(2000),
  bookingId: z.preprocess(blank, z.string().uuid().optional()),
  contactPhone: z.preprocess(
    blank,
    z
      .string()
      .trim()
      .max(30)
      .transform((v) => v.replace(/[^\d+]/g, ""))
      .refine((v) => /^\+?\d{7,15}$/.test(v), "Invalid phone number")
      .optional(),
  ),
});

interface RequestRow {
  id: string;
  ref: string;
  type: string;
  description: string;
  contact_phone: string | null;
  status: string;
  booking_id: string | null;
  booking_ref: string | null;
  created_at: Date;
  last_activity_at: Date;
  resolved_at: Date | null;
  unread: boolean;
}

const SELECT = `SELECT s.id, s.ref, s.type, s.description, s.contact_phone, s.status, s.booking_id, b.ref AS booking_ref, s.created_at, s.last_activity_at, s.resolved_at,
                       EXISTS (SELECT 1 FROM support_request_events e WHERE e.request_id = s.id AND e.kind = 'message' AND e.actor_type = 'admin'
                                AND e.created_at > COALESCE((SELECT max(c.created_at) FROM support_request_events c WHERE c.request_id = s.id AND c.actor_type = 'customer'), s.created_at)) AS unread
                  FROM support_requests s LEFT JOIN bookings b ON b.id = s.booking_id`;

const present = (r: RequestRow) => ({
  id: r.id,
  ref: r.ref,
  type: r.type,
  description: r.description,
  contactPhone: r.contact_phone,
  status: r.status,
  booking: r.booking_id ? { id: r.booking_id, ref: r.booking_ref } : null,
  /** Cleany replied since the customer last wrote */
  hasReply: r.unread,
  createdAt: r.created_at.toISOString(),
  lastActivityAt: r.last_activity_at.toISOString(),
  resolvedAt: r.resolved_at?.toISOString() ?? null,
});

/** The request's fields and photos: multipart (with `photos`) or JSON */
async function readRequest(req: NextRequest) {
  const type = req.headers.get("content-type") ?? "";
  if (!type.includes("multipart/form-data")) {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      throw Errors.invalidRequest("Request body must be valid JSON");
    }
    return { fields: createBody.parse(body), photos: [] as Buffer[] };
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new AppError("INVALID_REQUEST", "Send the request as multipart/form-data");
  }
  const text = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : undefined;
  };
  const fields = createBody.parse({ type: text("type"), description: text("description"), bookingId: text("bookingId"), contactPhone: text("contactPhone") });
  const files = form.getAll("photos").filter((f): f is File => typeof f !== "string" && f.size > 0);
  if (files.length > MAX_PHOTOS) throw new AppError("TOO_MANY_PHOTOS", `Up to ${MAX_PHOTOS} photos`);
  const photos: Buffer[] = [];
  for (const f of files) {
    if (f.size > MAX_UPLOAD_BYTES) throw new AppError("FILE_TOO_LARGE", "Each photo can be up to 10 MB");
    photos.push(Buffer.from(await f.arrayBuffer()));
  }
  return { fields, photos };
}

/** A photo: cleaned and resized (WebP), kept private */
async function savePhoto(q: Queryable, requestId: string, body: Buffer, sortOrder: number) {
  let image;
  try {
    image = await processImage(body);
  } catch {
    throw new AppError("FILE_NOT_ALLOWED", "Upload photos (JPG, PNG, WebP or HEIC)");
  }
  const best = image.variants.find((v) => v.name === "large") ?? image.variants[image.variants.length - 1];
  const id = randomUUID();
  const key = `${datedKey("support", id)}.webp`;
  await putPrivate(key, best.body);
  await q.query(
    `INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage, storage_key, variants, sort_order)
     VALUES ($1, 'support_request', $2, 'photo', $3, 'image/webp', $4, $5, $6, 'private_local', $7, '{}', $8)`,
    [id, requestId, `photo-${sortOrder + 1}.webp`, best.body.length, best.width, best.height, key, sortOrder],
  );
}

async function mine(memberId: string, id: string) {
  const r = /^[0-9a-f-]{36}$/i.test(id) ? await queryOne<RequestRow>(`${SELECT} WHERE s.id = $1 AND s.member_id = $2`, [id, memberId]) : null;
  if (!r) throw new AppError("REQUEST_NOT_FOUND", "This request doesn't exist");
  return r;
}

/** The request with its conversation (no internal notes) and its photos */
async function detail(memberId: string, id: string) {
  const r = await mine(memberId, id);
  const [events, photos] = await Promise.all([
    queryRows<{ id: string; kind: string; actor_type: string; body: string | null; status: string | null; created_at: Date }>(
      `SELECT id::text, kind, actor_type, body, status, created_at FROM support_request_events WHERE request_id = $1 AND kind <> 'note' ORDER BY created_at, id`,
      [r.id],
    ),
    queryRows<{ id: string; width: number | null; height: number | null }>(
      `SELECT id, width, height FROM attachments WHERE owner_type = 'support_request' AND owner_id = $1 AND status = 'active' ORDER BY sort_order`,
      [r.id],
    ),
  ]);
  return {
    ...present(r),
    photos: photos.map((p) => ({ id: p.id, url: `/api/v1/support-requests/${r.id}/photos/${p.id}`, width: p.width, height: p.height })),
    messages: events.map((e) => ({ id: e.id, kind: e.kind, from: e.actor_type === "customer" ? "you" : "cleany", body: e.body, status: e.status, createdAt: e.created_at.toISOString() })),
  };
}

// POST /api/v1/support-requests (signed in) multipart: type, description, bookingId?, contactPhone?, photos (up to 4 files)
//   (or JSON without photos) -> 201 the request
export const createRoute = route(async ({ req, member }) => {
  if (hitRateLimit(`support:${member.id}`, 10, 60 * 60_000)) throw Errors.tooManyAttempts();
  const { fields, photos } = await readRequest(req);
  let companyId: string | null = null;
  if (fields.bookingId) {
    const b = await queryOne<{ company_id: string }>(`SELECT company_id FROM bookings WHERE id = $1 AND member_id = $2`, [fields.bookingId, member.id]);
    if (!b) throw new AppError("BOOKING_NOT_FOUND", "This booking doesn't exist");
    companyId = b.company_id;
  }
  const id = await withTransaction(async (q) => {
    const phone = fields.contactPhone ?? (await q.query<{ phone: string | null }>(`SELECT phone FROM members WHERE id = $1`, [member.id])).rows[0]?.phone ?? null;
    const row = (
      await q.query<{ id: string }>(
        `INSERT INTO support_requests (member_id, booking_id, company_id, type, description, contact_phone) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [member.id, fields.bookingId ?? null, companyId, fields.type, fields.description, phone],
      )
    ).rows[0];
    for (const [i, p] of photos.entries()) await savePhoto(q, row.id, p, i);
    return row.id;
  });
  return created(await detail(member.id, id));
});

const listQuery = z.object({
  status: z.preprocess(blank, z.enum(["open", "in_review", "resolved"]).optional()),
  ...pageQuery,
});

// GET /api/v1/support-requests?status&page&pageSize (signed in) -> { items, total, page, pageSize, pages } (latest activity first)
export const listRoute = route(
  async ({ req, member }) => {
    const q = parseQuery(req, listQuery);
    const [rows, count] = await Promise.all([
      queryRows<RequestRow>(`${SELECT} WHERE s.member_id = $1 AND ($2::text IS NULL OR s.status = $2) ORDER BY s.last_activity_at DESC LIMIT $3 OFFSET $4`, [member.id, q.status ?? null, q.pageSize, (q.page - 1) * q.pageSize]),
      queryOne<{ n: string }>(`SELECT count(*) AS n FROM support_requests s WHERE s.member_id = $1 AND ($2::text IS NULL OR s.status = $2)`, [member.id, q.status ?? null]),
    ]);
    return ok(paged(rows.map(present), Number(count?.n ?? 0), q.page, q.pageSize));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 20, pages: 1 } },
);

// GET /api/v1/support-requests/:id (signed in) -> the request, its photos and the conversation with Cleany
export const detailRoute = route<{ id: string }>(async ({ params, member }) => ok(await detail(member.id, params.id)), { empty: null });

const messageBody = z.object({ body: z.string().trim().min(1).max(2000) });

// POST /api/v1/support-requests/:id/messages { body } (signed in) -> the request (a resolved one opens again)
export const messageRoute = route<{ id: string }>(async ({ req, params, member }) => {
  if (hitRateLimit(`support-msg:${member.id}`, 30, 60 * 60_000)) throw Errors.tooManyAttempts();
  const text = await req.text();
  const { body } = messageBody.parse(text ? JSON.parse(text) : {});
  const r = await mine(member.id, params.id);
  await withTransaction(async (q) => {
    await q.query(`INSERT INTO support_request_events (request_id, kind, actor_type, actor_id, body) VALUES ($1, 'message', 'customer', $2, $3)`, [r.id, member.id, body]);
    if (r.status === "resolved") {
      await q.query(`INSERT INTO support_request_events (request_id, kind, actor_type, status) VALUES ($1, 'status', 'customer', 'open')`, [r.id]);
      await q.query(`UPDATE support_requests SET status = 'open', resolved_at = NULL, last_activity_at = now() WHERE id = $1`, [r.id]);
    } else await q.query(`UPDATE support_requests SET last_activity_at = now() WHERE id = $1`, [r.id]);
  });
  return ok(await detail(member.id, r.id));
});

// GET /api/v1/support-requests/:id/photos/:photoId (signed in) -> the photo (WebP), the customer's own only
export const photoRoute = route<{ id: string; photoId: string }>(async ({ params, member }) => {
  const r = await mine(member.id, params.id);
  const p = /^[0-9a-f-]{36}$/i.test(params.photoId)
    ? await queryOne<{ storage_key: string; original_name: string }>(
        `SELECT storage_key, original_name FROM attachments WHERE id = $1 AND owner_type = 'support_request' AND owner_id = $2 AND status = 'active'`,
        [params.photoId, r.id],
      )
    : null;
  const body = p ? await getPrivate(p.storage_key) : null;
  if (!p || !body) throw new AppError("FILE_NOT_FOUND", "This photo doesn't exist");
  return new Response(new Uint8Array(body), { headers: privateFileHeaders("image/webp", p.original_name, body.length) });
});
