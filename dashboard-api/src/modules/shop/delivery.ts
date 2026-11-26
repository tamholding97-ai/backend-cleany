import { z } from "zod";
import { CLEANY_STORE } from "@cleany/rules/shop";
import { loadShopSettings, saveShopSettings, shopSettingsBody } from "@cleany/server/shop-profile";
import { audit, snap } from "@/lib/audit";
import { db, queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";

// Cleany Shop -> Delivery & drivers (shop.view; changes shop.manage): the delivery fee, the free-delivery amount, free
// delivery on every order, "free in 2-3 days", the most of one product, the windows' capacity and the days without
// delivery; the next 7 days' windows with their orders; and the drivers (name, phone, van). Each shop has its own
// (C170: `?store=lulu`; none: Cleany's, kept in platform_settings 'shop').

const storeQuery = z.object({ store: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().trim().toLowerCase().max(40).default(CLEANY_STORE)) });

async function checkStore(store: string) {
  if (!(await queryOne(`SELECT 1 FROM shop_stores WHERE key = $1 AND deleted_at IS NULL`, [store]))) throw new AppError("STORE_NOT_FOUND", "This shop doesn't exist");
}

const loadSettings = (store: string) => loadShopSettings(db, store);

// GET /api/v1/shop/settings?store -> { store, settings: { fee, feeBaseKm, feePerKm, deliverNow, freeOver, freeAll, standardDays, maxPerProduct, capacity,
//   closedDays }, slots, days, updatedAt }
export const settingsRoute = route(
  async ({ req }) => {
    const { store } = parseQuery(req, storeQuery);
    await checkStore(store);
    return ok(await loadSettings(store));
  },
  { permission: "shop.view" },
);

// PUT /api/v1/shop/settings?store { fee, feeBaseKm?, feePerKm?, deliverNow?, freeOver, freeAll, standardDays, maxPerProduct, capacity, closedDays } -> as GET
export const saveSettingsRoute = route(
  async ({ req, user }) => {
    const { store } = parseQuery(req, storeQuery);
    await checkStore(store);
    const b = await parseBody(req, shopSettingsBody);
    const before = await snap("shop_settings", store);
    await saveShopSettings(db, store, b, user.id);
    await audit(req, user.id, { action: "shop_settings.update", entityType: "shop_store", entityId: store, before, after: await snap("shop_settings", store) });
    return ok(await loadSettings(store));
  },
  { permission: "shop.manage" },
);

// ---------------------------------------------------------------- drivers

interface DriverRow {
  id: string;
  name: string;
  phone: string;
  van_plate: string;
  is_active: boolean;
  out_now: number;
  delivered: number;
  created_at: Date;
  staff_id: string | null;
  staff_name: string | null;
  staff_login_id: string | null;
  staff_login_enabled: boolean | null;
  staff_is_driver: boolean | null;
}
const presentDriver = (d: DriverRow) => ({
  id: d.id,
  name: d.name,
  phone: d.phone,
  vanPlate: d.van_plate,
  active: d.is_active,
  outNow: d.out_now,
  delivered: d.delivered,
  createdAt: d.created_at.toISOString(),
  /**
   * The Cleany team member this driver is (26 November 2026): who signs in to the Team app with `employeeId` (null: no
   * sign-in yet, set it on the member's page) and delivers; null: not linked
   */
  staff: d.staff_id ? { id: d.staff_id, name: d.staff_name, employeeId: d.staff_login_id, appLogin: Boolean(d.staff_login_id && d.staff_login_enabled), isDriver: Boolean(d.staff_is_driver) } : null,
});
const DRIVER_SELECT = `SELECT d.id, d.name, d.phone, d.van_plate, d.is_active, d.created_at, d.staff_id,
                              s.name AS staff_name, s.login_id AS staff_login_id, s.login_enabled AS staff_login_enabled, s.is_driver AS staff_is_driver,
                              (SELECT count(*)::int FROM shop_orders o WHERE o.driver_id = d.id AND o.status = 'out_for_delivery') AS out_now,
                              (SELECT count(*)::int FROM shop_orders o WHERE o.driver_id = d.id AND o.status = 'delivered') AS delivered
                         FROM shop_drivers d LEFT JOIN company_staff s ON s.id = d.staff_id WHERE d.deleted_at IS NULL`;

// GET /api/v1/shop/drivers -> [{ id, name, phone, vanPlate, active, outNow, delivered, staff { id, name, employeeId, appLogin, isDriver } | null }]
export const driversRoute = route(async () => ok((await queryRows<DriverRow>(`${DRIVER_SELECT} ORDER BY d.is_active DESC, d.name`)).map(presentDriver)), { permission: "shop.view" });

const driverFields = {
  name: z.string().trim().min(1).max(80),
  phone: z.string().trim().regex(/^\+?[0-9 ]{6,20}$/, "Enter a phone number"),
  vanPlate: z.string().trim().max(20).default(""),
  active: z.boolean().default(true),
  /** One of Cleany's team members (GET /shop/drivers/team); null: none */
  staffId: z.string().uuid().nullable().optional(),
};

