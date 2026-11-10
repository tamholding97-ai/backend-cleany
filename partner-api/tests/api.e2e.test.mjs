// End-to-end tests against a running Companies API and a migrated, seeded database with the demo data
// (npm run db:seed:demo: Sidra, Marjan and Najma).
//
// The emails (sign-up codes, password links) go to a catcher this file starts, so run the API with
//   MAIL_CATCHER_URL=http://127.0.0.1:<TEST_MAIL_PORT>/mail
// and then
//   API_URL=http://localhost:4230 TEST_MAIL_PORT=4299 npm run test:partner
//
// They create company logins, so point them at a disposable database. The sign-in limits live in the
// API's memory (30 sign-ins per address in 15 minutes): after many runs, restart the API.
//
// Services to review go from a company to Cleany's team and back: with the Dashboard API running and its
// super admin given (DASHBOARD_API_URL=http://localhost:4030 ADMIN_EMAIL=… ADMIN_PASSWORD=…), the team's
// side is tested too.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import http from "node:http";
import { after, before, describe, test } from "node:test";

const API_URL = (process.env.API_URL || "http://localhost:4230").replace(/\/$/, "");
const DASHBOARD_API_URL = (process.env.DASHBOARD_API_URL || "http://localhost:4030").replace(/\/$/, "");
const ADMIN = { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD };
const MAIL_PORT = Number(process.env.TEST_MAIL_PORT) || 4299;

