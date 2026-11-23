import assert from "node:assert/strict";
import { test } from "node:test";
import {
  returnShare,
  canEscalate,
  customerCanCancelReturn,
  escalateUntil,
  orderReturnState,
  restockByDefault,
  RETURN_BLOCK_CODE,
  RETURN_BLOCK_TEXT,
  RETURN_REASONS,
  RETURN_REASON_TEXT,
  returnCheck,
  returnCompanyNotice,
  returnFeeBack,
  returnNeedsPhoto,
  returnNotice,
  returnRefund,
  returnStaffNotice,
  returnUntil,
  shopCanCollect,
  shopCanDecide,
  shopReturnTab,
  wholeOrder,
} from "../src/returns";
import { readShopSettings, SHOP_DEFAULTS, shopSettingsRow } from "../src/shop";

// Cleany Mart's returns (delivery 7, part 1)

test("each shop's return days: 7 unless it sets its own, 0 to 30", () => {
  assert.equal(SHOP_DEFAULTS.returnDays, 7);
  assert.equal(readShopSettings(null).returnDays, 7);
  assert.equal(readShopSettings({ return_days: 14 }).returnDays, 14);
  assert.equal(readShopSettings({ return_days: 0 }).returnDays, 0);
  assert.equal(readShopSettings({ return_days: 45 }).returnDays, 7);
  assert.equal(shopSettingsRow({ ...SHOP_DEFAULTS, returnDays: 3 }).return_days, 3);
});

test("a return can be asked for within the shop's days of a delivered, paid order", () => {
  const delivered = new Date("2026-11-20T10:00:00Z");
  const base = { status: "delivered", paymentStatus: "collected", deliveredAt: delivered, returnDays: 7, openReturn: false, itemsLeft: 3 };
  const now = new Date("2026-11-23T10:00:00Z");
  assert.deepEqual(returnCheck(base, now), { ok: true, until: "2026-11-27T10:00:00.000Z" });
  assert.equal(returnUntil(delivered, 7), "2026-11-27T10:00:00.000Z");
  assert.equal(returnUntil(null, 7), null);
  assert.equal(returnUntil(delivered, 0), null);
  const why = (o: Partial<typeof base>, at = now) => {
    const c = returnCheck({ ...base, ...o }, at);
    return c.ok ? null : c.why;
  };
  assert.equal(why({ status: "out_for_delivery", deliveredAt: null as unknown as Date }), "not_delivered");
  assert.equal(why({ paymentStatus: "due" }), "not_paid");
  assert.equal(why({ paymentStatus: "paid" }), null);
  assert.equal(why({ returnDays: 0 }), "no_returns");
  assert.equal(why({}, new Date("2026-11-27T10:00:01Z")), "too_late");
  assert.equal(why({ openReturn: true }), "open_return");
  assert.equal(why({ itemsLeft: 0 }), "nothing_left");
  // Every reason has a code and words in both languages
  for (const k of Object.keys(RETURN_BLOCK_CODE) as Array<keyof typeof RETURN_BLOCK_CODE>) {
    assert.match(RETURN_BLOCK_CODE[k], /^RETURNS?_[A-Z_]+$/);
    assert.ok(RETURN_BLOCK_TEXT[k].en && RETURN_BLOCK_TEXT[k].ar);
  }
});

test("reasons: photos for all but a missing item; a wrong item goes back in stock by default", () => {
  assert.deepEqual([...RETURN_REASONS], ["damaged", "wrong_item", "missing", "expired"]);
  for (const r of RETURN_REASONS) assert.ok(RETURN_REASON_TEXT[r].en && RETURN_REASON_TEXT[r].ar);
  assert.equal(returnNeedsPhoto("damaged"), true);
  assert.equal(returnNeedsPhoto("missing"), false);
  assert.equal(restockByDefault("wrong_item"), true);
  assert.equal(restockByDefault("damaged"), false);
});

test("who does what, and the shop's tabs", () => {
  assert.equal(shopCanDecide("requested"), true);
  assert.equal(shopCanDecide("accepted"), false);
  assert.equal(shopCanCollect("accepted"), true);
  assert.equal(shopCanCollect("escalated"), false);
  assert.equal(customerCanCancelReturn("requested", false), true);
  assert.equal(customerCanCancelReturn("escalated", false), true);
  assert.equal(customerCanCancelReturn("accepted", false), true);
  assert.equal(customerCanCancelReturn("accepted", true), false);
  assert.equal(customerCanCancelReturn("refunded", false), false);
  assert.deepEqual(["requested", "accepted", "escalated", "rejected", "refunded", "cancelled"].map(shopReturnTab), ["new", "accepted", "escalated", "done", "done", "done"]);
});

test("a shop's rejection can be taken to Cleany for 3 days, once", () => {
  const decidedAt = "2026-11-20T10:00:00.000Z";
  const r = { status: "rejected", cleanyDecision: null, decidedAt };
  assert.equal(escalateUntil(r), "2026-11-23T10:00:00.000Z");
  assert.equal(canEscalate(r, new Date("2026-11-23T09:59:00Z")), true);
  assert.equal(canEscalate(r, new Date("2026-11-23T10:01:00Z")), false);
  assert.equal(canEscalate({ ...r, cleanyDecision: "rejected" }, new Date("2026-11-21T10:00:00Z")), false);
  assert.equal(escalateUntil({ ...r, status: "accepted" }), null);
});

