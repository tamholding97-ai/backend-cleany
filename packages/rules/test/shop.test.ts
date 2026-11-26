import assert from "node:assert/strict";
import { test } from "node:test";
import {
  arrivalMinutes,
  largeOrderMinutes,
  largeOrderText,
  buyGetText,
  cartTotals,
  clockText,
  companyCanReject,
  customerCanCancel,
  deliveryDays,
  deliverySteps,
  deliveryLabel,
  distanceFee,
  distanceKm,
  freeUnits,
  lineAmount,
  offerOn,
  FAIL_REASONS,
  liveArrival,
  nextDayWindow,
  orderStage,
  orderStages,
  paymentOnCancel,
  paymentOnPlace,
  PAY_WINDOW_MINUTES,
  paymentOnDeliver,
  readShopSettings,
  SHOP_DEFAULTS,
  SHOP_LATE_AFTER_MINUTES,
  SHOP_NEXT,
  noPhotoStaffNotice,
  NO_PHOTO_EXCEPTIONS,
  shopNotice,
  shopOrderDue,
  shopOrderPromise,
  shopOrderLate,
  shopOrderTab,
  shopReceiptReady,
  shopSteps,
  shopWindow,
  standardWindow,
  stockState,
  teamCanCancel,
  trackOrder,
  visitFits,
  windowLabel,
} from "../src/shop";

const at = (iso: string) => new Date(iso);
/** The steps there were before Mart step 4 */
const three = (s: { pickUp: boolean; onTheWay: boolean; deliver: boolean }) => ({ pickUp: s.pickUp, onTheWay: s.onTheWay, deliver: s.deliver });

test("shop settings: nothing saved is the defaults; bad values fall back; closed days kept tidy", () => {
  assert.deepEqual(readShopSettings(null), SHOP_DEFAULTS);
  const s = readShopSettings({ fee: 15, free_over: -1, free_all: true, standard_days: 9, capacity: 20, closed_days: ["2026-12-18", "nope", "2026-12-01", "2026-12-18"] });
  assert.deepEqual([s.fee, s.freeOver, s.freeAll, s.standardDays, s.capacity, s.closedDays], [15, 150, true, 2, 20, ["2026-12-01", "2026-12-18"]]);
});

test("the cart: QAR 10 under QAR 150, free from it, with a visit, in 2-3 days or for everyone", () => {
  const s = SHOP_DEFAULTS;
  const small = cartTotals([{ price: 18, qty: 2 }, { price: 65, qty: 1 }], null, s);
  assert.deepEqual([small.count, small.subtotal, small.fee, small.total, small.toFree], [3, 101, 10, 111, 49]);
  assert.equal(cartTotals([{ price: 18, qty: 2 }], "visit", s).fee, 0);
  assert.equal(cartTotals([{ price: 18, qty: 2 }], "standard", s).fee, 0);
  assert.equal(cartTotals([{ price: 75, qty: 2 }], "window", s).fee, 0);
  const all = cartTotals([{ price: 18, qty: 1 }], "window", { ...s, freeAll: true });
  assert.deepEqual([all.fee, all.toFree], [0, 0]);
  assert.deepEqual([cartTotals([], null, s).fee, cartTotals([], null, s).total], [0, 0]);
});

test("delivery times: Friday mornings shut, each closes 2 hours before, closed days and full windows", () => {
  // Thursday 19 Nov 2026, 09:30 in Qatar (06:30 UTC): today's 10 AM window closed at 8 AM
  const now = at("2026-11-19T06:30:00Z");
  const taken = new Map([["2026-11-21|w14", 5]]);
  const days = deliveryDays({ now, settings: { ...SHOP_DEFAULTS, capacity: 5, closedDays: ["2026-11-22"] }, taken });
  assert.equal(days.length, 7);
  assert.equal(days[0].day, "2026-11-19");
  assert.deepEqual(days[0].slots.map((s) => s.why), ["past", null, null]);
  assert.deepEqual(days[1].slots.map((s) => s.why), ["friday", null, null]);
  assert.deepEqual(days[2].slots.map((s) => s.why), [null, "full", null]);
  assert.deepEqual(days[3].slots.map((s) => s.why), ["closed", "closed", "closed"]);
});

