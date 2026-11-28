import { randomUUID } from "node:crypto";
import { z } from "zod";
import { INVITE_DAYS } from "@cleany/rules/company-roles";
import { fileResponse } from "@cleany/server/booking-files";
import { squarePicture } from "@cleany/server/images";
import {
  createMember,
  createStaffInvite,
  listTeam,
  memberCreateBody,
  memberUpdateBody,
  setMemberPhoto,
  setStaffLogin,
  staffPhotoFile,
  updateDriver,
  updateMember,
} from "@cleany/server/team";
import { env } from "@/config/env";
import { CLEANY_STORE } from "@cleany/rules/shop";
import { loadShopSettings, saveShopSettings, shopSettingsBody } from "@cleany/server/shop-profile";
import { audit, snap } from "@/lib/audit";
import { db, queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { datedKey, getPrivate, putPrivate } from "@/lib/storage";
import { parseBody, parseQuery, route } from "@/middleware/route";

// Cleany Shop -> Delivery & drivers (shop.view; changes shop.manage): the delivery fee, the free-delivery amount, free
// delivery on every order, "free in 2-3 days", the most of one product, the windows' capacity and the days without
// delivery; the next 7 days' windows with their orders; and the drivers (Cleany's team members with Driver on, added here with one form). Each shop has its own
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

// 26 November 2026: Cleany Shop's drivers are Cleany's team members with Driver on. Added here with one form (who they
// are, their photo and vehicle, and their Team app sign-in: a link they open to choose their own password, or a
// password set here), listed with their employee ID, available or not. Sending an order out gives it to one of them
// (POST /shop/orders/:id/status { driverId: their id }), in their Team app. (A partner shop does the same in its own
// company dashboard: Drivers.)

/** Cleany's own company (companies.kind = 'cleany') */
async function cleanyCompanyId(q: Queryable = db) {
  const row = (await q.query<{ id: string }>(`SELECT id FROM companies WHERE kind = 'cleany' AND deleted_at IS NULL LIMIT 1`)).rows[0];
  if (!row) throw new AppError("COMPANY_NOT_FOUND", "Cleany's own company is missing (run the seeds)");
  return row.id;
}

type TeamMember = Awaited<ReturnType<typeof listTeam>>["members"][number];

/** A driver as the dashboard shows them (the photo through this API) */
function presentDriver(m: TeamMember, counts: Map<string, { out_now: number; delivered: number }>) {
  const c = counts.get(m.id);
  const signIn = m.login.employeeId && m.login.enabled ? "on" : m.invite?.status === "waiting" ? "waiting" : "none";
  return {
    /** The team member's id (send an order out with it: driverId) */
    id: m.id,
    name: m.name,
    nameAr: m.nameAr,
    phone: m.phone ?? "",
    photo: m.photo ? { ...m.photo, url: m.photo.url.replace(`/api/v1/team/${m.id}/photo`, `/api/v1/shop/drivers/${m.id}/photo`) } : null,
    vehicle: m.driver?.vehicle ?? null,
    plate: m.driver?.plate ?? "",
    /** The plate, by its earlier name (the orders' driver choice) */
    vanPlate: m.driver?.plate ?? "",
    licenceNo: m.driver?.licenceNo ?? "",
    licenceExpiry: m.driver?.licenceExpiry ?? null,
    /** Available for deliveries now (their switch in the Team app too) */
    active: Boolean(m.driver?.available),
    outNow: c?.out_now ?? 0,
    delivered: c?.delivered ?? 0,
    /** Their Team app sign-in: E and digits (null: none yet); signIn: on · waiting (a link sent) · none */
    employeeId: m.login.employeeId,
    appLogin: signIn === "on",
    signIn,
  };
}

async function loadDrivers(q: Queryable = db) {
  const companyId = await cleanyCompanyId(q);
  const { members } = await listTeam(q, companyId);
  const drivers = members.filter((m) => m.status === "active" && m.driver?.isDriver);
  const counts = await q.query<{ staff_id: string; out_now: number; delivered: number }>(
    `SELECT staff_id, count(*) FILTER (WHERE status = 'out_for_delivery')::int AS out_now, count(*) FILTER (WHERE status = 'delivered')::int AS delivered
       FROM shop_orders WHERE staff_id = ANY($1::uuid[]) GROUP BY staff_id`,
    [drivers.map((m) => m.id)],
  );
  const byId = new Map(counts.rows.map((r) => [r.staff_id, r]));
  return drivers.map((m) => presentDriver(m, byId)).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
}

async function oneDriver(id: string) {
  const d = (await loadDrivers()).find((x) => x.id === id);
  if (!d) throw new AppError("DRIVER_NOT_FOUND", "This driver doesn't exist");
  return d;
}

// GET /api/v1/shop/drivers -> [{ id, name, nameAr, phone, photo, vehicle, plate, vanPlate, licenceNo, licenceExpiry, active, outNow,
// delivered, employeeId, appLogin, signIn }] Cleany's drivers, available ones first
export const driversRoute = route(async () => ok(await loadDrivers()), { permission: "shop.view" });

const driverData = z.object({
  name: z.string().trim().min(1, "Required").max(100),
  phone: z.string().trim().max(20).default(""),
  vehicle: z.enum(["car", "van", "motorbike", "bicycle"]).nullable().default("van"),
  plate: z.string().trim().max(20).default(""),
  licenceNo: z.string().trim().max(40).default(""),
  licenceExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD").nullable().default(null),
  /** Given: their Team app password, set now. None: a link they open to choose their own */
  password: z.string().min(8, "At least 8 characters").max(100).optional(),
});

/** Drivers work any day; their hours can be set later in the company dashboard's Team */
const DRIVER_SHIFT = { days: ["sat", "sun", "mon", "tue", "wed", "thu", "fri"], from: "08:00", to: "20:00" };

/** A link (and a message ready to send by WhatsApp) for the driver to choose their password in the Team app */
async function inviteFor(q: Queryable, companyId: string, staffId: string) {
  const i = await createStaffInvite(q, companyId, staffId, null);
  const base = (env().DASHBOARD_URL ?? env().CORS_ORIGINS[0] ?? "").replace(/\/$/, "");
  const link = { en: `${base}/en/company/join?code=${i.code}`, ar: `${base}/ar/company/join?code=${i.code}` };
  return {
    employeeId: i.employeeId,
    code: i.code,
    expiresAt: i.expiresAt,
    link,
    message: {
      en: `Hello ${i.name}, Cleany has added you to the Cleany Team app as a driver. Choose your password here: ${link.en}\nOr enter the code ${i.code} in the Team app.\nYour employee ID: ${i.employeeId}. The invitation works for ${INVITE_DAYS} days.`,
      ar: `مرحبًا ${i.nameAr}، أضافتك كليني إلى تطبيق الفريق من كليني كسائق. اختر كلمة المرور من هنا: ${link.ar}\nأو أدخل الرمز ${i.code} في تطبيق الفريق.\nرقمك الوظيفي: ${i.employeeId}. تعمل الدعوة لمدة ${INVITE_DAYS} أيام.`,
    },
  };
}

// POST /api/v1/shop/drivers (multipart/form-data: `data`, { name, phone?, vehicle?, plate?, licenceNo?, licenceExpiry?, password? }
// as JSON, and `photo`, required) -> 201 { driver, invite: { employeeId, code, expiresAt, link, message } | null,
// login: { employeeId } | null }: one of Cleany's team members, a driver, available, with their Team app sign-in (a
// link to choose their password, or the password given) · MEMBER_PHOTO_REQUIRED · FILE_TOO_LARGE · FILE_NOT_IMAGE
export const createDriverRoute = route(
  async ({ req, user }) => {
    if (!(req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) throw new AppError("MEMBER_PHOTO_REQUIRED", "Add the driver's photo");
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw new AppError("INVALID_REQUEST", "Send the driver as multipart/form-data");
    }
    const photo = form.get("photo");
    if (!(photo instanceof File) || photo.size === 0) throw new AppError("MEMBER_PHOTO_REQUIRED", "Add the driver's photo");
    if (photo.size > 10 * 1024 * 1024) throw new AppError("FILE_TOO_LARGE", "The photo is too big. The limit is 10 MB.");
    let json: unknown;
    try {
      json = JSON.parse(String(form.get("data") ?? ""));
    } catch {
      throw new AppError("VALIDATION_ERROR", "data: the driver as JSON");
    }
    const parsed = driverData.safeParse(json);
    if (!parsed.success) throw new AppError("VALIDATION_ERROR", parsed.error.issues.map((i) => `${i.path.join(".") || "data"}: ${i.message}`).join("; "));
    const b = parsed.data;
    const picture = await squarePicture(Buffer.from(await photo.arrayBuffer()));
    const fileId = randomUUID();
    const key = `${datedKey("staff", fileId)}.webp`;
    await putPrivate(key, picture.body);
    const out = await withTransaction(async (q) => {
      const companyId = await cleanyCompanyId(q);
      const m = await createMember(q, companyId, memberCreateBody.parse({ name: b.name, phone: b.phone, jobTitle: "Driver", jobTitleAr: "سائق", skills: [], shift: DRIVER_SHIFT }));
      await setMemberPhoto(q, companyId, m.id, { id: fileId, key, size: picture.body.length, width: picture.width, height: picture.height, name: photo.name || "photo", by: null }, null);
      await updateDriver(q, companyId, m.id, { isDriver: true, available: true, vehicle: b.vehicle, plate: b.plate, licenceNo: b.licenceNo, licenceExpiry: b.licenceExpiry }, null);
      if (b.password) {
        const login = await setStaffLogin(q, companyId, m.id, { password: b.password });
        return { id: m.id, invite: null, login: { employeeId: login.employeeId } };
      }
      return { id: m.id, invite: await inviteFor(q, companyId, m.id), login: null };
    });
    await audit(req, user.id, { action: "shop_driver.create", entityType: "company_staff", entityId: out.id, summary: b.name });
    return created({ driver: await oneDriver(out.id), invite: out.invite, login: out.login });
  },
  { permission: "shop.manage" },
);

const driverUpdate = z
  .object({
    name: z.string().trim().min(1).max(100),
    phone: z.string().trim().max(20),
    vehicle: z.enum(["car", "van", "motorbike", "bicycle"]).nullable(),
    plate: z.string().trim().max(20),
    licenceNo: z.string().trim().max(40),
    licenceExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD").nullable(),
    /** Available for deliveries now */
    active: z.boolean(),
  })
  .partial();

// PATCH /api/v1/shop/drivers/:id { name?, phone?, vehicle?, plate?, licenceNo?, licenceExpiry?, active? } -> the driver
export const updateDriverRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, driverUpdate);
    const cur = await oneDriver(params.id);
    await withTransaction(async (q) => {
      const companyId = await cleanyCompanyId(q);
      if (b.name !== undefined || b.phone !== undefined) await updateMember(q, companyId, cur.id, memberUpdateBody.parse({ name: b.name, phone: b.phone }));
      const driver = { vehicle: b.vehicle, plate: b.plate, licenceNo: b.licenceNo, licenceExpiry: b.licenceExpiry, available: b.active };
      if (Object.values(driver).some((v) => v !== undefined)) await updateDriver(q, companyId, cur.id, driver, null);
    });
    await audit(req, user.id, { action: "shop_driver.update", entityType: "company_staff", entityId: cur.id, summary: b.name ?? cur.name });
    return ok(await oneDriver(cur.id));
  },
  { permission: "shop.manage" },
);

