import { z } from "zod";
import { canCollectLater, deliverySteps, FAIL_REASON_TEXT, FAIL_REASONS, NO_PHOTO_REASON_TEXT, NO_PHOTO_REASONS, POSITION_EVERY_SECONDS } from "@cleany/rules/shop";
import { bookingFileFor, fileResponse, readStepForm, type BookingFile } from "@cleany/server/booking-files";
import { liveTicket } from "@cleany/server/live";
import { askNoPhoto, noPhotoRequest } from "@cleany/server/shop-no-photo";
import { collectShopPayment, presentShopOrder, recordPosition, SHOP_ORDER_SELECT, shopDeliveryPhotos, shopDeliveryStep, shopOrderItems, type DeliveryStep, type ShopOrderRow } from "@cleany/server/shop";
import { env } from "@/config/env";
import { db, queryOne, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { getPrivate, putPrivate } from "@/lib/storage";
import { ok } from "@/lib/response";
import type { StaffUser } from "@/middleware/auth.middleware";
import { staffRoute } from "@/middleware/route";
import { photosOf, productPhotos } from "@/modules/shop/orders";

// The Team app's deliveries: the team member the shop's company gave the delivery to (it's in their My jobs) runs it:
// picked up (ready then, if the shop didn't mark it), on the way (the customer is told and follows it on the map),
// arrived at the door (optional), the delivery photo, delivered with the payment, or failed with a reason (Mart step 4:
// it goes back to the shop). While a delivery is under way the app sends where it is (POST /staff/position, about every
// 5 seconds). An order coming with the customer's visit is handed over by the visit's team (it's on the visit's job,
// GET /staff/jobs/{id} → shopOrders), without the photo.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const notMine = () => new AppError("SHOP_ORDER_NOT_FOUND", "This delivery isn't yours");

/**
 * The member's part in the order: its driver, on the team of the visit it comes with, or the driver it just failed with
 * (`was_driver`: they may still read it for 15 minutes, a step sent twice; no step is open); null when none
 */
async function myRole(q: Queryable, staff: StaffUser, id: string): Promise<"driver" | "visit_team" | "was_driver" | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const r = await queryOne<{ driver: boolean; team: boolean; was: boolean }>(
    `SELECT o.delivery_type <> 'visit' AND o.staff_id = $2 AS driver,
            o.delivery_type = 'visit' AND EXISTS (SELECT 1 FROM booking_assignments a JOIN bookings b ON b.id = a.booking_id
                                                    WHERE a.booking_id = o.booking_id AND a.staff_id = $2 AND a.removed_at IS NULL AND b.company_id = $3) AS team,
            o.staff_id IS NULL AND o.failed_by = $2 AND o.failed_at > now() - interval '15 minutes' AS was
       FROM shop_orders o WHERE o.id = $1`,
    [id, staff.id, staff.companyId],
    q,
  );
  return r?.driver ? "driver" : r?.team ? "visit_team" : r?.was ? "was_driver" : null;
}

/** The member may run its steps (its driver, or the visit's team) */
const mayRun = async (q: Queryable, staff: StaffUser, id: string) => {
  const role = await myRole(q, staff, id);
  return role === "driver" || role === "visit_team";
};

/** Why a delivery can fail, for the app's choice (`other` needs a note) */
const FAIL_CHOICES = FAIL_REASONS.map((key) => ({ key, name: FAIL_REASON_TEXT[key], noteRequired: key === "other" }));
/** After delivery 8: why the photo can't be taken, for the app's choice (`other` needs a note) */
const NO_PHOTO_CHOICES = NO_PHOTO_REASONS.map((key) => ({ key, name: NO_PHOTO_REASON_TEXT[key], noteRequired: key === "other" }));

