import { z } from "zod";
import { db, queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";

// The company's Reviews (its company pages and the Team app): its customers' ratings, the average and how they
// spread, and a public reply to each (customers see it under the review). A review Cleany hid, or that waits for
// Cleany (a comment with a link), is shown with its status; the average counts the published ones only.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const listQuery = z.object({
  rating: z.preprocess(blank, z.coerce.number().int().min(1).max(5).optional()),
  /** Only the ones without a reply yet */
  unanswered: z.preprocess((v) => v === "true" || v === "1", z.boolean().default(false)),
  /** newest (the default) · oldest · highest · lowest */
  sort: z.preprocess(blank, z.enum(["newest", "oldest", "highest", "lowest"]).default("newest")),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(50).default(20)),
});

interface Row {
  id: string;
  booking_id: string;
  ref: string;
  customer: string;
  rating: number;
  tags: string[];
  comment: string | null;
  reply: string | null;
  replied_at: Date | null;
  status: string;
  created_at: Date;
}

const SELECT = `SELECT r.id, r.booking_id, b.ref, split_part(btrim(COALESCE(m.name, b.contact_name, '')), ' ', 1) AS customer, r.rating, r.tags, r.comment,
                       r.reply, r.replied_at, r.status, r.created_at
                  FROM reviews r JOIN bookings b ON b.id = r.booking_id LEFT JOIN members m ON m.id = r.member_id`;

const present = (r: Row) => ({
  id: r.id,
  booking: { id: r.booking_id, ref: r.ref },
  customer: r.customer || null,
  rating: r.rating,
  tags: r.tags,
  comment: r.comment,
  reply: r.reply,
  repliedAt: r.replied_at?.toISOString() ?? null,
  status: r.status,
  createdAt: r.created_at.toISOString(),
});

// GET /api/v1/reviews?rating&unanswered&page&pageSize -> { average, count, spread: { 5: n, …, 1: n }, unanswered, items, total, page, pageSize, pages }
export const listRoute = route(
  async ({ req, user }) => {
    const q = parseQuery(req, listQuery);
    const filter = `r.company_id = $1 AND ($2::int IS NULL OR r.rating = $2) AND (NOT $3::boolean OR r.reply IS NULL)`;
    const [rows, total, summary] = await Promise.all([
      queryRows<Row>(`${SELECT} WHERE ${filter} ORDER BY ${{ newest: "r.created_at DESC", oldest: "r.created_at", highest: "r.rating DESC, r.created_at DESC", lowest: "r.rating, r.created_at DESC" }[q.sort]} LIMIT $4 OFFSET $5`, [user.companyId, q.rating ?? null, q.unanswered, q.pageSize, (q.page - 1) * q.pageSize]),
      queryOne<{ n: string }>(`SELECT count(*) AS n FROM reviews r WHERE ${filter}`, [user.companyId, q.rating ?? null, q.unanswered]),
      queryRows<{ rating: number; n: string; unanswered: string }>(
        `SELECT rating, count(*) FILTER (WHERE status = 'published') AS n, count(*) FILTER (WHERE reply IS NULL AND status <> 'hidden') AS unanswered
           FROM reviews WHERE company_id = $1 GROUP BY rating`,
        [user.companyId],
      ),
    ]);
    const spread: Record<string, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    let sum = 0;
    let count = 0;
    let unanswered = 0;
    for (const s of summary) {
      spread[s.rating] = Number(s.n);
      sum += s.rating * Number(s.n);
      count += Number(s.n);
      unanswered += Number(s.unanswered);
    }
    const n = Number(total?.n ?? 0);
    return ok({
      average: count ? Math.round((sum / count) * 10) / 10 : null,
      count,
      spread,
      unanswered,
      items: rows.map(present),
      total: n,
      page: q.page,
      pageSize: q.pageSize,
      pages: Math.max(1, Math.ceil(n / q.pageSize)),
    });
  },
  { empty: { average: null, count: 0, spread: {}, unanswered: 0, items: [], total: 0, page: 1, pageSize: 20, pages: 1 } },
);

export const replyBody = z.object({ reply: z.string().trim().max(1000) });

// PUT /api/v1/reviews/:id/reply { reply } -> the review (customers see the reply under it; empty removes it)
export const replyRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const { reply } = await parseBody(req, replyBody);
  const r = /^[0-9a-f-]{36}$/i.test(params.id)
    ? await queryOne<{ id: string }>(
        `UPDATE reviews SET reply = $3, replied_at = CASE WHEN $3::text IS NULL THEN NULL ELSE now() END WHERE id = $1 AND company_id = $2 RETURNING id`,
        [params.id, user.companyId, reply || null],
        db,
      )
    : null;
  if (!r) throw new AppError("REVIEW_NOT_FOUND", "This review doesn't exist");
  const row = await queryOne<Row>(`${SELECT} WHERE r.id = $1`, [r.id]);
  return ok(present(row!));
});