test("free delivery in 2-3 days takes the first open window two days on; a cancelled visit's order the next day's first", () => {
  const now = at("2026-11-19T06:30:00Z");
  // two days on is Saturday 21 Nov, 10 AM
  assert.deepEqual(standardWindow({ now, settings: SHOP_DEFAULTS }), { day: "2026-11-21", slot: "w10", from: "10:00", to: "14:00" });
  // Saturday closed: Sunday
  assert.equal(standardWindow({ now, settings: { ...SHOP_DEFAULTS, closedDays: ["2026-11-21"] } })?.day, "2026-11-22");
  // after Thursday: Friday from 2 PM
  assert.deepEqual(nextDayWindow({ now, settings: SHOP_DEFAULTS, after: "2026-11-19" }), { day: "2026-11-20", slot: "w14" });
});

test("stock, visits, payments and tracking", () => {
  assert.deepEqual([stockState(0, 5), stockState(3, 5), stockState(6, 5)], ["out", "low", "in"]);
  const now = at("2026-11-19T06:00:00Z");
  assert.equal(visitFits(at("2026-11-19T08:00:00Z"), now), false);
  assert.equal(visitFits(at("2026-11-19T10:00:00Z"), now), true);
  assert.equal(visitFits(at("2026-11-27T10:00:00Z"), now), false);
  assert.deepEqual([paymentOnDeliver("due"), paymentOnCancel("paid"), paymentOnCancel("due")], ["collected", "refunded", "void"]);
  // Mart delivery 8: by card it waits for its payment; cancelled before it came: nothing to give back
  assert.deepEqual([paymentOnPlace("online"), paymentOnPlace("cash"), paymentOnCancel("pending"), paymentOnDeliver("paid")], ["pending", "due", "void", "paid"]);
  assert.equal(PAY_WINDOW_MINUTES, 15);
  assert.deepEqual(shopNotice("shop_cancelled", { ref: "CS-1", why: { en: "it wasn't paid within 15 minutes", ar: "لم يُدفع خلال 15 دقيقة" } }).body, {
    en: "CS-1 was cancelled: it wasn't paid within 15 minutes.",
    ar: "تم إلغاء CS-1: لم يُدفع خلال 15 دقيقة.",
  });

  const base = { deliveryType: "window", day: "2026-11-19", slot: "w14", outAt: null, deliveredAt: null };
  assert.equal(trackOrder({ ...base, status: "packed" }, now).phase, "waiting");
  assert.equal(trackOrder({ ...base, status: "packed" }, now).leaves, "2026-11-19T11:00:00.000Z");
  const driving = trackOrder({ ...base, status: "out_for_delivery", outAt: at("2026-11-19T11:00:00Z") }, at("2026-11-19T11:30:00Z"));
  assert.deepEqual([driving.phase, driving.eta, driving.etaMin, driving.progress], ["driving", "2026-11-19T12:00:00.000Z", 30, 0.5]);
  assert.equal(trackOrder({ ...base, status: "confirmed", deliveryType: "visit", slot: null }, now).phase, "visit");
});

test("what the customer is told", () => {
  assert.equal(windowLabel("2026-11-21", "w14").en, "Sat 21 Nov, 2 PM–6 PM");
  assert.match(windowLabel("2026-11-21", "w14").ar, /2 م–6 م/);
  assert.equal(shopNotice("shop_placed", { ref: "CS-2026-0141", when: windowLabel("2026-11-21", "w14") }).body.en, "CS-2026-0141: delivery Sat 21 Nov, 2 PM–6 PM.");
  assert.match(shopNotice("shop_cancelled", { ref: "CS-2026-0141", refund: true }).body.en, /refunded/);
  assert.equal(shopNotice("shop_cancelled", { ref: "CS-2026-0141", reason: "Out of stock, sorry." }).body.en, "CS-2026-0141 was cancelled. Out of stock, sorry.");
  assert.equal(shopNotice("shop_accepted", { ref: "CS-2026-0141" }).title.en, "Order accepted");
});

