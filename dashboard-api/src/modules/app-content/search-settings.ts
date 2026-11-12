import { z } from "zod";
import { audit } from "@/lib/audit";
import { db, queryOne, queryRows } from "@/lib/db";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";

// Customer app -> Search (appContent.manage): the popular searches the app's Search screen suggests (English and
// Arabic, in order), and what customers search: the most searched words and the ones that found nothing (a service
// or product people want, or a word to add to a product's search words).

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const MAX_POPULAR = 12;

async function popular() {
  const row = await queryOne<{ value: { popular?: Array<{ en?: string; ar?: string }> }; updated_at: Date }>(`SELECT value, updated_at FROM platform_settings WHERE key = 'search'`);
  return { popular: (row?.value?.popular ?? []).map((p) => ({ en: p.en ?? "", ar: p.ar ?? "" })), updatedAt: row?.updated_at.toISOString() ?? null };
}

const statsQuery = z.object({ days: z.preprocess(blank, z.coerce.number().int().refine((d) => [7, 30, 90].includes(d)).default(30)) });

// GET /api/v1/search-settings?days=7|30|90 -> { popular: [{ en, ar }], updatedAt, days, searches, people, top: [{ query, searches, people, results }], noResults: [{ query, searches, people, lastAt }] }
export const getRoute = route(
  async ({ req }) => {
    const { days } = parseQuery(req, statsQuery);
    const [p, totals, top, none] = await Promise.all([
      popular(),
      queryOne<{ searches: number; people: number }>(
        `SELECT count(*)::int AS searches, count(DISTINCT COALESCE(member_id::text, device_id))::int AS people FROM search_queries WHERE created_at > now() - make_interval(days => $1)`,
        [days],
      ),
      queryRows<{ query: string; searches: number; people: number; results: number }>(
        `SELECT (array_agg(query ORDER BY created_at DESC))[1] AS query, count(*)::int AS searches, count(DISTINCT COALESCE(member_id::text, device_id))::int AS people,
                (array_agg(results ORDER BY created_at DESC))[1] AS results
           FROM search_queries WHERE created_at > now() - make_interval(days => $1) GROUP BY normalized ORDER BY people DESC, searches DESC LIMIT 20`,
        [days],
      ),
      queryRows<{ query: string; searches: number; people: number; last_at: Date }>(
        `SELECT (array_agg(query ORDER BY created_at DESC))[1] AS query, count(*)::int AS searches, count(DISTINCT COALESCE(member_id::text, device_id))::int AS people, max(created_at) AS last_at
           FROM search_queries WHERE created_at > now() - make_interval(days => $1) AND results = 0 GROUP BY normalized ORDER BY people DESC, searches DESC LIMIT 20`,
        [days],
      ),
    ]);
    return ok({ ...p, days, searches: totals?.searches ?? 0, people: totals?.people ?? 0, top, noResults: none.map((n) => ({ query: n.query, searches: n.searches, people: n.people, lastAt: n.last_at.toISOString() })) });
  },
  { permission: "appContent.manage" },
);

const saveBody = z.object({
  popular: z
    .array(z.object({ en: z.string().trim().min(1, "Write the English words").max(60), ar: z.string().trim().max(60).default("") }))
    .max(MAX_POPULAR),
});

// PUT /api/v1/search-settings { popular: [{ en, ar }] } (up to 12, in order) -> { popular, updatedAt }
export const saveRoute = route(
  async ({ req, user }) => {
    const b = await parseBody(req, saveBody);
    await db.query(
      `INSERT INTO platform_settings (key, value, updated_by) VALUES ('search', $1, $2) ON CONFLICT (key) DO UPDATE SET value = platform_settings.value || EXCLUDED.value, updated_by = EXCLUDED.updated_by`,
      [JSON.stringify({ popular: b.popular }), user.id],
    );
    await audit(req, user.id, { action: "search_settings.update", entityType: "settings", entityId: null, summary: `Popular searches: ${b.popular.map((p) => p.en).join(", ") || "none"}` });
    return ok(await popular());
  },
  { permission: "appContent.manage" },
);

/** The job "search-cleanup": searches kept a year, a guest's recently viewed 90 days */
export async function trimSearchHistory() {
  const [q, v] = await Promise.all([
    db.query(`DELETE FROM search_queries WHERE created_at < now() - interval '365 days'`),
    db.query(`DELETE FROM recently_viewed WHERE (member_id IS NULL AND viewed_at < now() - interval '90 days') OR viewed_at < now() - interval '365 days'`),
  ]);
  return { searches: q.rowCount ?? 0, viewed: v.rowCount ?? 0 };
}