async function call(method, path, { token, body, lang = "en", headers = {} } = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "Accept-Language": lang, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

/** The Dashboard API (Cleany's team) */
async function team(method, path, { token, body } = {}) {
  const res = await fetch(`${DASHBOARD_API_URL}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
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

// ---------------------------------------------------------------- mail catcher
const mails = [];
let server;
before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      mails.push(JSON.parse(raw));
      res.writeHead(200, { "Content-Type": "application/json" }).end("{}");
    });
  });
  await new Promise((resolve) => server.listen(MAIL_PORT, "127.0.0.1", resolve));
});
after(() => server?.close());

async function latestMailTo(email, pattern) {
  for (let i = 0; i < 50; i++) {
    const mail = mails.findLast((m) => m.to === email && pattern.test(m.text));
    if (mail) return mail;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`No email to ${email}`);
}
const codeIn = (mail) => mail.text.match(/\b\d{6}\b/)[0];
const tokenIn = (mail) => decodeURIComponent(mail.text.match(/token=([^\s&]+)/)[1]);

// ---------------------------------------------------------------- tests

describe("sign-up with the email code", () => {
  const email = `e2e-${randomUUID().slice(0, 8)}@example.qa`;
  let signup;

  test("a weak password is refused", async () => {
    expectError(await call("POST", "/api/v1/auth/register", { body: { email, password: "abcdefgh" } }), 400, "WEAK_PASSWORD");
  });

  test("register answers a handle and emails a code", async () => {
    const d = data(await call("POST", "/api/v1/auth/register", { body: { email, password: "shine2026", lang: "en" } }));
    assert.equal(d.verify, true);
    assert.ok(d.signup.length > 20);
    signup = d.signup;
    await latestMailTo(email, /\b\d{6}\b/);
  });

  test("a wrong code or another handle is refused", async () => {
    expectError(await call("POST", "/api/v1/auth/verify", { body: { email, code: "000000", signup } }), 400, "BAD_CODE");
    const mail = await latestMailTo(email, /\b\d{6}\b/);
    expectError(await call("POST", "/api/v1/auth/verify", { body: { email, code: codeIn(mail), signup: "x".repeat(43) } }), 400, "BAD_CODE");
  });

  test("the right code makes the login and a draft company, signed in", async () => {
    const mail = await latestMailTo(email, /\b\d{6}\b/);
    const d = data(await call("POST", "/api/v1/auth/verify", { body: { email, code: codeIn(mail), signup } }), 201);
    assert.ok(d.accessToken && d.refreshToken);
    assert.equal(d.account.user.role, "owner");
    assert.equal(d.account.company.partnerStatus, "draft");
    assert.match(d.account.company.ref, /^CP-\d{4}-\d{4}$/);
    assert.equal(d.account.checklist.applied, false);
    assert.equal(d.account.visible, false);
  });

  test("registering the same email again answers the same, and its owner is told", async () => {
    const d = data(await call("POST", "/api/v1/auth/register", { body: { email, password: "another2026" } }));
    assert.equal(d.verify, true);
    await latestMailTo(email, /already has one/);
  });
});

describe("a company that applied on the website", () => {
  test("signing up with its email joins the application", async () => {
    const email = "hello@najma.qa";
    const password = "najma2026";
    // An earlier run made the login already: it signs in to the application's company
    const earlier = await call("POST", "/api/v1/auth/login", { body: { email, password } });
    if (earlier.status === 200 && !earlier.body.code) {
      assert.equal(earlier.body.data.account.company.nameEn, "Najma Home Services");
      return;
    }
    // A sign-up an earlier run didn't finish: signing in sent a new code for it
    const { signup } =
      earlier.body.code === "EMAIL_UNVERIFIED" ? earlier.body.data : data(await call("POST", "/api/v1/auth/register", { body: { email, password } }));
    const mail = await latestMailTo(email, /\b\d{6}\b/);
    const verify = await call("POST", "/api/v1/auth/verify", { body: { email, code: codeIn(mail), signup } });
    const d = data(verify, 201);
    assert.equal(d.linkedToApplication, true);
    assert.equal(d.account.company.nameEn, "Najma Home Services");
    assert.equal(d.account.visible, true);
  });
});

describe("sign-in, sessions and sign-out", () => {
  let tokens;

  test("wrong password", async () => {
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: "ops@sidra.qa", password: "wrong-pass-1" } }), 400, "INVALID_CREDENTIALS");
  });

  test("the owner signs in and sees the company, the checklist and the inbox", async () => {
    tokens = data(await call("POST", "/api/v1/auth/login", { body: { email: "ops@sidra.qa", password: "cleany123" } }));
    const me = data(await call("GET", "/api/v1/me", { token: tokens.accessToken }));
    assert.equal(me.company.nameEn, "Sidra Cleaning Services");
    assert.equal(me.checklist.activated, true);
    assert.equal(me.visible, true);
    const inbox = data(await call("GET", "/api/v1/notices", { token: tokens.accessToken, lang: "ar" }));
    assert.ok(Array.isArray(inbox.notices));
  });

  test("a manager signs in with the manager role", async () => {
    const d = data(await call("POST", "/api/v1/auth/login", { body: { email: "desk@sidra.qa", password: "cleany123" } }));
    assert.equal(d.account.user.role, "manager");
  });

  test("refresh replaces the refresh token; reusing the old one ends the sign-in", async () => {
    const next = data(await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: tokens.refreshToken } }));
    assert.notEqual(next.refreshToken, tokens.refreshToken);
    expectError(await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: tokens.refreshToken } }), 401, "SESSION_ENDED");
    expectError(await call("GET", "/api/v1/me", { token: next.accessToken }), 401, "SESSION_ENDED");
  });

  test("sign-out ends the access token at once", async () => {
    const t = data(await call("POST", "/api/v1/auth/login", { body: { email: "ops@sidra.qa", password: "cleany123" } }));
    data(await call("POST", "/api/v1/auth/logout", { token: t.accessToken, body: {} }));
    expectError(await call("GET", "/api/v1/me", { token: t.accessToken }), 401, "SESSION_ENDED");
  });

  test("the Team app registers its install", async () => {
    const t = data(await call("POST", "/api/v1/auth/login", { body: { email: "ops@sidra.qa", password: "cleany123" }, headers: { "X-Platform": "android", "X-Device-Id": randomUUID() } }));
    expectError(await call("POST", "/api/v1/devices/register", { token: t.accessToken, body: { fcmToken: "x".repeat(40) } }), 400, "INVALID_DEVICE_HEADERS");
    data(await call("POST", "/api/v1/devices/register", { token: t.accessToken, body: { fcmToken: `fcm-${randomUUID()}-token` }, headers: { "X-Platform": "android", "X-Device-Id": randomUUID() } }));
  });
});

describe("forgot and reset password", () => {
  test("the emailed link sets a new password, once, and signs in", async () => {
    const email = "hello@marjan.qa";
    data(await call("POST", "/api/v1/auth/forgot-password", { body: { email } }));
    const token = tokenIn(await latestMailTo(email, /reset-password\?token=/));
    const d = data(await call("POST", "/api/v1/auth/reset-password", { body: { token, password: "cleany123" } }));
    assert.equal(d.account.user.email, email);
    expectError(await call("POST", "/api/v1/auth/reset-password", { body: { token, password: "cleany123" } }), 400, "BAD_LINK");
  });

  test("an unknown email gets the same answer", async () => {
    assert.deepEqual(data(await call("POST", "/api/v1/auth/forgot-password", { body: { email: "nobody@nowhere.qa" } })), { ok: true });
  });
});

describe("services & prices, and the wallets", () => {
  // Sidra (demo data): Residential and Deep cleaning hold money, Office cleaning holds none
  let owner;
  let manager;
  const services = async (token = owner) => data(await call("GET", "/api/v1/services", { token }));
  const service = (list, type) => list.categories.flatMap((c) => c.types).find((t) => t.key === type);

  before(async () => {
    owner = data(await call("POST", "/api/v1/auth/login", { body: { email: "ops@sidra.qa", password: "cleany123" } })).accessToken;
    manager = data(await call("POST", "/api/v1/auth/login", { body: { email: "desk@sidra.qa", password: "cleany123" } })).accessToken;
  });

  test("the company's categories, their wallets and its services", async () => {
    const list = await services();
    assert.equal(list.company.kind, "partner");
    const byKey = Object.fromEntries(list.categories.map((c) => [c.key, c]));
    assert.equal(byKey.residential_cleaning.open, true);
    assert.equal(byKey.office_cleaning.open, false);
    assert.equal(byKey.office_cleaning.balance, 0);
    assert.equal(service(list, "res_regular").service.live, true);
    assert.equal(service(list, "off_regular").service.live, false, "a closed category's services don't show");
    assert.deepEqual(service(list, "deep_upholstery").priceTypes, ["from", "quote"]);
    assert.equal(service(list, "res_postfinish").service, null);
  });

  test("a manager changes a price: live at once, checked against the service", async () => {
    const regular = service(await services(manager), "res_regular").service;
    const changed = data(await call("PATCH", `/api/v1/services/${regular.id}`, { token: manager, body: { price: 38.55 } }));
    assert.equal(changed.price, 38.55);
    assert.equal(changed.reviewStatus, "approved");
    assert.equal(changed.live, true);
    data(await call("PATCH", `/api/v1/services/${regular.id}`, { token: manager, body: { price: regular.price } }));
    const upholstery = service(await services(), "deep_upholstery").service;
    expectError(await call("PATCH", `/api/v1/services/${upholstery.id}`, { token: manager, body: { priceType: "hourly", price: 60 } }), 400, "PRICE_TYPE_NOT_AVAILABLE");
    expectError(await call("PATCH", `/api/v1/services/${regular.id}`, { token: manager, body: { priceType: "fixed", price: null } }), 400, "PRICE_REQUIRED");
    expectError(await call("PATCH", `/api/v1/services/${regular.id}`, { token: manager, body: {} }), 400, "VALIDATION_ERROR");
  });

  test("a new name on a live service waits for Cleany; customers keep the current one", async () => {
    const regular = service(await services(), "res_regular").service;
    const waiting = data(await call("PATCH", `/api/v1/services/${regular.id}`, { token: owner, body: { nameEn: "Weekly home cleaning" } }));
    assert.equal(waiting.nameEn, regular.nameEn);
    assert.deepEqual(waiting.pendingChanges, { nameEn: "Weekly home cleaning" });
    assert.ok(waiting.submittedAt);
    assert.equal(waiting.live, true);
    // back to the live name: nothing waits
    const back = data(await call("PATCH", `/api/v1/services/${regular.id}`, { token: owner, body: { nameEn: regular.nameEn } }));
    assert.equal(back.pendingChanges, null);
  });

  test("a closed category can't be changed; other companies' categories aren't open to it", async () => {
    const list = await services();
    expectError(await call("PATCH", `/api/v1/services/${service(list, "off_regular").service.id}`, { token: owner, body: { price: 44 } }), 400, "CATEGORY_CLOSED");
    expectError(await call("POST", "/api/v1/services", { token: owner, body: { typeKey: "off_deep", priceType: "hourly", price: 50 } }), 400, "CATEGORY_CLOSED");
    expectError(await call("POST", "/api/v1/services", { token: owner, body: { typeKey: "com_shop", priceType: "hourly", price: 50 } }), 400, "CATEGORY_NOT_YOURS");
    expectError(await call("POST", "/api/v1/services", { token: owner, body: { typeKey: "res_regular", priceType: "hourly", price: 50 } }), 400, "SERVICE_EXISTS");
    expectError(await call("POST", "/api/v1/services", { token: owner, body: { typeKey: "nope", priceType: "quote" } }), 400, "SERVICE_TYPE_NOT_FOUND");
  });

  test("wallets: the owner moves money, which opens a category", async () => {
    const w = data(await call("GET", "/api/v1/wallets", { token: owner }));
    assert.equal(w.needed, true);
    assert.equal(w.canMove, true);
    assert.equal(Math.round((w.main.balance + w.categories.reduce((sum, c) => sum + c.balance, 0)) * 100) / 100, w.total);
    assert.equal(data(await call("GET", "/api/v1/wallets", { token: manager })).canMove, false);
    const move = (body, token = owner) => call("POST", "/api/v1/wallets/move", { token, body });
    expectError(await move({ from: "main", to: "office_cleaning", amount: 25 }, manager), 400, "OWNER_ONLY");
    expectError(await move({ from: "main", to: "office_cleaning", amount: w.main.balance + 1 }), 400, "NOT_ENOUGH_MONEY");
    expectError(await move({ from: "main", to: "main", amount: 5 }), 400, "VALIDATION_ERROR");
    expectError(await move({ from: "main", to: "commercial_cleaning", amount: 5 }), 400, "CATEGORY_NOT_YOURS");
    expectError(await move({ from: "main", to: "office_cleaning", amount: 0.001 }), 400, "VALIDATION_ERROR");

    const moved = data(await move({ from: "main", to: "office_cleaning", amount: 25, note: "e2e" }));
    assert.equal(moved.move.refs.length, 2);
    assert.match(moved.move.refs[0], /^TX-\d{4}-\d{5}$/);
    const office = moved.wallets.categories.find((c) => c.key === "office_cleaning");
    assert.equal(office.balance, 25);
    assert.equal(office.open, true);
    assert.equal(moved.wallets.main.balance, Math.round((w.main.balance - 25) * 100) / 100);
    assert.equal(moved.wallets.total, w.total, "a move keeps the total");
    try {
      assert.equal(service(await services(), "off_regular").service.live, true, "an open category's services show");
      const me = data(await call("GET", "/api/v1/me", { token: owner }));
      assert.equal(me.visible, true);
      assert.ok(me.openCategories >= 3);
    } finally {
      const back = data(await move({ from: "office_cleaning", to: "main", amount: 25 }));
      assert.equal(back.wallets.categories.find((c) => c.key === "office_cleaning").open, false);
      assert.equal(back.wallets.main.balance, w.main.balance);
    }
  });

  test("materials: the company's own price per worker-hour", async () => {
    const { company } = await services();
    assert.equal(data(await call("PUT", "/api/v1/services/materials", { token: manager, body: { materialsPerHour: company.materialsPerHour + 1 } })).materialsPerHour, company.materialsPerHour + 1);
    data(await call("PUT", "/api/v1/services/materials", { token: manager, body: { materialsPerHour: company.materialsPerHour } }));
  });

  test("a new service waits for Cleany's team, who turn it down, then approve it", async (t) => {
    const added = data(await call("POST", "/api/v1/services", { token: owner, body: { typeKey: "res_postfinish", priceType: "hourly", price: 58, minHours: 4 } }), 201);
    try {
      assert.equal(added.reviewStatus, "pending");
      assert.equal(added.live, false);
      assert.equal(added.nameEn, "After-finishing cleaning", "the catalogue's name by default");
      if (!ADMIN.password) return t.skip("set DASHBOARD_API_URL, ADMIN_EMAIL and ADMIN_PASSWORD to test the team's side");

      const signedIn = await team("POST", "/api/v1/auth/login", { body: ADMIN });
      assert.ok(signedIn.body.data?.accessToken, JSON.stringify(signedIn.body));
      const admin = signedIn.body.data.accessToken;
      const waiting = async () => data(await team("GET", "/api/v1/service-reviews", { token: admin })).reviews.find((r) => r.id === added.id);
      const inbox = async () => data(await call("GET", "/api/v1/notices", { token: owner })).notices[0];

      const review = await waiting();
      assert.equal(review.kind, "new");
      assert.equal(review.company.nameEn, "Sidra Cleaning Services");
      data(await team("POST", `/api/v1/service-reviews/${added.id}/reject`, { token: admin, body: { note: "Say what the cleaning includes.", submittedAt: review.submittedAt } }));
      const rejected = service(await services(), "res_postfinish").service;
      assert.equal(rejected.reviewStatus, "rejected");
      assert.equal(rejected.reviewNote, "Say what the cleaning includes.");
      assert.equal((await inbox()).kind, "service_rejected");
      assert.equal(await waiting(), undefined);

      // changed and sent again
      const resent = data(await call("PATCH", `/api/v1/services/${added.id}`, { token: owner, body: { descriptionEn: "Dust, debris and paint marks removed, ready to move in." } }));
      assert.equal(resent.reviewStatus, "pending");
      assert.equal(resent.reviewNote, null);
      expectError(await team("POST", `/api/v1/service-reviews/${added.id}/approve`, { token: admin, body: { submittedAt: review.submittedAt } }), 400, "REVIEW_CHANGED");
      data(await team("POST", `/api/v1/service-reviews/${added.id}/approve`, { token: admin, body: { submittedAt: (await waiting()).submittedAt } }));
      const live = service(await services(), "res_postfinish").service;
      assert.equal(live.reviewStatus, "approved");
      assert.equal(live.live, true);
      assert.equal((await inbox()).kind, "service_approved");

      // a new name on the live service: approved, it replaces the live one
      data(await call("PATCH", `/api/v1/services/${added.id}`, { token: owner, body: { nameEn: "After-construction cleaning" } }));
      assert.equal((await waiting()).kind, "changes");
      data(await team("POST", `/api/v1/service-reviews/${added.id}/approve`, { token: admin, body: {} }));
      const renamed = service(await services(), "res_postfinish").service;
      assert.equal(renamed.nameEn, "After-construction cleaning");
      assert.equal(renamed.pendingChanges, null);
      assert.equal((await inbox()).kind, "service_change_approved");
    } finally {
      data(await call("DELETE", `/api/v1/services/${added.id}`, { token: owner }));
    }
  });
});

describe("the envelope", () => {
  test("an unknown route answers ROUTE_NOT_FOUND", async () => {
    const res = await call("GET", "/api/v1/nope");
    assert.equal(res.body.code, "ROUTE_NOT_FOUND");
  });

  test("no token answers 401 AUTH_REQUIRED", async () => {
    expectError(await call("GET", "/api/v1/me"), 401, "AUTH_REQUIRED");
  });
});
