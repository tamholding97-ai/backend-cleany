import {
  acceptBody,
  cancelDecisionBody,
  decideCancellation,
  acceptOrder,
  assignBody,
  assignOrder,
  checklistBody,
  checklistOrder,
  collectBody,
  finalQuoteBody,
  inspectionBody,
  recordInspection,
  scheduleSiteVisit,
  sendFinalQuote,
  siteVisitBody,
  visitCandidates,
  acceptSlots,
  visitSlots,
  slotsQuery,
  collectPayment,
  listOrders,
  loadOrder,
  moveOrder,
  orderCandidates,
  ordersQuery,
  unableBody,
  unableOrder,
  type OrderActor,
} from "@cleany/server/orders";
import type { NextRequest } from "next/server";
import { bookingFileFor, fileResponse, readStepForm, type BookingFile } from "@cleany/server/booking-files";
import { db, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { getPrivate, putPrivate } from "@/lib/storage";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import type { AuthUser } from "@/modules/auth/auth.types";

// The company's Orders (its company dashboard and the Team app; Cleany's own company too): its customers' bookings,
// accepted at an exact arrival time, given a trained team, and run step by step. Owners and managers alike. The
// engine is packages/server/src/orders.ts; its rules @cleany/rules/orders.

const actor = (user: AuthUser): OrderActor => ({ type: "company_user", id: user.id, name: (user.name || user.email).slice(0, 120) });

/** The order, each of the customer's photos and videos and the inspection's photos with the address to fetch it */
async function view(companyId: string, id: string) {
  const o = await loadOrder(db, companyId, id);
  const url = (f: BookingFile) => ({ ...f, url: `/api/v1/orders/${o.order.id}/files/${f.id}` });
  return { ...o, files: o.files.map(url), finishPhotos: o.finishPhotos.map(url), siteVisit: o.siteVisit ? { ...o.siteVisit, photos: o.siteVisit.photos.map(url) } : null };
}

/**
 * The inspection's report: JSON `{ issue, findings? }`, or multipart/form-data with the same fields and up to 4
 * `photos` (the company's pages and the Team app)
 */
export async function inspectionInput(req: NextRequest) {
  const form = await readStepForm(req);
  if (!form) return { body: await parseBody(req, inspectionBody), photos: [] };
  const parsed = inspectionBody.safeParse(form.fields);
  if (!parsed.success) throw parsed.error;
  return { body: parsed.data, photos: form.photos };
}

/** A step in a transaction, answering the order as it is now */
const run = async (user: AuthUser, id: string, fn: (q: Parameters<Parameters<typeof withTransaction>[0]>[0]) => Promise<unknown>) => {
  await withTransaction(fn);
  return ok(await view(user.companyId, id));
};

// GET /api/v1/orders?tab=new|upcoming|active|past&q&category&from&to&sort=visit|newest|oldest|total&page&pageSize
//   -> { orders, counts, total, page, pageSize, pages }
export const listRoute = route(async ({ req, user }) => ok(await listOrders(db, user.companyId, parseQuery(req, ordersQuery))), { empty: { orders: [], counts: {} } });

// GET /api/v1/orders/:id -> { order, quotes, cancellation, siteVisit, files, lines, team, payments, events, can }
export const detailRoute = route<{ id: string }>(async ({ params, user }) => ok(await view(user.companyId, params.id)));

// GET /api/v1/orders/:id/files/:fileId -> the customer's photo (WebP) or video sent with the request
export const fileRoute = route<{ id: string; fileId: string }>(async ({ params, user }) => {
  const o = await loadOrder(db, user.companyId, params.id);
  const file = await bookingFileFor(db, o.order.id, params.fileId);
  const body = await getPrivate(file.storage_key);
  if (!body) throw new AppError("FILE_NOT_FOUND", "This file doesn't exist");
  return fileResponse(file, body);
});

// GET /api/v1/orders/:id/candidates -> { needed, members: [{ id, name, free, reason }] }
export const candidatesRoute = route<{ id: string }>(async ({ params, user }) => ok(await orderCandidates(db, user.companyId, params.id)));

// POST /api/v1/orders/:id/accept { start } -> the order (confirmed at that arrival time)
export const acceptRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const body = await parseBody(req, acceptBody);
  return run(user, params.id, (q) => acceptOrder(q, user.companyId, params.id, actor(user), body));
});

