import { z } from "zod";
import { CLEANY_STORE, deliveryDays, readShopSettings, SHOP_SLOTS, shopSettingsRow } from "@cleany/rules/shop";
import { addDays, qatarDay } from "@cleany/rules/team";
import { shopSettings, takenWindows } from "@cleany/server/shop";
import { audit } from "@/lib/audit";
import { db, queryOne, queryRows } from "@/lib/db";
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

async function loadSettings(store: string) {
  const now = new Date();
  const settings = await shopSettings(db, store);
  const today = qatarDay(now);
  const taken = await takenWindows(db, today, addDays(today, 7), store);
  const saved =
    store === CLEANY_STORE
      ? await queryOne<{ updated_at: Date }>(`SELECT updated_at FROM platform_settings WHERE key = 'shop'`)
      : await queryOne<{ updated_at: Date }>(`SELECT updated_at FROM shop_stores WHERE key = $1`, [store]);
  return {
    store,
    settings,
    slots: SHOP_SLOTS,
    /** The next 7 days: each window open or why not, with its orders */
    days: deliveryDays({ now, settings, taken }).map((d) => ({ ...d, slots: d.slots.map((s) => ({ ...s, orders: taken.get(`${d.day}|${s.id}`) ?? 0 })) })),
    updatedAt: saved?.updated_at.toISOString() ?? null,
  };
}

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

const settingsBody = z.object({
  fee: z.number().min(0).max(1000),
  /** Mart step 3, the fee by distance: `fee` covers `feeBaseKm` from the branch, each km more adds `feePerKm` (0: the same fee at any distance) */
  feeBaseKm: z.number().min(0).max(100).default(3),
  feePerKm: z.number().min(0).max(100).default(0),
  /** It delivers now too ("arriving in 20–40 min", from its branch that's open and nearest) */
  deliverNow: z.boolean().default(false),
  freeOver: z.number().min(0).max(100_000),
  freeAll: z.boolean(),
  standardDays: z.number().int().min(1).max(7),
  maxPerProduct: z.number().int().min(1).max(99),
  capacity: z.number().int().min(0).max(10_000),
  closedDays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(100),
});

// PUT /api/v1/shop/settings?store { fee, feeBaseKm?, feePerKm?, deliverNow?, freeOver, freeAll, standardDays, maxPerProduct, capacity, closedDays } -> as GET
export const saveSettingsRoute = route(
  async ({ req, user }) => {
    const { store } = parseQuery(req, storeQuery);
    await checkStore(store);
    const b = await parseBody(req, settingsBody);
    const today = qatarDay(new Date());
    // Past days drop off by themselves
    const s = readShopSettings(shopSettingsRow({ ...b, closedDays: b.closedDays.filter((d) => d >= today) }));
    if (store === CLEANY_STORE)
      await queryOne(
        `INSERT INTO platform_settings (key, value, updated_by) VALUES ('shop', $1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by`,
        [JSON.stringify(shopSettingsRow(s)), user.id],
      );
    else await queryOne(`UPDATE shop_stores SET settings = $2 WHERE key = $1`, [store, JSON.stringify(shopSettingsRow(s))]);
    await audit(req, user.id, {
      action: "shop_settings.update",
      entityType: store === CLEANY_STORE ? "settings" : "shop_store",
      entityId: store === CLEANY_STORE ? null : store,
      summary: `${store === CLEANY_STORE ? "" : `${store}: `}Delivery QAR ${s.fee}${s.feePerKm > 0 ? ` up to ${s.feeBaseKm} km, then QAR ${s.feePerKm} a km` : ""}${s.deliverNow ? ", delivers now" : ""}, free from QAR ${s.freeOver}${s.freeAll ? ", free on every order" : ""}; ${s.capacity || "no"} limit per window; ${s.closedDays.length} closed days`,
    });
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
}
const presentDriver = (d: DriverRow) => ({ id: d.id, name: d.name, phone: d.phone, vanPlate: d.van_plate, active: d.is_active, outNow: d.out_now, delivered: d.delivered, createdAt: d.created_at.toISOString() });
const DRIVER_SELECT = `SELECT d.id, d.name, d.phone, d.van_plate, d.is_active, d.created_at,
                              (SELECT count(*)::int FROM shop_orders o WHERE o.driver_id = d.id AND o.status = 'out_for_delivery') AS out_now,
                              (SELECT count(*)::int FROM shop_orders o WHERE o.driver_id = d.id AND o.status = 'delivered') AS delivered
                         FROM shop_drivers d WHERE d.deleted_at IS NULL`;

// GET /api/v1/shop/drivers -> [{ id, name, phone, vanPlate, active, outNow, delivered }]
export const driversRoute = route(async () => ok((await queryRows<DriverRow>(`${DRIVER_SELECT} ORDER BY d.is_active DESC, d.name`)).map(presentDriver)), { permission: "shop.view" });

const driverFields = { name: z.string().trim().min(1).max(80), phone: z.string().trim().regex(/^\+?[0-9 ]{6,20}$/, "Enter a phone number"), vanPlate: z.string().trim().max(20).default(""), active: z.boolean().default(true) };

async function driver(id: string) {
  const d = /^[0-9a-f-]{36}$/i.test(id) ? await queryOne<DriverRow>(`${DRIVER_SELECT} AND d.id = $1`, [id]) : null;
  if (!d) throw new AppError("DRIVER_NOT_FOUND", "This driver doesn't exist");
  return presentDriver(d);
}

// POST /api/v1/shop/drivers { name, phone, vanPlate?, active? } -> 201 the driver
export const createDriverRoute = route(
  async ({ req, user }) => {
    const b = await parseBody(req, z.object(driverFields));
    const r = await queryOne<{ id: string }>(`INSERT INTO shop_drivers (name, phone, van_plate, is_active) VALUES ($1, $2, $3, $4) RETURNING id`, [b.name, b.phone, b.vanPlate, b.active]);
    await audit(req, user.id, { action: "shop_driver.create", entityType: "shop_driver", entityId: r!.id, summary: b.name });
    return created(await driver(r!.id));
  },
  { permission: "shop.manage" },
);

// PATCH /api/v1/shop/drivers/:id { name?, phone?, vanPlate?, active? } -> the driver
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
    if (set.length) await queryOne(`UPDATE shop_drivers SET ${set.map(([c], i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`, [cur.id, ...set.map(([, v]) => v)]);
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