/** The delivery as the member sees it: whom and where, what to bring, the money to collect, and their steps */
async function delivery(staff: StaffUser, id: string) {
  const role = await myRole(db, staff, id);
  if (!role) throw notMine();
  const r = await queryOne<ShopOrderRow>(`${SHOP_ORDER_SELECT} WHERE o.id = $1`, [id]);
  if (!r) throw notMine();
  const o = presentShopOrder(r);
  const [items, photos, asked] = await Promise.all([shopOrderItems(db, [r.id]), shopDeliveryPhotos(db, r.id), noPhotoRequest(db, r)]);
  const list = items.get(r.id) ?? [];
  const [pictures, logos] = await Promise.all([productPhotos(list.map((i) => i.productId)), photosOf("shop_store", "logo", [r.store_id])]);
  const url = (f: BookingFile) => ({ ...f, url: `/api/v1/staff/deliveries/${r.id}/files/${f.id}` });
  // The photos of this attempt (taken since its last failed delivery: an earlier attempt's don't count)
  const since = o.failed ? new Date(o.failed.at!).getTime() : 0;
  const current = photos.filter((f) => new Date(f.createdAt).getTime() > since).length;
  const steps = deliverySteps({ status: o.status, deliveryType: o.delivery.type, pickedUp: Boolean(o.times.pickedUp), arrived: Boolean(o.times.arrived), photos: current, noPhoto: o.noPhoto });
  const none = { pickUp: false, onTheWay: false, arrive: false, photo: false, deliver: false, fail: false };
  return {
    id: o.id,
    ref: o.ref,
    /** The shop the items come from (where to pick them up) */
    store: { id: o.store.key, nameEn: o.store.nameEn, nameAr: o.store.nameAr, logo: logos.get(r.store_id) ?? null },
    status: o.status,
    /** Mart step 4: the finer step, and the timeline of them (labels in both languages) */
    stage: o.stage,
    stages: o.stages,
    /** driver (the delivery is theirs) · visit_team (it comes with the visit they're on) · was_driver (it failed with them: back at the shop) */
    role,
    // The number to call for this order: the one the customer gave for it, or their own
    customer: { name: o.customer.name, phone: o.contactPhone || o.customer.phone },
    address: o.address,
    notes: o.notes,
    delivery: o.delivery,
    items: list.map((i) => ({ ...i, photo: pictures.get(i.productId) ?? null })),
    itemCount: o.itemCount,
    subtotal: o.subtotal,
    fee: o.fee,
    total: o.total,
    /** What to collect: the total when `status` is due (cash or card on delivery); nothing when paid online */
    payment: o.payment,
    times: o.times,
    /** The delivery photos (POST …/photo, or with delivered) */
    deliveryPhotos: photos.map(url),
    /** The last failed delivery (null: none) */
    failed: o.failed,
    /**
     * After delivery 8: this attempt's request to deliver without the photo (null: none): `status` pending (waiting for
     * the shop) · approved (deliver it without the photo) · refused (`decisionNote`: why; take the photo or mark it
     * failed) · withdrawn (the photo was taken), `reason`, `reasonText`, `note`, `decidedBy { type: shop · cleany, name }`
     */
    photoException: asked,
    can: {
      ...(o.status === "cancelled" || role === "was_driver" ? none : { pickUp: steps.pickUp, onTheWay: steps.onTheWay, arrive: steps.arrive, photo: steps.photo, deliver: steps.deliver, fail: steps.fail }),
      /** Delivered is refused until the delivery photo is up (PHOTO_REQUIRED), unless delivering without it was approved; not for the visit's team */
      needsPhoto: steps.needsPhoto,
      /** After delivery 8: the photo can't be taken: ask the shop (POST …/no-photo { reason, note }) */
      askNoPhoto: role === "driver" && o.status !== "cancelled" && steps.askNoPhoto,
      /** Delivered without the money: record it now (POST /staff/deliveries/{id}/payment) */
      collect: role !== "was_driver" && canCollectLater(o),
    },
    /** Why it can fail (POST …/failed { reason, note }) */
    failReasons: FAIL_CHOICES,
    /** After delivery 8: why the photo can't be taken (POST …/no-photo { reason, note }) */
    noPhotoReasons: NO_PHOTO_CHOICES,
  };
}

