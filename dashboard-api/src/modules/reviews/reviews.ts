import { z } from "zod";
import { audit } from "@/lib/audit";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";

// Customers -> Reviews (reviews.manage): customers' ratings of their visits, every company's. A comment with a
// link waits here before customers see it; any review can be hidden (it stays, unseen) or published again. Each
// company replies to its own in its company pages.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const STATUSES = ["pending_moderation", "published", "hidden"] as const;

const listQuery = z.object({
  status: z.preprocess(blank, z.enum([...STATUSES, "all"]).default("all")),
  companyId: z.preprocess(blank, z.string().uuid().optional()),
  rating: z.preprocess(blank, z.coerce.number().int().min(1).max(5).optional()),
  /** The booking's reference, the customer's name, or words in the comment */
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  /** queue (waiting for moderation first, then newest; the default) · newest · oldest · highest · lowest */
  sort: z.preprocess(blank, z.enum(["queue", "newest", "oldest", "highest", "lowest"]).default("queue")),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(20)),
});

const REVIEW_SORT = {
  queue: "(r.status = 'pending_moderation') DESC, r.created_at DESC",
  newest: "r.created_at DESC",
  oldest: "r.created_at",
  highest: "r.rating DESC, r.created_at DESC",
  lowest: "r.rating, r.created_at DESC",
} as const;

interface ReviewRow {
  id: string;
  booking_id: string;
  ref: string;
  company_id: string;
  company_kind: string;
  company_en: string;
  company_ar: string;
  customer: string;
  rating: number;
  tags: string[];
  comment: string | null;
  reply: string | null;
  replied_at: Date | null;
  status: (typeof STATUSES)[number];
  moderated_at: Date | null;
  moderated_by: string | null;
  created_at: Date;
}

const SELECT = `SELECT r.id, r.booking_id, b.ref, r.company_id, co.kind AS company_kind, COALESCE(NULLIF(co.name_en, ''), co.legal_name) AS company_en,
                       co.name_ar AS company_ar, COALESCE(m.name, b.contact_name) AS customer, r.rating, r.tags, r.comment, r.reply, r.replied_at,
                       r.status, r.moderated_at, u.name AS moderated_by, r.created_at
                  FROM reviews r
                  JOIN bookings b ON b.id = r.booking_id
                  JOIN companies co ON co.id = r.company_id
                  LEFT JOIN members m ON m.id = r.member_id
                  LEFT JOIN users u ON u.id = r.moderated_by`;

const present = (r: ReviewRow) => ({
  id: r.id,
  booking: { id: r.booking_id, ref: r.ref },
  company: { id: r.company_id, cleany: r.company_kind === "cleany", nameEn: r.company_en, nameAr: r.company_ar },
  customer: r.customer,
  rating: r.rating,
  tags: r.tags,
  comment: r.comment,
  reply: r.reply,
  repliedAt: r.replied_at?.toISOString() ?? null,
  status: r.status,
  moderatedAt: r.moderated_at?.toISOString() ?? null,
  moderatedBy: r.moderated_by,
  createdAt: r.created_at.toISOString(),
});

// GET /api/v1/reviews?status=pending_moderation|published|hidden|all&companyId&rating&q&page&pageSize
//   -> { items, total, page, pageSize, counts: { all, pending_moderation, published, hidden } } (waiting ones first, then the newest)
export const listRoute = route(
  async ({ req }) => {
    const q = parseQuery(req, listQuery);
    const like = q.q ? `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const where = `($1::uuid IS NULL OR r.company_id = $1) AND ($2::int IS NULL OR r.rating = $2)
       AND ($3::text IS NULL OR b.ref ILIKE $3 OR b.contact_name ILIKE $3 OR r.comment ILIKE $3)`;
    const values = [q.companyId ?? null, q.rating ?? null, like];
    const [rows, counts] = await Promise.all([
      queryRows<ReviewRow>(
        `${SELECT} WHERE ${where} AND ($4::text = 'all' OR r.status = $4)
          ORDER BY ${REVIEW_SORT[q.sort]} LIMIT $5 OFFSET $6`,
        [...values, q.status, q.pageSize, (q.page - 1) * q.pageSize],
      ),
      queryOne<{ all: string; pending_moderation: string; published: string; hidden: string }>(
        `SELECT count(*) AS all, count(*) FILTER (WHERE r.status = 'pending_moderation') AS pending_moderation,
                count(*) FILTER (WHERE r.status = 'published') AS published, count(*) FILTER (WHERE r.status = 'hidden') AS hidden
           FROM reviews r JOIN bookings b ON b.id = r.booking_id WHERE ${where}`,
        values,
      ),
    ]);
    const n = { all: Number(counts?.all ?? 0), pending_moderation: Number(counts?.pending_moderation ?? 0), published: Number(counts?.published ?? 0), hidden: Number(counts?.hidden ?? 0) };
    return ok({ items: rows.map(present), total: n[q.status], page: q.page, pageSize: q.pageSize, counts: n });
  },
  { permission: "reviews.manage" },
);

const moderateBody = z.object({ status: z.enum(["published", "hidden"]) });

// PATCH /api/v1/reviews/:id { status: published | hidden } -> the review (published: customers see it; hidden: kept, unseen)
export const moderateRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const { status } = await parseBody(req, moderateBody);
    const r = /^[0-9a-f-]{36}$/i.test(params.id)
      ? await queryOne<{ id: string; ref: string; rating: number }>(
          `UPDATE reviews r SET status = $2, moderated_by = $3, moderated_at = now() FROM bookings b
            WHERE r.id = $1 AND b.id = r.booking_id RETURNING r.id, b.ref, r.rating`,
          [params.id, status, user.id],
        )
      : null;
    if (!r) throw new AppError("REVIEW_NOT_FOUND", "This review doesn't exist");
    await audit(req, user.id, { action: `review.${status === "published" ? "publish" : "hide"}`, entityType: "review", entityId: r.id, summary: `${r.ref}: ${r.rating}/5 ${status}` });
    const row = await queryOne<ReviewRow>(`${SELECT} WHERE r.id = $1`, [r.id]);
    return ok(present(row!));
  },
  { permission: "reviews.manage" },
);
