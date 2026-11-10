import assert from "node:assert/strict";
import { describe, test } from "node:test";
import bookingKit from "../src/booking-kit.json";
import { categoryOpen, serviceShows } from "../src/catalog";
import { bestDiscount, dayOfWeek, estimate, priceVisit, type CompanyPrice, type EstimateRules, type TimeModel } from "../src/pricing";

// The kit's settings and time models, as the database is seeded with them
const RULES: EstimateRules = {
  roundTo: bookingKit.estimate.round_to,
  maxVisitHours: bookingKit.estimate.max_visit_hours,
  autoWorkers: bookingKit.estimate.auto_workers as Array<[number, number]>,
  vatRate: 0,
};
const MODELS: Record<string, TimeModel | null> = {};
for (const c of bookingKit.categories) {
  for (const t of c.types as Array<{ k: string; est?: { min_h: number; base: number; room: number; bath: number; sqm: number } }>) {
    MODELS[t.k] = t.est ? { base: t.est.base, room: t.est.room, bath: t.est.bath, sqm: t.est.sqm, minHours: t.est.min_h } : null;
  }
}
const hourly = (price: number, minHours: number | null = null): CompanyPrice => ({ priceType: "hourly", price, minHours });
const DISCOUNTS = {
  firstBooking: { enabled: true, pct: 15 },
  morning: { enabled: true, pct: 10, days: ["sun", "mon", "tue", "wed"], window: "morning" },
};
const base = { family: "cleaning", models: MODELS, materialsPerHour: 10 };

describe("the estimate (the prototype's P.estimate)", () => {
  test("regular home cleaning, 2 rooms, 2 bathrooms, 100 m²", () => {
    const e = estimate({ ...base, types: ["res_regular"], prices: { res_regular: hourly(40) }, rooms: 2, bathrooms: 2, size: 100 }, RULES);
    // worker-hours = max(1 + 2×0.75 + 2×0.5, 100 ÷ 45) = 3.5 → 1 cleaner, 3.5 hours
    assert.equal(e.quote, null);
    assert.equal(e.workers, 1);
    assert.equal(e.hours, 3.5);
    assert.equal(e.lines[0].amount, 140);
    assert.equal(e.materials, 35);
    assert.equal(e.total, 175);
  });

  test("move-out cleaning: the team size from the worker-hours, hours rounded up to half hours", () => {
    const e = estimate({ ...base, types: ["res_move"], prices: { res_move: hourly(55) }, rooms: 4, bathrooms: 3, size: "250 m²" }, RULES);
    // max(2 + 5 + 2.25, 250 ÷ 30) = 9.25 worker-hours → 2 cleaners → 4.625 → 5 hours
    assert.equal(e.workers, 2);
    assert.equal(e.hours, 5);
    assert.equal(e.lines[0].amount, 550);
    assert.equal(e.materials, 100);
    assert.equal(e.subtotal, 650);
  });

  test("two services: the visit's minimum is made up on the service that sets it", () => {
    const prices = { deep_kitchen: hourly(55), deep_bath: hourly(55) };
    const e = estimate({ ...base, types: ["deep_kitchen", "deep_bath"], prices, bathrooms: 0 }, RULES);
    // kitchen 3 worker-hours, bathroom 0 → its minimum 2; 5 → 2 cleaners; 1.5 h + 1 h = 2.5 < 3 → kitchen 2 h
    assert.equal(e.workers, 2);
    assert.deepEqual(e.lines.map((l) => [l.k, l.h]), [["deep_kitchen", 2], ["deep_bath", 1]]);
    assert.equal(e.hours, 3);
    assert.equal(e.total, 220 + 110 + 60);
  });

  test("the customer's own hours and team size; materials brought by the customer", () => {
    const e = estimate({ ...base, types: ["res_regular"], prices: { res_regular: hourly(40) }, workers: "2", hours: { res_regular: 5 }, materials: "customer" }, RULES);
    assert.equal(e.workers, 2);
    assert.equal(e.lines[0].h, 5);
    assert.equal(e.lines[0].auto, false);
    assert.equal(e.materials, 0);
    assert.equal(e.total, 400);
  });

  test("each company's own prices: hourly, fixed, and its own minimum hours", () => {
    const req = { ...base, types: ["res_regular"], rooms: 2, bathrooms: 2, size: 100 };
    assert.equal(estimate({ ...req, prices: { res_regular: hourly(37) } }, RULES).lines[0].amount, 129.5);
    const fixed = estimate({ ...req, prices: { res_regular: { priceType: "fixed", price: 150 } } }, RULES);
    assert.equal(fixed.lines[0].amount, 150);
    assert.equal(fixed.lines[0].rate, null);
    // a company's minimum of 4 hours instead of the catalogue's 2
    assert.equal(estimate({ ...req, prices: { res_regular: hourly(40, 4) } }, RULES).hours, 4);
  });

  test("what isn't estimated is priced by quotation", () => {
    assert.equal(estimate({ ...base, family: "maintenance", types: ["ac_service"], prices: {} }, RULES).quote, "family");
    assert.equal(estimate({ ...base, types: [], prices: {} }, RULES).quote, "empty");
    assert.equal(estimate({ ...base, types: ["res_regular"], prices: { res_regular: { priceType: "quote", price: null } } }, RULES).quote, "type");
    assert.equal(estimate({ ...base, types: ["res_regular"], prices: { res_regular: { priceType: "from", price: 99 } } }, RULES).quote, "type");
    const mixed = estimate({ ...base, types: ["deep_home", "deep_upholstery"], prices: { deep_home: hourly(55), deep_upholstery: hourly(60) } }, RULES);
    assert.equal(mixed.quote, "mixed");
    assert.equal(mixed.lines.length, 1);
    // one cleaner for 30 worker-hours: 30 hours, over the 10-hour visit
    const big = estimate({ ...base, types: ["res_postfinish"], prices: { res_postfinish: hourly(60) }, rooms: 8, bathrooms: 6, size: 600, workers: 1 }, RULES);
    assert.equal(big.hours, 30);
    assert.equal(big.quote, "big");
  });

  test("VAT is a percentage of the subtotal", () => {
    const e = estimate({ ...base, types: ["res_regular"], prices: { res_regular: hourly(40) }, rooms: 2, bathrooms: 2, size: 100 }, { ...RULES, vatRate: 5 });
    assert.equal(e.vat, 8.75);
    assert.equal(e.total, 183.75);
  });
});