// DELETE /api/v1/shop/drivers/:id -> { ok }: no longer a driver (they stay on Cleany's team; DRIVER_BUSY while orders are out with them)
export const removeDriverRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const cur = await oneDriver(params.id);
    if (cur.outNow > 0) throw new AppError("DRIVER_BUSY", "This driver has orders on their way");
    await withTransaction(async (q) => updateDriver(q, await cleanyCompanyId(q), cur.id, { isDriver: false, available: false }, null));
    await audit(req, user.id, { action: "shop_driver.delete", entityType: "company_staff", entityId: cur.id, summary: cur.name });
    return ok({ ok: true });
  },
  { permission: "shop.manage" },
);

// POST /api/v1/shop/drivers/:id/invite -> { employeeId, code, expiresAt, link, message }: a new link to choose their password (the last one ends)
export const driverInviteRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const cur = await oneDriver(params.id);
    const invite = await withTransaction(async (q) => inviteFor(q, await cleanyCompanyId(q), cur.id));
    await audit(req, user.id, { action: "shop_driver.invite", entityType: "company_staff", entityId: cur.id, summary: cur.name });
    return ok(invite);
  },
  { permission: "shop.manage" },
);

// POST /api/v1/shop/drivers/:id/password { password } -> { employeeId }: their Team app password, set now (their other sign-ins end)
export const driverPasswordRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const { password } = await parseBody(req, z.object({ password: z.string().min(8, "At least 8 characters").max(100) }));
    const cur = await oneDriver(params.id);
    const login = await withTransaction(async (q) => setStaffLogin(q, await cleanyCompanyId(q), cur.id, { password }));
    await audit(req, user.id, { action: "shop_driver.password", entityType: "company_staff", entityId: cur.id, summary: cur.name });
    return ok({ employeeId: login.employeeId });
  },
  { permission: "shop.manage" },
);