test("a new order waits to be accepted; who may cancel it when; the Team app's tabs", () => {
  assert.equal(SHOP_NEXT.placed, "confirmed");
  const all = ["placed", "confirmed", "packed", "out_for_delivery", "delivered", "cancelled"];
  assert.deepEqual(all.filter(customerCanCancel), ["placed", "confirmed"]);
  // Mart step 4: the shop rejects it until its driver picks it up (a ready order too)
  assert.deepEqual(all.filter((s) => companyCanReject(s)), ["placed", "confirmed", "packed"]);
  assert.equal(companyCanReject("packed", true), false);
  assert.deepEqual(all.filter(teamCanCancel), ["placed", "confirmed", "packed", "out_for_delivery"]);
  assert.deepEqual(all.map(shopOrderTab), ["new", "current", "current", "current", "past", "past"]);
  assert.equal(trackOrder({ status: "placed", deliveryType: "window", day: "2026-11-19", slot: "w14", outAt: null, deliveredAt: null }, at("2026-11-19T06:00:00Z")).phase, "waiting");
});

test("the delivery's steps in the Team app, the customer's timeline and the receipt", () => {
  assert.deepEqual(shopWindow("w14"), { from: "14:00", to: "18:00" });
  assert.equal(shopWindow(null), null);
  assert.deepEqual(three(deliverySteps({ status: "placed", deliveryType: "window", pickedUp: false })), { pickUp: false, onTheWay: false, deliver: false });
  assert.deepEqual(three(deliverySteps({ status: "confirmed", deliveryType: "window", pickedUp: false })), { pickUp: true, onTheWay: true, deliver: true });
  assert.deepEqual(three(deliverySteps({ status: "packed", deliveryType: "window", pickedUp: true })), { pickUp: false, onTheWay: true, deliver: true });
  assert.deepEqual(three(deliverySteps({ status: "out_for_delivery", deliveryType: "window", pickedUp: true })), { pickUp: false, onTheWay: false, deliver: true });
  assert.deepEqual(three(deliverySteps({ status: "confirmed", deliveryType: "visit", pickedUp: false })), { pickUp: true, onTheWay: false, deliver: true });
  assert.deepEqual(three(deliverySteps({ status: "delivered", deliveryType: "window", pickedUp: true })), { pickUp: false, onTheWay: false, deliver: false });

  const times = { placed: "2026-11-19T06:00:00.000Z", accepted: "2026-11-19T06:10:00.000Z", packed: null, out: null, delivered: null, cancelled: null };
  const steps = shopSteps({ status: "confirmed", deliveryType: "window", times });
  assert.deepEqual(steps.map((x) => [x.key, x.done, x.current]), [["placed", true, false], ["confirmed", true, true], ["packed", false, false], ["out_for_delivery", false, false], ["delivered", false, false]]);
  assert.equal(shopSteps({ status: "placed", deliveryType: "visit", times })[3].label.en, "With your team");
  const cancelled = shopSteps({ status: "cancelled", deliveryType: "window", times: { ...times, cancelled: "2026-11-19T07:00:00.000Z" } });
  assert.deepEqual(cancelled.map((x) => x.key), ["placed", "confirmed", "cancelled"]);
  assert.equal(cancelled.at(-1)?.current, true);

  assert.deepEqual([shopReceiptReady("delivered", "collected"), shopReceiptReady("confirmed", "paid"), shopReceiptReady("confirmed", "due"), shopReceiptReady("cancelled", "paid")], [true, true, false, false]);
});

// ---------------------------------------------------------------- Cleany Mart, step 3

