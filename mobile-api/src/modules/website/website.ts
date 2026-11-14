import { readWebsiteChanges } from "@cleany/rules/website-content";
import { cached, ttl } from "@/lib/cache";
import { queryOne } from "@/lib/db";
import { ok } from "@/lib/response";
import { publicRoute } from "@/middleware/route";

// The website (cleany.qa) reads what the team published in the dashboard (Website -> Website content): only what
// differs from the approved design (packages/rules/src/website-content.ts); the website lays it over the design's own.

// GET /api/v1/website/content -> { changes: { texts, services, contact, social, partners }, publishedAt } (nothing published: empty changes, null)
export const contentRoute = publicRoute(
  async () => {
    const row = await cached("website:content", ttl(), () =>
      queryOne<{ changes: unknown; published_at: Date }>(`SELECT changes, published_at FROM website_publishes ORDER BY published_at DESC, id DESC LIMIT 1`),
    );
    return ok({ changes: readWebsiteChanges(row?.changes ?? null), publishedAt: row?.published_at.toISOString() ?? null });
  },
  { skipVersionCheck: true, skipMaintenance: true },
);
