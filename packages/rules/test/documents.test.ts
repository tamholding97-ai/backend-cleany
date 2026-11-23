import assert from "node:assert/strict";
import { test } from "node:test";
import {
  daysLeft,
  documentExpires,
  documentNotice,
  EXPIRING_DOCUMENTS,
  expiryProblem,
  expiryState,
  licenceBlocks,
  licenceNotice,
  reminderStage,
  RENEWAL_PURPOSES,
  renewalPurpose,
} from "../src/documents";
import { licenceState } from "../src/company-roles";

const TODAY = "2026-11-23";

test("the CR certificate and the trade licence expire; their renewals keep apart", () => {
  assert.deepEqual([...EXPIRING_DOCUMENTS], ["cr", "trade"]);
  assert.ok(documentExpires("cr") && documentExpires("trade"));
  assert.ok(!documentExpires("profile") && !documentExpires("license") && !documentExpires("other"));
  assert.equal(renewalPurpose("cr"), "renew_cr");
  assert.deepEqual(RENEWAL_PURPOSES, ["renew_cr", "renew_trade"]);
  for (const p of RENEWAL_PURPOSES) assert.ok(!p.startsWith("doc_"), "a renewal isn't listed with the documents in force");
});

test("expiry: valid through its last day, expiring within 30 days, as the drivers' licences", () => {
  assert.equal(daysLeft("2026-11-23", TODAY), 0);
  assert.equal(daysLeft("2026-12-23", TODAY), 30);
  assert.equal(daysLeft("2026-11-20", TODAY), -3);
  assert.equal(expiryState(null, TODAY), "missing");
  assert.equal(expiryState("2026-11-22", TODAY), "expired");
  assert.equal(expiryState("2026-11-23", TODAY), "expiring", "the last day is still valid");
  assert.equal(expiryState("2026-12-23", TODAY), "expiring");
  assert.equal(expiryState("2026-12-24", TODAY), "valid");
  for (const d of ["2026-11-22", "2026-11-23", "2026-12-23", "2026-12-24"]) assert.equal(expiryState(d, TODAY), licenceState(d, TODAY), d);
});

test("reminders: 30 and 7 days before and on the day; a late one says so", () => {
  assert.equal(reminderStage("2026-12-24", TODAY), null, "31 days");
  assert.equal(reminderStage("2026-12-23", TODAY), 30);
  assert.equal(reminderStage("2026-12-01", TODAY), 30, "8 days: still the 30-day one");
  assert.equal(reminderStage("2026-11-30", TODAY), 7);
  assert.equal(reminderStage("2026-11-24", TODAY), 7);
  assert.equal(reminderStage("2026-11-23", TODAY), 0, "the day");
  assert.equal(reminderStage("2026-10-01", TODAY), 0, "a date added once it had passed");
});

test("expiry dates: a renewal's is after today; Cleany's team can record a past one", () => {
  assert.equal(expiryProblem("2026-02-30", TODAY, "cleany"), "EXPIRY_INVALID");
  assert.equal(expiryProblem("2027-13-01", TODAY, "cleany"), "EXPIRY_INVALID");
  assert.equal(expiryProblem("2027-00-10", TODAY, "company"), "EXPIRY_INVALID");
  assert.equal(expiryProblem("23/11/2027", TODAY, "company"), "EXPIRY_INVALID");
  assert.equal(expiryProblem("2026-11-23", TODAY, "company"), "EXPIRY_PAST");
  assert.equal(expiryProblem("2026-11-24", TODAY, "company"), null);
  assert.equal(expiryProblem("2026-01-01", TODAY, "cleany"), null);
  assert.equal(expiryProblem("1999-12-31", TODAY, "cleany"), "EXPIRY_PAST");
  assert.equal(expiryProblem("2036-11-20", TODAY, "company"), null);
  assert.equal(expiryProblem("2037-12-01", TODAY, "cleany"), "EXPIRY_TOO_FAR");
});

test("a driver whose licence has expired can't be given deliveries (no date: not checked)", () => {
  assert.ok(licenceBlocks({ is_driver: true, licence_expiry: "2026-11-22" }, TODAY));
  assert.ok(!licenceBlocks({ is_driver: true, licence_expiry: "2026-11-23" }, TODAY), "the last day");
  assert.ok(!licenceBlocks({ is_driver: true, licence_expiry: null }, TODAY));
  assert.ok(!licenceBlocks({ is_driver: false, licence_expiry: "2026-01-01" }, TODAY), "not a driver");
});

test("the notices, in English and Arabic, open the right page", () => {
  const soon = documentNotice("document_expiring", { document: "cr", expiresOn: "2026-12-23", today: TODAY });
  assert.equal(soon.title.en, "Your CR certificate expires in 30 days");
  assert.equal(soon.title.ar, "تنتهي صلاحية شهادة السجل التجاري بعد 30 يومًا");
  assert.match(soon.body.en, /^It's valid until 23 December 2026\./);
  assert.equal(soon.link.path, "/company/documents");
  assert.equal(documentNotice("document_expiring", { document: "trade", expiresOn: "2026-11-30", today: TODAY }).title.en, "Your trade licence expires in 7 days");
  assert.equal(documentNotice("document_expiring", { document: "trade", expiresOn: "2026-11-30", today: TODAY }).title.ar, "تنتهي صلاحية الرخصة التجارية بعد 7 أيام");
  assert.equal(documentNotice("document_expiring", { document: "cr", expiresOn: TODAY, today: TODAY }).title.en, "Your CR certificate expires today");
  assert.equal(documentNotice("document_expiring", { document: "cr", expiresOn: "2026-11-24", today: TODAY }).title.ar, "تنتهي صلاحية شهادة السجل التجاري غدًا");
  assert.equal(documentNotice("document_expired", { document: "cr", expiresOn: "2026-10-01" }).title.en, "Your CR certificate has expired");
  const no = documentNotice("document_rejected", { document: "trade", expiresOn: "2027-11-01", message: "The file is blurred" });
  assert.equal(no.message, "The file is blurred");
  assert.equal(documentNotice("document_renewed", { document: "trade", expiresOn: "2027-11-01" }).body.en, "Cleany's team approved the trade licence you sent. It's valid until 1 November 2027.");
  const licence = licenceNotice("driver_licence_expiring", { name: "Maria", nameAr: "ماريا", expiresOn: "2026-11-30", today: TODAY });
  assert.equal(licence.title.en, "Maria's driving licence expires in 7 days");
  assert.equal(licence.title.ar, "تنتهي رخصة قيادة ماريا بعد 7 أيام");
  assert.equal(licence.link.path, "/company/team");
  assert.match(licenceNotice("driver_licence_expired", { name: "Joy", expiresOn: "2026-11-01" }).body.ar, /جوي|Joy/);
  for (const n of [soon, no, licence]) assert.match(n.kind, /^[a-z][a-z0-9_]{1,39}$/);
});
