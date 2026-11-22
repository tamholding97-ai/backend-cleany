import { z } from "zod";
import { canCollectLater, deliverySteps } from "@cleany/rules/shop";
import { bookingFileFor, fileResponse, readStepForm, type BookingFile } from "@cleany/server/booking-files";
import { collectShopPayment, presentShopOrder, SHOP_ORDER_SELECT, shopDeliveryPhotos, shopDeliveryStep, shopOrderItems, type DeliveryStep, type ShopOrderRow } from "@cleany/server/shop";
import { db, queryOne, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { getPrivate, putPrivate } from "@/lib/storage";
import { ok } from "@/lib/response";
import type { StaffUser } from "@/middleware/auth.middleware";
import { staffRoute } from "@/middleware/route";
import { photosOf, productPhotos } from "@/modules/shop/orders";

// The Team app's deliveries (Cleany Shop, Cleany's own team): the team member Cleany's company gave the delivery to
// (it's in their My jobs) runs it: picked up (packed then, if it wasn't), on the way (the customer tracks it) and
// delivered with up to 4 photos and the payment; each step is optional but the last. An order coming with the
// customer's visit is handed over by the visit's team (it's on the visit's job, GET /staff/jobs/{id} → shopOrders).

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const notMine = () => new AppError("SHOP_ORDER_NOT_FOUND", "This delivery isn't yours");

/** The member's part in the order: its driver, or on the team of the visit it comes with; null when neither */
async function myRole(q: Queryable, staff: StaffUser, id: string): Promise<"driver" | "visit_team" | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const r = await queryOne<{ driver: boolean; team: boolean }>(
    `SELECT o.delivery_type <> 'visit' AND o.staff_id = $2 AS driver,
            o.delivery_type = 'visit' AND EXISTS (SELECT 1 FROM booking_assignments a JOIN bookings b ON b.id = a.booking_id
                                                    WHERE a.booking_id = o.booking_id AND a.staff_id = $2 AND a.removed_at IS NULL AND b.company_id = $3) AS team
       FROM shop_orders o WHERE o.id = $1`,
    [id, staff.id, staff.companyId],
    q,
  );
  return r?.driver ? "driver" : r?.team ? "visit_team" : null;
}

/** The delivery as the member sees it: whom and where, what to bring, the money to collect, and their steps */
async function delivery(staff: StaffUser, id: string) {
  const role = await myRole(db, staff, id);
  if (!role) throw notMine();
  const r = await queryOne<ShopOrderRow>(`${SHOP_ORDER_SELECT} WHERE o.id = $1`, [id]);
  if (!r) throw notMine();
  const o = presentShopOrder(r);
  const [items, photos] = await Promise.all([shopOrderItems(db, [r.id]), shopDeliveryPhotos(db, r.id)]);
  const list = items.get(r.id) ?? [];
  const [pictures, logos] = await Promise.all([productPhotos(list.map((i) => i.productId)), photosOf("shop_store", "logo", [r.store_id])]);
  const url = (f: BookingFile) => ({ ...f, url: `/api/v1/staff/deliveries/${r.id}/files/${f.id}` });
  return {
    id: o.id,
    ref: o.ref,
    /** The shop the items come from (where to pick them up) */
    store: { id: o.store.key, nameEn: o.store.nameEn, nameAr: o.store.nameAr, logo: logos.get(r.store_id) ?? null },
    status: o.status,
    /** driver (the delivery is theirs) · visit_team (it comes with the visit they're on) */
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
    /** The photos taken when it was delivered */
    deliveryPhotos: photos.map(url),
    can: {
      ...(o.status === "cancelled" ? { pickUp: false, onTheWay: false, deliver: false } : deliverySteps({ status: o.status, deliveryType: o.delivery.type, pickedUp: Boolean(o.times.pickedUp) })),
      /** Delivered without the money: record it now (POST /staff/deliveries/{id}/payment) */
      collect: canCollectLater(o),
    },
  };
}

// GET /api/v1/staff/deliveries/:id -> the delivery (SHOP_ORDER_NOT_FOUND when it isn't the member's)
export const deliveryRoute = staffRoute<{ id: string }>(async ({ params, staff }) => ok(await delivery(staff, params.id)));

const actorOf = (staff: StaffUser) => ({ type: "staff" as const, id: staff.id });

/** A step in a transaction, if the delivery is the member's, answering the delivery as it is now */
const step = (move: Exclude<DeliveryStep, "deliver">) =>
  staffRoute<{ id: string }>(async ({ params, staff }) => {
    await withTransaction(async (q) => {
      if (!(await myRole(q, staff, params.id))) throw notMine();
      await shopDeliveryStep(q, params.id, actorOf(staff), move);
    });
    return ok(await delivery(staff, params.id));
  });

// POST /api/v1/staff/deliveries/:id/picked-up -> the delivery (packed, if it wasn't; the customer told)
export const pickedUpRoute = step("pick_up");
// POST /api/v1/staff/deliveries/:id/on-the-way -> the delivery (out for delivery: the customer tracks it; not with a visit)
export const onTheWayRoute = step("on_the_way");

export const deliveredBody = z.object({
  /** Paid on delivery: false when the money couldn't be collected (it stays owed; Cleany's company is told) */
  collected: z.preprocess((v) => (v === "true" ? true : v === "false" ? false : blank(v)), z.boolean().default(true)),
  /** How the customer paid, when it isn't the way they chose at checkout */
  method: z.preprocess(blank, z.enum(["cash", "card_on_delivery"]).optional()),
});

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
// same fields and up to 4 `photos`) -> the delivery (delivered; the customer told)
export const deliveredRoute = staffRoute<{ id: string }>(async ({ req, params, staff }) => {
  const { body, photos } = await deliveredInput(req);
  await withTransaction(async (q) => {
    if (!(await myRole(q, staff, params.id))) throw notMine();
    await shopDeliveryStep(q, params.id, actorOf(staff), "deliver", { ...body, photos: photos.length ? { files: photos, putPrivate } : null });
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
    if (!(await myRole(q, staff, params.id))) throw notMine();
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
