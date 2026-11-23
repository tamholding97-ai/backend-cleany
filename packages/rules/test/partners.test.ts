import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  afterAgreement,
  agreementDocument,
  agreementUpdate,
  applicationGaps,
  canMove,
  canSignIn,
  companyNotice,
  COMPANY_EVENT_KINDS,
  depositProblem,
  formatDay,
  formatIban,
  isApplying,
  isQatarIban,
  isSwift,
  normalizeIban,
  partnerStatusInfo,
  pendingProfile,
  profileGaps,
  teamNotice,
  type ApplicationFields,
  type ProfileFields,
} from "../src/partners";
import { PARTNER_STATUSES } from "../src/statuses";

const application: ApplicationFields = {
  legalName: "Rawda Technical Services W.L.L.",
  nameEn: "Rawda Technical Services",
  nameAr: "",
  crNumber: "201987",
  companyType: "wll",
  address: "Salwa Road, Building 88",
  city: "doha",
  website: "",
  contactName: "Khalid Al Marri",
  contactTitle: "",
  contactPhone: "+97455120004",
  contactEmail: "hello@rawda.qa",
  contactQid: "",
  categories: ["ac_maintenance"],
  servicesOther: "",
  areas: ["al_waab"],
  employees: "11_50",
  hours: { days: "sat_thu", from: "07:00", to: "19:00" },
  emergency: "24_7",
};
describe("the steps of the partner program", () => {
  test("each step starts only from its statuses", () => {
    assert.equal(canMove("submit", "draft"), true);
    assert.equal(canMove("submit", "declined"), true);
    assert.equal(canMove("submit", "submitted"), false);
    assert.equal(canMove("approve", "info_required"), true);
    assert.equal(canMove("approve", "approved"), false);
    assert.equal(canMove("sendAgreement", "corrections_required"), true);
    assert.equal(canMove("verify", "contract_sent"), false);
    assert.equal(canMove("decline", "contract_verified"), false);
    assert.equal(canMove("publishProfile", "profile_review"), true);
  });

  test("every status the moves name exists", async () => {
    const { PARTNER_MOVES } = await import("../src/partners");
    for (const move of Object.values(PARTNER_MOVES)) {
      for (const s of [...move.from, move.to]) assert.ok((PARTNER_STATUSES as readonly string[]).includes(s), s);
    }
  });

  test("the timeline's kinds are database-safe", () => {
    for (const kind of COMPANY_EVENT_KINDS) assert.match(kind, /^[a-z][a-z0-9_]{1,39}$/);
  });
});

describe("an application", () => {
  test("complete", () => {
    assert.deepEqual(applicationGaps(application), []);
  });

  test("the CR number, the QID and the documents are optional", () => {
    assert.deepEqual(applicationGaps({ ...application, crNumber: "", contactQid: "" }), []);
  });

  test("missing fields, in the form's order", () => {
    const gaps = applicationGaps({ ...application, legalName: " ", categories: [], hours: { days: "sat_thu", from: "19:00", to: "07:00" }, emergency: null });
    assert.deepEqual(gaps, ["legalName", "categories", "hours", "emergency"]);
  });

  test("a CR number, when given, is digits with a branch after a slash", () => {
    assert.deepEqual(applicationGaps({ ...application, crNumber: "154321/2" }), []);
    assert.deepEqual(applicationGaps({ ...application, crNumber: "CR-1" }), ["crNumber"]);
  });

  test("a QID, when given, is 11 digits", () => {
    assert.deepEqual(applicationGaps({ ...application, contactQid: "28763400123" }), []);
    assert.deepEqual(applicationGaps({ ...application, contactQid: "2876340012" }), ["contactQid"]);
  });

  test("days must be the kit's", () => {
    assert.deepEqual(applicationGaps({ ...application, hours: { days: "mon_fri", from: "08:00", to: "17:00" } }), ["hours"]);
  });
});

