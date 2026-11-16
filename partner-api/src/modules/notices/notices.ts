import { z } from "zod";
import { db, queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";
import { hiddenNoticeKinds } from "@/modules/account/account.service";
import { toIso } from "@/utils/validation";

// The company's inbox (the bell): orders and account changes, newest first, in the login's language. The wallet's
// notices are the dashboard's only (it sends X-Client: dashboard); the Team app has no wallet.

const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30), before: z.string().datetime().optional() });

// GET /api/v1/notices?limit&before -> { notices, unread }
export const listNoticesRoute = route(
  async ({ req, user, locale }) => {
    const { limit, before } = parseQuery(req, listQuery);
    const hidden = hiddenNoticeKinds(req);
    const rows = await queryRows<{ id: string; kind: string; title_en: string; title_ar: string; body_en: string; body_ar: string; data: unknown; read_at: Date | null; created_at: Date }>(
      `SELECT id, kind, title_en, title_ar, body_en, body_ar, data, read_at, created_at
         FROM company_notices
        WHERE company_id = $1 AND ($2::timestamptz IS NULL OR created_at < $2::timestamptz) AND kind <> ALL($4::text[])
        ORDER BY created_at DESC LIMIT $3`,
      [user.companyId, before ?? null, limit, hidden],
    );
    const unread = await queryOne<{ n: string }>(`SELECT count(*) AS n FROM company_notices WHERE company_id = $1 AND read_at IS NULL AND kind <> ALL($2::text[])`, [
      user.companyId,
      hidden,
    ]);
    return ok({
      notices: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        title: locale === "ar" ? r.title_ar : r.title_en,
        body: locale === "ar" ? r.body_ar : r.body_en,
        data: r.data,
        read: Boolean(r.read_at),
        createdAt: toIso(r.created_at),
      })),
      unread: Number(unread?.n ?? 0),
      more: rows.length === limit,
    });
  },
  { empty: { notices: [], unread: 0, more: false } },
);

// POST /api/v1/notices/:id/read -> { id, unread } (one notice, e.g. the push the login tapped) · NOTICE_NOT_FOUND
export const readNoticeRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const r = /^[0-9a-f-]{36}$/i.test(params.id)
    ? await db.query(`UPDATE company_notices SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND company_id = $2`, [params.id, user.companyId])
    : null;
  if (!r?.rowCount) throw new AppError("NOTICE_NOT_FOUND", "This notice doesn't exist");
  const unread = await queryOne<{ n: string }>(`SELECT count(*) AS n FROM company_notices WHERE company_id = $1 AND read_at IS NULL AND kind <> ALL($2::text[])`, [user.companyId, hiddenNoticeKinds(req)]);
  return ok({ id: params.id, unread: Number(unread?.n ?? 0) });
});

// POST /api/v1/notices/read-all -> { unread: 0 }
export const readAllNoticesRoute = route(async ({ user }) => {
  await db.query(`UPDATE company_notices SET read_at = now() WHERE company_id = $1 AND read_at IS NULL`, [user.companyId]);
  return ok({ unread: 0 });
});