test("Mart step 3: the distance between two pins, the arrival time from a branch, the fee by distance", () => {
  // Al Sadd to West Bay: about 5 km as the crow flies
  const km = distanceKm({ lat: 25.2849, lng: 51.4925 }, { lat: 25.3218, lng: 51.5284 });
  assert.ok(km > 5 && km < 5.6, String(km));
  assert.equal(distanceKm({ lat: 25.3, lng: 51.5 }, { lat: 25.3, lng: 51.5 }), 0);
  // 20 minutes to prepare, 6 km at 30 km/h (12), 10 at the door: 42 -> 45–60
  assert.deepEqual(arrivalMinutes(20, 6), { min: 45, max: 60 });
  assert.deepEqual(arrivalMinutes(0, 0), { min: 10, max: 25 });
  // After delivery 8: a branch's large orders (from 20 items, 15 more minutes): 19 items none, 20 and more all of it
  const large = { fromItems: 20, extraMinutes: 15 };
  assert.deepEqual([largeOrderMinutes(large, 19), largeOrderMinutes(large, 20), largeOrderMinutes(large, 60), largeOrderMinutes(null, 60)], [0, 15, 15, 0]);
  assert.deepEqual(arrivalMinutes(20 + largeOrderMinutes(large, 20), 6), { min: 60, max: 75 });
  assert.deepEqual(largeOrderText(large), { en: "A large order (20 items or more): 15 more minutes to get it ready.", ar: "طلب كبير (20 قطعة أو أكثر): 15 دقيقة إضافية لتجهيزه." });
  // Arabic counts: 3 to 10 in the plural
  assert.equal(largeOrderText({ fromItems: 5, extraMinutes: 10 }).ar, "طلب كبير (5 قطع أو أكثر): 10 دقائق إضافية لتجهيزه.");
  // QAR 12 up to 3 km, QAR 2 for each km more or part of one; no price per km, or no distance: the same fee
  const s = { ...SHOP_DEFAULTS, fee: 12, feeBaseKm: 3, feePerKm: 2 };
  assert.deepEqual([distanceFee(s, 2.5), distanceFee(s, 3), distanceFee(s, 3.01), distanceFee(s, 7.4), distanceFee(s, null), distanceFee(SHOP_DEFAULTS, 40)], [12, 12, 14, 22, 12, 10]);
  const saved = readShopSettings({ fee: 12, fee_base_km: 3, fee_per_km: 2, deliver_now: true });
  assert.deepEqual([saved.feeBaseKm, saved.feePerKm, saved.deliverNow], [3, 2, true]);
  assert.deepEqual([SHOP_DEFAULTS.feePerKm, SHOP_DEFAULTS.deliverNow], [0, false], "by default: the same fee anywhere, no delivering now");
});

test("Mart step 3: the cart's discount (the prices before offers), the fee by distance and struck through when free; delivered now", () => {
  const s = { ...SHOP_DEFAULTS, fee: 12, feeBaseKm: 3, feePerKm: 2, freeOver: 100 };
  const lines = [
    { price: 11, qty: 2 },
    { price: 16, wasPrice: 20, qty: 2 },
  ];
  const near = cartTotals(lines, "now", s, 1.2);
  assert.deepEqual([near.subtotal, near.subtotalBefore, near.discount, near.fee, near.feeBefore, near.total], [54, 62, 8, 12, 12, 66]);
  const far = cartTotals(lines, "window", s, 6.5);
  assert.deepEqual([far.fee, far.feeBefore, far.total], [20, 20, 74]);
  const free = cartTotals([{ price: 60, qty: 2 }], "now", s, 6.5);
  assert.deepEqual([free.fee, free.feeBefore, free.discount], [0, 20, 0], "free from QAR 100: the fee struck through");
  assert.deepEqual([cartTotals(lines, "standard", s, 6.5).feeBefore, cartTotals(lines, "visit", s).feeBefore], [0, 0]);
});

test("Mart step 3: an order delivered now: its words, and its tracking against the arrival time it was given", () => {
  assert.deepEqual(deliveryLabel("now", "2026-11-22", null, { min: 35, max: 50 }), { en: "As soon as possible (35–50 min)", ar: "في أقرب وقت (35–50 دقيقة)" });
  assert.deepEqual(deliveryLabel("window", "2026-11-21", "w14"), windowLabel("2026-11-21", "w14"));
  const placedAt = at("2026-11-22T10:00:00Z");
  const base = { deliveryType: "now", day: "2026-11-22", slot: null, deliveredAt: null, placedAt, etaMax: 50 };
  const waiting = trackOrder({ ...base, status: "confirmed", outAt: null }, at("2026-11-22T10:20:00Z"));
  assert.deepEqual([waiting.phase, waiting.eta, waiting.etaMin, waiting.late], ["waiting", "2026-11-22T10:50:00.000Z", 30, false]);
  const driving = trackOrder({ ...base, status: "out_for_delivery", outAt: at("2026-11-22T10:30:00Z") }, at("2026-11-22T10:40:00Z"));
  assert.deepEqual([driving.phase, driving.eta, driving.etaMin, driving.late], ["driving", "2026-11-22T10:50:00.000Z", 10, false]);
  const late = trackOrder({ ...base, status: "confirmed", outAt: null }, at("2026-11-22T11:05:00Z"));
  assert.deepEqual([late.phase, late.late, late.etaMin], ["waiting", true, 15]);
});

