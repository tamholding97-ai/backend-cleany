// End-to-end tests against a running Dashboard API and a database prepared with `npm run db:migrate`
// and `npm run db:seed` (SEED_SUPER_ADMIN_EMAIL / SEED_ADMIN_PASSWORD set, see .env.example).
//
//   API_URL=http://localhost:4030 TEST_EMAIL=<SEED_SUPER_ADMIN_EMAIL> TEST_PASSWORD=<SEED_ADMIN_PASSWORD> npm test
//
// They create data (a role, an admin, a legal version) and change settings back afterwards, so point
// them at a disposable database. Two-step verification is tested when the API has TWO_FACTOR_ENCRYPTION_KEY.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { before, describe, test } from "node:test";
import { deflateSync } from "node:zlib";

const API_URL = (process.env.API_URL || "http://localhost:4030").replace(/\/$/, "");
const EMAIL = process.env.TEST_EMAIL || "owner@example.com";
const PASSWORD = process.env.TEST_PASSWORD || "";
if (!PASSWORD) throw new Error("Set TEST_PASSWORD (the super admin's password, SEED_ADMIN_PASSWORD when seeding)");

async function call(method, path, { token, body, lang = "en" } = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "Accept-Language": lang, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const type = res.headers.get("content-type") ?? "";
  return { status: res.status, type, body: type.includes("json") ? await res.json() : await res.text() };
}

const expectError = (res, status, code) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  assert.equal(res.body.success, false);
  assert.equal(res.body.code, code, JSON.stringify(res.body));
};
const data = (res, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  assert.equal(res.body.success, true, JSON.stringify(res.body));
  return res.body.data;
};

async function login(email, password) {
  return data(await call("POST", "/api/v1/auth/login", { body: { email, password } }));
}

// RFC 6238 code for a Base32 secret (what an authenticator app shows)
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function totp(secret) {
  let bits = 0, value = 0;
  const bytes = [];
  for (const ch of secret.replace(/=+$/, "")) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac("sha1", Buffer.from(bytes)).update(counter).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}

const unique = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
let token;

before(async () => {
  const signedIn = await login(EMAIL, PASSWORD);
  assert.ok(signedIn.accessToken, "the test account must not have two-step verification on");
  token = signedIn.accessToken;
});

describe("basics", () => {
  test("health answers with the database", async () => {
    assert.deepEqual(data(await call("GET", "/api/v1/health")), { status: "ok", database: "ok" });
  });

  test("unknown routes answer ROUTE_NOT_FOUND in the envelope", async () => {
    expectError(await call("POST", "/api/v1/nope"), 400, "ROUTE_NOT_FOUND");
  });

  test("no token is a 401 AUTH_REQUIRED", async () => {
    expectError(await call("GET", "/api/v1/auth/me"), 401, "AUTH_REQUIRED");
  });

  test("security headers are set", async () => {
    const res = await fetch(`${API_URL}/api/v1/health`);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.match(res.headers.get("content-security-policy") ?? "", /default-src 'none'/);
  });
});

describe("auth", () => {
  test("a wrong password and an unknown email answer the same", async () => {
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: EMAIL, password: "Wrong-123!" } }), 400, "INVALID_CREDENTIALS");
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: `ghost.${unique()}@example.com`, password: "Wrong-123!" } }), 400, "INVALID_CREDENTIALS");
  });

  test("me: the super admin with every permission", async () => {
    const me = data(await call("GET", "/api/v1/auth/me", { token }));
    assert.equal(me.email, EMAIL);
    assert.ok(me.permissions.includes("users.view"));
    assert.ok(me.permissions.includes("auditLog.view"));
  });

});

describe("roles, admins and permissions", () => {
  let roleId, adminEmail, adminToken;
  const adminPassword = "Admin-Pass-123!";

  test("a role with only users.view, and an admin with it", async () => {
    const role = data(await call("POST", "/api/v1/roles", { token, body: { nameEn: `Viewer ${unique()}`, nameAr: "مشاهد" } }), 201);
    roleId = role.id;
    const perms = data(await call("GET", "/api/v1/permissions", { token }));
    data(await call("PUT", "/api/v1/permissions", { token, body: { matrix: { ...perms.matrix, [roleId]: ["users.view"] } } }));
    adminEmail = `viewer.${unique()}@example.com`;
    data(await call("POST", "/api/v1/users/add", { token, body: { name: "Test Viewer", email: adminEmail, roleId, password: adminPassword } }), 201);
    adminToken = (await login(adminEmail, adminPassword)).accessToken;
    assert.ok(adminToken);
  });

  test("the admin can do what the role allows, and nothing else", async () => {
    data(await call("GET", "/api/v1/users", { token: adminToken }));
    expectError(await call("GET", "/api/v1/settings", { token: adminToken }), 400, "PERMISSION_DENIED");
    expectError(await call("POST", "/api/v1/roles", { token: adminToken, body: { nameEn: "X", nameAr: "س" } }), 400, "PERMISSION_DENIED");
    expectError(await call("GET", "/api/v1/jobs", { token: adminToken }), 400, "PERMISSION_DENIED");
  });

  test("the changes are in the audit log", async () => {
    const log = data(await call("GET", `/api/v1/audit-log?search=${encodeURIComponent(adminEmail)}`, { token }));
    assert.ok(log.items.some((r) => r.action === "user.add"), JSON.stringify(log.items.map((r) => r.action)));
    const actions = data(await call("GET", "/api/v1/audit-log/actions", { token }));
    assert.ok(actions.items.includes("role.create"));
  });

  test("admins as CSV", async () => {
    const csv = await call("GET", "/api/v1/users?format=csv", { token });
    assert.equal(csv.status, 200);
    assert.match(csv.type, /text\/csv/);
    assert.ok(csv.body.includes(adminEmail));
  });
});

describe("members", () => {
  test("the list, the groups and the CSV", async () => {
    const page = data(await call("GET", "/api/v1/members?page=1&pageSize=5&status=active", { token }));
    assert.ok(Array.isArray(page.items));
    assert.equal(typeof page.total, "number");
    const groups = data(await call("GET", "/api/v1/members/segments", { token }));
    assert.equal(typeof groups.inactive, "number");
    assert.equal(typeof groups.new, "number");
    const csv = await call("GET", "/api/v1/members?format=csv", { token });
    assert.match(csv.type, /text\/csv/);
  });

  test("an unknown member", async () => {
    expectError(await call("GET", "/api/v1/members/00000000-0000-4000-8000-000000000000", { token }), 400, "MEMBER_NOT_FOUND");
  });
});

describe("super admin", () => {
  test("maintenance mode on and off", async () => {
    const on = data(await call("PUT", "/api/v1/maintenance", { token, body: { enabled: true, messageEn: "Back soon", messageAr: "نعود قريبًا" } }));
    assert.equal(on.active, true);
    const off = data(await call("PUT", "/api/v1/maintenance", { token, body: { enabled: false } }));
    assert.equal(off.active, false);
  });

  test("a new Terms of use version", async () => {
    const before = data(await call("GET", "/api/v1/legal", { token })).items.find((d) => d.kind === "terms");
    const next = (before.current?.version ?? 0) + 1;
    const doc = data(
      await call("POST", "/api/v1/legal/terms", { token, body: { titleEn: "Terms of use", titleAr: "شروط الاستخدام", bodyEn: `Test ${unique()}`, bodyAr: "نص", requiresAcceptance: false } }),
      201,
    );
    assert.equal(doc.version, next);
    assert.equal(data(await call("GET", `/api/v1/legal/terms/${next}`, { token })).version, next);
  });

  test("the Partner terms: a version of their own, counted by the companies that accepted it", async () => {
    const all = data(await call("GET", "/api/v1/legal", { token })).items;
    assert.deepEqual(all.map((d) => d.kind), ["terms", "privacy", "partner_terms"]);
    const partner = all.find((d) => d.kind === "partner_terms");
    assert.ok(partner.current.version >= 1 && partner.current.bodyAr && typeof partner.current.accepted === "number");
    expectError(await call("POST", "/api/v1/legal/nope", { token, body: { titleEn: "x", titleAr: "x", bodyEn: "x", bodyAr: "x" } }), 400, "VALIDATION_ERROR");
  });

  test("background jobs: list and run one", async () => {
    const jobs = data(await call("GET", "/api/v1/jobs", { token }));
    assert.ok(jobs.items.some((j) => j.name === "error-log-cleanup"));
    const run = data(await call("POST", "/api/v1/jobs/error-log-cleanup", { token }));
    assert.equal(run.status, "succeeded", JSON.stringify(run));
    expectError(await call("POST", "/api/v1/jobs/nope", { token }), 400, "JOB_NOT_FOUND");
  });

  test("settings round trip", async () => {
    const s = data(await call("GET", "/api/v1/settings", { token }));
    const saved = data(await call("PUT", "/api/v1/settings", { token, body: { ...s, sessionTimeoutMinutes: 45 } }));
    assert.equal(saved.sessionTimeoutMinutes, 45);
    data(await call("PUT", "/api/v1/settings", { token, body: s }));
  });
});

