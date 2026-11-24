import { z } from "zod";
import { SUPPORT_RESOLUTIONS, SUPPORT_STATUSES, SUPPORT_TYPES } from "@cleany/rules/support";
import { privateFileHeaders } from "@cleany/server/files";
import { audit } from "@/lib/audit";
import { queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { getPrivate } from "@/lib/storage";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { notifyMember } from "@/modules/notifications/notifications.service";

// Operations -> Support requests (supportRequests.manage): what customers send from the app's Help → Requests.
// The team answers (the customer sees the reply, by push and email too), keeps internal notes, and moves each
// request open → in review → resolved. A customer writing again opens a resolved request again.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const STATUSES = SUPPORT_STATUSES;
const TYPES = SUPPORT_TYPES;

const listQuery = z.object({
  status: z.preprocess(blank, z.enum([...STATUSES, "all"]).default("open")),
  type: z.preprocess(blank, z.enum(TYPES).optional()),
  /** SR-1001, the booking's or shop order's reference, the customer's name, phone or email */
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  /** activity (latest activity first; the default) · newest · oldest */
  sort: z.preprocess(blank, z.enum(["activity", "newest", "oldest"]).default("activity")),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(20)),
});

interface Row {
  id: string;
  ref: string;
  type: string;
  description: string;
  contact_phone: string | null;
  status: string;
  resolution: string | null;
  member_id: string;
  member_name: string;
  member_email: string | null;
  member_phone: string | null;
  booking_id: string | null;
  booking_ref: string | null;
  shop_order_id: string | null;
  shop_order_ref: string | null;
  shop_order_status: string | null;
  store_key: string | null;
  store_en: string | null;
  store_ar: string | null;
  company_id: string | null;
  company_en: string | null;
  company_ar: string | null;
  photos: number;
  waiting: boolean;
  created_at: Date;
  last_activity_at: Date;
  resolved_at: Date | null;
}

const SELECT = `SELECT s.id, s.ref, s.type, s.description, s.contact_phone, s.status, s.resolution, s.member_id, m.name AS member_name, m.email AS member_email, m.phone AS member_phone,
                       s.booking_id, b.ref AS booking_ref, s.shop_order_id, so.ref AS shop_order_ref, so.status AS shop_order_status,
                       ss.key AS store_key, ss.name_en AS store_en, ss.name_ar AS store_ar, s.company_id, COALESCE(NULLIF(co.name_en, ''), co.legal_name) AS company_en, co.name_ar AS company_ar,
                       (SELECT count(*)::int FROM attachments a WHERE a.owner_type = 'support_request' AND a.owner_id = s.id AND a.status = 'active') AS photos,
                       -- the customer wrote last (or nobody answered yet): waiting for the team
                       COALESCE((SELECT e.actor_type = 'customer' FROM support_request_events e WHERE e.request_id = s.id AND e.kind = 'message' ORDER BY e.created_at DESC, e.id DESC LIMIT 1), true) AS waiting,
                       s.created_at, s.last_activity_at, s.resolved_at
                  FROM support_requests s
                  JOIN members m ON m.id = s.member_id
                  LEFT JOIN bookings b ON b.id = s.booking_id
                  LEFT JOIN shop_orders so ON so.id = s.shop_order_id
                  LEFT JOIN shop_stores ss ON ss.key = so.store_key
                  LEFT JOIN companies co ON co.id = s.company_id`;

const present = (r: Row) => ({
  id: r.id,
  ref: r.ref,
  type: r.type,
  description: r.description,
  status: r.status,
  /** What the team did about it: reclean · refund · partial_refund · credit · explained · no_action · other */
  resolution: r.resolution,
  customer: { id: r.member_id, name: r.member_name, email: r.member_email, phone: r.member_phone, callBack: r.contact_phone },
  booking: r.booking_id ? { id: r.booking_id, ref: r.booking_ref } : null,
  /** Cleany Mart, after delivery 8: the shop order it's about (its shop's company reads it on the order; never the internal notes) */
  shopOrder: r.shop_order_id ? { id: r.shop_order_id, ref: r.shop_order_ref, status: r.shop_order_status, store: { key: r.store_key, nameEn: r.store_en, nameAr: r.store_ar } } : null,
  company: r.company_id ? { id: r.company_id, nameEn: r.company_en, nameAr: r.company_ar } : null,
  photos: r.photos,
  /** The customer is waiting for an answer (they wrote last, or nobody has answered) */
  waiting: r.status !== "resolved" && r.waiting,
  createdAt: r.created_at.toISOString(),
  lastActivityAt: r.last_activity_at.toISOString(),
  resolvedAt: r.resolved_at?.toISOString() ?? null,
});