// GET /api/v1/staff/deliveries/:id -> the delivery (SHOP_ORDER_NOT_FOUND when it isn't the member's)
export const deliveryRoute = staffRoute<{ id: string }>(async ({ params, staff }) => ok(await delivery(staff, params.id)));

const actorOf = (staff: StaffUser) => ({ type: "staff" as const, id: staff.id });

/** A step in a transaction, if the delivery is the member's, answering the delivery as it is now */
const step = (move: "pick_up" | "on_the_way" | "arrive") =>
  staffRoute<{ id: string }>(async ({ params, staff }) => {
    await withTransaction(async (q) => {
      if (!(await mayRun(q, staff, params.id))) throw notMine();
      await shopDeliveryStep(q, params.id, actorOf(staff), move);
    });
    return ok(await delivery(staff, params.id));
  });

// POST /api/v1/staff/deliveries/:id/picked-up -> the delivery (ready, if the shop didn't mark it)
export const pickedUpRoute = step("pick_up");
// POST /api/v1/staff/deliveries/:id/on-the-way -> the delivery (out for delivery: the customer is told and follows it; not with a visit)
export const onTheWayRoute = step("on_the_way");
// POST /api/v1/staff/deliveries/:id/arrived -> the delivery (at the customer's door; optional; not with a visit)
export const arrivedRoute = step("arrive");

/** A number from a form field or JSON (blank: none) */
const num = (v: unknown) => (v === "" || v === null || v === undefined ? undefined : typeof v === "string" ? Number(v) : v);
/** Where the driver's phone is, with the photo (optional: else its last position, from the last 2 minutes) */
const placeFields = {
  lat: z.preprocess(num, z.number().min(-90).max(90).optional()),
  lng: z.preprocess(num, z.number().min(-180).max(180).optional()),
};
const placeOf = (b: { lat?: number; lng?: number }) => (b.lat !== undefined && b.lng !== undefined ? { lat: b.lat, lng: b.lng } : null);

export const photoBody = z.object(placeFields);

// POST /api/v1/staff/deliveries/:id/photo (multipart/form-data: 1–4 `photos`, and `lat`, `lng` where the phone is) ->
// the delivery (the photo before delivered; up to 4 in all) · PHOTO_REQUIRED (none sent) · TOO_MANY_PHOTOS · FILE_TOO_LARGE
export const photoRoute = staffRoute<{ id: string }>(async ({ req, params, staff }) => {
  const form = await readStepForm(req);
  if (!form?.photos.length) throw new AppError("PHOTO_REQUIRED", "Send the delivery photo (multipart/form-data, field photos)");
  const b = photoBody.parse(form.fields);
  await withTransaction(async (q) => {
    if (!(await mayRun(q, staff, params.id))) throw notMine();
    await shopDeliveryStep(q, params.id, actorOf(staff), "photo", { photos: { files: form.photos, putPrivate }, at: placeOf(b) });
  });
  return ok(await delivery(staff, params.id));
});

export const failedBody = z
  .object({
    reason: z.enum(FAIL_REASONS),
    /** The driver's words for the shop (needed with `other`) */
    note: z.preprocess(blank, z.string().trim().max(500).optional()),
  })
  .refine((b) => b.reason !== "other" || Boolean(b.note), { message: "Write what happened", path: ["note"] });

// POST /api/v1/staff/deliveries/:id/failed { reason: no_answer|wrong_address|refused|no_access|other, note? } -> the
// delivery (back at the shop, ready for pickup, with no driver: the customer and the shop are told; `role` was_driver)
export const failedRoute = staffRoute<{ id: string }>(async ({ req, params, staff }) => {
  const b = await parseJson(req, failedBody);
  await withTransaction(async (q) => {
    const role = await myRole(q, staff, params.id);
    // Sent twice: it's back at the shop already
    if (role === "was_driver") return;
    if (!role) throw notMine();
    await shopDeliveryStep(q, params.id, actorOf(staff), "fail", { fail: { reason: b.reason, note: b.note ?? null } });
  });
  return ok(await delivery(staff, params.id));
});