// ---------------------------------------------------------------- Cleany Mart, step 4

test("Mart step 4: the stages by who does them, a failed delivery back at the shop, the driver's steps and the live arrival", () => {
  const t0 = { placed: "2026-11-23T08:00:00.000Z", accepted: null, packed: null, assigned: null, pickedUp: null, out: null, arrived: null, delivered: null, failed: null, cancelled: null };
  const stage = (status: string, extra: Partial<typeof t0> = {}, hasDriver = false, cancelledBy: string | null = null, deliveryType = "now") =>
    orderStage({ status, deliveryType, hasDriver, cancelledBy, times: { ...t0, ...extra } });
  assert.equal(stage("placed"), "new");
  assert.equal(stage("confirmed", { accepted: "a" }), "accepted");
  assert.equal(stage("packed", { accepted: "a", packed: "b" }), "ready");
  assert.equal(stage("packed", { packed: "b", assigned: "c" }, true), "driver_assigned");
  // A driver given before it's ready: that's the furthest step done
  assert.equal(stage("confirmed", { assigned: "c" }, true), "driver_assigned");
  assert.equal(stage("packed", { pickedUp: "d" }, true), "picked_up");
  assert.equal(stage("out_for_delivery", { out: "e" }, true), "on_the_way");
  assert.equal(stage("out_for_delivery", { out: "e", arrived: "f" }, true), "arrived");
  assert.equal(stage("out_for_delivery", { out: "e" }, false, null, "visit"), "with_team");
  assert.equal(stage("delivered"), "delivered");
  assert.equal(stage("packed", { packed: "b", failed: "g" }), "failed");
  assert.equal(stage("packed", { packed: "b", failed: "g", assigned: "h" }, true), "driver_assigned");
  assert.equal(stage("cancelled", {}, false, "company"), "rejected");
  assert.equal(stage("cancelled", {}, false, "customer"), "cancelled");

  const full = { ...t0, accepted: "2026-11-23T08:02:00.000Z", packed: "2026-11-23T08:10:00.000Z", assigned: "2026-11-23T08:05:00.000Z" };
  const ready = orderStages({ status: "packed", deliveryType: "now", hasDriver: true, times: full });
  assert.deepEqual(ready.map((s) => [s.key, s.done]), [["new", true], ["accepted", true], ["ready", true], ["driver_assigned", true], ["picked_up", false], ["on_the_way", false], ["delivered", false]]);
  assert.equal(ready.find((s) => s.current)?.key, "driver_assigned");
  assert.equal(ready[2].label.ar, "جاهز للاستلام");
  // An older order delivered before step 4: every step done, even without its time
  assert.ok(orderStages({ status: "delivered", deliveryType: "window", hasDriver: true, times: { ...t0, delivered: "z" } }).every((s) => s.done));
  const arrived = orderStages({ status: "out_for_delivery", deliveryType: "now", hasDriver: true, times: { ...full, pickedUp: "x", out: "y", arrived: "w" } });
  assert.deepEqual(arrived.slice(-2).map((s) => [s.key, s.done, s.current]), [["arrived", true, true], ["delivered", false, false]]);
  const failed = orderStages({ status: "packed", deliveryType: "now", hasDriver: false, times: { ...full, failed: "2026-11-23T08:40:00.000Z" } });
  assert.deepEqual(failed.map((s) => s.key), ["new", "accepted", "ready", "failed"]);
  assert.equal(failed.at(-1)?.current, true);
  assert.deepEqual(orderStages({ status: "cancelled", deliveryType: "now", hasDriver: false, cancelledBy: "company", times: { ...t0, cancelled: "c" } }).map((s) => s.key), ["new", "rejected"]);
  assert.deepEqual(orderStages({ status: "confirmed", deliveryType: "visit", hasDriver: false, times: { ...t0, accepted: "a" } }).map((s) => s.key), ["new", "accepted", "ready", "with_team", "delivered"]);

  // The driver: the photo before delivered, the failure while it's under way, arrived once on the way
  const out = deliverySteps({ status: "out_for_delivery", deliveryType: "now", pickedUp: true });
  assert.deepEqual([out.arrive, out.photo, out.fail, out.deliver, out.needsPhoto], [true, true, true, true, true]);
  assert.equal(deliverySteps({ status: "out_for_delivery", deliveryType: "now", pickedUp: true, arrived: true, photos: 1 }).needsPhoto, false);
  const before = deliverySteps({ status: "packed", deliveryType: "window", pickedUp: false });
  assert.deepEqual([before.photo, before.fail, before.arrive], [false, false, false]);
  const visit = deliverySteps({ status: "confirmed", deliveryType: "visit", pickedUp: false });
  assert.deepEqual([visit.needsPhoto, visit.fail, visit.photo], [false, false, false]);
  assert.deepEqual(FAIL_REASONS, ["no_answer", "wrong_address", "refused", "no_access", "other"]);

  // 5 km at 30 km/h is 10 minutes, then 2 at the door; at the door, a minute or two
  assert.deepEqual([liveArrival(5), liveArrival(0), liveArrival(0.2)], [12, 2, 3]);
  const n = shopNotice("shop_failed", { ref: "CS-1", why: { en: "The customer didn't answer", ar: "لم يرد العميل" } });
  assert.deepEqual([n.title.en, n.body.en], ["We couldn't deliver your order", "CS-1: The customer didn't answer. The shop will contact you."]);
});

