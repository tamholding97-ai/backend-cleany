import { z } from "zod";
import { START_OPENS_MINUTES } from "@cleany/rules/orders";
import { orderStage, SHOP_SLOTS, shopWindow } from "@cleany/rules/shop";
import { stageOf } from "@cleany/server/shop";
import { db } from "@/lib/db";
import { ok } from "@/lib/response";
import { parseQuery, staffRoute } from "@/middleware/route";

// The Team app's "My jobs": the member's own work, site visits and Cleany Shop deliveries, in two tabs. Active: the jobs
// they're on that are assigned or under way, the site visits booked with them and the deliveries given to them. Past:
// the jobs done, the visits inspected and the orders delivered. A job taken off them, moved or cancelled leaves the list
// (their notices say so); so does a delivery. An order coming with a visit is on that visit's job (`shopOrders`).

/** A delivery time's start and end in Qatar, from the order's day and window (SQL) */
const windowAt = (edge: "from" | "to") =>
  `((o.delivery_day + CASE o.delivery_slot ${SHOP_SLOTS.map((w) => `WHEN '${w.id}' THEN time '${w[edge]}'`).join(" ")} END) AT TIME ZONE 'Asia/Qatar')`;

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
         CASE WHEN b.status = 'completed' THEN 'past' ELSE 'active' END AS tab,
         b.created_at, b.total AS money_total,
         (SELECT COALESCE(sum(p.amount), 0) FROM booking_payments p WHERE p.booking_id = b.id AND p.kind = 'charge' AND p.status = 'succeeded') AS collected
    FROM booking_assignments a
    JOIN bookings b ON b.id = a.booking_id
    JOIN service_categories c ON c.key = b.category_key
    LEFT JOIN service_areas ar ON ar.key = b.area_key
   WHERE a.staff_id = $1 AND a.removed_at IS NULL AND b.company_id = $2 AND b.status IN ('assigned', 'in_progress', 'completed')
  UNION ALL
  SELECT b.id, b.ref, 'site_visit', b.status, v.start_at, v.end_at, v.inspected_at,
         b.category_key, c.name_en, c.name_ar, b.contact_name, b.address,
         b.area_key, ar.name_en, ar.name_ar,
         CASE WHEN v.status = 'done' THEN 'past' ELSE 'active' END,
         b.created_at, NULL::numeric, NULL::numeric
    FROM booking_site_visits v
    JOIN bookings b ON b.id = v.booking_id
    JOIN service_categories c ON c.key = b.category_key
    LEFT JOIN service_areas ar ON ar.key = b.area_key
   WHERE v.staff_id = $1 AND b.company_id = $2 AND (v.status = 'done' OR (v.status = 'scheduled' AND b.status = 'visit_scheduled'))
  UNION ALL
  SELECT o.id, o.ref, 'delivery', o.status,
         -- Delivered now (Mart step 3): from when it was placed to the end of the arrival time it was given
         COALESCE(${windowAt("from")}, o.created_at), COALESCE(${windowAt("to")}, o.created_at + make_interval(mins => COALESCE(o.eta_max, 60))), o.delivered_at,
         NULL, NULL, NULL, m.name, o.address,
         o.area_key, ar.name_en, ar.name_ar,
         CASE WHEN o.status = 'delivered' THEN 'past' ELSE 'active' END,
         o.created_at, NULL::numeric, NULL::numeric
    FROM shop_orders o
    JOIN members m ON m.id = o.member_id
    LEFT JOIN service_areas ar ON ar.key = o.area_key
   WHERE o.staff_id = $1 AND o.delivery_type <> 'visit' AND o.status IN ('confirmed', 'packed', 'out_for_delivery', 'delivered')`;

type DeliveryRow = Parameters<typeof stageOf>[0] & {
  id: string;
  slot: string | null;
  total: string;
  pay_method: string;
  payment_status: string;
  items: number;
  phone: string | null;
  store_key: string;
  store_en: string;
  store_ar: string;
};

interface Row {
  id: string;
  ref: string;
  kind: "job" | "site_visit" | "delivery";
  status: string;
  start_at: Date | null;
  end_at: Date | null;
  done_at: Date | null;
  created_at: Date;
  money_total: string | null;
  collected: string | null;
  category_key: string | null;
  category_en: string | null;
  category_ar: string | null;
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
    const ids = rows.rows.filter((r) => r.kind !== "delivery").map((r) => r.id);
    const deliveryIds = rows.rows.filter((r) => r.kind === "delivery").map((r) => r.id);
    const [lines, shop, deliveries] = await Promise.all([
      ids.length
        ? db
            .query<{ booking_id: string; type_key: string; name_en: string; name_ar: string }>(
              `SELECT booking_id, type_key, name_en, name_ar FROM booking_lines WHERE booking_id = ANY($1::uuid[]) ORDER BY sort_order`,
              [ids],
            )
            .then((r) => r.rows)
        : [],
      // Shop orders coming with each visit (still to hand over)
      ids.length
        ? db
            .query<{ booking_id: string; n: number }>(
              `SELECT booking_id, count(*)::int AS n FROM shop_orders WHERE booking_id = ANY($1::uuid[]) AND delivery_type = 'visit' AND status IN ('placed', 'confirmed', 'packed', 'out_for_delivery') GROUP BY booking_id`,
              [ids],
            )
            .then((r) => new Map(r.rows.map((x) => [x.booking_id, x.n])))
        : new Map<string, number>(),
      deliveryIds.length
        ? db
            .query<DeliveryRow>(
              `SELECT o.id, o.delivery_slot AS slot, o.total, o.pay_method, o.payment_status, o.delivery_type, o.store_key, s.name_en AS store_en, s.name_ar AS store_ar,
                      o.status, o.cancelled_by, o.staff_id, o.driver_id, o.created_at, o.accepted_at, o.packed_at, o.assigned_at, o.picked_up_at, o.out_at, o.arrived_at,
                      o.delivered_at, o.failed_at, o.cancelled_at,
                      COALESCE(NULLIF(o.contact_phone, ''), (SELECT m.phone FROM members m WHERE m.id = o.member_id)) AS phone,
                      (SELECT COALESCE(sum(i.qty), 0)::int FROM shop_order_items i WHERE i.order_id = o.id) AS items
                 FROM shop_orders o JOIN shop_stores s ON s.key = o.store_key WHERE o.id = ANY($1::uuid[])`,
              [deliveryIds],
            )
            .then((r) => new Map(r.rows.map((x) => [x.id, x])))
        : new Map<string, DeliveryRow>(),
    ]);
    const total = Number(rows.rows[0]?.total ?? 0);
    return ok({
      items: rows.rows.map((r) => {
        const a = (r.address ?? {}) as Record<string, string | number | null>;
        const d = r.kind === "delivery" ? deliveries.get(r.id) : undefined;
        return {
          /** The job or site visit's booking (GET /staff/jobs/{bookingId}); null for a delivery */
          bookingId: r.kind === "delivery" ? null : r.id,
          /** A delivery's shop order (GET /staff/deliveries/{shopOrderId}); null otherwise */
          shopOrderId: r.kind === "delivery" ? r.id : null,
          ref: r.ref,
          /** job (the work) · site_visit (the inspection before a quotation) · delivery (a Cleany Shop order to deliver) */
          kind: r.kind,
          status: r.status,
          start: iso(r.start_at),
          end: iso(r.end_at),
          /** A job's Start shows from then (an hour before the arrival time); null for a site visit */
          startOpensAt: r.kind === "job" && r.start_at ? new Date(r.start_at.getTime() - START_OPENS_MINUTES * 60_000).toISOString() : null,
          /** Past: when the job was finished, or the visit inspected */
          doneAt: iso(r.done_at),
          /** When the order (or shop order) was made */
          createdAt: iso(r.created_at),
          /** A job: its total, what the team collected and what's still owed (balance above 0: collect it, a done job
           *  in Past too); null for a site visit or a delivery (a delivery: `delivery.payment`) */
          money:
            r.kind === "job" && r.money_total !== null
              ? { total: Number(r.money_total), collected: Number(r.collected ?? 0), balance: Math.round((Number(r.money_total) - Number(r.collected ?? 0)) * 100) / 100 }
              : null,
          category: r.category_key ? { key: r.category_key, nameEn: r.category_en, nameAr: r.category_ar } : null,
          services: lines.filter((l) => l.booking_id === r.id).map((l) => ({ typeKey: l.type_key, nameEn: l.name_en, nameAr: l.name_ar })),
          /** A job: the shop orders coming with the visit, still to hand over (on the job: `shopOrders`) */
          shopOrders: r.kind === "job" ? (shop.get(r.id) ?? 0) : 0,
          /** A delivery: what to bring and collect, and the delivery time's hours */
          delivery: d
            ? {
                store: { id: d.store_key, nameEn: d.store_en, nameAr: d.store_ar || d.store_en },
                type: d.delivery_type,
                /** Mart step 4: the finer step (ready, driver_assigned, picked_up, on_the_way, arrived, delivered…) */
                stage: orderStage(stageOf(d)),
                itemCount: d.items,
                total: Number(d.total),
                payment: { method: d.pay_method, status: d.payment_status },
                window: shopWindow(d.slot),
              }
            : null,
          /** A delivery's row has the phone to call (the order's contact number, else the customer's); a job's: GET /staff/jobs/{id} */
          customer: { name: r.contact_name, phone: d?.phone ?? null },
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