export const noPhotoBody = z
  .object({
    reason: z.enum(NO_PHOTO_REASONS),
    /** The driver's words for the shop (needed with `other`) */
    note: z.preprocess(blank, z.string().trim().max(500).optional()),
  })
  .refine((b) => b.reason !== "other" || Boolean(b.note), { message: "Write why", path: ["note"] });

// POST /api/v1/staff/deliveries/:id/no-photo { reason: camera|upload|customer|other, note? } -> the delivery (after
// delivery 8: the photo can't be taken, so the shop is asked: `photoException` pending; approved, delivered needs no
// photo; refused, take it or mark the delivery failed; sent again while it waits or once approved: as it is) ·
// PHOTO_TAKEN (the photo is up: mark it delivered) · WRONG_STEP (not picked up yet; the visit's team needs no photo)
export const noPhotoRoute = staffRoute<{ id: string }>(async ({ req, params, staff }) => {
  const b = await parseJson(req, noPhotoBody);
  await withTransaction(async (q) => {
    const role = await myRole(q, staff, params.id);
    if (!role) throw notMine();
    if (role !== "driver") throw new AppError("WRONG_STEP", role === "visit_team" ? "The visit's team hands it over without a photo" : "This step isn't open now");
    await askNoPhoto(q, staff.id, params.id, { reason: b.reason, note: b.note ?? null });
  });
  return ok(await delivery(staff, params.id));
});

export const deliveredBody = z.object({
  /** Paid on delivery: false when the money couldn't be collected (it stays owed; Cleany's company is told) */
  collected: z.preprocess((v) => (v === "true" ? true : v === "false" ? false : blank(v)), z.boolean().default(true)),
  /** How the customer paid, when it isn't the way they chose at checkout */
  method: z.preprocess(blank, z.enum(["cash", "card_on_delivery"]).optional()),
  ...placeFields,
});

/** A JSON body, or none at all */
async function parseJson<T extends z.ZodTypeAny>(req: Request, schema: T): Promise<z.infer<T>> {
  const text = await req.text();
  let raw: unknown = {};
  try {
    raw = text.trim() ? JSON.parse(text) : {};
  } catch {
    throw new AppError("INVALID_REQUEST", "Send JSON");
  }
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) throw parsed.error;
  return parsed.data;
}

/** The delivered step's fields: multipart/form-data (with `photos`), JSON, or no body at all */
async function deliveredInput(req: Request) {
  const form = await readStepForm(req);
  let raw: unknown = form?.fields ?? {};
  if (!form) {
    const text = await req.text();
    if (text.trim()) {
      try {
        raw = JSON.parse(text);
      } catch {
        throw new AppError("INVALID_REQUEST", "Send the step as JSON, as multipart/form-data, or with no body");
      }
    }
  }
  const parsed = deliveredBody.safeParse(raw ?? {});
  if (!parsed.success) throw parsed.error;
  return { body: parsed.data, photos: form?.photos ?? [] };
}

// POST /api/v1/staff/deliveries/:id/delivered (no body; JSON { collected?, method? }; or multipart/form-data with the
// same fields, `lat`, `lng` and up to 4 `photos`) -> the delivery (delivered; the customer told) · PHOTO_REQUIRED (a
// driver's delivery without its photo: send it here or with POST …/photo first; the visit's team needs none)
export const deliveredRoute = staffRoute<{ id: string }>(async ({ req, params, staff }) => {
  const { body, photos } = await deliveredInput(req);
  await withTransaction(async (q) => {
    if (!(await mayRun(q, staff, params.id))) throw notMine();
    await shopDeliveryStep(q, params.id, actorOf(staff), "deliver", { collected: body.collected, method: body.method, at: placeOf(body), photos: photos.length ? { files: photos, putPrivate } : null });
  });
  return ok(await delivery(staff, params.id));
});