// ---------------------------------------------------------------- Cleany Mart, step 5

test("Mart step 5: what each company role may do; a driver's licence", async () => {
  const { roleCan, roleAreas, ROLE_AREAS, branchesRequired, licenceState, normalizeInviteCode } = await import("../src/company-roles");
  assert.equal(Object.values(roleAreas("owner")).every(Boolean), true);
  assert.deepEqual([roleCan("manager", "money"), roleCan("manager", "logins"), roleCan("manager", "shopSettings")], [false, false, true]);
  assert.deepEqual([roleCan("branch_manager", "shopOrders"), roleCan("branch_manager", "catalogue"), roleCan("branch_manager", "stock"), roleCan("branch_manager", "bookings")], [true, false, true, false]);
  assert.deepEqual([roleCan("products", "catalogue"), roleCan("products", "shopOrders"), roleCan("orders", "drivers"), roleCan("orders", "teamEdit")], [true, false, true, false]);
  assert.deepEqual([roleCan("accounts", "money"), roleCan("accounts", "reports"), roleCan("accounts", "shopOrders"), roleCan("nobody", "shopView")], [true, true, false, false]);
  assert.ok(Object.values(ROLE_AREAS).every((areas) => areas.length > 0));
  assert.deepEqual([branchesRequired("branch_manager"), branchesRequired("orders")], [true, false]);
  assert.deepEqual([licenceState("2026-11-01", "2026-11-23"), licenceState("2026-12-10", "2026-11-23"), licenceState("2027-06-01", "2026-11-23"), licenceState(null, "2026-11-23")], ["expired", "expiring", "valid", null]);
  assert.equal(normalizeInviteCode(" ab3d-ef9h "), "AB3DEF9H");
});