// GET /api/v1/support-requests?status=open|in_review|resolved|all&type&q&page&pageSize
//   -> { items, total, page, pageSize, counts: { open, in_review, resolved, all } } (latest activity first)
export const listRoute = route(
  async ({ req }) => {
    const q = parseQuery(req, listQuery);
    const like = q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const where = `($1::text IS NULL OR s.type = $1)
       AND ($2::text IS NULL OR s.ref ILIKE $2 OR b.ref ILIKE $2 OR so.ref ILIKE $2 OR m.name ILIKE $2 OR m.phone ILIKE $2 OR m.email ILIKE $2 OR s.contact_phone ILIKE $2)`;
    const values = [q.type ?? null, like];
    const [rows, counts] = await Promise.all([
      queryRows<Row>(`${SELECT} WHERE ${where} AND ($3::text = 'all' OR s.status = $3) ORDER BY ${{ activity: "s.last_activity_at DESC", newest: "s.created_at DESC", oldest: "s.created_at" }[q.sort]} LIMIT $4 OFFSET $5`, [...values, q.status, q.pageSize, (q.page - 1) * q.pageSize]),
      queryOne<{ open: string; in_review: string; resolved: string; all: string }>(
        `SELECT count(*) FILTER (WHERE s.status = 'open') AS open, count(*) FILTER (WHERE s.status = 'in_review') AS in_review,
                count(*) FILTER (WHERE s.status = 'resolved') AS resolved, count(*) AS all
           FROM support_requests s JOIN members m ON m.id = s.member_id LEFT JOIN bookings b ON b.id = s.booking_id
           LEFT JOIN shop_orders so ON so.id = s.shop_order_id WHERE ${where}`,
        values,
      ),
    ]);
    const n = { open: Number(counts?.open ?? 0), in_review: Number(counts?.in_review ?? 0), resolved: Number(counts?.resolved ?? 0), all: Number(counts?.all ?? 0) };
    return ok({ items: rows.map(present), total: n[q.status], page: q.page, pageSize: q.pageSize, counts: n });
  },
  { permission: "supportRequests.manage" },
);

async function load(id: string) {
  const r = /^[0-9a-f-]{36}$/i.test(id) ? await queryOne<Row>(`${SELECT} WHERE s.id = $1`, [id]) : null;
  if (!r) throw new AppError("REQUEST_NOT_FOUND", "This request doesn't exist");
  const [events, photos] = await Promise.all([
    queryRows<{ id: string; kind: string; actor_type: string; by: string | null; body: string | null; status: string | null; photos: string[]; created_at: Date }>(
      `SELECT e.id::text, e.kind, e.actor_type, CASE WHEN e.actor_type = 'admin' THEN u.name END AS by, e.body, e.status, e.photos::text[] AS photos, e.created_at
         FROM support_request_events e LEFT JOIN users u ON u.id = e.actor_id AND e.actor_type = 'admin'
        WHERE e.request_id = $1 ORDER BY e.created_at, e.id`,
      [r.id],
    ),
    queryRows<{ id: string; purpose: string; width: number | null; height: number | null }>(
      `SELECT id, purpose, width, height FROM attachments WHERE owner_type = 'support_request' AND owner_id = $1 AND status = 'active' ORDER BY sort_order, created_at`,
      [r.id],
    ),
  ]);
  const photo = (p: { id: string; width: number | null; height: number | null }) => ({ id: p.id, url: `/api/v1/support-requests/${r.id}/photos/${p.id}`, width: p.width, height: p.height });
  return {
    ...present(r),
    /** The request's own photos (a reply's are on its message) */
    photos: photos.filter((p) => p.purpose === "photo").map(photo),
    events: events.map((e) => ({
      id: e.id,
      kind: e.kind,
      from: e.actor_type,
      by: e.by,
      body: e.body,
      status: e.status,
      photos: e.photos.map((id) => photos.find((p) => p.id === id)).filter((p) => p !== undefined).map(photo),
      createdAt: e.created_at.toISOString(),
    })),
  };
}