describe("logins come with the approval", () => {
  test("a company signs in once approved, and not when declined", () => {
    for (const s of ["draft", "submitted", "under_review", "info_required", "declined"] as const) assert.equal(canSignIn(s), false, s);
    for (const s of ["approved", "contract_sent", "contract_verified", "profile_review", "active"] as const) assert.equal(canSignIn(s), true, s);
  });

  test("before the approval, and declined, it applies on the website", () => {
    assert.equal(isApplying("info_required"), true);
    assert.equal(isApplying("declined"), true);
    assert.equal(isApplying("approved"), false);
  });

  test("the emails before the approval open the website; the welcome sets the password", () => {
    for (const kind of ["applied", "info_requested", "declined", "apply_reminder"]) assert.equal(companyNotice(kind).link.site, "website", kind);
    const welcome = companyNotice("welcome", { days: 7 });
    assert.equal(welcome.link.path, "/company/accept-invite");
    assert.equal(welcome.link.site, undefined);
    assert.match(welcome.body.en, /7 days/);
  });
});

describe("a profile", () => {
  const live: ProfileFields = {
    nameEn: "Sidra Cleaning Services",
    nameAr: "سدرة لخدمات التنظيف",
    taglineEn: "Homes and offices",
    taglineAr: "منازل ومكاتب",
    aboutEn: "About Sidra",
    aboutAr: "عن سدرة",
    color: "#3E7C6B",
    areas: ["lusail", "the_pearl"],
    hours: { days: "sat_thu", from: "08:00", to: "20:00" },
    emergency: "limited",
    website: "",
  };

  test("a change to a published profile waits; back to the published value, it doesn't", () => {
    const waiting = pendingProfile(live, null, { taglineEn: "Spotless every week" });
    assert.deepEqual(waiting, { taglineEn: "Spotless every week" });
    assert.deepEqual(pendingProfile(live, waiting, { aboutAr: "جديد" }), { taglineEn: "Spotless every week", aboutAr: "جديد" });
    assert.equal(pendingProfile(live, waiting, { taglineEn: "Homes and offices" }), null);
  });

  test("areas are compared as a set, hours as an object", () => {
    assert.equal(pendingProfile(live, null, { areas: ["the_pearl", "lusail"] }), null);
    assert.equal(pendingProfile(live, null, { hours: { to: "20:00", from: "08:00", days: "sat_thu" } }), null);
    assert.deepEqual(pendingProfile(live, null, { areas: ["lusail"] }), { areas: ["lusail"] });
  });

  test("what it still needs before it is sent", () => {
    const extra = { logo: true, categories: 2, services: 3, contactName: "Hamad", contactPhone: "+974 5512 0001" };
    assert.deepEqual(profileGaps(live, extra), []);
    assert.deepEqual(profileGaps({ ...live, nameAr: "", aboutEn: "", areas: [] }, { ...extra, logo: false, services: 0, contactPhone: "" }), [
      "name",
      "about",
      "logo",
      "services",
      "areas",
      "contact",
    ]);
  });
});