test("Buy X, get Y free: the free units, how many more come free, the line's cost, the days it's on, the cart's discount", () => {
  const b1g1 = { buy: 1, get: 1 };
  assert.deepEqual([1, 2, 3, 4, 5].map((q) => freeUnits(q, b1g1)), [
    { free: 0, addFree: 1 },
    { free: 1, addFree: 0 },
    { free: 1, addFree: 1 },
    { free: 2, addFree: 0 },
    { free: 2, addFree: 1 },
  ]);
  const b2g1 = { buy: 2, get: 1 };
  assert.deepEqual([1, 2, 3, 5, 6].map((q) => freeUnits(q, b2g1).free), [0, 0, 1, 1, 2]);
  assert.deepEqual([1, 2, 3].map((q) => freeUnits(q, b2g1).addFree), [0, 1, 0]);
  // Buy 1 get 2: past the one bought, the next two are free as they come
  assert.deepEqual([1, 2, 3, 4].map((q) => freeUnits(q, { buy: 1, get: 2 })), [
    { free: 0, addFree: 2 },
    { free: 1, addFree: 1 },
    { free: 2, addFree: 0 },
    { free: 2, addFree: 2 },
  ]);
  assert.deepEqual(freeUnits(4, null), { free: 0, addFree: 0 });
  assert.deepEqual(lineAmount({ price: 12.5, qty: 3, offer: b1g1 }), { free: 1, addFree: 1, total: 25 });
  assert.deepEqual(buyGetText(b2g1), { en: "Buy 2, get 1 free", ar: "اشترِ 2 واحصل على 1 مجانًا" });
  // Its days, both counted; none: always
  assert.equal(offerOn({ ...b1g1, from: "2026-12-01", to: "2026-12-31" }, "2026-11-30"), false);
  assert.equal(offerOn({ ...b1g1, from: "2026-12-01", to: "2026-12-31" }, "2026-12-01"), true);
  assert.equal(offerOn({ ...b1g1, from: "2026-12-01", to: "2026-12-31" }, "2026-12-31"), true);
  assert.equal(offerOn({ ...b1g1, from: null, to: "2026-12-31" }, "2027-01-01"), false);
  assert.equal(offerOn({ ...b1g1 }, "2030-06-01"), true);
  assert.equal(offerOn(null, "2026-12-01"), false);
  // The cart: the free units' value is the discount, next to a price before an offer
  const t = cartTotals([{ price: 10, qty: 4, offer: b1g1 }, { price: 8, qty: 1, wasPrice: 10 }], "window", SHOP_DEFAULTS);
  assert.deepEqual([t.count, t.subtotal, t.subtotalBefore, t.discount], [5, 28, 50, 22]);
});

// ---------------------------------------------------------------- running late (after delivery 8)

test("running late: 10 minutes past the latest time the customer was given, while it's open; the clock's words; the customer's notice", () => {
  assert.equal(SHOP_LATE_AFTER_MINUTES, 10);
  const placedAt = at("2026-11-22T10:00:00Z");
  const now = { deliveryType: "now", day: "2026-11-22", slot: null, placedAt, etaMax: 50 };
  // Delivered now: the end of its "arriving in" range (an hour without one); a window: its end in Qatar (6 PM is 15:00 UTC)
  assert.equal(shopOrderDue(now)?.toISOString(), "2026-11-22T10:50:00.000Z");
  assert.equal(shopOrderDue({ ...now, etaMax: null })?.toISOString(), "2026-11-22T11:00:00.000Z");
  const window = { deliveryType: "window", day: "2026-11-22", slot: "w14", placedAt, etaMax: null };
  assert.equal(shopOrderDue(window)?.toISOString(), "2026-11-22T15:00:00.000Z");
  assert.equal(shopOrderDue({ ...window, deliveryType: "visit" }), null, "it follows the visit");
  // Late from the 10th minute past it, whichever step it's at; never once delivered or cancelled, or with a visit
  assert.equal(shopOrderLate({ ...now, status: "placed" }, at("2026-11-22T10:59:59Z")), null);
  assert.deepEqual(shopOrderLate({ ...now, status: "placed" }, at("2026-11-22T11:00:00Z")), { minutes: 10 });
  assert.deepEqual(shopOrderLate({ ...now, status: "out_for_delivery" }, at("2026-11-22T12:15:30Z")), { minutes: 85 });
  assert.deepEqual(shopOrderLate({ ...window, status: "packed" }, at("2026-11-22T15:12:00Z")), { minutes: 12 });
  for (const status of ["delivered", "cancelled"]) assert.equal(shopOrderLate({ ...now, status }, at("2026-11-22T13:00:00Z")), null);
  assert.equal(shopOrderLate({ ...window, deliveryType: "visit", status: "placed" }, at("2026-11-23T13:00:00Z")), null);
  // A time today, in Qatar
  assert.deepEqual([clockText(at("2026-11-22T13:35:00Z"), "en"), clockText(at("2026-11-22T13:35:00Z"), "ar")], ["4:35 PM", "4:35 م"]);
  assert.equal(clockText(at("2026-11-22T06:05:00Z"), "en"), "9:05 AM");
  // The customer: with its driver and the new time once it's on its way; still at the shop otherwise
  const driving = shopNotice("shop_late", { ref: "SM-1001", at: { en: "4:35 PM", ar: "4:35 م" }, driver: { en: "Maria Santos", ar: "ماريا سانتوس" } });
  assert.deepEqual(
    [driving.title.en, driving.body.en, driving.body.ar],
    ["Your order is running late", "SM-1001: sorry for the wait. Maria Santos is on the way, now arriving around 4:35 PM.", "SM-1001: نعتذر عن التأخير. ماريا سانتوس في الطريق، ويصل نحو 4:35 م."],
  );
  assert.equal(shopNotice("shop_late", { ref: "SM-1001" }).body.en, "SM-1001: sorry for the wait. The shop is still getting it ready; we'll tell you when it's on its way.");
});