describe("services & pricing", () => {
  // The demo data's partners (npm run db:seed:demo)
  const SIDRA = "5a1d0000-0000-4000-8000-000000000001";
  const nextWeekday = (day) => {
    // The next given weekday (0 = Sunday) at least two days ahead, YYYY-MM-DD
    const d = new Date(Date.now() + 2 * 86400_000);
    while (d.getUTCDay() !== day) d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  };

  test("the catalogue: categories with photos, services and who offers them; no prices", async () => {
    const { categories } = data(await call("GET", "/api/v1/catalogue", { token }));
    const residential = categories.find((c) => c.key === "residential_cleaning");
    assert.ok(residential, "the catalogue seed is loaded");
    assert.match(residential.photo.urls.small, /residential_cleaning-small\.webp$/);
    assert.match(residential.tint, /^#[0-9a-f]{6}$/);
    assert.ok(residential.providers.cleanyServices >= 1);
    const regular = residential.types.find((t) => t.key === "res_regular");
    assert.equal(regular.pricing, "estimate");
    assert.ok(regular.minHours > 0 && regular.baseHours !== null);
    assert.equal(regular.rate, undefined, "prices are each company's own");
  });

  test("a category's look changes and changes back", async () => {
    const { categories } = data(await call("GET", "/api/v1/catalogue", { token }));
    const before = categories.find((c) => c.key === "plumbing");
    const changed = data(await call("PATCH", "/api/v1/catalogue/categories/plumbing", { token, body: { tint: "#123456", photoPosition: "40% 60%" } }));
    assert.equal(changed.tint, "#123456");
    assert.equal(changed.photoPosition, "40% 60%");
    expectError(await call("PATCH", "/api/v1/catalogue/categories/plumbing", { token, body: { tint: "red" } }), 400, "VALIDATION_ERROR");
    data(await call("PATCH", "/api/v1/catalogue/categories/plumbing", { token, body: { tint: before.tint, photoPosition: before.photoPosition } }));
  });

  test("a service family's subtitle (C108): set, too long refused, cleared", async () => {
    const { families } = data(await call("GET", "/api/v1/catalogue", { token }));
    assert.deepEqual(families.map((f) => f.key), ["cleaning", "maintenance", "repair", "facility", "other"]);
    const cleaning = families.find((f) => f.key === "cleaning");
    assert.equal(cleaning.nameEn, "Cleaning");
    assert.ok(cleaning.id && "photo" in cleaning);
    const changed = data(await call("PATCH", "/api/v1/catalogue/families/cleaning", { token, body: { subtitleEn: "Homes and offices", subtitleAr: "المنازل والمكاتب" } }));
    assert.equal(changed.subtitleEn, "Homes and offices");
    assert.equal(changed.subtitleAr, "المنازل والمكاتب");
    expectError(await call("PATCH", "/api/v1/catalogue/families/cleaning", { token, body: { subtitleEn: "x".repeat(121) } }), 400, "VALIDATION_ERROR");
    expectError(await call("PATCH", "/api/v1/catalogue/families/nope", { token, body: { subtitleEn: "x" } }), 400, "FAMILY_NOT_FOUND");
    const cleared = data(await call("PATCH", "/api/v1/catalogue/families/cleaning", { token, body: { subtitleEn: cleaning.subtitleEn, subtitleAr: cleaning.subtitleAr } }));
    assert.equal(cleared.subtitleEn, cleaning.subtitleEn);
  });

  test("an estimated service needs the cleaning family and a time model", async () => {
    expectError(await call("PATCH", "/api/v1/catalogue/types/pl_leak", { token, body: { pricing: "estimate", minHours: 2, baseHours: 1 } }), 400, "ESTIMATE_CLEANING_ONLY");
    expectError(await call("PATCH", "/api/v1/catalogue/types/res_regular", { token, body: { baseHours: 0, roomHours: 0, bathHours: 0, sqmPerHour: 0 } }), 400, "TIME_MODEL_REQUIRED");
  });

  test("the booking form's rules: checked, saved and put back", async () => {
    const rules = data(await call("GET", "/api/v1/catalogue/booking-rules", { token }));
    expectError(await call("PUT", "/api/v1/catalogue/booking-rules", { token, body: { ...rules, autoWorkers: [[10, 2], [4, 1]] } }), 400, "VALIDATION_ERROR");
    expectError(await call("PUT", "/api/v1/catalogue/booking-rules", { token, body: { ...rules, roundTo: 0.3 } }), 400, "VALIDATION_ERROR");
    const saved = data(await call("PUT", "/api/v1/catalogue/booking-rules", { token, body: { ...rules, maxTypes: rules.maxTypes + 1 } }));
    assert.equal(saved.maxTypes, rules.maxTypes + 1);
    assert.deepEqual(data(await call("PUT", "/api/v1/catalogue/booking-rules", { token, body: rules })), rules);
  });

  test("hours: at least one day open", async () => {
    const h = data(await call("GET", "/api/v1/catalogue/hours", { token }));
    const closed = Object.fromEntries(Object.keys(h.hours).map((d) => [d, null]));
    expectError(await call("PUT", "/api/v1/catalogue/hours", { token, body: { ...h, hours: closed } }), 400, "HOURS_ALL_CLOSED");
    assert.deepEqual(data(await call("PUT", "/api/v1/catalogue/hours", { token, body: h })), h);
  });

  test("discounts: the morning one needs its days", async () => {
    const d = data(await call("GET", "/api/v1/catalogue/discounts", { token }));
    expectError(await call("PUT", "/api/v1/catalogue/discounts", { token, body: { ...d, morning: { ...d.morning, enabled: true, days: [] } } }), 400, "DISCOUNT_DAYS_REQUIRED");
    assert.deepEqual(data(await call("PUT", "/api/v1/catalogue/discounts", { token, body: d })), d);
  });

  test("a closed day: added once, never in the past, removed", async () => {
    const day = new Date(Date.now() + 300 * 86400_000).toISOString().slice(0, 10);
    const added = data(await call("POST", "/api/v1/catalogue/closed-days", { token, body: { day, nameEn: "E2E holiday", nameAr: "عطلة" } }), 201).closedDay;
    assert.equal(added.day, day);
    try {
      expectError(await call("POST", "/api/v1/catalogue/closed-days", { token, body: { day, nameEn: "Again" } }), 400, "DAY_TAKEN");
      expectError(await call("POST", "/api/v1/catalogue/closed-days", { token, body: { day: "2020-01-01", nameEn: "Past" } }), 400, "DAY_PAST");
      assert.ok(data(await call("GET", "/api/v1/catalogue/closed-days", { token })).closedDays.some((c) => c.id === added.id));
      const renamed = data(await call("PUT", `/api/v1/catalogue/closed-days/${added.id}`, { token, body: { day, nameEn: "E2E holiday (moved)" } })).closedDay;
      assert.equal(renamed.nameEn, "E2E holiday (moved)");
    } finally {
      data(await call("DELETE", `/api/v1/catalogue/closed-days/${added.id}`, { token }));
    }
  });

  test("the price preview: Cleany's prices, a partner's, the morning discount and a quotation", async () => {
    const body = { category: "residential_cleaning", types: ["res_regular"], rooms: 3, bathrooms: 2 };
    const cleany = data(await call("POST", "/api/v1/catalogue/preview", { token, body }));
    assert.equal(cleany.company.kind, "cleany");
    assert.equal(cleany.pricing, "estimate");
    const [line] = cleany.lines;
    // worker-hours = base + rooms + bathrooms -> a team (auto), hours rounded up to half hours
    assert.equal(line.amount, line.h * line.n * cleany.prices.res_regular.price);
    assert.equal(cleany.materials, cleany.company.materialsPerHour * cleany.hours * cleany.workers);
    assert.equal(cleany.total, cleany.services + cleany.materials);

    const sidra = data(await call("POST", "/api/v1/catalogue/preview", { token, body: { ...body, companyId: SIDRA, date: nextWeekday(0), window: "morning" } }));
    assert.equal(sidra.company.id, SIDRA);
    assert.notEqual(sidra.prices.res_regular.price, cleany.prices.res_regular.price, "each company has its own price");
    assert.equal(sidra.discount.kind, "morning");
    assert.equal(sidra.discount.amount, Math.round(sidra.services * sidra.discount.pct) / 100);
    assert.equal(sidra.total, Math.round((sidra.services + sidra.materials - sidra.discount.amount) * 100) / 100);

    const quote = data(await call("POST", "/api/v1/catalogue/preview", { token, body: { category: "plumbing", types: ["pl_leak"] } }));
    assert.equal(quote.pricing, "quote");
    assert.equal(quote.quote, "family");
    expectError(await call("POST", "/api/v1/catalogue/preview", { token, body: { ...body, types: ["pl_leak"] } }), 400, "SERVICE_TYPE_NOT_FOUND");
  });

  test("Cleany's services: prices change at once, checked against the service", async () => {
    const list = data(await call("GET", "/api/v1/cleany-services", { token }));
    const regular = list.categories.find((c) => c.key === "residential_cleaning").types.find((t) => t.key === "res_regular").service;
    assert.equal(regular.reviewStatus, "approved");
    const changed = data(await call("PATCH", `/api/v1/cleany-services/${regular.id}`, { token, body: { price: regular.price + 1.55 } }));
    assert.equal(changed.price, regular.price + 1.55);
    data(await call("PATCH", `/api/v1/cleany-services/${regular.id}`, { token, body: { price: regular.price } }));
    expectError(await call("PATCH", `/api/v1/cleany-services/${regular.id}`, { token, body: { priceType: "fixed", price: null } }), 400, "PRICE_REQUIRED");
    expectError(await call("POST", "/api/v1/cleany-services", { token, body: { typeKey: "res_regular", priceType: "hourly", price: 40 } }), 400, "SERVICE_EXISTS");

    // A quotation service can show a starting price, never an hourly one
    const leak = list.categories.find((c) => c.key === "plumbing").types.find((t) => t.key === "pl_leak").service;
    expectError(await call("PATCH", `/api/v1/cleany-services/${leak.id}`, { token, body: { priceType: "hourly", price: 50 } }), 400, "PRICE_TYPE_NOT_AVAILABLE");

    // Stop offering one, then offer it again
    data(await call("DELETE", `/api/v1/cleany-services/${leak.id}`, { token }));
    const again = data(await call("POST", "/api/v1/cleany-services", { token, body: { typeKey: "pl_leak", priceType: "from", price: 150 } }), 201);
    assert.equal(again.reviewStatus, "approved");
    assert.equal(again.nameEn, leak.nameEn, "the catalogue's name by default");
    data(await call("PATCH", `/api/v1/cleany-services/${again.id}`, { token, body: { priceType: "quote" } }));

    const m = list.company.materialsPerHour;
    assert.equal(data(await call("PUT", "/api/v1/cleany-services/materials", { token, body: { materialsPerHour: m + 1 } })).materialsPerHour, m + 1);
    data(await call("PUT", "/api/v1/cleany-services/materials", { token, body: { materialsPerHour: m } }));
  });

  test("services to review: the list and the checks (decisions are in the Companies API tests)", async () => {
    const { reviews, counts } = data(await call("GET", "/api/v1/service-reviews", { token }));
    assert.equal(counts.waiting, reviews.length);
    for (const r of reviews) {
      assert.ok(["new", "changes"].includes(r.kind));
      assert.ok(r.company.nameEn && r.type.key && r.service.id);
      if (r.kind === "changes") assert.ok(r.service.pendingChanges);
    }
    const approved = data(await call("GET", "/api/v1/cleany-services", { token })).categories[0].types[0].service;
    expectError(await call("POST", `/api/v1/service-reviews/${approved.id}/approve`, { token, body: {} }), 400, "NOTHING_TO_REVIEW");
    expectError(await call("POST", `/api/v1/service-reviews/${crypto.randomUUID()}/approve`, { token, body: {} }), 400, "SERVICE_NOT_FOUND");
    if (reviews[0]) {
      expectError(await call("POST", `/api/v1/service-reviews/${reviews[0].id}/reject`, { token, body: { note: " " } }), 400, "VALIDATION_ERROR");
      expectError(await call("POST", `/api/v1/service-reviews/${reviews[0].id}/approve`, { token, body: { submittedAt: "2020-01-01T00:00:00.000Z" } }), 400, "REVIEW_CHANGED");
    }
  });
});

describe("partners", () => {
  // The demo data's partners (npm run db:seed:demo). The whole journey, from sign-up to an active partner, runs in
  // the Companies API tests (the company's side, with these endpoints for the team's).
  const SIDRA = "5a1d0000-0000-4000-8000-000000000001";
  const SIDRA_CR = "5a1d0000-0000-4000-8007-000000000001";

  test("adding companies is for Super Admin and Admin only", async () => {
    const { roles, matrix } = data(await call("GET", "/api/v1/permissions", { token }));
    const holders = roles.filter((r) => (matrix[r.id] ?? []).includes("companies.add")).map((r) => r.key);
    assert.deepEqual(holders.sort(), ["admin", "super_admin"]);
  });

  test("applications: each tab and its count", async () => {
    for (const tab of ["waiting", "company", "declined", "all"]) {
      const { applications, counts } = data(await call("GET", `/api/v1/applications?tab=${tab}`, { token }));
      assert.equal(counts[tab], applications.length, tab);
      for (const a of applications) {
        assert.ok(a.id && a.ref && a.partnerStatus, JSON.stringify(a));
        if (tab === "waiting") assert.equal(a.waitingFor, "cleany");
        if (tab === "company") assert.equal(a.waitingFor, "company");
        if (tab === "declined") assert.equal(a.partnerStatus, "declined");
      }
    }
    const found = data(await call("GET", "/api/v1/applications?tab=all&q=CP-2026-0004", { token })).applications;
    assert.ok(found.every((a) => a.ref === "CP-2026-0004"));
    expectError(await call("GET", "/api/v1/applications?tab=nope", { token }), 400, "VALIDATION_ERROR");
  });

  test("companies: each tab, and what each still needs for activation", async () => {
    for (const tab of ["all", "ready", "profiles", "active", "waiting", "suspended"]) {
      const { companies, counts } = data(await call("GET", `/api/v1/companies?tab=${tab}`, { token }));
      assert.equal(counts[tab], companies.length, tab);
      for (const c of companies) {
        assert.equal(typeof c.ready, "boolean");
        assert.ok(c.needed >= 0);
        if (tab === "active") assert.equal(c.accountStatus, "active");
        if (tab === "suspended") assert.equal(c.accountStatus, "suspended");
        if (tab === "ready") assert.ok(c.ready && c.accountStatus === "pending");
      }
    }
  });

  test("a company page: where it stands, its application, agreement and profile, and the steps open now", async () => {
    const d = data(await call("GET", `/api/v1/companies/${SIDRA}`, { token }));
    assert.equal(d.company.ref, "CP-2026-0001");
    assert.ok(d.stage >= 1 && d.info.en && d.info.ar);
    assert.equal(d.checklist.agreement, true);
    assert.equal(d.agreement.status, "verified");
    assert.ok(d.agreement.document.clauses.length > 0 && d.agreement.document.title.ar);
    assert.ok(d.application.documents.some((x) => x.kind === "cr"));
    // Its form is complete; it applied before the QID and the trade licence were required (25 November 2026), so only those can show
    assert.ok(d.application.gaps.every((g) => ["contactQid", "doc_trade"].includes(g)), d.application.gaps.join());
    assert.equal(typeof d.application.fields.contactQid, "string", "the residence permit (QID)");
    assert.equal(d.company.termsVersion, null, "added before the Partner terms: none accepted");
    assert.equal(d.can.approve, false);
    assert.equal(d.can.changeTerms, true);
    assert.ok(Array.isArray(d.logins) && d.logins.length > 0);
    expectError(await call("GET", `/api/v1/companies/${crypto.randomUUID()}`, { token }), 400, "COMPANY_NOT_FOUND");
    expectError(await call("GET", "/api/v1/companies/nope", { token }), 400, "COMPANY_NOT_FOUND");
  });

  test("a step that isn't open is refused, and a message is checked first", async () => {
    expectError(await call("POST", `/api/v1/companies/${SIDRA}/approve`, { token, body: {} }), 400, "WRONG_STEP");
    expectError(await call("POST", `/api/v1/companies/${SIDRA}/review`, { token, body: {} }), 400, "WRONG_STEP");
    expectError(await call("POST", `/api/v1/companies/${SIDRA}/request-info`, { token, body: { message: " " } }), 400, "VALIDATION_ERROR");
    expectError(await call("POST", `/api/v1/companies/${SIDRA}/agreement/verify`, { token, body: {} }), 400, "CHECKS_REQUIRED");
    expectError(await call("POST", `/api/v1/companies/${SIDRA}/suspend`, { token, body: { reason: "" } }), 400, "VALIDATION_ERROR");
    expectError(await call("PUT", `/api/v1/companies/${SIDRA}/terms`, { token, body: { commissionPct: 12, settlementDays: 7, reason: "" } }), 400, "VALIDATION_ERROR");
    expectError(await call("PUT", `/api/v1/companies/${SIDRA}/categories`, { token, body: { categories: ["nope"] } }), 400, "CATEGORY_NOT_FOUND");
  });

  test("the timeline: the team's notes stay with the team", async () => {
    const text = `Called the owner ${unique()}`;
    data(await call("POST", `/api/v1/companies/${SIDRA}/notes`, { token, body: { text } }));
    const { events } = data(await call("GET", `/api/v1/companies/${SIDRA}/timeline`, { token }));
    const note = events.find((e) => e.message === text);
    assert.ok(note, "the note is in the timeline");
    assert.equal(note.kind, "note");
    assert.equal(note.internal, true);
    expectError(await call("POST", `/api/v1/companies/${SIDRA}/notes`, { token, body: { text: "" } }), 400, "VALIDATION_ERROR");
  });

  test("a company's documents open for the team only through the API", async () => {
    const res = await fetch(`${API_URL}/api/v1/files/${SIDRA_CR}`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "application/pdf");
    assert.match(res.headers.get("content-disposition") ?? "", /inline/);
    expectError(await call("GET", `/api/v1/files/${crypto.randomUUID()}`, { token }), 400, "FILE_NOT_FOUND");
    const anonymous = await fetch(`${API_URL}/api/v1/files/${SIDRA_CR}`);
    assert.equal(anonymous.status, 401);
  });

  test("partner settings: checked, saved and put back", async () => {
    const before = data(await call("GET", "/api/v1/partners/settings", { token }));
    assert.ok(before.defaultTerms.commissionPct >= 0);
    expectError(await call("PUT", "/api/v1/partners/settings", { token, body: { ...before, notifyEmails: ["not an email"] } }), 400, "VALIDATION_ERROR");
    const changed = data(
      await call("PUT", "/api/v1/partners/settings", { token, body: { notifyEmails: ["Partners@Cleany.qa", "ops@cleany.qa"], defaultTerms: { ...before.defaultTerms, noticeDays: 45 } } }),
    );
    assert.deepEqual(changed.notifyEmails, ["partners@cleany.qa", "ops@cleany.qa"]);
    assert.equal(changed.defaultTerms.noticeDays, 45);
    data(await call("PUT", "/api/v1/partners/settings", { token, body: before }));
  });

  test("wallet settings: checked, saved and put back", async () => {
    const before = data(await call("GET", "/api/v1/wallets/settings", { token }));
    assert.ok(before.activationAmount >= 0 && before.minDeposit > 0);
    const body = { activationAmount: before.activationAmount, minDeposit: before.minDeposit, maxPendingTransfers: before.maxPendingTransfers, lowBalance: before.lowBalance, bank: before.bank };
    expectError(await call("PUT", "/api/v1/wallets/settings", { token, body: { ...body, bank: { ...body.bank, iban: "QA00NOPE" } } }), 400, "IBAN_INVALID");
    expectError(await call("PUT", "/api/v1/wallets/settings", { token, body: { ...body, bank: { ...body.bank, swift: "12" } } }), 400, "SWIFT_INVALID");
    const changed = data(await call("PUT", "/api/v1/wallets/settings", { token, body: { ...body, minDeposit: before.minDeposit + 50, bank: { ...body.bank, iban: "qa58 dohb 0000 1234 5678 90ab cdef g" } } }));
    assert.equal(changed.minDeposit, before.minDeposit + 50);
    assert.equal(changed.bank.iban, "QA58DOHB00001234567890ABCDEFG");
    data(await call("PUT", "/api/v1/wallets/settings", { token, body }));
  });

  test("bank transfers: the ones to check first, and the checks", async () => {
    const { transfers, counts } = data(await call("GET", "/api/v1/transfers?status=pending", { token }));
    assert.equal(counts.pending, transfers.length);
    assert.ok(transfers.every((t) => t.status === "pending" && t.company.ref));
    const decided = data(await call("GET", "/api/v1/transfers?status=decided", { token })).transfers;
    assert.ok(decided.every((t) => t.status !== "pending"));
    expectError(await call("POST", `/api/v1/transfers/${crypto.randomUUID()}/confirm`, { token, body: {} }), 400, "TRANSFER_NOT_FOUND");
    expectError(await call("POST", `/api/v1/transfers/${crypto.randomUUID()}/reject`, { token, body: { reason: "" } }), 400, "VALIDATION_ERROR");
    const counted = data(await call("GET", "/api/v1/partners/counts", { token }));
    assert.equal(counted.transfers, counts.pending);
    assert.ok(counted.applications >= 0 && counted.companies >= 0);
  });

  test("an admin who can only view companies", async () => {
    const role = data(await call("POST", "/api/v1/roles", { token, body: { nameEn: `Companies viewer ${unique()}`, nameAr: "مشاهد الشركات" } }), 201);
    const perms = data(await call("GET", "/api/v1/permissions", { token }));
    data(await call("PUT", "/api/v1/permissions", { token, body: { matrix: { ...perms.matrix, [role.id]: ["companies.view"] } } }));
    const email = `companies.${unique()}@example.com`;
    data(await call("POST", "/api/v1/users/add", { token, body: { name: "Companies Viewer", email, roleId: role.id, password: "Viewer-Pass-123!" } }), 201);
    const viewer = (await login(email, "Viewer-Pass-123!")).accessToken;
    data(await call("GET", "/api/v1/companies", { token: viewer }));
    data(await call("GET", `/api/v1/companies/${SIDRA}`, { token: viewer }));
    data(await call("GET", `/api/v1/companies/${SIDRA}/timeline`, { token: viewer }));
    expectError(await call("GET", "/api/v1/applications", { token: viewer }), 400, "PERMISSION_DENIED");
    expectError(await call("POST", `/api/v1/companies/${SIDRA}/suspend`, { token: viewer, body: { reason: "Test" } }), 400, "PERMISSION_DENIED");
    expectError(await call("POST", `/api/v1/companies/${SIDRA}/notes`, { token: viewer, body: { text: "Test" } }), 400, "PERMISSION_DENIED");
    expectError(await call("GET", "/api/v1/transfers", { token: viewer }), 400, "PERMISSION_DENIED");
    expectError(await call("PUT", "/api/v1/wallets/settings", { token: viewer, body: {} }), 400, "PERMISSION_DENIED");
  });
});

describe("two-step verification", () => {
  test("set up, sign in with a backup code, turn off", async (t) => {
    const setup = await call("POST", "/api/v1/auth/2fa/setup", { token });
    if (setup.body.code === "TWO_FACTOR_UNAVAILABLE") return t.skip("TWO_FACTOR_ENCRYPTION_KEY isn't set on the API");
    const { secret } = data(setup);
    expectError(await call("POST", "/api/v1/auth/2fa/enable", { token, body: { code: "000000" } }), 400, "TWO_FACTOR_CODE_INVALID");
    const { backupCodes } = data(await call("POST", "/api/v1/auth/2fa/enable", { token, body: { code: totp(secret) } }));
    assert.equal(backupCodes.length, 10);
    try {
      const challenge = await login(EMAIL, PASSWORD);
      assert.equal(challenge.twoFactorRequired, true);
      assert.equal(challenge.accessToken, undefined);
      const signedIn = data(await call("POST", "/api/v1/auth/2fa/verify", { body: { challengeToken: challenge.challengeToken, code: backupCodes[0] } }));
      assert.ok(signedIn.accessToken);
      token = signedIn.accessToken;
      // a backup code works once
      const again = await login(EMAIL, PASSWORD);
      expectError(await call("POST", "/api/v1/auth/2fa/verify", { body: { challengeToken: again.challengeToken, code: backupCodes[0] } }), 400, "TWO_FACTOR_CODE_INVALID");
    } finally {
      data(await call("POST", "/api/v1/auth/2fa/disable", { token, body: { password: PASSWORD } }));
    }
    assert.ok((await login(EMAIL, PASSWORD)).accessToken);
  });
});

describe("docs", () => {
  test("the OpenAPI spec lists the routes (when API_DOCS is on)", async (t) => {
    const res = await call("GET", "/api/openapi.json");
    if (res.body?.code === "NOT_FOUND") return t.skip("API_DOCS is off");
    assert.ok(res.body.paths["/api/v1/users"]);
  });
});

describe("the schedule (an overview of every company's team)", () => {
  const SIDRA = "5a1d0000-0000-4000-8000-000000000001";

  test("Cleany's team by default, a partner's on request; Cleany's own team is changed in its company dashboard", async () => {
    const mine = data(await call("GET", "/api/v1/schedule?days=7", { token }));
    assert.equal(mine.days.length, 7);
    assert.equal(mine.open.length, 7, "the company's hours each day");
    assert.ok(mine.companies.find((c) => c.cleany && c.id === mine.companyId));
    const sidra = data(await call("GET", `/api/v1/schedule?companyId=${SIDRA}&days=3`, { token }));
    assert.deepEqual(sidra.members.map((m) => m.name).sort(), ["Grace Wanjiru", "Joy Mendoza", "Maria Santos"]);
    expectError(await call("GET", "/api/v1/schedule?companyId=00000000-0000-4000-8000-000000000000", { token }), 400, "COMPANY_NOT_FOUND");
    assert.equal((await call("GET", "/api/v1/team", { token })).body.code, "ROUTE_NOT_FOUND");
  });
});

describe("bookings and cancellation requests (an overview of every company's)", () => {
  test("the tabs' counts add up; filters, sort and pages; a booking opens with its company", async () => {
    const all = data(await call("GET", "/api/v1/bookings?pageSize=5", { token }));
    const c = all.counts;
    assert.equal(c.new + c.upcoming + c.active + c.past, c.all, "every booking is in one tab");
    assert.equal(all.total, c.all);
    assert.ok(all.items.length <= 5);
    for (const tab of ["new", "upcoming", "active", "past"]) assert.equal(data(await call("GET", `/api/v1/bookings?tab=${tab}&pageSize=1`, { token })).total, c[tab]);
    const filtered = data(await call("GET", "/api/v1/bookings?q=nobody-matches-this&from=2026-01-01&to=2026-01-02&sort=visit", { token }));
    assert.deepEqual([filtered.total, filtered.items.length], [0, 0]);
    expectError(await call("GET", "/api/v1/bookings?status=nope", { token }), 400, "VALIDATION_ERROR");
    assert.equal(data(await call("GET", "/api/v1/bookings?memberId=00000000-0000-4000-8000-000000000000", { token })).total, 0, "one customer's bookings");
    const choices = data(await call("GET", "/api/v1/bookings/filters", { token }));
    assert.ok(choices.companies[0].cleany, "Cleany first");
    assert.ok(choices.categories.length >= 1);
    expectError(await call("GET", "/api/v1/bookings/00000000-0000-4000-8000-000000000000", { token }), 400, "BOOKING_NOT_FOUND");
    if (all.items[0]) {
      const one = data(await call("GET", `/api/v1/bookings/${all.items[0].id}`, { token }));
      assert.equal(one.order.ref, all.items[0].ref);
      assert.equal(one.company.id, all.items[0].company.id);
    }
  });

  test("cancellation requests by status, with each status' count; nothing to decide on an unknown one", async () => {
    const list = data(await call("GET", "/api/v1/cancellations?status=all", { token }));
    const n = list.counts;
    assert.equal(n.pending + n.accepted + n.declined + n.lapsed, n.all);
    assert.equal(data(await call("GET", "/api/v1/cancellations", { token })).total, n.pending, "waiting ones by default");
    expectError(await call("POST", "/api/v1/cancellations/00000000-0000-4000-8000-000000000000/decision", { token, body: { decision: "accept" } }), 400, "NO_CANCEL_REQUEST");
    expectError(await call("POST", "/api/v1/cancellations/00000000-0000-4000-8000-000000000000/decision", { token, body: { decision: "maybe" } }), 400, "VALIDATION_ERROR");
    expectError(await call("GET", "/api/v1/bookings"), 401, "AUTH_REQUIRED");
  });
});

describe("reviews (moderation of every company's)", () => {
  test("by status with counts; a review hidden and published again; an unknown one", async () => {
    const all = data(await call("GET", "/api/v1/reviews?status=all", { token }));
    const n = all.counts;
    assert.equal(n.pending_moderation + n.published + n.hidden, n.all);
    assert.equal(data(await call("GET", "/api/v1/reviews?status=hidden", { token })).total, n.hidden);
    expectError(await call("PATCH", "/api/v1/reviews/00000000-0000-4000-8000-000000000000", { token, body: { status: "hidden" } }), 400, "REVIEW_NOT_FOUND");
    expectError(await call("PATCH", "/api/v1/reviews/00000000-0000-4000-8000-000000000000", { token, body: { status: "deleted" } }), 400, "VALIDATION_ERROR");
    const one = all.items.find((r) => r.status === "published");
    if (one) {
      assert.equal(data(await call("PATCH", `/api/v1/reviews/${one.id}`, { token, body: { status: "hidden" } })).status, "hidden");
      const back = data(await call("PATCH", `/api/v1/reviews/${one.id}`, { token, body: { status: "published" } }));
      assert.equal(back.status, "published");
      assert.ok(back.moderatedBy);
    }
  });
});

describe("support requests (Operations)", () => {
  test("by status with counts; an unknown request; nothing to send", async () => {
    const all = data(await call("GET", "/api/v1/support-requests?status=all", { token }));
    const n = all.counts;
    assert.equal(n.open + n.in_review + n.resolved, n.all);
    assert.equal(data(await call("GET", "/api/v1/support-requests", { token })).total, n.open, "open ones by default");
    expectError(await call("GET", "/api/v1/support-requests/00000000-0000-4000-8000-000000000000", { token }), 400, "REQUEST_NOT_FOUND");
    expectError(await call("POST", "/api/v1/support-requests/00000000-0000-4000-8000-000000000000/messages", { token, body: {} }), 400, "VALIDATION_ERROR");
  });
});

describe("a company's wallet: history and adjustments", () => {
  const SIDRA = "5a1d0000-0000-4000-8000-000000000001";
  test("the ledger; a credit and the same debit back, told to the company; Cleany's own company has no wallet", async () => {
    const before = data(await call("GET", `/api/v1/companies/${SIDRA}/wallet/history?pageSize=5`, { token }));
    assert.ok(before.total >= 1);
    expectError(await call("POST", `/api/v1/companies/${SIDRA}/wallet/adjustments`, { token, body: { amount: 0, reason: "nothing" } }), 400, "VALIDATION_ERROR");
    const credit = data(await call("POST", `/api/v1/companies/${SIDRA}/wallet/adjustments`, { token, body: { amount: 12.5, reason: "E2E goodwill credit" } }), 201);
    data(await call("POST", `/api/v1/companies/${SIDRA}/wallet/adjustments`, { token, body: { amount: -12.5, reason: "E2E credit taken back" } }), 201);
    const after = data(await call("GET", `/api/v1/companies/${SIDRA}/wallet/history?kind=adjustment&pageSize=5`, { token }));
    assert.ok(after.items.some((r) => r.ref === credit.ref && r.amount === 12.5 && r.wallet === null));
    const res = await fetch(`${API_URL}/api/v1/companies/${SIDRA}/wallet/history/${credit.id}/receipt`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(res.status, 200);
    const cleany = data(await call("GET", "/api/v1/schedule?days=1", { token })).companies.find((c) => c.cleany).id;
    expectError(await call("POST", `/api/v1/companies/${cleany}/wallet/adjustments`, { token, body: { amount: 5, reason: "E2E nothing" } }), 400, "NO_WALLET");
  });
});

describe("the customer app's Home & pop-up and Offers & news", () => {
  test("Home: the categories made whole, saved in a new order and back; at least one shown", async () => {
    const before = data(await call("GET", "/api/v1/app-home", { token }));
    assert.equal(before.home.categories.length, before.categories.length);
    const reversed = { ...before.home, categories: [...before.home.categories].reverse(), nextAvailable: { ...before.home.nextAvailable, when: "browse", everyDays: 3 } };
    const saved = data(await call("PUT", "/api/v1/app-home", { token, body: reversed }));
    assert.equal(saved.home.categories[0].key, reversed.categories[0].key);
    assert.deepEqual([saved.home.nextAvailable.when, saved.home.nextAvailable.everyDays], ["browse", 3]);
    expectError(await call("PUT", "/api/v1/app-home", { token, body: { ...before.home, categories: before.home.categories.map((c) => ({ ...c, visible: false })) } }), 400, "NO_CATEGORY");
    expectError(await call("PUT", "/api/v1/app-home", { token, body: { ...before.home, nextAvailable: { ...before.home.nextAvailable, everyDays: 5 } } }), 400, "VALIDATION_ERROR");
    data(await call("PUT", "/api/v1/app-home", { token, body: before.home }));
  });

  test("an offer: a draft, published, edited, its link checked, deleted", async () => {
    const made = data(await call("POST", "/api/v1/app-updates", { token, body: { kind: "offer", titleEn: "E2E 10% off deep cleaning", titleAr: "خصم 10%", link: { kind: "category", value: "residential_cleaning" } } }), 201);
    assert.deepEqual([made.status, made.stage, made.link.kind], ["draft", "draft", "category"]);
    expectError(await call("POST", "/api/v1/app-updates", { token, body: { kind: "news", titleEn: "E2E bad link", link: { kind: "category", value: "nope" } } }), 400, "LINK_NOT_FOUND");
    expectError(await call("PATCH", `/api/v1/app-updates/${made.id}`, { token, body: { endsAt: "2020-01-01T00:00:00Z" } }), 400, "BAD_DATES");
    const live = data(await call("PATCH", `/api/v1/app-updates/${made.id}`, { token, body: { status: "published", pinned: true } }));
    assert.deepEqual([live.stage, live.pinned], ["live", true]);
    assert.ok(data(await call("GET", "/api/v1/app-updates?stage=live", { token })).items.some((u) => u.id === made.id));
    data(await call("DELETE", `/api/v1/app-updates/${made.id}`, { token }));
    expectError(await call("GET", `/api/v1/app-updates/${made.id}`, { token }), 400, "UPDATE_NOT_FOUND");
  });
});

describe("Cleany Shop: products & stock, delivery & drivers, orders", () => {
  test("a product: added with its opening stock, counted, damaged, listed as low, edited, deleted", async () => {
    const cats = data(await call("GET", "/api/v1/shop/categories", { token }));
    assert.ok(cats.length >= 6);
    const made = data(await call("POST", "/api/v1/shop/products", { token, body: { category: cats[0].key, nameEn: `E2E Spray ${unique()}`, nameAr: "بخاخ", price: 19.5, stock: 8, lowStock: 5 } }), 201);
    assert.deepEqual([made.stock, made.stockState, made.price], [8, "in", 19.5]);
    expectError(await call("POST", "/api/v1/shop/products", { token, body: { category: "nope", nameEn: "E2E", price: 5 } }), 400, "SHOP_CATEGORY_NOT_FOUND");
    let p = data(await call("POST", `/api/v1/shop/products/${made.id}/stock`, { token, body: { reason: "count", qty: 6, note: "Shelf count" } }));
    p = data(await call("POST", `/api/v1/shop/products/${made.id}/stock`, { token, body: { reason: "damaged", qty: 2 } }));
    assert.deepEqual([p.stock, p.stockState], [4, "low"]);
    assert.deepEqual(p.moves.map((m) => [m.reason, m.change, m.stockAfter]), [["damaged", -2, 4], ["count", -2, 6], ["received", 8, 8]]);
    expectError(await call("POST", `/api/v1/shop/products/${made.id}/stock`, { token, body: { reason: "damaged", qty: 9 } }), 400, "OUT_OF_STOCK");
    expectError(await call("POST", `/api/v1/shop/products/${made.id}/stock`, { token, body: { reason: "count", qty: 4 } }), 400, "NO_CHANGE");
    const low = data(await call("GET", `/api/v1/shop/products?stock=low&q=${encodeURIComponent(made.nameEn)}`, { token }));
    assert.deepEqual([low.total, low.counts.low], [1, 1]);
    assert.equal(data(await call("PATCH", `/api/v1/shop/products/${made.id}`, { token, body: { price: 21, active: false } })).active, false);
    data(await call("DELETE", `/api/v1/shop/products/${made.id}`, { token }));
    expectError(await call("GET", `/api/v1/shop/products/${made.id}`, { token }), 400, "PRODUCT_NOT_FOUND");
  });

  test("[m1] Cleany Mart: a shop's branches (the first is the main one) and its subcategories", async () => {
    // Cleany's own shop: its branches
    const areas = data(await call("GET", "/api/v1/shop/areas", { token }));
    assert.ok(areas.some((a) => a.key === "al_sadd"));
    const b1 = data(await call("POST", "/api/v1/shop/branches", { token, body: { store: "cleany", nameEn: "E2E Branch", area: "al_sadd", phone: "4400 1234", zones: ["al_sadd", "al_waab"], opensAt: "08:00", closesAt: "20:00" } }), 201);
    try {
      assert.deepEqual([b1.main, b1.phone, b1.zones.map((z) => z.key), b1.area.key], [true, "+97444001234", ["al_sadd", "al_waab"], "al_sadd"]);
      expectError(await call("POST", "/api/v1/shop/branches", { token, body: { store: "cleany", nameEn: "X", location: { lat: 48.85, lng: 2.35 } } }), 400, "VALIDATION_ERROR");
      expectError(await call("POST", "/api/v1/shop/branches", { token, body: { store: "cleany", nameEn: "X", zones: ["nowhere"] } }), 400, "AREA_NOT_FOUND");
      expectError(await call("POST", "/api/v1/shop/branches", { token, body: { store: "cleany", nameEn: "X", opensAt: "08:00" } }), 400, "VALIDATION_ERROR");
      const b2 = data(await call("POST", "/api/v1/shop/branches", { token, body: { store: "cleany", nameEn: "E2E Branch 2", main: true } }), 201);
      const both = data(await call("GET", "/api/v1/shop/branches?store=cleany", { token }));
      assert.deepEqual(both.filter((b) => b.main).map((b) => b.id), [b2.id], "one main branch");
      data(await call("DELETE", `/api/v1/shop/branches/${b2.id}`, { token }));
      assert.equal(data(await call("GET", "/api/v1/shop/branches?store=cleany", { token })).find((b) => b.id === b1.id).main, true, "the next one is the main one again");
    } finally {
      data(await call("DELETE", `/api/v1/shop/branches/${b1.id}`, { token }));
    }
    const view = data(await call("GET", "/api/v1/shop/categories", { token }));
    const sub = data(await call("POST", "/api/v1/shop/subcategories", { token, body: { store: "cleany", category: view[0].key, nameEn: "E2E Sub" } }), 201);
    assert.equal(data(await call("PATCH", `/api/v1/shop/subcategories/${sub.id}`, { token, body: { nameEn: "E2E Sub 2" } })).nameEn, "E2E Sub 2");
    assert.ok(data(await call("GET", "/api/v1/shop/categories", { token }))[0].subcategories.some((x) => x.id === sub.id));
    data(await call("DELETE", `/api/v1/shop/subcategories/${sub.id}`, { token }));
    expectError(await call("PATCH", `/api/v1/shop/subcategories/${sub.id}`, { token, body: { nameEn: "Gone" } }), 400, "SUBCATEGORY_NOT_FOUND");
    expectError(await call("POST", "/api/v1/shop/subcategories", { token, body: { store: "sidra-mart", category: "nope", nameEn: "X" } }), 400, "SHOP_CATEGORY_NOT_FOUND");
  });

  test("[m3] Cleany Mart: each shop's own categories: added (the key from the name, unique in the shop), ordered, removed when empty, hidden by Cleany", async () => {
    const before = data(await call("GET", "/api/v1/shop/categories", { token }));
    assert.ok(before.length >= 6 && before.every((c) => c.store === "cleany" && Array.isArray(c.subcategories)));
    const cat = data(await call("POST", "/api/v1/shop/categories", { token, body: { nameEn: `E2E Floor Care ${unique()}`, nameAr: "العناية بالأرضيات", icon: "brush" } }), 201);
    let theirs = null;
    try {
      assert.match(cat.key, /^e2e_floor_care_/);
      assert.deepEqual([cat.store, cat.active, cat.allProducts, cat.sortOrder > Math.max(...before.map((c) => c.sortOrder))], ["cleany", true, 0, true]);
      expectError(await call("POST", "/api/v1/shop/categories", { token, body: { key: cat.key, nameEn: "Again" } }), 400, "CATEGORY_KEY_TAKEN");
      // Another shop can have the same key: each shop's own
      theirs = data(await call("POST", "/api/v1/shop/categories", { token, body: { store: "sidra-mart", key: cat.key, nameEn: "E2E Sidra's" } }), 201);
      assert.deepEqual([theirs.store, theirs.key], ["sidra-mart", cat.key]);
      assert.ok(!data(await call("GET", "/api/v1/shop/categories", { token })).some((c) => c.id === theirs.id), "not in Cleany's shop");
      assert.ok(data(await call("GET", "/api/v1/shop/categories?store=sidra-mart", { token })).some((c) => c.id === theirs.id));
      // The order: every one of the shop's, by id
      const ids = [cat.id, ...before.map((c) => c.id)];
      assert.deepEqual(data(await call("PUT", "/api/v1/shop/categories/order", { token, body: { ids } })).map((c) => c.id), ids);
      expectError(await call("PUT", "/api/v1/shop/categories/order", { token, body: { ids: ids.slice(1) } }), 400, "VALIDATION_ERROR");
      data(await call("PUT", "/api/v1/shop/categories/order", { token, body: { ids: [...before.map((c) => c.id), cat.id] } }));
      // Changed by its id, or (as before) one of Cleany's shop's by its key; switched off
      const off = data(await call("PATCH", `/api/v1/shop/categories/${cat.id}`, { token, body: { nameEn: "E2E Floors", active: false } }));
      assert.deepEqual([off.nameEn, off.active], ["E2E Floors", false]);
      const used = before.find((c) => c.allProducts > 0);
      assert.equal(data(await call("PATCH", `/api/v1/shop/categories/${used.key}`, { token, body: { tint: used.tint } })).id, used.id);
      const inUse = await call("DELETE", `/api/v1/shop/categories/${used.id}`, { token });
      expectError(inUse, 400, "CATEGORY_IN_USE");
      assert.ok(inUse.body.details.products > 0);
      // Cleany's review: a partner shop's category hidden from the app (its company told), then shown again
      const hidden = data(await call("POST", `/api/v1/shop/categories/${theirs.id}/moderate`, { token, body: { action: "hide", note: "E2E: not a cleaning category" } }));
      assert.deepEqual([hidden.cleanyHidden, hidden.hiddenNote], [true, "E2E: not a cleaning category"]);
      const shown = data(await call("POST", `/api/v1/shop/categories/${theirs.id}/moderate`, { token, body: { action: "show" } }));
      assert.deepEqual([shown.cleanyHidden, shown.hiddenNote], [false, null]);
    } finally {
      data(await call("DELETE", `/api/v1/shop/categories/${cat.id}`, { token }));
      if (theirs) data(await call("DELETE", `/api/v1/shop/categories/${theirs.id}`, { token }));
    }
    expectError(await call("PATCH", `/api/v1/shop/categories/${cat.id}`, { token, body: { nameEn: "Gone" } }), 400, "SHOP_CATEGORY_NOT_FOUND");
    assert.equal(data(await call("GET", "/api/v1/shop/categories", { token })).length, before.length);
  });

  test("[m7] Cleany Mart returns: every shop's, by tab; a shop's return days (0 to 30, kept when a caller leaves them out)", async () => {
    const list = data(await call("GET", "/api/v1/shop/returns?tab=all", { token }));
    assert.deepEqual(Object.keys(list.counts).sort(), ["all", "done", "escalated", "open"]);
    expectError(await call("GET", "/api/v1/shop/returns?tab=nope", { token }), 400, "VALIDATION_ERROR");
    expectError(await call("GET", `/api/v1/shop/returns/${crypto.randomUUID()}`, { token }), 400, "RETURN_NOT_FOUND");
    expectError(await call("POST", `/api/v1/shop/returns/${crypto.randomUUID()}/decide`, { token, body: { decision: "accept" } }), 400, "RETURN_NOT_FOUND");
    expectError(await call("POST", `/api/v1/shop/returns/${crypto.randomUUID()}/decide`, { token, body: { decision: "reject" } }), 400, "VALIDATION_ERROR");
    const before = data(await call("GET", "/api/v1/shop/settings?store=sidra-mart", { token })).settings;
    assert.equal(before.returnDays, 7);
    try {
      assert.equal(data(await call("PUT", "/api/v1/shop/settings?store=sidra-mart", { token, body: { ...before, returnDays: 14 } })).settings.returnDays, 14);
      const { returnDays: _r, ...older } = before;
      assert.equal(data(await call("PUT", "/api/v1/shop/settings?store=sidra-mart", { token, body: older })).settings.returnDays, 14, "left out: kept as it was");
      expectError(await call("PUT", "/api/v1/shop/settings?store=sidra-mart", { token, body: { ...before, returnDays: 31 } }), 400, "VALIDATION_ERROR");
    } finally {
      data(await call("PUT", "/api/v1/shop/settings?store=sidra-mart", { token, body: before }));
    }
  });

  test("[m3] Cleany Mart: a big brand, the fee by distance and delivering now (a shop's settings), a branch's radius around its pin", async () => {
    const store = data(await call("PATCH", "/api/v1/shop/stores/sidra-mart", { token, body: { bigBrand: false } }));
    try {
      assert.equal(store.bigBrand, false);
    } finally {
      assert.equal(data(await call("PATCH", "/api/v1/shop/stores/sidra-mart", { token, body: { bigBrand: true } })).bigBrand, true);
    }
    const before = data(await call("GET", "/api/v1/shop/settings?store=sidra-mart", { token })).settings;
    assert.deepEqual([before.feeBaseKm, before.feePerKm, before.deliverNow], [3, 2, true]);
    try {
      const saved = data(await call("PUT", "/api/v1/shop/settings?store=sidra-mart", { token, body: { ...before, feeBaseKm: 5, feePerKm: 1.5, deliverNow: false } })).settings;
      assert.deepEqual([saved.feeBaseKm, saved.feePerKm, saved.deliverNow, saved.fee], [5, 1.5, false, before.fee]);
      const { feeBaseKm: _a, feePerKm: _b, deliverNow: _c, ...older } = before;
      const plain = data(await call("PUT", "/api/v1/shop/settings?store=sidra-mart", { token, body: older })).settings;
      assert.deepEqual([plain.feeBaseKm, plain.feePerKm, plain.deliverNow], [3, 0, false], "an older caller: the defaults");
    } finally {
      data(await call("PUT", "/api/v1/shop/settings?store=sidra-mart", { token, body: before }));
    }
    expectError(await call("POST", "/api/v1/shop/branches", { token, body: { store: "sidra-mart", nameEn: "E2E Radius", radiusKm: 4 } }), 400, "VALIDATION_ERROR");
    const b = data(await call("POST", "/api/v1/shop/branches", { token, body: { store: "sidra-mart", nameEn: "E2E Radius", location: { lat: 25.3, lng: 51.5 }, radiusKm: 4 } }), 201);
    try {
      assert.equal(b.radiusKm, 4);
      assert.equal(data(await call("PATCH", `/api/v1/shop/branches/${b.id}`, { token, body: { radiusKm: null } })).radiusKm, null);
    } finally {
      data(await call("DELETE", `/api/v1/shop/branches/${b.id}`, { token }));
    }
  });

  test("[m2] Cleany Mart: a product's details and sizes, up to 5 more photos, the import (template, preview, apply), hiding a product", async () => {
    const stamp = unique();
    const made = [];
    const add = async (body) => {
      const p = data(await call("POST", "/api/v1/shop/products", { token, body: { category: "cleaning_solutions", ...body } }), 201);
      made.push(p.id);
      return p;
    };
    try {
      const small = await add({ nameEn: `E2E Degreaser ${stamp}`, sizeEn: "750 ml", price: 18, stock: 5, sku: `DG1-${stamp}`, brandEn: "Cleany", unit: "bottle", warningEn: "Wear gloves.", maxPerOrder: 3 });
      assert.deepEqual([small.store.key, small.sku, small.unit, small.maxPerOrder, small.review.status, small.cleanyHidden.hidden, small.gallery], ["cleany", `DG1-${stamp}`, "bottle", 3, "approved", false, []]);
      expectError(await call("POST", "/api/v1/shop/products", { token, body: { category: "cleaning_solutions", nameEn: "Again", price: 1, sku: `dg1-${stamp}` } }), 400, "SKU_TAKEN");
      expectError(await call("POST", "/api/v1/shop/products", { token, body: { category: "cleaning_solutions", nameEn: "X", price: 1, variantOf: "00000000-0000-4000-8000-000000000000" } }), 400, "VARIANT_NOT_FOUND");
      const big = await add({ nameEn: `E2E Degreaser ${stamp}`, sizeEn: "5 L", price: 95, stock: 2, sku: `DG5-${stamp}`, variantOf: small.id });
      const detail = data(await call("GET", `/api/v1/shop/products/${small.id}`, { token }));
      assert.deepEqual([detail.group, detail.variants.map((v) => v.id), detail.branches], [big.group, [big.id], []]);
      const found = data(await call("GET", `/api/v1/shop/products?q=DG5-${stamp}`, { token }));
      assert.deepEqual(found.items.map((x) => x.id), [big.id], "found by its SKU");
      // Up to 5 more photos (attachments, purpose gallery)
      const photo = async () => {
        const form = new FormData();
        form.set("ownerType", "shop_product");
        form.set("ownerId", small.id);
        form.set("purpose", "gallery");
        form.append("file", new Blob([png(300, 300)], { type: "image/png" }), "p.png");
        const res = await fetch(`${API_URL}/api/v1/attachments`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
        return { status: res.status, body: await res.json() };
      };
      for (let i = 0; i < 5; i++) assert.equal((await photo()).status, 201);
      expectError(await photo(), 400, "GALLERY_FULL");
      assert.equal(data(await call("GET", `/api/v1/shop/products/${small.id}`, { token })).gallery.length, 5);
      // The import into Cleany's shop: the template, a preview (nothing saved), then applied
      const tpl = await call("GET", "/api/v1/shop/products/import-template", { token });
      assert.equal(tpl.status, 200);
      assert.match(tpl.type, /text\/csv/);
      assert.ok(tpl.body.includes("sku,group,name_en"));
      const csv = [`sku,name_en,category,price,stock,size_en`, `IM1-${stamp},E2E Imported ${stamp},kitchen_care,7.25,9,250 ml`, `DG1-${stamp},,,19,,`].join("\n");
      const send = async (apply) => {
        const form = new FormData();
        form.append("file", new Blob([csv], { type: "text/csv" }), "p.csv");
        const res = await fetch(`${API_URL}/api/v1/shop/products/import?store=cleany&apply=${apply}`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
        return { status: res.status, body: await res.json() };
      };
      const preview = data(await send(false));
      assert.deepEqual([preview.store, preview.applied, preview.summary], ["cleany", false, { rows: 2, create: 1, update: 1, errors: 0 }]);
      assert.equal(data(await call("GET", `/api/v1/shop/products?q=IM1-${stamp}`, { token })).total, 0);
      assert.equal(data(await send(true)).applied, true);
      const imported = data(await call("GET", `/api/v1/shop/products?q=IM1-${stamp}`, { token })).items;
      assert.deepEqual(imported.map((x) => [x.nameEn, x.price, x.stock, x.sizeEn, x.category.key]), [[`E2E Imported ${stamp}`, 7.25, 9, "250 ml", "kitchen_care"]]);
      made.push(imported[0].id);
      assert.equal(data(await call("GET", `/api/v1/shop/products/${small.id}`, { token })).price, 19);
      // Hiding a product from the app (with a note), and showing it again
      const hidden = data(await call("POST", `/api/v1/shop/products/${small.id}/moderate`, { token, body: { action: "hide", note: "E2E" } }));
      assert.deepEqual(hidden.cleanyHidden, { hidden: true, note: "E2E" });
      const tab = data(await call("GET", `/api/v1/shop/products?stock=hidden&q=${encodeURIComponent(`E2E Degreaser ${stamp}`)}`, { token }));
      assert.deepEqual([tab.items.map((x) => x.id), tab.counts.hidden], [[small.id], 1]);
      expectError(await call("POST", `/api/v1/shop/products/${small.id}/moderate`, { token, body: { action: "reject" } }), 400, "NOT_PENDING");
      assert.equal(data(await call("POST", `/api/v1/shop/products/${small.id}/moderate`, { token, body: { action: "show" } })).cleanyHidden.hidden, false);
      // The shop's review switch
      const on = data(await call("PATCH", "/api/v1/shop/stores/cleany", { token, body: { reviewProducts: true } }));
      assert.equal(on.reviewProducts, true);
      assert.equal(data(await call("PATCH", "/api/v1/shop/stores/cleany", { token, body: { reviewProducts: false } })).reviewProducts, false);
    } finally {
      for (const id of made) await call("DELETE", `/api/v1/shop/products/${id}`, { token });
    }
  });

  test("shops (C170): Cleany's first; a partner shop added for a company, its own delivery settings, a product in it, changed, removed", async () => {
    const shops = data(await call("GET", "/api/v1/shop/stores", { token }));
    assert.deepEqual([shops[0].key, shops[0].cleany, shops[0].settings], ["cleany", true, null]);
    const companies = data(await call("GET", "/api/v1/shop/store-companies", { token }));
    const najma = companies.find((c) => c.nameEn.startsWith("Najma"));
    assert.ok(najma, "a sample partner company");
    const key = `e2e-${unique()}`.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);
    expectError(await call("POST", "/api/v1/shop/stores", { token, body: { key: "cleany", companyId: najma.id, nameEn: "X" } }), 400, "STORE_KEY_TAKEN");
    expectError(await call("POST", "/api/v1/shop/stores", { token, body: { key, companyId: najma.id, nameEn: "X", opensAt: "08:00" } }), 400, "VALIDATION_ERROR");
    const made = data(await call("POST", "/api/v1/shop/stores", { token, body: { key, companyId: najma.id, nameEn: "E2E Mart", tagsEn: ["Cleaning"], etaMin: 30, etaMax: 45, minOrder: 25, opensAt: "08:00", closesAt: "22:00" } }), 201);
    assert.deepEqual([made.key, made.company.id, made.minOrder, made.opensAt, made.products], [key, najma.id, 25, "08:00", 0]);
    // Cleany Mart: a new shop starts in setup, out of the app, until it's ready
    assert.deepEqual([made.status, made.live, made.active], ["setup", false, false]);
    assert.ok(["branch", "products", "logo"].every((k) => made.readiness.missing.includes(k)));
    const early = await call("PATCH", `/api/v1/shop/stores/${key}`, { token, body: { status: "active" } });
    expectError(early, 400, "STORE_NOT_READY");
    assert.ok(early.body.details.missing.includes("branch"));
    assert.equal(typeof made.commissionPct, "number");
    const settings = data(await call("GET", `/api/v1/shop/settings?store=${key}`, { token }));
    const saved = data(await call("PUT", `/api/v1/shop/settings?store=${key}`, { token, body: { ...settings.settings, fee: 7, freeOver: 80 } }));
    assert.deepEqual([saved.store, saved.settings.fee], [key, 7]);
    assert.notEqual(data(await call("GET", "/api/v1/shop/settings", { token })).settings.fee, 7, "Cleany's shop keeps its own");
    // Cleany Mart (step 3): each shop has its own categories, so Cleany's aren't this shop's
    const cleanys = data(await call("GET", "/api/v1/shop/categories", { token }));
    expectError(await call("POST", "/api/v1/shop/products", { token, body: { store: key, category: cleanys[0].key, nameEn: "E2E", price: 8 } }), 400, "SHOP_CATEGORY_NOT_FOUND");
    const cat = data(await call("POST", "/api/v1/shop/categories", { token, body: { store: key, nameEn: "E2E Cleaning" } }), 201);
    const p = data(await call("POST", "/api/v1/shop/products", { token, body: { store: key, category: cat.key, nameEn: "E2E Mart Soap", price: 8, wasPrice: 10, stock: 5 } }), 201);
    assert.deepEqual([p.store.key, p.wasPrice], [key, 10]);
    expectError(await call("POST", "/api/v1/shop/products", { token, body: { store: key, category: cat.key, nameEn: "E2E", price: 8, wasPrice: 6 } }), 400, "VALIDATION_ERROR");
    assert.ok(data(await call("GET", `/api/v1/shop/products?store=${key}`, { token })).items.every((x) => x.store.key === key));
    const changed = data(await call("PATCH", `/api/v1/shop/stores/${key}`, { token, body: { active: false, commissionPct: 12 } }));
    assert.deepEqual([changed.active, changed.status, changed.commissionPct, changed.products], [false, "suspended", 12, 1]);
    const closed = data(await call("PATCH", `/api/v1/shop/stores/${key}`, { token, body: { status: "closed", statusReason: "E2E" } }));
    assert.deepEqual([closed.status, closed.statusReason, closed.live], ["closed", "E2E", false]);
    expectError(await call("DELETE", "/api/v1/shop/stores/cleany", { token }), 400, "CLEANY_STORE");
    data(await call("DELETE", `/api/v1/shop/stores/${key}`, { token }));
    expectError(await call("GET", `/api/v1/shop/stores/${key}`, { token }), 400, "STORE_NOT_FOUND");
  });

  test("[m6] Cleany Mart: Add shop with a new company (shop.add), its first branch and documents; told, not ready before the annex", async () => {
    const stamp = unique().toLowerCase().replace(/[^a-z0-9]/g, "");
    const key = `e2e-m6-${stamp}`.slice(0, 40);
    const company = { legalName: "E2E Shop Trading W.L.L.", nameEn: "E2E Shop Trading", contactName: "Omar Test", contactPhone: "+974 5512 0042", contactEmail: `m6.${stamp}@example.com`, city: "doha" };
    // The company, or a new one: one of them
    expectError(await call("POST", "/api/v1/shop/stores", { token, body: { key, nameEn: "X" } }), 400, "VALIDATION_ERROR");
    expectError(await call("POST", "/api/v1/shop/stores", { token, body: { key, nameEn: "X", company, branch: { nameEn: "Main", area: "atlantis" } } }), 400, "AREA_NOT_FOUND");
    assert.equal((await call("GET", `/api/v1/shop/stores/${key}`, { token })).body.code, "STORE_NOT_FOUND", "nothing kept from the refused one");
    const made = data(await call("POST", "/api/v1/shop/stores", { token, body: { key, nameEn: "E2E Shop", commissionPct: 11, company, branch: { nameEn: "Main branch", area: "old_airport", phone: "+974 4455 0042" } } }), 201);
    const id = made.company.id;
    try {
      assert.deepEqual([made.status, made.commissionPct, made.company.nameEn], ["setup", 11, "E2E Shop Trading"]);
      assert.ok(!made.readiness.missing.includes("branch"), "its first branch came with it");
      assert.ok(["company", "annex"].every((k) => made.readiness.missing.includes(k)));
      const page = data(await call("GET", `/api/v1/companies/${id}`, { token }));
      assert.deepEqual(
        [page.company.partnerStatus, page.company.offersServices, page.shops.map((s) => s.key), page.annex.needed, page.can.sendAgreement, page.can.sendUpdate],
        ["approved", false, [key], true, true, false],
      );
      assert.equal(page.logins[0]?.role, "owner", "its contact person is its owner");
      const events = data(await call("GET", `/api/v1/companies/${id}/timeline`, { token })).events;
      assert.ok(events.some((e) => e.kind === "shop_added" && e.data.store === key));
      assert.ok(events.some((e) => e.kind === "added_by_cleany"));
      // The same contact email again: another company's
      expectError(await call("POST", "/api/v1/shop/stores", { token, body: { key: `${key}x`.slice(0, 40), nameEn: "X", company } }), 400, "EMAIL_IN_USE");
      // Its documents: a trade licence (one: a new one replaces it; with its last valid day, delivery 7), removed
      const upload = async (kind, body = "%PDF-1.4\n%%EOF\n", as = token, expiresOn = "2027-06-30", number = null) => {
        const form = new FormData();
        form.set("kind", kind);
        if (expiresOn) form.set("expiresOn", expiresOn);
        // After delivery 8: the trade licence's number
        if (number) form.set("number", number);
        form.append("file", new Blob([body], { type: "application/pdf" }), "licence.pdf");
        const res = await fetch(`${API_URL}/api/v1/companies/${id}/documents`, { method: "POST", headers: { Authorization: `Bearer ${as}` }, body: form });
        return { status: res.status, body: await res.json() };
      };
      expectError(await upload("passport"), 400, "VALIDATION_ERROR");
      expectError(await upload("trade", "not a pdf"), 400, "FILE_NOT_ALLOWED");
      expectError(await upload("trade", undefined, token, null), 400, "EXPIRY_REQUIRED");
      expectError(await upload("trade", undefined, token, "1999-12-31"), 400, "EXPIRY_PAST");
      expectError(await upload("trade", undefined, token, "2027-13-01"), 400, "EXPIRY_INVALID");
      assert.equal(data(await upload("profile", undefined, token, null), 201).expiresOn, null, "a company profile doesn't expire");
      const added = data(await upload("trade"), 201);
      assert.deepEqual([added.kind, added.expiresOn], ["trade", "2027-06-30"]);
      expectError(await upload("profile", undefined, token, null, "TL 555"), 400, "NUMBER_NOT_TAKEN");
      assert.equal(data(await upload("trade", undefined, token, "2027-07-31", "TL  555"), 201).number, "TL 555");
      const detail = data(await call("GET", `/api/v1/companies/${id}`, { token }));
      const docs = detail.application.documents.filter((d) => d.kind === "trade");
      assert.deepEqual(docs.map((d) => [d.kind, d.uploadedBy !== null, d.expiresOn, d.expiry, d.number]), [["trade", true, "2027-07-31", "valid", "TL 555"]]);
      const trade = detail.expiring.find((e) => e.kind === "trade");
      assert.deepEqual([trade.current.id, trade.current.number, trade.renewal], [docs[0].id, "TL 555", null]);
      data(await call("DELETE", `/api/v1/companies/${id}/documents/${docs[0].id}`, { token }));
      expectError(await call("DELETE", `/api/v1/companies/${id}/documents/${docs[0].id}`, { token }), 400, "DOCUMENT_NOT_FOUND");
      // Only the super admin by default: a role with shop.manage but not shop.add adds shops for a partner, not with a company
      const role = data(await call("POST", "/api/v1/roles", { token, body: { nameEn: `Shop team ${stamp}`, nameAr: "فريق المتجر" } }), 201);
      const perms = data(await call("GET", "/api/v1/permissions", { token }));
      data(await call("PUT", "/api/v1/permissions", { token, body: { matrix: { ...perms.matrix, [role.id]: ["shop.view", "shop.manage"] } } }));
      const email = `shopteam.${stamp}@example.com`;
      data(await call("POST", "/api/v1/users/add", { token, body: { name: "Shop Team", email, roleId: role.id, password: "Shop-Team-123!" } }), 201);
      const theirs = (await login(email, "Shop-Team-123!")).accessToken;
      expectError(await call("POST", "/api/v1/shop/stores", { token: theirs, body: { key: `${key}y`.slice(0, 40), nameEn: "X", company: { ...company, contactEmail: `other.${stamp}@example.com` } } }), 400, "PERMISSION_DENIED");
      expectError(await upload("cr", undefined, theirs), 400, "PERMISSION_DENIED");
    } finally {
      data(await call("DELETE", `/api/v1/shop/stores/${key}`, { token }));
    }
  });

  test("delivery settings saved and back; the next 7 days' windows; a driver added, edited, removed", async () => {
    const before = data(await call("GET", "/api/v1/shop/settings", { token }));
    assert.equal(before.days.length, 7);
    const saved = data(await call("PUT", "/api/v1/shop/settings", { token, body: { ...before.settings, freeAll: true, capacity: 12, closedDays: ["2020-01-01", "2099-12-31"] } }));
    assert.deepEqual([saved.settings.freeAll, saved.settings.capacity, saved.settings.closedDays], [true, 12, ["2099-12-31"]]);
    expectError(await call("PUT", "/api/v1/shop/settings", { token, body: { ...before.settings, standardDays: 9 } }), 400, "VALIDATION_ERROR");
    data(await call("PUT", "/api/v1/shop/settings", { token, body: before.settings }));
    // The drivers: Cleany's team members with Driver on (26 November)
    const drivers = data(await call("GET", "/api/v1/shop/drivers", { token }));
    const rashid = drivers.find((x) => x.name === "Rashid");
    assert.deepEqual([rashid?.vehicle, rashid?.vanPlate, rashid?.appLogin, rashid?.signIn], ["van", "123456", true, "on"]);
    assert.match(rashid.employeeId, /^E\d{4,}$/);
  });

  test("a driver added with one form: a team member with their photo, vehicle and a sign-in link; a password; available; removed", async () => {
    const add = async (driver, photo = true) => {
      const form = new FormData();
      form.append("data", JSON.stringify(driver));
      if (photo) form.append("photo", new Blob([png(300, 300)], { type: "image/png" }), "driver.png");
      const res = await fetch(`${API_URL}/api/v1/shop/drivers`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
      return { status: res.status, body: await res.json() };
    };
    const name = `E2E Driver ${unique()}`;
    expectError(await add({ name }, false), 400, "MEMBER_PHOTO_REQUIRED");
    expectError(await add({ name: "" }), 400, "VALIDATION_ERROR");
    const out = data(await add({ name, phone: "+974 5555 0199", vehicle: "motorbike", plate: "998877" }), 201);
    assert.deepEqual([out.driver.name, out.driver.vehicle, out.driver.plate, out.driver.active, out.driver.signIn, out.login], [name, "motorbike", "998877", true, "waiting", null]);
    assert.match(out.invite.employeeId, /^E\d{4,}$/);
    assert.equal(out.driver.employeeId, out.invite.employeeId);
    assert.match(out.invite.link.en, /\/en\/company\/join\?code=/);
    assert.ok(out.driver.photo?.url.startsWith(`/api/v1/shop/drivers/${out.driver.id}/photo`));
    const photo = await fetch(`${API_URL}${out.driver.photo.url}`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(photo.status, 200);
    // A new link, then a password set here: they can sign in
    assert.equal(data(await call("POST", `/api/v1/shop/drivers/${out.driver.id}/invite`, { token })).employeeId, out.invite.employeeId);
    expectError(await call("POST", `/api/v1/shop/drivers/${out.driver.id}/password`, { token, body: { password: "short" } }), 400, "VALIDATION_ERROR");
    assert.equal(data(await call("POST", `/api/v1/shop/drivers/${out.driver.id}/password`, { token, body: { password: "Driver-Pass-123" } })).employeeId, out.invite.employeeId);
    let d = data(await call("GET", "/api/v1/shop/drivers", { token })).find((x) => x.id === out.driver.id);
    assert.deepEqual([d.signIn, d.appLogin], ["on", true]);
    // Changed, not available, then removed from the drivers
    d = data(await call("PATCH", `/api/v1/shop/drivers/${d.id}`, { token, body: { plate: "112233", active: false } }));
    assert.deepEqual([d.plate, d.active], ["112233", false]);
    data(await call("DELETE", `/api/v1/shop/drivers/${d.id}`, { token }));
    assert.ok(!data(await call("GET", "/api/v1/shop/drivers", { token })).some((x) => x.id === d.id));
    expectError(await call("PATCH", `/api/v1/shop/drivers/${d.id}`, { token, body: { active: true } }), 400, "DRIVER_NOT_FOUND");
  });

  test("orders: the tabs and their counts; an unknown order", async () => {
    const list = data(await call("GET", "/api/v1/shop/orders?tab=all", { token }));
    for (const k of ["to_pack", "to_send", "out", "delivered", "cancelled", "all"]) assert.equal(typeof list.counts[k], "number");
    expectError(await call("GET", "/api/v1/shop/orders/00000000-0000-4000-8000-000000000000", { token }), 400, "SHOP_ORDER_NOT_FOUND");
    expectError(await call("POST", "/api/v1/shop/orders/00000000-0000-4000-8000-000000000000/cancel", { token, body: { reason: "x" } }), 400, "SHOP_ORDER_NOT_FOUND");
  });
});

describe("lists: pages, sorting and filters; search in the app", () => {
  test("applications, companies and transfers come a page at a time, sorted and filtered", async () => {
    const apps = data(await call("GET", "/api/v1/applications?tab=all&sort=name&pageSize=1", { token }));
    assert.deepEqual([apps.page, apps.pageSize, apps.applications.length <= 1], [1, 1, true]);
    assert.equal(apps.total, apps.counts.all);
    const companies = data(await call("GET", "/api/v1/companies?tab=all&sort=newest&pageSize=1", { token }));
    assert.equal(companies.companies.length, Math.min(1, companies.total));
    assert.equal(companies.pages, Math.max(1, companies.total));
    const inSadd = data(await call("GET", "/api/v1/companies?tab=all&area=al_sadd", { token }));
    assert.ok(inSadd.total <= companies.total);
    const transfers = data(await call("GET", "/api/v1/transfers?status=all&sort=amount&pageSize=5", { token }));
    assert.ok(transfers.transfers.length <= 5 && typeof transfers.total === "number");
    const amounts = transfers.transfers.map((t) => t.amount);
    assert.deepEqual(amounts, [...amounts].sort((a, b) => b - a));
    expectError(await call("GET", "/api/v1/transfers?sort=nope", { token }), 400, "VALIDATION_ERROR");
  });

  test("shop products by price; shop orders by total; reviews and support requests sorted", async () => {
    const prices = data(await call("GET", "/api/v1/shop/products?sort=price_desc", { token })).items.map((p) => p.price);
    assert.deepEqual(prices, [...prices].sort((a, b) => b - a));
    const totals = data(await call("GET", "/api/v1/shop/orders?tab=all&sort=total&payMethod=cash", { token })).items;
    assert.ok(totals.every((o) => o.payment.method === "cash"));
    assert.deepEqual(totals.map((o) => o.total), [...totals.map((o) => o.total)].sort((a, b) => b - a));
    const low = data(await call("GET", "/api/v1/reviews?sort=lowest", { token })).items.map((r) => r.rating);
    assert.deepEqual(low, [...low].sort((a, b) => a - b));
    data(await call("GET", "/api/v1/support-requests?status=all&sort=oldest", { token }));
  });

  test("search in the app: the popular searches saved and back; what customers search", async () => {
    const before = data(await call("GET", "/api/v1/search-settings?days=7", { token }));
    assert.equal(before.days, 7);
    assert.ok(Array.isArray(before.top) && Array.isArray(before.noResults));
    const saved = data(await call("PUT", "/api/v1/search-settings", { token, body: { popular: [{ en: "E2E words", ar: "" }, ...before.popular] } }));
    assert.equal(saved.popular[0].en, "E2E words");
    expectError(await call("PUT", "/api/v1/search-settings", { token, body: { popular: [{ en: "", ar: "عود" }] } }), 400, "VALIDATION_ERROR");
    expectError(await call("GET", "/api/v1/search-settings?days=5", { token }), 400, "VALIDATION_ERROR");
    data(await call("PUT", "/api/v1/search-settings", { token, body: { popular: before.popular } }));
  });

  test("website content: a draft, Publish, the website reads it, an earlier version back", async () => {
    const before = data(await call("GET", "/api/v1/website-content", { token }));
    assert.ok(before.defaults.texts.length > 100 && before.defaults.sections.includes("hero"));
    const hero = before.defaults.texts.find((x) => x.key === "hero_l1");
    const changes = {
      ...before.draft,
      texts: { en: { ...before.draft.texts.en, hero_l1: "E2E headline", tagline: before.defaults.texts.find((x) => x.key === "tagline").en }, ar: before.draft.texts.ar },
      contact: { phone: "+974 3133 3973", whatsapp: "+974 3133 3973", email: "info@cleany.qa" },
    };
    const saved = data(await call("PUT", "/api/v1/website-content", { token, body: { changes } }));
    assert.equal(saved.draft.texts.en.hero_l1, "E2E headline");
    assert.equal(saved.draft.texts.en.tagline, undefined, "a text the same as the design's isn't kept");
    assert.equal(saved.draft.contact.whatsapp, "97431333973");
    assert.equal(saved.unpublished, true);
    expectError(await call("PUT", "/api/v1/website-content", { token, body: { changes: { ...changes, contact: { ...changes.contact, email: "nope" } } } }), 400, "BAD_EMAIL");

    const live = data(await call("POST", "/api/v1/website-content/publish", { token, body: { note: "E2E" } }));
    assert.equal(live.unpublished, false);
    assert.equal(live.published.note, "E2E");
    expectError(await call("POST", "/api/v1/website-content/publish", { token, body: {} }), 400, "NOTHING_TO_PUBLISH");
    const history = data(await call("GET", "/api/v1/website-content/history", { token }));
    assert.equal(history.items[0].live, true);
    assert.equal(history.items[0].id, live.published.id);

    // The App API (what cleany.qa reads)
    const APP_API_URL = process.env.APP_API_URL;
    if (APP_API_URL) {
      await new Promise((r) => setTimeout(r, 1100));
      const site = await (await fetch(`${APP_API_URL.replace(/\/$/, "")}/api/v1/website/content`)).json();
      assert.equal(site.data.changes.texts.en.hero_l1, "E2E headline");
    }

    // A logo for a partner
    const logo = data(await call("POST", "/api/v1/website-logos", { token, body: { name: "E2E partner" } }), 201);
    assert.match(logo.id, /^[0-9a-f-]{36}$/);

    // Back as it was: the earlier version (or the design) published again
    const prev = history.items[1];
    if (prev) data(await call("POST", `/api/v1/website-content/history/${prev.id}/restore`, { token }));
    else data(await call("PUT", "/api/v1/website-content", { token, body: { changes: { texts: { en: {}, ar: {} }, services: {} } } }));
    const back = data(await call("POST", "/api/v1/website-content/publish", { token, body: { note: "E2E undo" } }));
    assert.equal(back.draft.texts.en.hero_l1, before.published?.changes.texts.en.hero_l1);
    assert.ok(hero.en);
    expectError(await call("POST", "/api/v1/website-content/history/0/restore", { token }), 400, "PUBLISH_NOT_FOUND");
  });

  test("inquiries & leads: settings, a lead from the website, its status and notes; visitors", async () => {
    const before = data(await call("GET", "/api/v1/website-lead-settings", { token }));
    assert.equal(before.profiles.length, 2);
    const saved = data(await call("PUT", "/api/v1/website-lead-settings", { token, body: { alertEmails: ["E2E@example.com"], officeIps: [{ ip: "10.9.8.7", label: "E2E" }] } }));
    assert.deepEqual(saved.alertEmails, ["e2e@example.com"]);
    expectError(await call("PUT", "/api/v1/website-lead-settings", { token, body: { alertEmails: [], officeIps: [{ ip: "nope", label: "" }] } }), 400, "VALIDATION_ERROR");
    data(await call("PUT", "/api/v1/website-lead-settings", { token, body: { alertEmails: before.alertEmails, officeIps: before.officeIps } }));

    const APP_API_URL = process.env.APP_API_URL;
    if (APP_API_URL) {
      const sent = await (
        await fetch(`${APP_API_URL.replace(/\/$/, "")}/api/v1/website/leads`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Forwarded-For": `10.77.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` },
          body: JSON.stringify({ kind: "inquiry", name: "E2E lead", email: "e2e-lead@example.com", message: "A quote for our office, please.", utm: { source: "e2e", campaign: "check" } }),
        })
      ).json();
      assert.equal(sent.success, true, JSON.stringify(sent));
      const list = data(await call("GET", "/api/v1/website-leads?q=E2E%20lead&status=new", { token }));
      const lead = list.items.find((l) => l.id === sent.data.id);
      assert.ok(lead && lead.source.utmCampaign === "check");
      const moved = data(await call("PATCH", `/api/v1/website-leads/${lead.id}`, { token, body: { status: "contacted" } }));
      assert.equal(moved.status, "contacted");
      const noted = data(await call("POST", `/api/v1/website-leads/${lead.id}/notes`, { token, body: { body: "Called" } }), 201);
      assert.deepEqual(noted.history.map((h) => h.kind), ["status", "note"]);
      data(await call("DELETE", `/api/v1/website-leads/${lead.id}`, { token }));
      expectError(await call("GET", `/api/v1/website-leads/${lead.id}`, { token }), 400, "LEAD_NOT_FOUND");
    }
    const all = data(await call("GET", "/api/v1/website-leads?pageSize=5", { token }));
    assert.ok(typeof all.counts.new === "number" && Array.isArray(all.campaigns));

    const v = data(await call("GET", "/api/v1/visitors?days=7", { token }));
    assert.equal(v.byDay.length, 7);
    assert.ok(typeof v.totals.visitors === "number" && Array.isArray(v.pages));
    expectError(await call("GET", "/api/v1/visitors?days=5", { token }), 400, "VALIDATION_ERROR");
  });

  test("reports: the period against the one before, by day or by month, one company, CSV, refused periods", async () => {
    const r = data(await call("GET", "/api/v1/reports?from=2026-01-01&to=2026-01-31", { token }));
    assert.deepEqual([r.period.days, r.period.step, r.period.previous.from, r.period.previous.to, r.timeline.length], [31, "day", "2025-12-01", "2025-12-31", 31]);
    for (const k of ["bookings", "revenue", "payments", "orderFees", "wallets"]) assert.ok(r.current[k] && r.previous[k], k);
    assert.ok(Array.isArray(r.companies) && r.shop && Array.isArray(r.bookings.byCategory));
    const year = data(await call("GET", "/api/v1/reports?from=2025-12-01&to=2026-11-30", { token }));
    assert.equal(year.period.step, "month");
    assert.equal(year.timeline.length, 12);
    const now = data(await call("GET", "/api/v1/reports", { token }));
    assert.equal(now.period.from.slice(8), "01");
    const one = now.companies[0];
    const mine = data(await call("GET", `/api/v1/reports?companyId=${one.id}`, { token }));
    assert.deepEqual([mine.companies, mine.scope.companyId, mine.current.bookings.received], [null, one.id, one.received]);
    const csv = await fetch(`${API_URL}/api/v1/reports?format=csv&table=companies`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(csv.status, 200);
    assert.ok((await csv.text()).includes("Company,Kind,Account,Received"));
    expectError(await call("GET", "/api/v1/reports?from=2026-02-01&to=2026-01-01", { token }), 400, "INVALID_PERIOD");
    expectError(await call("GET", "/api/v1/reports?from=2024-01-01&to=2026-01-01", { token }), 400, "PERIOD_TOO_LONG");
  });

  test("[d73] the shop reports: every shop with a row each, one shop, its orders, the Excel and the PDF, refused filters", async () => {
    const all = data(await call("GET", "/api/v1/shop/reports?from=2026-01-01&to=2026-11-30", { token }));
    assert.equal(all.period.step, "month");
    assert.ok(all.shops.some((s) => s.key === "cleany") && all.shops.some((s) => s.key === "sidra-mart"));
    assert.equal(all.cards.orders.now, all.shops.reduce((n, s) => n + s.placed, 0), "every shop's orders add up");
    assert.equal(all.cards.netSales.now, Math.round((all.cards.grossSales.now - all.cards.discounts.now - all.cards.returns.now) * 100) / 100);
    // Cleany's own shop pays no fee
    const cleany = data(await call("GET", "/api/v1/shop/reports?from=2026-01-01&to=2026-11-30&store=cleany", { token }));
    assert.deepEqual([cleany.shops, cleany.cards.cleanyFees.now, cleany.options.stores.length > 1], [null, 0, true]);
    const orders = data(await call("GET", "/api/v1/shop/reports/orders?from=2026-01-01&to=2026-11-30&store=cleany&pageSize=5", { token }));
    assert.ok(orders.orders.length <= 5 && orders.orders.every((o) => o.store.key === "cleany"));
    const xlsx = await fetch(`${API_URL}/api/v1/shop/reports/file?format=xlsx&from=2026-01-01&to=2026-11-30`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(xlsx.status, 200);
    assert.equal(xlsx.headers.get("content-type"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    assert.match(xlsx.headers.get("content-disposition"), /cleany-shop-report-all-2026-01-01-to-2026-11-30\.xlsx/);
    assert.equal(Buffer.from(await xlsx.arrayBuffer()).subarray(0, 2).toString(), "PK");
    const pdf = await fetch(`${API_URL}/api/v1/shop/reports/file?format=pdf&store=cleany&lang=ar`, { headers: { Authorization: `Bearer ${token}` } });
    if ((pdf.headers.get("content-type") ?? "").includes("json")) assert.equal((await pdf.json()).code, "PDF_UNAVAILABLE");
    else assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
    expectError(await call("GET", "/api/v1/shop/reports?store=no-such-shop", { token }), 400, "STORE_NOT_FOUND");
    expectError(await call("GET", "/api/v1/shop/reports?branch=nope", { token }), 400, "VALIDATION_ERROR");
    expectError(await call("GET", "/api/v1/shop/reports/orders?status=lost", { token }), 400, "VALIDATION_ERROR");
  });

  test("[r2] the shop reports by product or employee (each shop's row too), employees, card payments and card money", async () => {
    const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
    const sidra = data(await call("GET", "/api/v1/shop/reports?from=2026-01-01&to=2026-11-30&store=sidra-mart", { token }));
    assert.deepEqual([sidra.byLine, typeof sidra.cards.cleanyFees.now, sidra.cardMoney?.companies], [false, "number", 1]);
    assert.ok(Array.isArray(sidra.employees) && sidra.payments && sidra.options.products.length && sidra.options.employees.length);
    // Cleany's own shop keeps its card money: none to settle
    const cleany = data(await call("GET", "/api/v1/shop/reports?from=2026-01-01&to=2026-11-30&store=cleany", { token }));
    assert.equal(cleany.cardMoney, null);
    // A product, every shop: its lines; each shop's refunds and fees aren't counted per product
    // Its best seller; on a fresh database (these tests run first) the shop has sold nothing yet: one of its products, no sales
    const top = sidra.products.top[0] ?? { id: sidra.options.products[0].id, sales: 0 };
    const one = data(await call("GET", `/api/v1/shop/reports?from=2026-01-01&to=2026-11-30&product=${top.id}`, { token }));
    assert.deepEqual([one.byLine, one.cards.cleanyFees.now, one.payments], [true, null, null]);
    assert.ok(one.shops.every((s) => s.refunds === null && s.cleanyFees === null));
    assert.equal(r2(one.cards.grossSales.now - one.cards.discounts.now), top.sales);
    const who = sidra.employees.find((u) => u.accepted > 0);
    if (who) {
      const theirs = data(await call("GET", `/api/v1/shop/reports?from=2026-01-01&to=2026-11-30&store=sidra-mart&employee=${who.id}`, { token }));
      assert.deepEqual(theirs.employees.map((u) => u.id), [who.id]);
      assert.ok(theirs.cards.orders.now <= sidra.cards.orders.now);
    }
    expectError(await call("GET", "/api/v1/shop/reports?employee=nope", { token }), 400, "VALIDATION_ERROR");
  });
});

describe("[d74] the change log: the team's changes to a shop, with its company; a company's page -> Change log; Audit log by who and company", () => {
  test("[d74] each change with its fields before and after, the company and shop it's about, the filters", async () => {
    const cats = data(await call("GET", "/api/v1/shop/categories", { token }));
    const name = `E2E Log ${unique()}`;
    const q = encodeURIComponent(name);
    const made = data(await call("POST", "/api/v1/shop/products", { token, body: { category: cats[0].key, nameEn: name, price: 10, stock: 2 } }), 201);
    data(await call("PATCH", `/api/v1/shop/products/${made.id}`, { token, body: { price: 12 } }));
    // The same price again: nothing changed, nothing written
    data(await call("PATCH", `/api/v1/shop/products/${made.id}`, { token, body: { price: 12 } }));
    data(await call("POST", `/api/v1/shop/products/${made.id}/stock`, { token, body: { reason: "damaged", qty: 1 } }));
    data(await call("DELETE", `/api/v1/shop/products/${made.id}`, { token }));
    // System -> Audit log: the team's entries, each with the company and shop it's about
    const rows = data(await call("GET", `/api/v1/audit-log?actor=team&search=${q}`, { token }));
    assert.deepEqual(rows.items.map((r) => r.action), ["shop_product.delete", "shop_product.stock", "shop_product.update", "shop_product.create"]);
    const company = rows.items[0].company;
    assert.ok(company?.id && company.nameEn);
    for (const r of rows.items) assert.deepEqual([r.actor.type, r.actor.id, r.company?.id, r.store], ["user", r.by.id, company.id, "cleany"]);
    assert.deepEqual(rows.items[2].changes.price, [10, 12]);
    assert.deepEqual([rows.items[1].changes.stock, rows.items[1].changes.reason], [[2, 1], [null, "damaged"]]);
    assert.equal(data(await call("GET", `/api/v1/audit-log?actor=companies&search=${q}`, { token })).total, 0);
    assert.equal(data(await call("GET", `/api/v1/audit-log?companyId=${company.id}&search=${q}`, { token })).total, 4);
    assert.ok(data(await call("GET", "/api/v1/audit-log/actions", { token })).companies.some((c) => c.id === company.id && c.nameEn));
    // The company's page -> Change log: the same entries, with the person's name
    const log = data(await call("GET", `/api/v1/companies/${company.id}/change-log?q=${q}`, { token }));
    assert.deepEqual(log.items.map((e) => e.action), rows.items.map((r) => r.action));
    assert.deepEqual([log.items[0].by.type, log.items[0].by.id, log.items[0].by.name, log.items[0].by.label], ["cleany", rows.items[0].by.id, rows.items[0].by.name, null]);
    const update = log.items.find((e) => e.action === "shop_product.update");
    assert.deepEqual(update.changes.map((c) => [c.field, c.before, c.after, c.kind, c.label.en]), [["price", 10, 12, "money", "Price"]]);
    assert.ok(log.people.some((p) => p.type === "cleany" && p.id === null));
    assert.deepEqual(data(await call("GET", `/api/v1/companies/${company.id}/change-log?q=${q}&area=stock`, { token })).items.map((e) => e.action), ["shop_product.stock"]);
    expectError(await call("GET", `/api/v1/companies/${company.id}/change-log?area=money`, { token }), 400, "VALIDATION_ERROR");
    expectError(await call("GET", "/api/v1/companies/00000000-0000-4000-8000-000000000000/change-log", { token }), 400, "COMPANY_NOT_FOUND");
  });
});

describe("[d75] Buy X, get Y free: the team sets it on a product; a price before the offer, from a form or an imported file, ends it", () => {
  test("[d75] the offer on a product, its words, one offer at a time, an import's price before the offer", async () => {
    const cats = data(await call("GET", "/api/v1/shop/categories", { token }));
    const stamp = unique();
    const made = data(await call("POST", "/api/v1/shop/products", { token, body: { category: cats[0].key, nameEn: `E2E Offer ${stamp}`, sku: `OF1-${stamp}`, price: 10, offer: { buy: 2, get: 1 } } }), 201);
    try {
      assert.deepEqual([made.wasPrice, made.offer.buy, made.offer.get, made.offer.on, made.offer.text.ar], [null, 2, 1, true, "اشترِ 2 واحصل على 1 مجانًا"]);
      expectError(await call("POST", "/api/v1/shop/products", { token, body: { category: cats[0].key, nameEn: `E2E Both ${stamp}`, price: 10, wasPrice: 12, offer: { buy: 1, get: 1 } } }), 400, "VALIDATION_ERROR");
      expectError(await call("PATCH", `/api/v1/shop/products/${made.id}`, { token, body: { offer: { buy: 1, get: 0 } } }), 400, "VALIDATION_ERROR");
      const listed = data(await call("GET", `/api/v1/shop/products?q=OF1-${stamp}`, { token })).items[0];
      assert.deepEqual([listed.offer.buy, listed.offer.get, listed.offer.text.en], [2, 1, "Buy 2, get 1 free"]);
      // An imported file's price before the offer ends Buy X get Y
      const form = new FormData();
      form.append("file", new Blob([[`sku,price,was_price`, `OF1-${stamp},10,12`].join("\n")], { type: "text/csv" }), "p.csv");
      const res = await fetch(`${API_URL}/api/v1/shop/products/import?store=cleany&apply=true`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
      assert.equal(data({ status: res.status, body: await res.json() }).applied, true);
      const after = data(await call("GET", `/api/v1/shop/products/${made.id}`, { token }));
      assert.deepEqual([after.wasPrice, after.offer], [12, null]);
      // And Buy X get Y back ends the price before the offer
      const again = data(await call("PATCH", `/api/v1/shop/products/${made.id}`, { token, body: { offer: { buy: 1, get: 1, to: "2099-12-31" } } }));
      assert.deepEqual([again.wasPrice, again.offer.to, again.offer.on], [null, "2099-12-31", true]);
    } finally {
      await call("DELETE", `/api/v1/shop/products/${made.id}`, { token });
    }
  });
});

/** A real PNG (a diagonal line), for the pictures */
function png(width, height) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, body) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length);
    const all = Buffer.concat([Buffer.from(type, "latin1"), body]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(all));
    return Buffer.concat([len, all, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3, 255);
    row[0] = 0;
    const x = Math.floor((y / height) * width);
    row.fill(30, 1 + x * 3, 1 + Math.min(width, x + 3) * 3);
    rows.push(row);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}

describe("paid promotion (25 November 2026): the prices, a free one given and cancelled, the app showing it first", () => {
  const NAJMA = "5a1d0000-0000-4000-8000-000000000003";
  const app = (path) => fetch(`${process.env.APP_API_URL.replace(/\/$/, "")}${path}`).then((r) => r.json());

  test("the prices: read, set (checked), and back as they were", async () => {
    const before = data(await call("GET", "/api/v1/promotions/prices", { token }));
    assert.ok(before.featured.week >= 0 && before.premium.month >= 0);
    expectError(await call("PUT", "/api/v1/promotions/prices", { token, body: { featured: { week: -1, month: 1 }, premium: { week: 1, month: 1 } } }), 400, "VALIDATION_ERROR");
    const set = data(await call("PUT", "/api/v1/promotions/prices", { token, body: { featured: { week: 99.5, month: 300 }, premium: { week: 200, month: 650 } } }));
    assert.deepEqual(set, { featured: { week: 99.5, month: 300 }, premium: { week: 200, month: 650 } });
    assert.deepEqual(data(await call("PUT", "/api/v1/promotions/prices", { token, body: before })), before);
  });

  test("a free Premium for Najma: on top in the app at once, its services too; cancelled, back in its place", async (t) => {
    const given = data(await call("POST", `/api/v1/companies/${NAJMA}/promotions`, { token, body: { level: "premium", days: 3, note: "E2E launch offer" } }), 201);
    assert.deepEqual([given.level, given.days, given.price, given.source, given.status], ["premium", 3, 0, "cleany", "running"]);
    const page = data(await call("GET", `/api/v1/companies/${NAJMA}/promotions`, { token }));
    assert.equal(page.listing, "premium");
    assert.equal(page.cleanyListing, "standard", "the listing set by hand stays");
    assert.ok(page.current.some((p) => p.id === given.id));
    const running = data(await call("GET", "/api/v1/promotions?status=running", { token }));
    assert.ok(running.items.some((p) => p.id === given.id && p.company.id === NAJMA) && running.totals.running >= 1);
    if (process.env.APP_API_URL) {
      // A category's list (its own cache entry, not read before in this file: the App API keeps a list CACHE_SECONDS)
      const list = (await app("/api/v1/companies?pageSize=50&category=residential_cleaning")).data.items;
      assert.equal(list[0].id, NAJMA, "a premium company first in the app's list");
      assert.deepEqual([list[0].listing, list[0].featured], ["premium", true]);
    } else t.diagnostic("APP_API_URL not set: the app's order isn't checked");
    // Cancelled (running, free: nothing to give back); a second cancel is refused
    const out = data(await call("POST", `/api/v1/companies/${NAJMA}/promotions/${given.id}/cancel`, { token, body: { reason: "E2E" } }));
    assert.deepEqual([out.promotion.status, out.refunded], ["cancelled", 0]);
    expectError(await call("POST", `/api/v1/companies/${NAJMA}/promotions/${given.id}/cancel`, { token, body: {} }), 400, "PROMOTION_OVER");
    expectError(await call("POST", `/api/v1/companies/${NAJMA}/promotions/${crypto.randomUUID()}/cancel`, { token, body: {} }), 400, "PROMOTION_NOT_FOUND");
    assert.equal(data(await call("GET", `/api/v1/companies/${NAJMA}/promotions`, { token })).listing, "standard");
  });

  test("checked: the days and the level", async () => {
    expectError(await call("POST", `/api/v1/companies/${NAJMA}/promotions`, { token, body: { level: "premium", days: 0 } }), 400, "VALIDATION_ERROR");
    expectError(await call("POST", `/api/v1/companies/${NAJMA}/promotions`, { token, body: { level: "gold", days: 3 } }), 400, "VALIDATION_ERROR");
  });
});
