import assert from "node:assert/strict";
import { test } from "node:test";
import { arrivalProblem, canOrder, orderTab } from "../src/orders";
import { BOOKING_DEFAULTS } from "../src/settings";
import { qatarTime } from "../src/team";

const SUN = "2026-11-22";
const at = (day: string, t: string) => qatarTime(day, t);
const base = { window: "morning" as const, preferredDate: SUN, altDate: "2026-11-24", immediate: false, hours: 3, settings: BOOKING_DEFAULTS, closedDays: [], workHours: null, now: at("2026-11-20", "10:00") };

test("the steps open from each status", () => {
  assert.equal(canOrder("accept", "received"), true);
  assert.equal(canOrder("accept", "confirmed"), false);
  assert.equal(canOrder("assign", "assigned"), true, "the team can change");
  assert.equal(canOrder("start", "confirmed"), false, "a team first");
  assert.equal(canOrder("finish", "in_progress"), true);
  assert.equal(canOrder("unable", "in_progress"), false);
});

test("the tabs", () => {
  const now = at(SUN, "10:00");
  assert.equal(orderTab("received", null, now), "new");
  assert.equal(orderTab("confirmed", at(SUN, "14:00"), now), "upcoming");
  assert.equal(orderTab("assigned", at(SUN, "14:00"), now), "active", "today's");
  assert.equal(orderTab("assigned", at("2026-11-23", "09:00"), now), "upcoming");
  assert.equal(orderTab("completed", at(SUN, "08:00"), now), "past");
});

test("the arrival time: inside the time of day, on the day or the alternative day, the visit inside the hours", () => {
  assert.equal(arrivalProblem(at(SUN, "09:30"), base), null);
  assert.equal(arrivalProblem(at("2026-11-24", "08:00"), base), null, "the alternative day");
  assert.equal(arrivalProblem(at(SUN, "12:30"), base), "outside_window");
  assert.equal(arrivalProblem(at("2026-11-23", "09:00"), base), "outside_window", "another day");
  assert.equal(arrivalProblem(at("2026-11-19", "09:00"), base), "past");
  assert.equal(arrivalProblem(at(SUN, "09:30"), { ...base, closedDays: [SUN] }), "closed");
  assert.equal(arrivalProblem(at(SUN, "11:30"), { ...base, hours: 9 }), "closed", "past 20:00");
  assert.equal(arrivalProblem(at(SUN, "09:00"), { ...base, workHours: { week: { sun: { from: "10:00", to: "18:00" } } } }), "closed", "the company opens at 10:00");
});

test("quotations: the steps, the tabs, the total and the work's day", async () => {
  const { finalQuoteTotal, workHours } = await import("../src/orders");
  assert.equal(canOrder("scheduleVisit", "received"), true, "the site visit straight away: no initial quotation");
  assert.equal(canOrder("scheduleVisit", "visit_approved"), true, "a request from before, its visit approved");
  assert.equal(canOrder("scheduleVisit", "visit_approval"), false, "a request from before: the customer approves the visit first");
  assert.equal(canOrder("scheduleVisit", "visit_scheduled"), true, "it can be moved");
  assert.equal(canOrder("scheduleVisit", "inspected"), false);
  assert.equal(canOrder("sendFinal", "visit_scheduled"), false, "only after the inspection");
  assert.equal(canOrder("accept", "quote_accepted"), true, "then the work's time");
  assert.equal(canOrder("acceptFinal", "quote_sent"), true);
  assert.equal(orderTab("visit_approval", null), "upcoming", "the customer's turn");
  assert.equal(orderTab("inspected", null), "new", "the company's turn");
  assert.deepEqual(finalQuoteTotal({ materials: [{ qty: 2, price: 45 }, { qty: 1, price: 30.5 }], labour: 150, vatRate: 0 }), { parts: 120.5, labour: 150, net: 270.5, vat: 0, total: 270.5 });
  assert.equal(workHours({ value: 2, unit: "days" }), 16);
  assert.equal(arrivalProblem(at("2026-11-23", "10:00"), { ...base, quotedFrom: "2026-11-23" }), null, "any time that day");
  assert.equal(arrivalProblem(at(SUN, "10:00"), { ...base, quotedFrom: "2026-11-23" }), "outside_window", "not before the day after the visit");
});

test("moving and cancelling: 24 hours, Cleany's services never cancelled, the fee fixed at the request", async () => {
  const { bookingPolicy } = await import("../src/orders");
  const start = at(SUN, "09:00");
  const base2 = { status: "confirmed" as const, pricing: "estimate" as const, companyKind: "partner" as const, start, onTheWay: false, total: 200, cancelPending: false };
  const early = bookingPolicy({ ...base2, now: at("2026-11-20", "09:00") });
  assert.equal(early.reschedule.allowed, true);
  assert.deepEqual([early.cancel.allowed, early.cancel.feePct, early.cancel.fee], [true, 0, 0]);
  const late = bookingPolicy({ ...base2, now: at("2026-11-21", "12:00") });
  assert.equal(late.reschedule.reason, "too_late");
  assert.deepEqual([late.cancel.allowed, late.cancel.feePct, late.cancel.fee], [true, 50, 100]);
  assert.equal(bookingPolicy({ ...base2, companyKind: "cleany", now: at("2026-11-20", "09:00") }).cancel.reason, "cleany");
  assert.equal(bookingPolicy({ ...base2, onTheWay: true, status: "assigned", now: at("2026-11-20", "09:00") }).reschedule.reason, "on_the_way");
  assert.equal(bookingPolicy({ ...base2, cancelPending: true, now: at("2026-11-20", "09:00") }).reschedule.reason, "cancel_pending");
  assert.equal(orderTab("confirmed", start, at("2026-11-20", "09:00"), true), "new", "a cancellation request is the company's turn");
});