describe("the one discount (the prototype's Ve)", () => {
  const req = { ...base, types: ["res_regular"], prices: { res_regular: hourly(40) }, rooms: 2, bathrooms: 2, size: 100 };
  test("2026-11-09 is a Monday", () => assert.equal(dayOfWeek("2026-11-09"), "mon"));

  test("first booking: 15 % of the services, never of the materials", () => {
    const p = priceVisit(req, RULES, DISCOUNTS, { firstBooking: true });
    assert.deepEqual(p.discount, { kind: "first", pct: 15, amount: 21 });
    assert.equal(p.total, 140 + 35 - 21);
  });

  test("only the largest applies", () => {
    // morning on a Monday (10 % = 14) loses to the first booking (21)
    assert.equal(priceVisit(req, RULES, DISCOUNTS, { firstBooking: true, date: "2026-11-09", window: "morning" }).discount?.kind, "first");
    // the company's 20 % on regular cleaning (28) beats both
    const p = priceVisit(req, RULES, DISCOUNTS, { firstBooking: true, date: "2026-11-09", window: "morning", companyOffer: { pct: 20, types: ["res_regular"] } });
    assert.deepEqual(p.discount, { kind: "company", pct: 20, amount: 28 });
  });

  test("the morning discount only on its days and time of day, and only when switched on", () => {
    assert.equal(priceVisit(req, RULES, DISCOUNTS, { date: "2026-11-09", window: "morning" }).discount?.amount, 14);
    assert.equal(priceVisit(req, RULES, DISCOUNTS, { date: "2026-11-12", window: "morning" }).discount, null); // Thursday
    assert.equal(priceVisit(req, RULES, DISCOUNTS, { date: "2026-11-09", window: "evening" }).discount, null);
    const off = { ...DISCOUNTS, morning: { ...DISCOUNTS.morning, enabled: false } };
    assert.equal(priceVisit(req, RULES, off, { date: "2026-11-09", window: "morning" }).discount, null);
  });

  test("a company offer counts only the services it names", () => {
    const two = { ...base, types: ["deep_kitchen", "deep_bath"], prices: { deep_kitchen: hourly(55), deep_bath: hourly(55) } };
    const d = bestDiscount(estimate(two, RULES).lines, DISCOUNTS, { companyOffer: { pct: 50, types: ["deep_bath"] } });
    assert.deepEqual(d, { kind: "company", pct: 50, amount: 55 });
  });

  test("a request priced by quotation has no total", () => {
    const p = priceVisit(req, RULES, DISCOUNTS, { wantsQuote: true });
    assert.equal(p.pricing, "quote");
    assert.equal(p.total, 0);
  });
});

