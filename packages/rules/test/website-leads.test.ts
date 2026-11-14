import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanPath, deviceOf, isBot, readLeadSettings, referrerHost, utmValue } from "../src/website-leads";

test("lead settings: valid emails once, valid addresses once", () => {
  const s = readLeadSettings({ alertEmails: ["Sales@Cleany.qa", "sales@cleany.qa", "nope"], officeIps: [{ ip: "37.210.1.2", label: "Office" }, { ip: "37.210.1.2" }, { ip: "x" }] });
  assert.deepEqual(s.alertEmails, ["sales@cleany.qa"]);
  assert.deepEqual(s.officeIps, [{ ip: "37.210.1.2", label: "Office" }]);
  assert.deepEqual(readLeadSettings(null), { alertEmails: [], officeIps: [] });
});

test("a page view: the page, the device, where it came from", () => {
  assert.equal(cleanPath("/en/book?category=x#top"), "/book");
  assert.equal(cleanPath("/ar"), "/");
  assert.equal(cleanPath("/en/"), "/");
  assert.equal(cleanPath("javascript:x"), "/");
  assert.equal(deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148"), "mobile");
  assert.equal(deviceOf("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)"), "tablet");
  assert.equal(deviceOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130"), "desktop");
  assert.equal(isBot("Googlebot/2.1"), true);
  assert.equal(isBot("Mozilla/5.0 (Windows NT 10.0) Chrome/130"), false);
  assert.equal(referrerHost("https://www.instagram.com/p/x"), "instagram.com");
  assert.equal(referrerHost("https://cleany.qa/en"), "");
  assert.equal(referrerHost("not a url"), "");
  assert.equal(utmValue(" Instagram<script> "), "instagramscript");
});