test("the arrival promised at checkout (C173): delivered now's range from when it was placed, a window's hours; its end is when it's due", () => {
  const placedAt = at("2026-11-22T10:00:00Z");
  const iso = (p: { min: Date; max: Date } | null) => (p ? [p.min.toISOString(), p.max.toISOString()] : null);
  const now = { deliveryType: "now", day: "2026-11-22", slot: null, placedAt, etaMin: 35, etaMax: 50 };
  assert.deepEqual(iso(shopOrderPromise(now)), ["2026-11-22T10:35:00.000Z", "2026-11-22T10:50:00.000Z"]);
  assert.deepEqual(iso(shopOrderPromise({ ...now, etaMin: null, etaMax: null })), ["2026-11-22T11:00:00.000Z", "2026-11-22T11:00:00.000Z"], "an hour without one");
  // A window: its hours on its day in Qatar (2 PM to 6 PM is 11:00 to 15:00 UTC; the evening one ends at 9 PM)
  const window = { deliveryType: "window", day: "2026-11-22", slot: "w14", placedAt, etaMax: null };
  assert.deepEqual(iso(shopOrderPromise(window)), ["2026-11-22T11:00:00.000Z", "2026-11-22T15:00:00.000Z"]);
  assert.deepEqual(iso(shopOrderPromise({ ...window, deliveryType: "standard", slot: "w18" })), ["2026-11-22T15:00:00.000Z", "2026-11-22T18:00:00.000Z"]);
  assert.equal(shopOrderPromise({ ...window, deliveryType: "visit" }), null, "it follows the visit");
  for (const o of [now, window]) assert.equal(shopOrderDue(o)?.toISOString(), shopOrderPromise(o)?.max.toISOString());
});

// ---------------------------------------------------------------- a delivery without its photo (after delivery 8)

test("P61: a delivery always needs its photo: nothing to ask, an old approval waives nothing; the driver's notices kept", () => {
  assert.equal(NO_PHOTO_EXCEPTIONS, false);
  const out = { status: "out_for_delivery", deliveryType: "now", pickedUp: true };
  const steps = (noPhoto: string | null, photos = 0) => {
    const s = deliverySteps({ ...out, photos, noPhoto });
    return [s.askNoPhoto, s.needsPhoto];
  };
  assert.deepEqual(steps(null), [false, true], "no photo yet: take it (no asking)");
  assert.deepEqual(steps("pending"), [false, true], "an old request waiting: still needs the photo");
  assert.deepEqual(steps("approved"), [false, true], "an old approval: still needs the photo");
  assert.deepEqual(steps("refused"), [false, true], "refused: the photo");
  assert.deepEqual(steps(null, 1), [false, false], "a photo is up: nothing to ask");
  assert.equal(deliverySteps({ status: "confirmed", deliveryType: "now", pickedUp: false }).askNoPhoto, false, "not picked up yet");
  assert.equal(deliverySteps({ status: "out_for_delivery", deliveryType: "visit", pickedUp: true }).askNoPhoto, false, "the visit's team needs none");
  const yes = noPhotoStaffNotice("delivery_no_photo_approved", { ref: "CS-2026-0200", note: " " });
  assert.equal(yes.body.en, "CS-2026-0200: delivering it without the photo is approved. Mark it delivered when you hand it over.");
  const no = noPhotoStaffNotice("delivery_no_photo_refused", { ref: "CS-2026-0200", note: "Ask the customer again" });
  assert.deepEqual(
    [no.title.en, no.body.en, no.body.ar],
    ["Take the delivery photo", "CS-2026-0200: delivering it without the photo was refused: Ask the customer again. Take the photo, or mark the delivery failed.", "CS-2026-0200: رُفض تسليمه دون صورة: Ask the customer again. التقط الصورة، أو سجّل تعذّر التوصيل."],
  );
});