describe("the agreement", () => {
  const terms = { commissionPct: 12.5, settlementDays: 14, noticeDays: 30, termMonths: 12, startDate: "2026-11-17" };
  const party = { legalName: "Marjan Cleaning Services W.L.L.", crNumber: "187654", address: "Old Airport Road, Doha" };
  const services = [{ en: "Residential Cleaning", ar: "التنظيف السكني" }, { en: "Commercial Cleaning", ar: "التنظيف التجاري" }];
  const areas = [{ en: "Al Wakrah", ar: "الوكرة" }];

  test("the company's values fill the text, in both languages", () => {
    const doc = agreementDocument({ terms, party, services, areas, date: "2026-11-10" });
    assert.equal(doc.title.en, "Cleany Partnership Agreement");
    assert.match(doc.parties.en, /^This agreement is made on 10 November 2026 between Cleany Facility Services W\.L\.L\./);
    assert.match(doc.parties.en, /Marjan Cleaning Services W\.L\.L\., Commercial Registration No\. 187654, of Old Airport Road, Doha/);
    assert.match(doc.parties.ar, /10 نوفمبر 2026/);
    const all = JSON.stringify(doc);
    assert.doesNotMatch(all, /\{[a-z_]+\}/, "every placeholder is filled");
    assert.match(all, /Residential Cleaning, Commercial Cleaning/);
    assert.match(all, /التنظيف السكني، التنظيف التجاري/);
    assert.match(all, /12\.5%/);
    assert.match(all, /starts on 17 November 2026 for 12 months/);
  });

  test("Mart step 6: a company that only runs a shop has no services' clauses; a shop adds the Cleany Mart annex", () => {
    const shops = [{ name: { en: "Lulu Clean", ar: "لولو كلين" }, commissionPct: 12 }, { name: { en: "Lulu Pro", ar: "" }, commissionPct: 9.5 }];
    const shopOnly = agreementDocument({ terms, party, services: null, areas: [], date: "2026-11-23", shops });
    const heads = shopOnly.clauses.map((c) => c.h.en);
    assert.equal(heads[0], "Purpose");
    assert.match(shopOnly.clauses[0].p.en, /lists the Partner's shop on Cleany Mart/);
    for (const h of ["Services and areas", "Service standards", "Bookings, rescheduling and cancellations", "Prices and payments"]) assert.ok(!heads.includes(h), h);
    assert.ok(heads.includes("Governing law") && heads.includes("Term and termination"));
    assert.ok(!("services" in shopOnly.clauses[1]), "the kit's flag stays out of the document");
    assert.equal(shopOnly.annex?.title.en, "Annex: Cleany Mart");
    assert.equal(shopOnly.annex?.draft, true, "its wording waits for Cleany");
    assert.match(shopOnly.annex!.intro.en, /Lulu Clean \(12%\), Lulu Pro \(9\.5%\)/);
    assert.match(shopOnly.annex!.intro.ar, /لولو كلين \(12%\)، Lulu Pro \(9\.5%\)/);
    assert.doesNotMatch(JSON.stringify(shopOnly), /\{[a-z_]+\}/, "every placeholder is filled");
    // A cleaning company with a shop: every clause, and the annex
    const both = agreementDocument({ terms, party, services, areas, date: "2026-11-23", shops });
    assert.equal(both.clauses.length, shopOnly.clauses.length + 4);
    assert.ok(both.annex);
    // Without a shop: no annex at all (the documents signed before stay the same)
    assert.equal("annex" in agreementDocument({ terms, party, services, areas, date: "2026-11-23" }), false);
  });

  test("Mart step 6: an updated agreement past the onboarding; a shop-only company is done once its agreement is verified", () => {
    assert.deepEqual(["submitted", "contract_sent", "contract_verified", "profile_review", "active", "declined"].map((s) => agreementUpdate(s as never)), [false, false, true, true, true, false]);
    assert.equal(afterAgreement(true), "contract_verified");
    assert.equal(afterAgreement(false), "active");
    assert.match(companyNotice("agreement_update").body.en, /the one in force stays until Cleany verifies the new one/);
    assert.match(companyNotice("shop_added", { company: { en: "Lulu Clean", ar: "لولو كلين" } }).body.ar, /لولو كلين/);
    assert.ok(COMPANY_EVENT_KINDS.includes("shop_added"));
    // What it reads about where it stands: a shop-only company has no profile to publish
    assert.match(partnerStatusInfo("active", false)!.en, /Your shop shows in the Cleany app/);
    assert.equal(partnerStatusInfo("active")!.en, partnerStatusInfo("active", true)!.en);
    assert.match(partnerStatusInfo("active")!.en, /book your services/);
  });

  test("details not given yet show as a dotted line", () => {
    const doc = agreementDocument({ terms, party: { legalName: "", crNumber: "", address: "" }, services: [], areas: [], date: "2026-11-10" });
    assert.match(doc.parties.en, /between .* and …………, Commercial Registration No\. …………/);
  });

  test("dates in Arabic keep Latin digits", () => {
    assert.equal(formatDay("2026-01-05", "en"), "5 January 2026");
    assert.match(formatDay("2026-01-05", "ar"), /^5 يناير 2026$/);
  });

  test("a Qatari IBAN: format and checksum", () => {
    assert.equal(isQatarIban("QA78QNBA000000000123456789012"), true);
    assert.equal(isQatarIban("qa78 qnba 0000 0000 0123 4567 8901 2"), true);
    assert.equal(isQatarIban("QA79QNBA000000000123456789012"), false, "a wrong check digit");
    assert.equal(isQatarIban("AE070331234567890123456"), false, "another country");
    assert.equal(normalizeIban("qa78 qnba-0000"), "QA78QNBA0000");
    assert.equal(formatIban("QA78QNBA000000000123456789012"), "QA78 QNBA 0000 0000 0123 4567 8901 2");
  });

  test("SWIFT codes", () => {
    assert.equal(isSwift("QNBAQAQA"), true);
    assert.equal(isSwift("qnbaqaqaxxx"), true);
    assert.equal(isSwift("QNBA-QA"), false);
  });
});

describe("bank transfers", () => {
  const settings = { minDeposit: 100, maxPendingTransfers: 3 };
  test("the smallest amount, whole cents, and three waiting at most", () => {
    assert.equal(depositProblem(500, settings, 0), null);
    assert.equal(depositProblem(99.99, settings, 0), "BELOW_MINIMUM");
    assert.equal(depositProblem(100.005, settings, 0), "AMOUNT_INVALID");
    assert.equal(depositProblem(200_000, settings, 0), "ABOVE_MAXIMUM");
    assert.equal(depositProblem(500, settings, 3), "TOO_MANY_PENDING");
  });
});

describe("what the company and the team are told", () => {
  const kinds = [
    "applied",
    "info_requested",
    "approved",
    "welcome",
    "apply_reminder",
    "declined",
    "agreement_sent",
    "agreement_corrections",
    "agreement_verified",
    "profile_published",
    "profile_returned",
    "changes_published",
    "changes_returned",
    "activated",
    "suspended",
    "reinstated",
    "transfer_received",
    "funds_added",
    "transfer_rejected",
    "terms_changed",
    "categories_changed",
  ];

  test("every step has its text in both languages and a page to open", () => {
    for (const kind of kinds) {
      const n = companyNotice(kind, { amount: 500, balance: 500, reference: "FT-1", commissionPct: 15, settlementDays: 14, categories: [{ en: "Plumbing", ar: "السباكة" }] });
      assert.equal(n.kind, kind);
      for (const text of [n.title.en, n.title.ar, n.body.en, n.body.ar, n.link.label.en, n.link.label.ar]) assert.ok(text.trim(), kind);
      // A dashboard page, or the website's application before the company has a login
      assert.match(n.link.path, n.link.site === "website" ? /^\/partner$/ : /^\/company/);
      assert.doesNotMatch(n.body.ar, /QAR/, "Arabic amounts use ر.ق");
    }
  });

  test("money in the company's language", () => {
    assert.match(companyNotice("funds_added", { amount: 500, balance: 700 }).body.en, /QAR 500\.00 is in your main wallet\. Your balance is QAR 700\.00\./);
    assert.match(companyNotice("funds_added", { amount: 500, balance: 700 }).body.ar, /500\.00 ر\.ق/);
  });

  test("the team's emails open the right page", () => {
    const v = { companyId: "5a1d0000-0000-4000-8000-000000000004", company: "Rawda", ref: "CP-2026-0004" };
    assert.equal(teamNotice("applied", v).link.path, `/applications/${v.companyId}`);
    assert.equal(teamNotice("profile_sent", v).link.path, `/companies/${v.companyId}`);
    assert.equal(teamNotice("deposit_sent", { ...v, amount: 200 }).link.path, "/wallets");
    assert.match(teamNotice("applied", v).subject, /Rawda \(CP-2026-0004\)/);
  });
});
