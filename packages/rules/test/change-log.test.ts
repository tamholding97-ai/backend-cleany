import assert from "node:assert/strict";
import { test } from "node:test";
import {
  byChangeField,
  CHANGE_ACTION_TEXT,
  CHANGE_AREA_ACTIONS,
  CHANGE_AREA_TEXT,
  CHANGE_AREAS,
  CHANGE_FIELDS,
  changeActionText,
  changeArea,
  changeField,
  changeValueText,
  CLEANY_ACTOR,
} from "../src/change-log";

// A SQL LIKE pattern ('shop_product.%') as a regular expression
const like = (p: string) => new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".")}$`);
const inArea = (area: (typeof CHANGE_AREAS)[number], action: string) =>
  CHANGE_AREA_ACTIONS[area].include.some((p) => like(p).test(action)) && !CHANGE_AREA_ACTIONS[area].exclude.some((p) => like(p).test(action));

test("each action falls in one area, and the area filter finds exactly its actions", () => {
  assert.equal(changeArea("shop_product.stock"), "stock");
  assert.equal(changeArea("shop_product.update"), "products");
  assert.equal(changeArea("shop_subcategory.create"), "categories");
  assert.equal(changeArea("shop_branch.update"), "branches");
  assert.equal(changeArea("shop_settings.update"), "shop");
  assert.equal(changeArea("company_user.invite"), "logins");
  assert.equal(changeArea("staff.login_on"), "team");
  assert.equal(changeArea("users.update"), "other");
  for (const action of Object.keys(CHANGE_ACTION_TEXT)) {
    const area = changeArea(action);
    assert.notEqual(area, "other", action);
    for (const a of CHANGE_AREAS) assert.equal(inArea(a, action), a === area, `${action} in ${a}`);
  }
  for (const a of [...CHANGE_AREAS, "other" as const]) assert.ok(CHANGE_AREA_TEXT[a].en && CHANGE_AREA_TEXT[a].ar, a);
});

test("actions and fields read in both languages; one not listed reads as its own words", () => {
  for (const [action, text] of Object.entries(CHANGE_ACTION_TEXT)) assert.ok(text.en && text.ar, action);
  for (const [field, { label }] of Object.entries(CHANGE_FIELDS)) assert.ok(label.en && label.ar, field);
  assert.deepEqual(changeActionText("shop_product.update"), { en: "Changed a product", ar: "عدّل منتجًا" });
  assert.equal(changeActionText("wallet.adjust").en, "Wallet adjust");
  assert.deepEqual(changeField("somethingNew"), { label: { en: "somethingNew", ar: "somethingNew" }, kind: "text" });
  assert.deepEqual(CLEANY_ACTOR, { en: "Cleany", ar: "كليني" });
});

test("no password, token or code is kept: only that a new password was set", () => {
  for (const [field, { kind }] of Object.entries(CHANGE_FIELDS)) {
    if (/password|token|secret|otp/i.test(field)) assert.equal(kind, "bool", field);
    assert.ok(!/^(code|inviteCode|pin)$/i.test(field), field);
  }
});

test("values read as people say them", () => {
  assert.equal(changeValueText("price", 12.5, "en"), "QAR 12.5");
  assert.equal(changeValueText("price", 12.5, "ar"), "12.5 ر.ق");
  assert.equal(changeValueText("stock", 1200, "en"), "1,200");
  assert.equal(changeValueText("price", null, "en"), "None");
  assert.equal(changeValueText("zones", [], "ar"), "لا يوجد");
  assert.equal(changeValueText("role", "manager", "en"), "Manager");
  assert.equal(changeValueText("role", "branch_manager", "ar"), "مدير فرع");
  assert.equal(changeValueText("teamApp", true, "en"), "On");
  assert.equal(changeValueText("newPassword", true, "ar"), "نعم");
  assert.equal(changeValueText("reason", "damaged", "en"), "Damaged or lost");
  assert.equal(changeValueText("zones", [{ en: "Lusail", ar: "لوسيل" }, { en: "West Bay", ar: "الخليج الغربي" }], "ar"), "لوسيل، الخليج الغربي");
  assert.equal(changeValueText("branch", { en: "Lusail", ar: "" }, "ar"), "Lusail");
  assert.equal(changeValueText("descEn", "x".repeat(200), "en").length, 118);
  assert.equal(changeValueText("shift", { days: ["sun", "mon"], from: "08:00", to: "16:00" }, "en"), "Sun, Mon · \u206608:00–16:00\u2069");
  assert.equal(changeValueText("shift", { days: ["fri"], from: "13:00", to: "20:00" }, "ar"), "الجمعة · \u206613:00–20:00\u2069");
  assert.equal(changeValueText("skills", [{ en: "Regular cleaning", ar: "تنظيف دوري" }], "en"), "Regular cleaning");
  assert.equal(changeValueText("offer", { buy: 2, get: 1, from: null, to: null }, "en"), "Buy 2, get 1 free");
  assert.equal(changeValueText("offer", { buy: 1, get: 1, from: "2026-12-01", to: "2026-12-31" }, "en"), "Buy 1, get 1 free · from 2026-12-01 to 2026-12-31");
  assert.equal(changeValueText("offer", { buy: 1, get: 1, from: null, to: "2026-12-31" }, "ar"), "اشترِ 1 واحصل على 1 مجانًا · حتى 2026-12-31");
  // Something unexpected reads as its data, never "[object Object]"
  assert.equal(changeValueText("somethingNew", { a: 1 }, "en"), '{"a":1}');
});

test("an entry's fields read in order: the name first, ones not listed last", () => {
  assert.deepEqual(["stock", "price", "nameEn", "zzz", "name", "reason", "aaa"].sort(byChangeField), ["name", "nameEn", "price", "stock", "reason", "aaa", "zzz"]);
});