// GET /api/v1/shop/drivers/:id/photo -> the driver's photo (signed in)
export const driverPhotoRoute = route<{ id: string }>(
  async ({ params }) => {
    const file = await staffPhotoFile(db, params.id, await cleanyCompanyId());
    const body = file ? await getPrivate(file.storage_key) : null;
    if (!file || !body) throw new AppError("FILE_NOT_FOUND", "There's no photo");
    return fileResponse(file, body);
  },
  { permission: "shop.view" },
);

/** The Cleany team driver an order goes out with: their id, or an earlier Delivery & drivers entry linked to one */
export async function cleanyDriver(q: Queryable, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { rows } = await q.query<{ id: string; legacy: string | null }>(
    `SELECT s.id, NULL::uuid AS legacy FROM company_staff s JOIN companies c ON c.id = s.company_id
      WHERE s.id = $1 AND c.kind = 'cleany' AND s.status = 'active' AND s.is_driver
     UNION ALL
     SELECT d.staff_id, d.id FROM shop_drivers d JOIN company_staff s ON s.id = d.staff_id AND s.status = 'active'
      WHERE d.id = $1 AND d.deleted_at IS NULL AND d.is_active
     LIMIT 1`,
    [id],
  );
  return rows[0] ? { staffId: rows[0].id, legacyId: rows[0].legacy } : null;
}