describe("who shows where", () => {
  const live = { categoryActive: true, typeActive: true, reviewStatus: "approved" as const, isActive: true, companyKind: "partner", partnerStatus: "active", accountStatus: "active", categoryBalance: 50 };
  test("a partner's category is open while its wallet holds money; Cleany needs none", () => {
    assert.equal(categoryOpen({ companyKind: "partner", categoryBalance: 0.01 }), true);
    assert.equal(categoryOpen({ companyKind: "partner", categoryBalance: 0 }), false);
    assert.equal(categoryOpen({ companyKind: "cleany", categoryBalance: 0 }), true);
  });
  test("a service shows only when everything is in place", () => {
    assert.equal(serviceShows(live), true);
    assert.equal(serviceShows({ ...live, categoryBalance: 0 }), false);
    assert.equal(serviceShows({ ...live, reviewStatus: "pending" }), false);
    assert.equal(serviceShows({ ...live, isActive: false }), false);
    assert.equal(serviceShows({ ...live, accountStatus: "suspended" }), false);
    assert.equal(serviceShows({ ...live, typeActive: false }), false);
    assert.equal(serviceShows({ ...live, companyKind: "cleany", partnerStatus: "draft", accountStatus: "pending", categoryBalance: 0 }), true);
  });
});

describe("a company's price", () => {
  test("quote has no price; the others need one", async () => {
    const { cleanPrice } = await import("../src/catalog");
    assert.deepEqual(cleanPrice({ priceType: "quote", price: 50, minHours: 3 }), { ok: true, value: { priceType: "quote", price: null, minHours: null } });
    assert.deepEqual(cleanPrice({ priceType: "hourly", price: null }), { ok: false, problem: "PRICE_REQUIRED" });
    assert.deepEqual(cleanPrice({ priceType: "fixed", price: 0.5 }), { ok: false, problem: "PRICE_RANGE" });
    assert.deepEqual(cleanPrice({ priceType: "hourly", price: 37.555 }), { ok: false, problem: "PRICE_RANGE" });
    assert.deepEqual(cleanPrice({ priceType: "hourly", price: 37, minHours: 13 }), { ok: false, problem: "MIN_HOURS_RANGE" });
    assert.deepEqual(cleanPrice({ priceType: "from", price: 150, minHours: 3 }), { ok: true, value: { priceType: "from", price: 150, minHours: null } });
    assert.deepEqual(cleanPrice({ priceType: "hourly", price: 37.5, minHours: 2.5 }), { ok: true, value: { priceType: "hourly", price: 37.5, minHours: 2.5 } });
    for (const price of [37.55, 19.99, 1.15, 4.35]) assert.equal(cleanPrice({ priceType: "fixed", price }).ok, true, String(price));
  });
});

describe("price types and reviewed text", () => {
  test("only estimated services can be hourly or fixed", async () => {
    const { cleanPrice, priceTypesFor } = await import("../src/catalog");
    assert.deepEqual(priceTypesFor("quote"), ["from", "quote"]);
    assert.deepEqual(cleanPrice({ priceType: "hourly", price: 40 }, "quote"), { ok: false, problem: "PRICE_TYPE_NOT_AVAILABLE" });
    assert.deepEqual(cleanPrice({ priceType: "fixed", price: 40 }, "quote"), { ok: false, problem: "PRICE_TYPE_NOT_AVAILABLE" });
    assert.equal(cleanPrice({ priceType: "from", price: 150 }, "quote").ok, true);
    assert.equal(cleanPrice({ priceType: "fixed", price: 400, minHours: 4 }, "estimate").ok, true);
  });

  test("what waits for approval", async () => {
    const { pendingText } = await import("../src/catalog");
    const live = { nameEn: "Deep cleaning", nameAr: "تنظيف عميق", descriptionEn: "", descriptionAr: "" };
    assert.deepEqual(pendingText(live, null, { nameEn: "Deep home cleaning" }), { nameEn: "Deep home cleaning" });
    assert.deepEqual(pendingText(live, { nameEn: "Deep home cleaning" }, { descriptionEn: "Every room" }), { nameEn: "Deep home cleaning", descriptionEn: "Every room" });
    // back to the live name: it no longer waits
    assert.equal(pendingText(live, { nameEn: "Deep home cleaning" }, { nameEn: "Deep cleaning" }), null);
    assert.equal(pendingText(live, null, { nameAr: "تنظيف عميق" }), null);
  });

  test("a partner shows while one of its services shows", async () => {
    const { isVisible } = await import("../src/statuses");
    assert.equal(isVisible({ partnerStatus: "active", accountStatus: "active", liveServices: 1 }), true);
    assert.equal(isVisible({ partnerStatus: "active", accountStatus: "active", liveServices: 0 }), false);
    assert.equal(isVisible({ partnerStatus: "active", accountStatus: "suspended", liveServices: 3 }), false);
  });
});