// POST /api/v1/orders/:id/assign { staffIds } -> the order (assigned)
export const assignRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const body = await parseBody(req, assignBody);
  return run(user, params.id, (q) => assignOrder(q, user.companyId, params.id, actor(user), body));
});

// POST /api/v1/orders/:id/on-the-way · /arrived · /start · /finish -> the order
const moveRoute = (move: "onTheWay" | "arrive" | "start" | "finish") =>
  route<{ id: string }>(async ({ params, user }) => run(user, params.id, (q) => moveOrder(q, user.companyId, params.id, actor(user), move)));
export const onTheWayRoute = moveRoute("onTheWay");
export const arriveRoute = moveRoute("arrive");
export const startRoute = moveRoute("start");

// POST /api/v1/orders/:id/finish (no body, or multipart/form-data with up to 4 `photos` of the work) -> the order (completed)
export const finishRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const form = await readStepForm(req);
  return run(user, params.id, (q) => moveOrder(q, user.companyId, params.id, actor(user), "finish", form?.photos.length ? { files: form.photos, putPrivate } : null));
});

// POST /api/v1/orders/:id/checklist { done: [line ids] } -> the order
export const checklistRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const body = await parseBody(req, checklistBody);
  return run(user, params.id, (q) => checklistOrder(q, user.companyId, params.id, actor(user), body));
});

// POST /api/v1/orders/:id/payment { method: cash | card_on_site, amount, note? } -> the order (collected)
export const collectRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const body = await parseBody(req, collectBody);
  return run(user, params.id, (q) => collectPayment(q, user.companyId, params.id, actor(user), body));
});

// POST /api/v1/orders/:id/unable { reason } -> the order (unable: the customer is told, the order fee goes back)
export const unableRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const body = await parseBody(req, unableBody);
  return run(user, params.id, (q) => unableOrder(q, user.companyId, params.id, actor(user), body));
});

// ---------------------------------------------------------------- a request priced by quotation

// GET /api/v1/orders/:id/visit-candidates?start= -> { start, end, members: [{ id, name, free, reason }] } (the 45-minute site visit)
export const visitCandidatesRoute = route<{ id: string }>(async ({ req, params, user }) =>
  ok(await visitCandidates(db, user.companyId, params.id, req.nextUrl.searchParams.get("start") ?? "")),
);

// POST /api/v1/orders/:id/site-visit { start, staffId } -> the order (scheduled, or moved; the customer is told)
export const siteVisitRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const body = await parseBody(req, siteVisitBody);
  return run(user, params.id, (q) => scheduleSiteVisit(q, user.companyId, params.id, actor(user), body));
});

// POST /api/v1/orders/:id/inspection { issue, findings? } (JSON, or multipart with up to 4 `photos`) -> the order (inspected)
export const inspectionRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const { body, photos } = await inspectionInput(req);
  return run(user, params.id, (q) => recordInspection(q, user.companyId, params.id, actor(user), body, { files: photos, putPrivate }));
});

// POST /api/v1/orders/:id/final-quote { issue, work, materials, labour, duration, note? } -> the order (the customer accepts or declines)
export const finalQuoteRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const body = await parseBody(req, finalQuoteBody);
  return run(user, params.id, (q) => sendFinalQuote(q, user.companyId, params.id, actor(user), body));
});

// POST /api/v1/orders/:id/cancellation { decision: accept|decline, note? } -> the order (the customer's cancellation request)
export const cancellationRoute = route<{ id: string }>(async ({ req, params, user }) => {
  const body = await parseBody(req, cancelDecisionBody);
  return run(user, params.id, (q) => decideCancellation(q, user.companyId, params.id, actor(user), body));
});

// GET /api/v1/orders/:id/slots?day=YYYY-MM-DD -> { days, day, window, hours, needed, slots: [{ start, free, reason }] }
//   (the arrival times to offer when accepting: POST /accept with a free one)
export const slotsRoute = route<{ id: string }>(async ({ req, params, user }) => ok(await acceptSlots(db, user.companyId, params.id, parseQuery(req, slotsQuery))), { empty: null });

// GET /api/v1/orders/:id/visit-slots?day=YYYY-MM-DD -> { days, day, window, minutes, slots: [{ start, free, technicians, reason }] }
//   (the site visit's times to offer: then GET /visit-candidates?start= for who, and POST /site-visit)
export const visitSlotsRoute = route<{ id: string }>(async ({ req, params, user }) => ok(await visitSlots(db, user.companyId, params.id, parseQuery(req, slotsQuery))), { empty: null });