export const paymentBody = z.object({ method: z.preprocess(blank, z.enum(["cash", "card_on_delivery"]).default("cash")) });

// POST /api/v1/staff/deliveries/:id/payment { method? } -> the delivery (the money of an order delivered without it, P54) · NOT_DUE
export const paymentRoute = staffRoute<{ id: string }>(async ({ req, params, staff }) => {
  const text = await req.text();
  let raw: unknown = {};
  try {
    raw = text.trim() ? JSON.parse(text) : {};
  } catch {
    throw new AppError("INVALID_REQUEST", "Send JSON, or no body");
  }
  const body = paymentBody.parse(raw ?? {});
  await withTransaction(async (q) => {
    if (!(await mayRun(q, staff, params.id))) throw notMine();
    await collectShopPayment(q, params.id, actorOf(staff), body.method);
  });
  return ok(await delivery(staff, params.id));
});

// GET /api/v1/staff/deliveries/:id/files/:fileId -> a photo taken when it was delivered
export const fileRoute = staffRoute<{ id: string; fileId: string }>(async ({ params, staff }) => {
  if (!(await myRole(db, staff, params.id))) throw notMine();
  const file = await bookingFileFor(db, params.id, params.fileId, "shop_order");
  const body = await getPrivate(file.storage_key);
  if (!body) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
  return fileResponse(file, body);
});

// ---------------------------------------------------------------- where the driver is (Mart step 4)

export const positionBody = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** Degrees from north */
  heading: z.preprocess(num, z.number().min(0).max(360).transform((v) => Math.round(v) % 360).optional()),
  speedKmh: z.preprocess(num, z.number().min(0).max(300).optional()),
  /** The phone's accuracy, in metres */
  accuracyM: z.preprocess(num, z.number().min(0).max(100_000).transform(Math.round).optional()),
  /** When the phone took it (ISO 8601; a late one sent after being offline, up to an hour old); none: now */
  at: z.preprocess(blank, z.string().datetime({ offset: true }).optional()),
});

/** The last position kept for each member (one every 2 seconds at most: a phone sending faster is slowed down) */
const lastKept = new Map<string, number>();

// POST /api/v1/staff/position { lat, lng, heading?, speedKmh?, accuracyM?, at? } -> { tracking, every, orders: [{ id,
// ref, km, etaMin }] }: where the driver is, about every 5 seconds while a delivery is under way (picked up until
// delivered). `tracking: false`: nothing is under way, stop sending (nothing was kept).
export const positionRoute = staffRoute(async ({ req, staff }) => {
  const b = await parseJson(req, positionBody);
  const at = b.at ? new Date(b.at) : null;
  if (at && (at.getTime() > Date.now() + 2 * 60_000 || at.getTime() < Date.now() - 3600_000)) throw new AppError("VALIDATION_ERROR", "at: Send a time from the last hour");
  const last = lastKept.get(staff.id) ?? 0;
  if (!at && Date.now() - last < 2000) return ok({ tracking: true, every: POSITION_EVERY_SECONDS, orders: [], kept: false });
  const r = await withTransaction((q) => recordPosition(q, { id: staff.id, companyId: staff.companyId }, { lat: b.lat, lng: b.lng, heading: b.heading ?? null, speedKmh: b.speedKmh ?? null, accuracyM: b.accuracyM ?? null, at }));
  if (r.tracking) lastKept.set(staff.id, Date.now());
  return ok({ tracking: r.tracking, every: POSITION_EVERY_SECONDS, orders: r.orders, kept: r.tracking });
});

// GET /api/v1/staff/live -> { url, path, ticket, expiresIn, rooms, events }: a ticket for the live service, to hear when
// the member's deliveries change (`order`: given to them, taken off, cancelled…) · LIVE_OFF
export const liveRoute = staffRoute(async ({ staff }) => ok(await liveTicket({ secret: env().LIVE_SECRET, url: env().LIVE_URL }, [`staff:${staff.id}`], `staff:${staff.id}`)), { empty: null });
