import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_HOME_DEFAULTS, appHomeProblem, readAppHome } from "../src/app-home";

test("the app's Home: nothing saved is the defaults; categories made whole; bad values fall back", () => {
  const keys = ["residential_cleaning", "commercial_cleaning", "ac_maintenance"];
  const empty = readAppHome(null, keys);
  assert.deepEqual(empty.categories.map((c) => [c.key, c.visible]), keys.map((k) => [k, true]));
  assert.deepEqual(empty.nextAvailable, APP_HOME_DEFAULTS.nextAvailable);
  const saved = readAppHome(
    { categories: [{ key: "ac_maintenance", visible: false }, { key: "gone", visible: true }, { key: "residential_cleaning" }], nextAvailable: { when: "browse", everyDays: 5, aheadDays: 14 }, shop: { homeBanner: false } },
    keys,
  );
  assert.deepEqual(saved.categories.map((c) => [c.key, c.visible]), [["ac_maintenance", false], ["residential_cleaning", true], ["commercial_cleaning", true]]);
  assert.deepEqual([saved.nextAvailable.when, saved.nextAvailable.everyDays, saved.nextAvailable.aheadDays], ["browse", 1, 14]);
  assert.deepEqual(saved.shop, { enabled: true, homeBanner: false });
  assert.equal(appHomeProblem(saved), null);
  assert.equal(appHomeProblem(readAppHome({ categories: keys.map((key) => ({ key, visible: false })) }, keys)), "NO_CATEGORY");
});
