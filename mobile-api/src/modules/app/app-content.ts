import type { NextRequest } from "next/server";
import { z } from "zod";
import { readAppHome } from "@cleany/rules/app-home";
import type { Locale } from "@/config/constants";
import { db, queryOne, queryRows } from "@/lib/db";
import { picturesFor } from "@/lib/media";
import { ok } from "@/lib/response";
import { authenticate } from "@/middleware/auth.middleware";
import { parseQuery, publicRoute, route } from "@/middleware/route";
import { paged, pageQuery } from "@/utils/paging";

// What the dashboard sets for the app (Customer app -> Home & pop-up, Offers & news): the Home's categories and their
// order, the next free times pop-up's rules and the Shop switches; and the offers, news and tips behind the bell.

// GET /api/v1/app/config (public) -> { categories: [{ key, visible }] in Home's order, nextAvailable, shop }
export const configRoute = publicRoute(async () => {
  const [cats, saved] = await Promise.all([
    queryRows<{ key: string }>(`SELECT key FROM service_categories WHERE is_active ORDER BY sort_order, name_en`),
    queryOne<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'app_home'`),
  ]);
  return ok(readAppHome(saved?.value ?? null, cats.map((c) => c.key)));
});

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const feedQuery = z.object({ kind: z.preprocess(blank, z.enum(["offer", "news", "tip"]).optional()), ...pageQuery });

const LIVE = `u.status = 'published' AND u.deleted_at IS NULL AND u.starts_at <= now() AND (u.ends_at IS NULL OR u.ends_at > now())`;
const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);
const memberIfSignedIn = async (req: NextRequest) => (req.headers.get("authorization") ? authenticate(req) : null);

// GET /api/v1/updates?kind=offer|news|tip&page&pageSize (public; signed in: which are new) -> { unseen, items: [{ id, kind, title, body, photo, link, startsAt, endsAt, isNew }], total, page, pageSize, pages }
export const feedRoute = publicRoute(
  async ({ req, locale }) => {
    const q = parseQuery(req, feedQuery);
    const member = await memberIfSignedIn(req);
    const seen = member ? (await queryOne<{ updates_seen_at: Date | null }>(`SELECT updates_seen_at FROM members WHERE id = $1`, [member.id]))?.updates_seen_at ?? null : null;
    const [rows, count, unseen] = await Promise.all([
      queryRows<{ id: string; kind: string; title_en: string; title_ar: string; body_en: string; body_ar: string; link_kind: string; link_value: string | null; starts_at: Date; ends_at: Date | null }>(
        `SELECT u.id, u.kind, u.title_en, u.title_ar, u.body_en, u.body_ar, u.link_kind, u.link_value, u.starts_at, u.ends_at
           FROM app_updates u WHERE ${LIVE} AND ($1::text IS NULL OR u.kind = $1)
          ORDER BY u.pinned DESC, u.starts_at DESC LIMIT $2 OFFSET $3`,
        [q.kind ?? null, q.pageSize, (q.page - 1) * q.pageSize],
      ),
      queryOne<{ n: string }>(`SELECT count(*) AS n FROM app_updates u WHERE ${LIVE} AND ($1::text IS NULL OR u.kind = $1)`, [q.kind ?? null]),
      member ? queryOne<{ n: string }>(`SELECT count(*) AS n FROM app_updates u WHERE ${LIVE} AND ($1::timestamptz IS NULL OR u.starts_at > $1)`, [seen]) : null,
    ]);
    const pics = await picturesFor("app_update", rows.map((r) => r.id));
    return ok({
      /** Signed in: how many came since the customer last opened the feed (POST /updates/seen); null for a guest */
      unseen: unseen ? Number(unseen.n) : null,
      ...paged(
        rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          title: pick(r.title_en, r.title_ar, locale),
          body: pick(r.body_en, r.body_ar, locale),
          photo: pics.get(r.id)?.photo ?? null,
          /** category: open the category's page (its key) · company: the company's page (its id) · url: a web page */
          link: r.link_kind === "none" ? null : { kind: r.link_kind, value: r.link_value },
          startsAt: r.starts_at.toISOString(),
          endsAt: r.ends_at?.toISOString() ?? null,
          isNew: member ? !seen || r.starts_at > seen : false,
        })),
        Number(count?.n ?? 0),
        q.page,
        q.pageSize,
      ),
    });
  },
  { empty: { unseen: null, items: [], total: 0, page: 1, pageSize: 20, pages: 1 } },
);

// POST /api/v1/updates/seen (signed in) -> { unseen: 0 } (the customer opened the feed)
export const seenRoute = route(async ({ member }) => {
  await db.query(`UPDATE members SET updates_seen_at = now() WHERE id = $1`, [member.id]);
  return ok({ unseen: 0 });
});