/**
 * Links a driver to one of Cleany's active team members (STAFF_NOT_FOUND otherwise; DRIVER_STAFF_TAKEN when another
 * driver has them). The member becomes a driver in the Team app (a van and this plate when it has no vehicle yet).
 */
async function linkStaff(q: Queryable, driverId: string, staffId: string | null, plate: string) {
  if (staffId) {
    const s = await q.query(`SELECT 1 FROM company_staff s JOIN companies c ON c.id = s.company_id WHERE s.id = $1 AND s.status = 'active' AND c.kind = 'cleany'`, [staffId]);
    if (!s.rowCount) throw new AppError("STAFF_NOT_FOUND", "Choose one of Cleany's team members");
    const taken = await q.query(`SELECT 1 FROM shop_drivers WHERE staff_id = $1 AND id <> $2 AND deleted_at IS NULL`, [staffId, driverId]);
    if (taken.rowCount) throw new AppError("DRIVER_STAFF_TAKEN", "This team member is another driver already");
    await q.query(
      `UPDATE company_staff SET is_driver = true, vehicle = COALESCE(vehicle, 'van'), plate = CASE WHEN COALESCE(plate, '') = '' THEN NULLIF($2, '') ELSE plate END WHERE id = $1`,
      [staffId, plate],
    );
  }
  await q.query(`UPDATE shop_drivers SET staff_id = $2 WHERE id = $1`, [driverId, staffId]);
}

// GET /api/v1/shop/drivers/team -> [{ id, name, employeeId, isDriver, driverId }] Cleany's active team members to link a driver to
// (`driverId`: the driver already linked to them; null: free)
export const driverTeamRoute = route(
  async () => {
    const rows = await queryRows<{ id: string; name: string; login_id: string | null; is_driver: boolean; driver_id: string | null }>(
      `SELECT s.id, s.name, s.login_id, s.is_driver, d.id AS driver_id
         FROM company_staff s JOIN companies c ON c.id = s.company_id
         LEFT JOIN shop_drivers d ON d.staff_id = s.id AND d.deleted_at IS NULL
        WHERE c.kind = 'cleany' AND s.status = 'active' ORDER BY s.is_driver DESC, s.name`,
    );
    return ok(rows.map((r) => ({ id: r.id, name: r.name, employeeId: r.login_id, isDriver: r.is_driver, driverId: r.driver_id })));
  },
  { permission: "shop.view" },
);

async function driver(id: string) {
  const d = /^[0-9a-f-]{36}$/i.test(id) ? await queryOne<DriverRow>(`${DRIVER_SELECT} AND d.id = $1`, [id]) : null;
  if (!d) throw new AppError("DRIVER_NOT_FOUND", "This driver doesn't exist");
  return presentDriver(d);
}

// POST /api/v1/shop/drivers { name, phone, vanPlate?, active?, staffId? } -> 201 the driver
export const createDriverRoute = route(
  async ({ req, user }) => {
    const b = await parseBody(req, z.object(driverFields));
    const r = await withTransaction(async (tx) => {
      const row = (await tx.query<{ id: string }>(`INSERT INTO shop_drivers (name, phone, van_plate, is_active) VALUES ($1, $2, $3, $4) RETURNING id`, [b.name, b.phone, b.vanPlate, b.active])).rows[0];
      if (b.staffId) await linkStaff(tx, row.id, b.staffId, b.vanPlate);
      return row;
    });
    await audit(req, user.id, { action: "shop_driver.create", entityType: "shop_driver", entityId: r!.id, summary: b.name });
    return created(await driver(r!.id));
  },
  { permission: "shop.manage" },
);

// PATCH /api/v1/shop/drivers/:id { name?, phone?, vanPlate?, active?, staffId? (null: unlink) } -> the driver
export const updateDriverRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, z.object(driverFields).partial());
    const cur = await driver(params.id);
    const cols: Array<[string, unknown]> = [
      ["name", b.name],
      ["phone", b.phone],
      ["van_plate", b.vanPlate],
      ["is_active", b.active],
    ];
    const set = cols.filter(([, v]) => v !== undefined);
    await withTransaction(async (tx) => {
      if (set.length) await tx.query(`UPDATE shop_drivers SET ${set.map(([c], i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`, [cur.id, ...set.map(([, v]) => v)]);
      if (b.staffId !== undefined && b.staffId !== (cur.staff?.id ?? null)) await linkStaff(tx, cur.id, b.staffId, b.vanPlate ?? cur.vanPlate);
    });
    await audit(req, user.id, { action: "shop_driver.update", entityType: "shop_driver", entityId: cur.id, summary: b.name ?? cur.name });
    return ok(await driver(cur.id));
  },
  { permission: "shop.manage" },
);

// DELETE /api/v1/shop/drivers/:id -> { ok } (DRIVER_BUSY while orders are out with them)
export const removeDriverRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const cur = await driver(params.id);
    if (cur.outNow > 0) throw new AppError("DRIVER_BUSY", "This driver has orders on their way");
    await queryOne(`UPDATE shop_drivers SET deleted_at = now(), is_active = false WHERE id = $1`, [cur.id]);
    await audit(req, user.id, { action: "shop_driver.delete", entityType: "shop_driver", entityId: cur.id, summary: cur.name });
    return ok({ ok: true });
  },
  { permission: "shop.manage" },
);