// GET /api/v1/support-requests/:id -> the request, the customer, the booking and company, photos, and the conversation with internal notes
export const detailRoute = route<{ id: string }>(async ({ params }) => ok(await load(params.id)), { permission: "supportRequests.manage" });

const actBody = z
  .object({
    /** A reply (the customer sees it, by push and email too) or, with internal: true, a note for the team only */
    body: z.string().trim().max(2000).optional(),
    internal: z.boolean().default(false),
    status: z.enum(STATUSES).optional(),
    /** What the team did about it (the customer sees it); null clears it */
    resolution: z.enum(SUPPORT_RESOLUTIONS).nullable().optional(),
  })
  .refine((b) => Boolean(b.body) || Boolean(b.status) || b.resolution !== undefined, { message: "Write a reply or a note, or change the status", path: ["body"] });

const TYPE_LABEL: Record<string, { en: string; ar: string }> = {
  open: { en: "open again", ar: "مفتوح مجددًا" },
  in_review: { en: "being looked into", ar: "قيد المراجعة" },
  resolved: { en: "resolved", ar: "تم حله" },
};

// POST /api/v1/support-requests/:id/messages { body?, internal?, status? } -> the request (a reply and/or a new status; the customer is told)
export const actRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, actBody);
    const r = await load(params.id);
    const status = b.status && b.status !== r.status ? b.status : null;
    await withTransaction(async (q) => {
      if (b.body) await q.query(`INSERT INTO support_request_events (request_id, kind, actor_type, actor_id, body) VALUES ($1, $2, 'admin', $3, $4)`, [r.id, b.internal ? "note" : "message", user.id, b.body]);
      if (status) {
        await q.query(`INSERT INTO support_request_events (request_id, kind, actor_type, actor_id, status) VALUES ($1, 'status', 'admin', $2, $3)`, [r.id, user.id, status]);
        await q.query(`UPDATE support_requests SET status = $2, resolved_at = CASE WHEN $2 = 'resolved' THEN now() ELSE NULL END WHERE id = $1`, [r.id, status]);
      }
      if (b.resolution !== undefined) await q.query(`UPDATE support_requests SET resolution = $2 WHERE id = $1`, [r.id, b.resolution]);
      await q.query(`UPDATE support_requests SET last_activity_at = now() WHERE id = $1`, [r.id]);
    });
    // The customer hears of a reply or a new status (not of internal notes)
    const replied = b.body && !b.internal;
    if (replied || status) {
      const s = status ? TYPE_LABEL[status] : null;
      await notifyMember(r.customer.id, "support_request", {
        titleEn: replied ? `Reply to your request ${r.ref}` : `Your request ${r.ref} is ${s!.en}`,
        titleAr: replied ? `رد على طلبك ${r.ref}` : `طلبك ${r.ref} ${s!.ar}`,
        bodyEn: replied ? b.body!.slice(0, 300) : "Open it in the app to see the details.",
        bodyAr: replied ? b.body!.slice(0, 300) : "افتحه في التطبيق لترى التفاصيل.",
        data: { requestId: r.id, supportRequestId: r.id, ref: r.ref },
      });
    }
    await audit(req, user.id, {
      action: "support_request.update",
      entityType: "support_request",
      entityId: r.id,
      summary: [r.ref, b.body ? (b.internal ? "note" : "reply") : null, status ? `→ ${status}` : null, b.resolution !== undefined ? `resolution: ${b.resolution ?? "none"}` : null].filter(Boolean).join(" "),
    });
    return ok(await load(r.id));
  },
  { permission: "supportRequests.manage" },
);

// GET /api/v1/support-requests/:id/photos/:photoId -> the photo (private)
export const photoRoute = route<{ id: string; photoId: string }>(
  async ({ params }) => {
    const p =
      /^[0-9a-f-]{36}$/i.test(params.id) && /^[0-9a-f-]{36}$/i.test(params.photoId)
        ? await queryOne<{ storage_key: string; original_name: string }>(
            `SELECT storage_key, original_name FROM attachments WHERE id = $1 AND owner_type = 'support_request' AND owner_id = $2 AND status = 'active'`,
            [params.photoId, params.id],
          )
        : null;
    const body = p ? await getPrivate(p.storage_key) : null;
    if (!p || !body) throw new AppError("FILE_NOT_FOUND", "This photo doesn't exist");
    return new Response(new Uint8Array(body), { headers: privateFileHeaders("image/webp", p.original_name, body.length) });
  },
  { permission: "supportRequests.manage" },
);