test("the money back: the items, and the delivery fee when the whole order comes back", () => {
  const ordered = new Map([
    ["a", 2],
    ["b", 1],
  ]);
  assert.equal(wholeOrder(ordered, new Map([["a", 2]])), false);
  assert.equal(
    wholeOrder(
      ordered,
      new Map([
        ["a", 2],
        ["b", 1],
      ]),
    ),
    true,
  );
  assert.equal(wholeOrder(new Map(), new Map()), false);
  assert.deepEqual(returnRefund({ items: [{ price: 12.5, qty: 2 }], deliveryFee: 10, wholeOrder: false }), { items: 25, fee: 0, total: 25 });
  assert.deepEqual(returnRefund({ items: [{ price: 12.5, qty: 2 }, { price: 9.99, qty: 1 }], deliveryFee: 10, wholeOrder: true }), { items: 34.99, fee: 10, total: 44.99 });
});

test("Cleany's fee back: its share of the items, never more than what's left; all of what's left for the whole order", () => {
  // A 10% fee on QAR 200: QAR 20; QAR 50 of items back -> QAR 5
  assert.equal(returnFeeBack({ orderFee: 20, subtotal: 200, itemsAmount: 50, givenBack: 0, wholeOrder: false }), 5);
  assert.equal(returnFeeBack({ orderFee: 20, subtotal: 200, itemsAmount: 150, givenBack: 5, wholeOrder: true }), 15);
  assert.equal(returnFeeBack({ orderFee: 20, subtotal: 200, itemsAmount: 199, givenBack: 19, wholeOrder: false }), 1);
  assert.equal(returnFeeBack({ orderFee: null, subtotal: 200, itemsAmount: 50, givenBack: 0, wholeOrder: false }), 0);
  assert.equal(returnFeeBack({ orderFee: 20, subtotal: 200, itemsAmount: 50, givenBack: 20, wholeOrder: true }), 0);
});

test("an order's return state", () => {
  assert.equal(orderReturnState({ open: false, refundedQty: 0, orderedQty: 3 }), "none");
  assert.equal(orderReturnState({ open: true, refundedQty: 0, orderedQty: 3 }), "requested");
  assert.equal(orderReturnState({ open: true, refundedQty: 1, orderedQty: 3 }), "requested");
  assert.equal(orderReturnState({ open: false, refundedQty: 1, orderedQty: 3 }), "partial");
  assert.equal(orderReturnState({ open: false, refundedQty: 3, orderedQty: 3 }), "returned");
});

test("the notices, in both languages", () => {
  const v = { ref: "RT-2026-0001", order: "CS-2026-0141", amount: 25 };
  const accepted = returnNotice("shop_return_accepted", v);
  assert.match(accepted.body.en, /collect the items and give you QAR 25\.00 in cash/);
  assert.match(returnNotice("shop_return_accepted", { ...v, missing: true }).body.en, /bring you QAR 25\.00 in cash/);
  const rejected = returnNotice("shop_return_rejected", { ...v, reason: "The seal isn't broken" });
  assert.match(rejected.body.en, /The seal isn't broken\. If you disagree, ask Cleany to review it within 3 days\./);
  assert.match(returnNotice("shop_return_decided", { ...v, accepted: false, reason: "No damage in the photos" }).body.en, /can't be accepted\. No damage in the photos\./);
  assert.match(returnNotice("shop_return_refunded", v).body.ar, /25\.00 ر\.ق/);
  assert.match(returnCompanyNotice("shop_return_new", { ...v, reason: "expired" }).body.en, /RT-2026-0001 for CS-2026-0141: expired\. Accept or reject it\./);
  assert.match(returnCompanyNotice("shop_return_decided", { ...v, accepted: true }).body.en, /give the customer QAR 25\.00 back/);
  assert.match(returnStaffNotice("return_assigned", v).body.en, /collect the items and give the customer QAR 25\.00 in cash/);
  for (const n of [accepted, rejected, returnStaffNotice("return_cancelled", v), returnCompanyNotice("shop_return_failed", { ...v, why: { en: "no answer", ar: "لا رد" } })])
    assert.ok(n.title.en && n.title.ar && n.body.en && n.body.ar);
});

test("a return gives back what its units cost (Buy X get Y): the line's total shared, never more than it cost", () => {
  // Buy 1 get 1, 2 at QAR 11 a unit: QAR 11 paid, 5.50 a unit
  assert.equal(returnShare({ total: 11, qty: 2 }, 0, 1), 5.5);
  assert.equal(returnShare({ total: 11, qty: 2 }, 1, 1), 5.5);
  // Buy 2 get 1, 3 at QAR 10: QAR 20 paid; one by one, the cents come out right
  const parts = [0, 1, 2].map((before) => returnShare({ total: 20, qty: 3 }, before, 1));
  assert.deepEqual(parts, [6.67, 6.66, 6.67]);
  assert.equal(Math.round(parts.reduce((a, b) => a + b, 0) * 100) / 100, 20);
  // Without an offer: the price of each
  assert.equal(returnShare({ total: 36, qty: 3 }, 1, 2), 24);
  assert.equal(returnShare({ total: 36, qty: 3 }, 3, 1), 0, "none left");
});
