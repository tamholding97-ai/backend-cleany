import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PAYMENT_STATUS_TEXT,
  REPORT_METHOD_TEXT,
  REPORT_METHODS,
  REPORT_STATUS_GROUPS,
  REPORT_STATUS_TEXT,
  reportChange,
  reportMoney,
  reportStatusGroup,
  reportWord,
  SHOP_REPORT_DEFINITIONS,
  SHOP_REPORT_MEASURES,
  SHOP_REPORT_TEXT,
  statusesOf,
} from "../src/shop-reports";
import { SHOP_ORDER_STATUSES } from "../src/shop";

test("every order status falls in one group, and each group's statuses come back", () => {
  for (const s of SHOP_ORDER_STATUSES) assert.ok(REPORT_STATUS_GROUPS.includes(reportStatusGroup(s)), s);
  assert.equal(reportStatusGroup("placed"), "new");
  assert.equal(reportStatusGroup("confirmed"), "accepted");
  assert.equal(reportStatusGroup("packed"), "ready");
  assert.equal(reportStatusGroup("out_for_delivery"), "out");
  assert.deepEqual(statusesOf("delivered"), ["delivered"]);
  assert.deepEqual(statusesOf("cancelled"), ["cancelled"]);
  const all = REPORT_STATUS_GROUPS.flatMap(statusesOf).sort();
  assert.deepEqual(all, [...SHOP_ORDER_STATUSES].sort());
});

test("the change against the period before", () => {
  assert.equal(reportChange(150, 100), 0.5);
  assert.equal(reportChange(50, 100), -0.5);
  assert.equal(reportChange(100, 100), 0);
  assert.equal(reportChange(10, 0), null);
  assert.equal(reportChange(0, 0), null);
  assert.equal(reportChange(1, 3), -0.6667);
  // A negative before (a period that gave back more than it took): the direction still reads right
  assert.equal(reportChange(-50, -100), 0.5);
});

test("every number has its meaning in both languages, and every word of the files too", () => {
  for (const m of SHOP_REPORT_MEASURES) {
    const d = SHOP_REPORT_DEFINITIONS[m];
    for (const lang of ["en", "ar"] as const) {
      assert.ok(d.label[lang].trim(), `${m} label ${lang}`);
      assert.ok(d.text[lang].trim().length > 20, `${m} text ${lang}`);
    }
    assert.match(d.text.ar, /[؀-ۿ]/, `${m} text in Arabic`);
  }
  for (const [key, word] of Object.entries(SHOP_REPORT_TEXT)) {
    assert.ok(word.en.trim() && word.ar.trim(), key);
    assert.match(word.ar, /[؀-ۿ]/, `${key} in Arabic`);
  }
  assert.ok(SHOP_REPORT_TEXT.firstRows.en.includes("{n}") && SHOP_REPORT_TEXT.firstRows.ar.includes("{n}"));
  assert.ok(SHOP_REPORT_TEXT.firstOnly.en.includes("{n}") && SHOP_REPORT_TEXT.firstOnly.ar.includes("{n}"));
  for (const g of [...REPORT_STATUS_GROUPS, "returned" as const]) assert.ok(REPORT_STATUS_TEXT[g].en && REPORT_STATUS_TEXT[g].ar, g);
  for (const m of REPORT_METHODS) assert.ok(REPORT_METHOD_TEXT[m].en && REPORT_METHOD_TEXT[m].ar, m);
  for (const s of ["due", "collected", "paid", "refunded", "void"]) assert.ok(PAYMENT_STATUS_TEXT[s], s);
  assert.equal(reportWord("title", "ar"), "تقرير المتجر");
});

test("money in each language", () => {
  assert.equal(reportMoney(1234.5, "en"), "QAR 1,234.50");
  assert.equal(reportMoney(1234.5, "ar"), "1,234.50 ر.ق");
});
