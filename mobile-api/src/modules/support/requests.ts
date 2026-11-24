import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { MAX_UPLOAD_BYTES, processImage } from "@cleany/server/images";
import { privateFileHeaders } from "@cleany/server/files";
import { ORDER_COMPANY_SQL, SHOP_SEES } from "@cleany/server/shop";
import { noticeShopComplaint } from "@cleany/server/shop-complaints";
import { SUPPORT_LIMITS, SUPPORT_RESOLUTION_NAMES, SUPPORT_TYPES } from "@cleany/rules/support";
import type { Locale } from "@/config/constants";
import { queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { hitRateLimit } from "@/lib/rate-limit";
import { created, ok } from "@/lib/response";
import { signedPath, hasValidSignature } from "@/lib/signed-url";
import { datedKey, getPrivate, putPrivate } from "@/lib/storage";
import { authenticate } from "@/middleware/auth.middleware";
import { parseQuery, publicRoute, route } from "@/middleware/route";
import { paged, pageQuery } from "@/utils/paging";

// A customer's support requests (the app's Help → Requests): about one of their bookings, one of their shop orders (Cleany
// Mart, after delivery 8: its shop's company is told and reads it on the order) or neither, a type, what
// happened, up to 4 photos and a phone to call back. Cleany's team answers in the dashboard (Operations -> Support
// requests); the customer reads the replies here and can add to the request, with photos (a resolved one opens again).
// Photos are private: cleaned of their metadata, resized, and read back only by the customer, Cleany's team and (about a shop order) its shop's company; the
// links in the answers are signed (they work without the token for a day).

const MAX_PHOTOS = SUPPORT_LIMITS.photos;
/** Every photo of one request, its own and its replies' */
const MAX_REQUEST_PHOTOS = 20;
const blank = (v: unknown) => (v === "" || v === null ? undefined : v);

const createBody = z.object({
  type: z.enum(SUPPORT_TYPES),
  description: z
    .string()
    .trim()
    .min(SUPPORT_LIMITS.description.min, "Tell us a little more")
    .max(SUPPORT_LIMITS.description.max),
  bookingId: z.preprocess(blank, z.string().uuid().optional()),
  /** Cleany Mart, after delivery 8: one of their shop orders (needed with the type shop_order) */
  shopOrderId: z.preprocess(blank, z.string().uuid().optional()),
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
/** The request's fields: a shop order for the type shop_order (Cleany Mart, after delivery 8), never both a booking and a shop order */
const createRules = createBody
  .refine((b) => b.type !== "shop_order" || Boolean(b.shopOrderId), { message: "Choose the order", path: ["shopOrderId"] })
  .refine((b) => !(b.bookingId && b.shopOrderId), { message: "A booking or a shop order, not both", path: ["shopOrderId"] });

interface RequestRow {
  id: string;
  ref: string;
  type: string;
  description: string;
  contact_phone: string | null;
  status: string;
  resolution: string | null;
  booking_id: string | null;
  booking_ref: string | null;
  booking_start: Date | null;
  booking_day: string | null;
  shop_order_id: string | null;
  shop_order_ref: string | null;
  shop_order_status: string | null;
  store_key: string | null;
  store_en: string | null;
  store_ar: string | null;
  service_en: string | null;
  service_ar: string | null;
  created_at: Date;
  last_activity_at: Date;
  resolved_at: Date | null;
  unread: boolean;
  last_from: string | null;
  last_body: string | null;
  last_at: Date | null;
}

const SELECT = `SELECT s.id, s.ref, s.type, s.description, s.contact_phone, s.status, s.resolution, s.booking_id, b.ref AS booking_ref,
                       b.start_at AS booking_start, to_char(b.preferred_date, 'YYYY-MM-DD') AS booking_day,
                       COALESCE((SELECT l.name_en FROM booking_lines l WHERE l.booking_id = b.id ORDER BY l.sort_order LIMIT 1), c.name_en) AS service_en,
                       COALESCE((SELECT l.name_ar FROM booking_lines l WHERE l.booking_id = b.id ORDER BY l.sort_order LIMIT 1), c.name_ar) AS service_ar,
                       s.shop_order_id, so.ref AS shop_order_ref, so.status AS shop_order_status, ss.key AS store_key, ss.name_en AS store_en, ss.name_ar AS store_ar,
                       s.created_at, s.last_activity_at, s.resolved_at,
                       EXISTS (SELECT 1 FROM support_request_events e WHERE e.request_id = s.id AND e.kind = 'message' AND e.actor_type = 'admin'
                                AND e.created_at > COALESCE((SELECT max(c.created_at) FROM support_request_events c WHERE c.request_id = s.id AND c.actor_type = 'customer'), s.created_at)) AS unread,
                       lm.actor_type AS last_from, lm.body AS last_body, lm.created_at AS last_at
                  FROM support_requests s
                  LEFT JOIN bookings b ON b.id = s.booking_id
                  LEFT JOIN service_categories c ON c.key = b.category_key
                  LEFT JOIN shop_orders so ON so.id = s.shop_order_id
                  LEFT JOIN shop_stores ss ON ss.key = so.store_key
                  LEFT JOIN LATERAL (SELECT e.actor_type, e.body, e.created_at FROM support_request_events e
                                      WHERE e.request_id = s.id AND e.kind = 'message' ORDER BY e.created_at DESC, e.id DESC LIMIT 1) lm ON true`;

const named = (list: Array<{ key: string; en: string; ar: string }>, key: string | null, locale: Locale) => {
  const n = key ? list.find((x) => x.key === key) : null;
  return n ? { key: n.key, name: locale === "ar" ? n.ar : n.en } : null;
};

const present = (r: RequestRow, locale: Locale) => ({
  id: r.id,
  ref: r.ref,
  type: r.type,
  description: r.description,
  contactPhone: r.contact_phone,
  /** open · in_review · resolved */
  status: r.status,
  /** What Cleany's team did about it (usually once resolved); null until then */
  resolution: named(SUPPORT_RESOLUTION_NAMES, r.resolution, locale),
  booking: r.booking_id
    ? {
        id: r.booking_id,
        ref: r.booking_ref,
        /** The visit's time once confirmed; before that the day the customer asked for */
        startAt: r.booking_start?.toISOString() ?? null,
        preferredDate: r.booking_day,
        serviceName: (locale === "ar" ? r.service_ar || r.service_en : r.service_en) ?? null,
      }
    : null,
  /** Cleany Mart, after delivery 8: the shop order it's about (null: none); its shop's company reads it on the order */
  shopOrder: r.shop_order_id
    ? { id: r.shop_order_id, ref: r.shop_order_ref, status: r.shop_order_status, store: { id: r.store_key, name: (locale === "ar" ? r.store_ar || r.store_en : r.store_en) ?? null } }
    : null,
  /** Cleany replied since the customer last wrote */
  hasReply: r.unread,
  /** The latest message (you · cleany); null before anyone writes after the request */
  lastMessage: r.last_at ? { from: r.last_from === "customer" ? "you" : "cleany", body: r.last_body, createdAt: r.last_at.toISOString() } : null,
  createdAt: r.created_at.toISOString(),
  /** The latest change: a message or a new status */
  updatedAt: r.last_activity_at.toISOString(),
  lastActivityAt: r.last_activity_at.toISOString(),
  resolvedAt: r.resolved_at?.toISOString() ?? null,
});

/** A photo and its small copy, cleaned and resized (WebP), kept private */
async function savePhoto(q: Queryable, requestId: string, body: Buffer, sortOrder: number, purpose: "photo" | "reply_photo") {
  let image;
  try {
    image = await processImage(body);
  } catch {
    throw new AppError("FILE_NOT_ALLOWED", "Upload photos (JPG, PNG, WebP or HEIC)");
  }
  const best = image.variants.find((v) => v.name === "large") ?? image.variants[image.variants.length - 1];
  const small = image.variants.find((v) => v.name === "small") ?? best;
  const id = randomUUID();
  const key = `${datedKey("support", id)}.webp`;
  const smallKey = `${datedKey("support", id)}-small.webp`;
  await putPrivate(key, best.body);
  await putPrivate(smallKey, small.body);
  await q.query(
    `INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage, storage_key, variants, sort_order)
     VALUES ($1, 'support_request', $2, $9, $3, 'image/webp', $4, $5, $6, 'private_local', $7, $10, $8)`,
    [id, requestId, `photo-${sortOrder + 1}.webp`, best.body.length, best.width, best.height, key, sortOrder, purpose, JSON.stringify({ small: { key: smallKey } })],
  );
  return id;
}

/** The photos sent with a request or a reply (multipart `photos`), checked */
async function readPhotos(form: FormData, max: number) {
  const files = form.getAll("photos").filter((f): f is File => typeof f !== "string" && f.size > 0);
  if (files.length > max) throw new AppError("TOO_MANY_PHOTOS", `Up to ${max} photos`);
  const photos: Buffer[] = [];
  for (const f of files) {
    if (f.size > MAX_UPLOAD_BYTES) throw new AppError("FILE_TOO_LARGE", "Each photo can be up to 10 MB");
    photos.push(Buffer.from(await f.arrayBuffer()));
  }
  return photos;
}

async function readForm(req: NextRequest) {
  try {
    return await req.formData();
  } catch {
    throw new AppError("INVALID_REQUEST", "Send the request as multipart/form-data");
  }
}

const isMultipart = (req: NextRequest) => (req.headers.get("content-type") ?? "").includes("multipart/form-data");
const formText = (form: FormData, k: string) => {
  const v = form.get(k);
  return typeof v === "string" ? v : undefined;
};

/** The request's fields and photos: multipart (with `photos`) or JSON */
async function readRequest(req: NextRequest) {
  if (!isMultipart(req)) {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      throw Errors.invalidRequest("Request body must be valid JSON");
    }
    return { fields: createRules.parse(body), photos: [] as Buffer[] };
  }
  const form = await readForm(req);
  const fields = createRules.parse({
    type: formText(form, "type"),
    description: formText(form, "description"),
    bookingId: formText(form, "bookingId"),
    shopOrderId: formText(form, "shopOrderId"),
    contactPhone: formText(form, "contactPhone"),
  });
  return { fields, photos: await readPhotos(form, MAX_PHOTOS) };
}

const photoLinks = (requestId: string, id: string) => {
  const path = `/api/v1/support-requests/${requestId}/photos/${id}`;
  return { url: signedPath(path), thumbUrl: signedPath(`${path}?size=small`) };
};

async function mine(memberId: string, id: string) {
  const r = /^[0-9a-f-]{36}$/i.test(id) ? await queryOne<RequestRow>(`${SELECT} WHERE s.id = $1 AND s.member_id = $2`, [id, memberId]) : null;
  if (!r) throw new AppError("REQUEST_NOT_FOUND", "This request doesn't exist");
  return r;
}

/** The request with its conversation (no internal notes), its photos and each reply's */
async function detail(memberId: string, id: string, locale: Locale) {
  const r = await mine(memberId, id);
  const [events, photos] = await Promise.all([
    queryRows<{ id: string; kind: string; actor_type: string; agent: string | null; body: string | null; status: string | null; photos: string[]; created_at: Date }>(
      `SELECT e.id::text, e.kind, e.actor_type, CASE WHEN e.actor_type = 'admin' THEN split_part(trim(u.name), ' ', 1) END AS agent,
              e.body, e.status, e.photos::text[] AS photos, e.created_at
         FROM support_request_events e LEFT JOIN users u ON u.id = e.actor_id AND e.actor_type = 'admin'
        WHERE e.request_id = $1 AND e.kind <> 'note' ORDER BY e.created_at, e.id`,
      [r.id],
    ),
    queryRows<{ id: string; purpose: string; width: number | null; height: number | null }>(
      `SELECT id, purpose, width, height FROM attachments WHERE owner_type = 'support_request' AND owner_id = $1 AND status = 'active' ORDER BY sort_order, created_at`,
      [r.id],
    ),
  ]);
  const photo = (p: { id: string; width: number | null; height: number | null }) => ({ id: p.id, ...photoLinks(r.id, p.id), width: p.width, height: p.height });
  return {
    ...present(r, locale),
    /** The request's own photos (`url` and the small `thumbUrl`: signed, a day) */
    photos: photos.filter((p) => p.purpose === "photo").map(photo),
    /**
     * The conversation, oldest first: kind message (from you · cleany, `agent` the team member's first name, `body`,
     * `photos`) or status (`status` the new one, `body` null)
     */
    messages: events.map((e) => ({
      id: e.id,
      kind: e.kind,
      from: e.actor_type === "customer" ? "you" : "cleany",
      agent: e.agent || null,
      body: e.body,
      status: e.status,
      photos: e.photos.map((pid) => photos.find((p) => p.id === pid)).filter((p) => p !== undefined).map(photo),
      createdAt: e.created_at.toISOString(),
    })),
  };
}

// POST /api/v1/support-requests (signed in) multipart: type, description, bookingId?, shopOrderId?, contactPhone?, photos (up
//   to 4 files) (or JSON without photos) -> 201 the request. Cleany Mart, after delivery 8: about a shop order of theirs
//   (type shop_order: needed), its shop's company is told and reads it on the order · SHOP_ORDER_NOT_FOUND
export const createRoute = route(async ({ req, member, locale }) => {
  if (hitRateLimit(`support:${member.id}`, 10, 60 * 60_000)) throw Errors.tooManyAttempts();
  const { fields, photos } = await readRequest(req);
  let companyId: string | null = null;
  if (fields.bookingId) {
    const b = await queryOne<{ company_id: string }>(`SELECT company_id FROM bookings WHERE id = $1 AND member_id = $2`, [fields.bookingId, member.id]);
    if (!b) throw new AppError("BOOKING_NOT_FOUND", "This booking doesn't exist");
    companyId = b.company_id;
  }
  // A shop order of theirs (one the shop sees: not one waiting for, or cancelled before, its card payment)
  const order = fields.shopOrderId
    ? await queryOne<{ id: string; ref: string; company_id: string | null }>(
        `SELECT o.id, o.ref, ${ORDER_COMPANY_SQL} AS company_id FROM shop_orders o JOIN shop_stores ss ON ss.key = o.store_key WHERE o.id = $1 AND o.member_id = $2 AND ${SHOP_SEES}`,
        [fields.shopOrderId, member.id],
      )
    : null;
  if (fields.shopOrderId && !order) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  if (order) companyId = order.company_id;
  const id = await withTransaction(async (q) => {
    const phone = fields.contactPhone ?? (await q.query<{ phone: string | null }>(`SELECT phone FROM members WHERE id = $1`, [member.id])).rows[0]?.phone ?? null;
    const row = (
      await q.query<{ id: string }>(
        `INSERT INTO support_requests (member_id, booking_id, shop_order_id, company_id, type, description, contact_phone) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [member.id, fields.bookingId ?? null, order?.id ?? null, companyId, fields.type, fields.description, phone],
      )
    ).rows[0];
    for (const [i, p] of photos.entries()) await savePhoto(q, row.id, p, i, "photo");
    // The shop's company is told (its bell and the Team app); it reads the complaint on the order
    if (order) await noticeShopComplaint(q, order, { type: fields.type, description: fields.description });
    return row.id;
  });
  return created(await detail(member.id, id, locale));
});

const listQuery = z.object({
  status: z.preprocess(blank, z.enum(["open", "in_review", "resolved"]).optional()),
  ...pageQuery,
});

// GET /api/v1/support-requests?status&page&pageSize (signed in) -> { items, total, page, pageSize, pages } (latest activity first)
export const listRoute = route(
  async ({ req, member, locale }) => {
    const q = parseQuery(req, listQuery);
    const [rows, count] = await Promise.all([
      queryRows<RequestRow>(`${SELECT} WHERE s.member_id = $1 AND ($2::text IS NULL OR s.status = $2) ORDER BY s.last_activity_at DESC LIMIT $3 OFFSET $4`, [member.id, q.status ?? null, q.pageSize, (q.page - 1) * q.pageSize]),
      queryOne<{ n: string }>(`SELECT count(*) AS n FROM support_requests s WHERE s.member_id = $1 AND ($2::text IS NULL OR s.status = $2)`, [member.id, q.status ?? null]),
    ]);
    return ok(paged(rows.map((r) => present(r, locale)), Number(count?.n ?? 0), q.page, q.pageSize));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 20, pages: 1 } },
);

// GET /api/v1/support-requests/:id (signed in) -> the request, its photos and the conversation with Cleany
export const detailRoute = route<{ id: string }>(async ({ params, member, locale }) => ok(await detail(member.id, params.id, locale)), { empty: null });

const replyText = z.string().trim().max(SUPPORT_LIMITS.reply.max);

// POST /api/v1/support-requests/:id/messages (signed in) { body } or multipart: body, photos (up to 4)
//   -> the request (a resolved one opens again). A reply needs words or a photo.
export const messageRoute = route<{ id: string }>(async ({ req, params, member, locale }) => {
  if (hitRateLimit(`support-msg:${member.id}`, 30, 60 * 60_000)) throw Errors.tooManyAttempts();
  let body: string;
  let photos: Buffer[] = [];
  if (isMultipart(req)) {
    const form = await readForm(req);
    body = replyText.parse(formText(form, "body") ?? "");
    photos = await readPhotos(form, SUPPORT_LIMITS.replyPhotos);
  } else {
    const text = await req.text();
    let json: { body?: unknown };
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      throw Errors.invalidRequest("Request body must be valid JSON");
    }
    body = replyText.parse(typeof json.body === "string" ? json.body : "");
  }
  if (!body && photos.length === 0) throw new AppError("VALIDATION_ERROR", "Write a reply or add a photo");
  const r = await mine(member.id, params.id);
  await withTransaction(async (q) => {
    const had = (await q.query<{ n: number }>(`SELECT count(*)::int AS n FROM attachments WHERE owner_type = 'support_request' AND owner_id = $1 AND status = 'active'`, [r.id])).rows[0].n;
    if (had + photos.length > MAX_REQUEST_PHOTOS) throw new AppError("TOO_MANY_PHOTOS", `Up to ${MAX_REQUEST_PHOTOS} photos on one request`);
    const ids: string[] = [];
    for (const [i, p] of photos.entries()) ids.push(await savePhoto(q, r.id, p, had + i, "reply_photo"));
    await q.query(`INSERT INTO support_request_events (request_id, kind, actor_type, actor_id, body, photos) VALUES ($1, 'message', 'customer', $2, $3, $4::uuid[])`, [
      r.id,
      member.id,
      body || null,
      ids,
    ]);
    if (r.status === "resolved") {
      await q.query(`INSERT INTO support_request_events (request_id, kind, actor_type, status) VALUES ($1, 'status', 'customer', 'open')`, [r.id]);
      await q.query(`UPDATE support_requests SET status = 'open', resolved_at = NULL, last_activity_at = now() WHERE id = $1`, [r.id]);
    } else await q.query(`UPDATE support_requests SET last_activity_at = now() WHERE id = $1`, [r.id]);
  });
  return ok(await detail(member.id, r.id, locale));
});

// GET /api/v1/support-requests/:id/photos/:photoId?size=small (the signed link from the request, or signed in)
//   -> the photo (WebP; small: its 400 px copy), the customer's own only
export const photoRoute = publicRoute<{ id: string; photoId: string }>(async ({ req, params }) => {
  const signed = hasValidSignature(req);
  const owner = signed ? null : (await authenticate(req)).id;
  const ok = /^[0-9a-f-]{36}$/i.test(params.id) && /^[0-9a-f-]{36}$/i.test(params.photoId);
  const p = ok
    ? await queryOne<{ storage_key: string; original_name: string; variants: Record<string, { key: string }> }>(
        `SELECT a.storage_key, a.original_name, a.variants FROM attachments a JOIN support_requests s ON s.id = a.owner_id
          WHERE a.id = $1 AND a.owner_type = 'support_request' AND a.owner_id = $2 AND a.status = 'active' AND ($3::uuid IS NULL OR s.member_id = $3)`,
        [params.photoId, params.id, owner],
      )
    : null;
  const small = new URL(req.url).searchParams.get("size") === "small";
  const key = p ? (small && p.variants?.small?.key) || p.storage_key : null;
  const body = key ? await getPrivate(key) : null;
  if (!p || !body) throw new AppError("FILE_NOT_FOUND", "This photo doesn't exist");
  return new Response(new Uint8Array(body), { headers: privateFileHeaders("image/webp", p.original_name, body.length) });
});
