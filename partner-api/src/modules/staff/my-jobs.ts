import { z } from "zod";
import { START_OPENS_MINUTES } from "@cleany/rules/orders";
import { db } from "@/lib/db";
import { ok } from "@/lib/response";
import { parseQuery, staffRoute } from "@/middleware/route";

// The Team app's "My jobs": the member's own work and site visits, in two tabs. Active: the jobs they're on that are
// assigned or under way, and the site visits booked with them. Past: the jobs done and the visits inspected. A job
// taken off them, moved or cancelled leaves the list (their notices say so).

const jobsQuery = z.object({
  tab: z.enum(["active", "past"]).default("active"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/** Every job and site visit of the member, with its tab ($1 the member, $2 their company) */
const MY_JOBS = `
  SELECT b.id, b.ref, 'job' AS kind, b.status, b.start_at AS start_at, b.end_at AS end_at, b.completed_at AS done_at,
         b.category_key, c.name_en AS category_en, c.name_ar AS category_ar, b.contact_name, b.address,
         b.area_key, ar.name_en AS area_en, ar.name_ar AS area_ar,
         CASE WHEN b.status = 'completed' THEN 'past' ELSE 'active' END AS tab
    FROM booking_assignments a
    JOIN bookings b ON b.id = a.booking_id
    JOIN service_categories c ON c.key = b.category_key
    LEFT JOIN service_areas ar ON ar.key = b.area_key
   WHERE a.staff_id = $1 AND a.removed_at IS NULL AND b.company_id = $2 AND b.status IN ('assigned', 'in_progress', 'completed')
  UNION ALL
  SELECT b.id, b.ref, 'site_visit', b.status, v.start_at, v.end_at, v.inspected_at,
         b.category_key, c.name_en, c.name_ar, b.contact_name, b.address,
         b.area_key, ar.name_en, ar.name_ar,
         CASE WHEN v.status = 'done' THEN 'past' ELSE 'active' END
    FROM booking_site_visits v
    JOIN bookings b ON b.id = v.booking_id
    JOIN service_categories c ON c.key = b.category_key
    LEFT JOIN service_areas ar ON ar.key = b.area_key
   WHERE v.staff_id = $1 AND b.company_id = $2 AND (v.status = 'done' OR (v.status = 'scheduled' AND b.status = 'visit_scheduled'))`;

interface Row {
  id: string;
  ref: string;
  kind: "job" | "site_visit";
  status: string;
  start_at: Date | null;
  end_at: Date | null;
  done_at: Date | null;
  category_key: string;
  category_en: string;
  category_ar: string;
  contact_name: string;
  address: Record<string, unknown> | null;
  area_key: string | null;
  area_en: string | null;
  area_ar: string | null;
  total: string;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

// GET /api/v1/staff/jobs?tab=active|past&page&pageSize -> { items, counts: { active, past }, total, page, pageSize, pages }
//   Active: soonest first; Past: latest done first
export const jobsRoute = staffRoute(
  async ({ req, staff }) => {
    const { tab, page, pageSize } = parseQuery(req, jobsQuery);
    const [rows, counts] = await Promise.all([
      db.query<Row>(
        `WITH j AS (${MY_JOBS}) SELECT *, count(*) OVER () AS total FROM j WHERE tab = $3
          ORDER BY ${tab === "active" ? "start_at ASC NULLS LAST, ref" : "COALESCE(done_at, start_at) DESC NULLS LAST, ref DESC"} LIMIT $4 OFFSET $5`,
        [staff.id, staff.companyId, tab, pageSize, (page - 1) * pageSize],
      ),
      db.query<{ active: number; past: number }>(
        `WITH j AS (${MY_JOBS}) SELECT count(*) FILTER (WHERE tab = 'active')::int AS active, count(*) FILTER (WHERE tab = 'past')::int AS past FROM j`,
        [staff.id, staff.companyId],
      ),
    ]);
    const ids = rows.rows.map((r) => r.id);
    const lines = ids.length
      ? (
          await db.query<{ booking_id: string; type_key: string; name_en: string; name_ar: string }>(
            `SELECT booking_id, type_key, name_en, name_ar FROM booking_lines WHERE booking_id = ANY($1::uuid[]) ORDER BY sort_order`,
            [ids],
          )
        ).rows
      : [];
    const total = Number(rows.rows[0]?.total ?? 0);
    return ok({
      items: rows.rows.map((r) => {
        const a = (r.address ?? {}) as Record<string, string | number | null>;
        return {
          bookingId: r.id,
          ref: r.ref,
          /** job (the work) · site_visit (the inspection before a quotation) */
          kind: r.kind,
          status: r.status,
          start: iso(r.start_at),
          end: iso(r.end_at),
          /** A job's Start shows from then (an hour before the arrival time); null for a site visit */
          startOpensAt: r.kind === "job" && r.start_at ? new Date(r.start_at.getTime() - START_OPENS_MINUTES * 60_000).toISOString() : null,
          /** Past: when the job was finished, or the visit inspected */
          doneAt: iso(r.done_at),
          category: { key: r.category_key, nameEn: r.category_en, nameAr: r.category_ar },
          services: lines.filter((l) => l.booking_id === r.id).map((l) => ({ typeKey: l.type_key, nameEn: l.name_en, nameAr: l.name_ar })),
          customer: { name: r.contact_name },
          area: r.area_key ? { key: r.area_key, nameEn: r.area_en, nameAr: r.area_ar } : null,
          address: { zone: a.zone ?? "", street: a.street ?? "", building: a.building ?? "", buildingName: a.buildingName ?? "", unit: a.unit ?? "", floor: a.floor ?? "" },
        };
      }),
      counts: counts.rows[0] ?? { active: 0, past: 0 },
      total,
      page,
      pageSize,
      pages: Math.ceil(total / pageSize),
    });
  },
  { empty: { items: [], counts: { active: 0, past: 0 }, total: 0, page: 1, pageSize: 20, pages: 0 } },
);
