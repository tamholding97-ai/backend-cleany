import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cartTotals,
  companyCanReject,
  customerCanCancel,
  deliveryDays,
  deliverySteps,
  nextDayWindow,
  paymentOnCancel,
  paymentOnDeliver,
  readShopSettings,
  SHOP_DEFAULTS,
  SHOP_NEXT,
  shopNotice,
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
  assert.deepEqual(all.filter(companyCanReject), ["placed", "confirmed"]);
  assert.deepEqual(all.filter(teamCanCancel), ["placed", "confirmed", "packed", "out_for_delivery"]);
  assert.deepEqual(all.map(shopOrderTab), ["new", "current", "current", "current", "past", "past"]);
  assert.equal(trackOrder({ status: "placed", deliveryType: "window", day: "2026-11-19", slot: "w14", outAt: null, deliveredAt: null }, at("2026-11-19T06:00:00Z")).phase, "waiting");
});

test("the delivery's steps in the Team app, the customer's timeline and the receipt", () => {
  assert.deepEqual(shopWindow("w14"), { from: "14:00", to: "18:00" });
  assert.equal(shopWindow(null), null);
  assert.deepEqual(deliverySteps({ status: "placed", deliveryType: "window", pickedUp: false }), { pickUp: false, onTheWay: false, deliver: false });
  assert.deepEqual(deliverySteps({ status: "confirmed", deliveryType: "window", pickedUp: false }), { pickUp: true, onTheWay: true, deliver: true });
  assert.deepEqual(deliverySteps({ status: "packed", deliveryType: "window", pickedUp: true }), { pickUp: false, onTheWay: true, deliver: true });
  assert.deepEqual(deliverySteps({ status: "out_for_delivery", deliveryType: "window", pickedUp: true }), { pickUp: false, onTheWay: false, deliver: true });
  assert.deepEqual(deliverySteps({ status: "confirmed", deliveryType: "visit", pickedUp: false }), { pickUp: true, onTheWay: false, deliver: true });
  assert.deepEqual(deliverySteps({ status: "delivered", deliveryType: "window", pickedUp: true }), { pickUp: false, onTheWay: false, deliver: false });

  const times = { placed: "2026-11-19T06:00:00.000Z", accepted: "2026-11-19T06:10:00.000Z", packed: null, out: null, delivered: null, cancelled: null };
  const steps = shopSteps({ status: "confirmed", deliveryType: "window", times });
  assert.deepEqual(steps.map((x) => [x.key, x.done, x.current]), [["placed", true, false], ["confirmed", true, true], ["packed", false, false], ["out_for_delivery", false, false], ["delivered", false, false]]);
  assert.equal(shopSteps({ status: "placed", deliveryType: "visit", times })[3].label.en, "With your team");
  const cancelled = shopSteps({ status: "cancelled", deliveryType: "window", times: { ...times, cancelled: "2026-11-19T07:00:00.000Z" } });
  assert.deepEqual(cancelled.map((x) => x.key), ["placed", "confirmed", "cancelled"]);
  assert.equal(cancelled.at(-1)?.current, true);

  assert.deepEqual([shopReceiptReady("delivered", "collected"), shopReceiptReady("confirmed", "paid"), shopReceiptReady("confirmed", "due"), shopReceiptReady("cancelled", "paid")], [true, true, false, false]);
});
