import { z } from "zod";
import { boundsOf, inBoundary, readBoundary, readZones, type AreaBoundary } from "@cleany/rules/areas";
import type { Locale } from "@/config/constants";
import { queryRows } from "@/lib/db";
import { ok } from "@/lib/response";
import { parseQuery, publicRoute } from "@/middleware/route";

// The areas Cleany serves (dashboard → Areas & hours), for the app's map: their names, the Qatar zones each covers,
// and its outline (GeoJSON, [longitude, latitude]) with its box and middle; and "which area is this pin in".

interface Row {
  key: string;
  name_en: string;
  name_ar: string;
  zones: number[];
  boundary: unknown;
}

const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);

async function liveAreas() {
  const rows = await queryRows<Row>(`SELECT key, name_en, name_ar, zones, boundary FROM service_areas WHERE is_active ORDER BY sort_order, key`);
  return rows.map((r) => {
    let boundary: AreaBoundary | null = null;
    try {
      boundary = readBoundary(r.boundary);
    } catch {
      boundary = null;
    }
    return { ...r, zones: readZones(r.zones), boundary };
  });
}

const present = (a: Awaited<ReturnType<typeof liveAreas>>[number], locale: Locale) => {
  const box = a.boundary ? boundsOf(a.boundary) : null;
  return { key: a.key, name: pick(a.name_en, a.name_ar, locale), nameEn: a.name_en, nameAr: a.name_ar, zones: a.zones, boundary: a.boundary, bounds: box?.bounds ?? null, center: box?.center ?? null };
};

// GET /api/v1/areas (public) -> { items: [{ key, name, nameEn, nameAr, zones, boundary, bounds, center }] } in the dashboard's order
export const listRoute = publicRoute(async ({ locale }) => ok({ items: (await liveAreas()).map((a) => present(a, locale)) }), { empty: { items: [] } });

const lookupQuery = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});

// GET /api/v1/areas/lookup?lat&lng (public) -> { area: { key, name, nameEn, nameAr } | null } (the area whose outline holds the
// pin; null outside them all, or when no outline is set yet)
export const lookupRoute = publicRoute(
  async ({ req, locale }) => {
    const q = parseQuery(req, lookupQuery);
    const hit = (await liveAreas()).find((a) => a.boundary && inBoundary(a.boundary, q.lat, q.lng));
    return ok({ area: hit ? { key: hit.key, name: pick(hit.name_en, hit.name_ar, locale), nameEn: hit.name_en, nameAr: hit.name_ar } : null });
  },
  { empty: { area: null } },
);
