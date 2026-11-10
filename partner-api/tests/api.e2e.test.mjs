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
import zlib from "node:zlib";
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

/** A multipart request (documents, pictures, transfers) */
async function upload(method, path, { token, fields = {}, files = {}, lang = "en" } = {}) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, String(v));
  for (const [k, f] of Object.entries(files)) form.append(k, new Blob([f.body], { type: f.type }), f.name);
  const res = await fetch(`${API_URL}${path}`, { method, headers: { "Accept-Language": lang, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: form });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

/** A real PNG (a diagonal line), for logos, photos and signatures */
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
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const rows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3, 255);
    row[0] = 0;
    const x = Math.floor((y / height) * width);
    row.fill(30, 1 + x * 3, 1 + Math.min(width, x + 3) * 3);
    rows.push(row);
  }
  const idat = zlib.deflateSync(Buffer.concat(rows));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}
const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n");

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

describe("the partner program, from sign-up to an active partner", () => {
  const email = `e2e-partner-${randomUUID().slice(0, 8)}@example.qa`;
  const cr = String(Math.floor(100000 + Math.random() * 899999));
  let owner;
  let companyId;
  let admin = null;
  const app = async (token = owner) => data(await call("GET", "/api/v1/application", { token }));
  const inbox = async () => data(await call("GET", "/api/v1/notices", { token: owner })).notices[0];
  const asTeam = async (method, path, body) => data(await team(method, path, { token: admin, body }));

  before(async () => {
    const { signup } = data(await call("POST", "/api/v1/auth/register", { body: { email, password: "shine2026", lang: "en" } }));
    const mail = await latestMailTo(email, /\b\d{6}\b/);
    const signedIn = data(await call("POST", "/api/v1/auth/verify", { body: { email, code: codeIn(mail), signup } }), 201);
    owner = signedIn.accessToken;
    companyId = signedIn.account.company.id;
    if (ADMIN.password) {
      const res = await team("POST", "/api/v1/auth/login", { body: ADMIN });
      admin = res.body.data?.accessToken ?? null;
    }
  });

  test("the form's lists: the catalogue's categories and areas, and the kit's options", async () => {
    const o = data(await call("GET", "/api/v1/application/options", { token: owner }));
    assert.equal(o.categories.length, 11);
    assert.ok(o.categories.some((c) => c.key === "residential_cleaning" && c.nameAr));
    assert.ok(o.areas.some((a) => a.key === "lusail"));
    assert.deepEqual(o.documents.map((d) => d.kind), ["cr", "profile", "license", "other"]);
    assert.equal(o.upload.maxMb, 10);
  });

  test("a new application: everything still to fill in", async () => {
    const a = await app();
    assert.equal(a.status, "draft");
    assert.equal(a.editable, true);
    assert.equal(a.canSubmit, true);
    assert.ok(a.gaps.includes("legalName") && a.gaps.includes("doc_cr"));
    assert.equal(a.application.contactEmail, email, "the login's email is the contact email to start with");
  });

  test("saving it as it is filled in, checked field by field", async () => {
    expectError(await call("PUT", "/api/v1/application", { token: owner, body: { categories: ["no_such_category"] } }), 400, "CATEGORY_NOT_FOUND");
    expectError(await call("PUT", "/api/v1/application", { token: owner, body: { companyType: "llc" } }), 400, "VALIDATION_ERROR");
    expectError(await call("PUT", "/api/v1/application", { token: owner, body: {} }), 400, "VALIDATION_ERROR");
    const a = data(
      await call("PUT", "/api/v1/application", {
        token: owner,
        body: {
          legalName: "E2E Shine Services W.L.L.",
          nameEn: "E2E Shine",
          nameAr: "شاين",
          crNumber: cr,
          companyType: "wll",
          address: "C Ring Road, Building 5",
          city: "doha",
          contactName: "Aisha Test",
          contactPhone: "+974 5500 1122",
          categories: ["residential_cleaning", "deep_cleaning"],
          areas: ["lusail", "the_pearl"],
          employees: "11_50",
          hours: { days: "sat_thu", from: "08:00" },
          emergency: "no",
        },
      }),
    );
    assert.equal(a.application.contactPhone, "+97455001122");
    assert.deepEqual(a.gaps, ["hours", "doc_cr"], "the closing time and the CR certificate are still missing");
    const b = data(await call("PUT", "/api/v1/application", { token: owner, body: { hours: { to: "20:00" } } }));
    assert.deepEqual(b.application.hours, { days: "sat_thu", from: "08:00", to: "20:00" }, "hours are filled in bit by bit");
  });

  test("documents: read by their content, the CR certificate one at a time", async () => {
    const txt = { body: Buffer.from("not a document at all, just some text"), type: "application/pdf", name: "fake.pdf" };
    expectError(await upload("POST", "/api/v1/application/documents", { token: owner, fields: { kind: "cr" }, files: { file: txt } }), 400, "FILE_NOT_ALLOWED");
    expectError(await upload("POST", "/api/v1/application/documents", { token: owner, fields: { kind: "passport" }, files: { file: { body: PDF, type: "application/pdf", name: "x.pdf" } } }), 400, "VALIDATION_ERROR");
    const first = data(await upload("POST", "/api/v1/application/documents", { token: owner, fields: { kind: "cr" }, files: { file: { body: PDF, type: "application/pdf", name: "CR old.pdf" } } }), 201);
    const second = data(await upload("POST", "/api/v1/application/documents", { token: owner, fields: { kind: "cr" }, files: { file: { body: PDF, type: "application/pdf", name: "CR 2026.pdf" } } }), 201);
    data(await upload("POST", "/api/v1/application/documents", { token: owner, fields: { kind: "license" }, files: { file: { body: png(300, 200), type: "image/png", name: "licence.png" } } }), 201);
    const a = await app();
    assert.deepEqual(a.documents.map((d) => [d.kind, d.name]), [["cr", "CR 2026.pdf"], ["license", "licence.png"]], "a new CR certificate replaces the old one");
    assert.deepEqual(a.gaps, []);
    const res = await fetch(`${API_URL}/api/v1/files/${second.id}`, { headers: { Authorization: `Bearer ${owner}` } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "application/pdf");
    assert.ok((await res.arrayBuffer()).byteLength === PDF.length);
    expectError(await call("GET", `/api/v1/files/${first.id}`, { token: owner }), 200, "FILE_NOT_FOUND");
    // Another company can't read it
    const sidra = data(await call("POST", "/api/v1/auth/login", { body: { email: "ops@sidra.qa", password: "cleany123" } })).accessToken;
    expectError(await call("GET", `/api/v1/files/${second.id}`, { token: sidra }), 200, "FILE_NOT_FOUND");
  });

  test("sending it: consent, then locked while Cleany reviews it", async () => {
    expectError(await call("POST", "/api/v1/application/submit", { token: owner, body: {} }), 400, "CONSENT_REQUIRED");
    const a = data(await call("POST", "/api/v1/application/submit", { token: owner, body: { consent: true } }));
    assert.equal(a.status, "submitted");
    assert.equal(a.editable, false);
    assert.ok(a.submittedAt);
    expectError(await call("POST", "/api/v1/application/submit", { token: owner, body: { consent: true } }), 400, "WRONG_STEP");
    expectError(await call("PUT", "/api/v1/application", { token: owner, body: { nameEn: "Changed" } }), 400, "APPLICATION_LOCKED");
    assert.equal((await inbox()).kind, "applied");
    await latestMailTo(email, /Application received/);
    const me = data(await call("GET", "/api/v1/me", { token: owner }));
    assert.equal(me.checklist.applied, true);
    const timeline = data(await call("GET", "/api/v1/timeline", { token: owner })).events.map((e) => e.kind);
    assert.deepEqual(timeline.slice(0, 1), ["applied"]);
    // Transfers wait for the approval
    const t = data(await call("GET", "/api/v1/wallets/transfers", { token: owner }));
    assert.equal(t.canSend, false);
    assert.equal(t.cantSend, "DEPOSITS_NOT_YET");
    // Services wait for the verified agreement
    expectError(await call("POST", "/api/v1/services", { token: owner, body: { typeKey: "res_regular", priceType: "hourly", price: 40 } }), 400, "SERVICES_NOT_YET");
  });

  test("Cleany asks for more information; the company answers with a document", async (t) => {
    if (!admin) return t.skip("set DASHBOARD_API_URL, ADMIN_EMAIL and ADMIN_PASSWORD to test the team's side");
    const list = await asTeam("GET", "/api/v1/applications?tab=waiting");
    assert.ok(list.applications.some((x) => x.id === companyId && x.waitingFor === "cleany"));
    await asTeam("POST", `/api/v1/companies/${companyId}/review`);
    await asTeam("POST", `/api/v1/companies/${companyId}/notes`, { text: "Checked the CR online (e2e)." });
    const asked = await asTeam("POST", `/api/v1/companies/${companyId}/request-info`, { message: "Please add your municipality licence." });
    assert.equal(asked.company.partnerStatus, "info_required");
    assert.equal((await inbox()).kind, "info_requested");
    const a = await app();
    assert.equal(a.request.message, "Please add your municipality licence.");
    assert.equal(a.editable, true, "the company can change its application when asked");
    const doc = data(await upload("POST", "/api/v1/application/documents", { token: owner, fields: { kind: "other" }, files: { file: { body: PDF, type: "application/pdf", name: "Municipality licence.pdf" } } }), 201);
    const replied = data(await call("POST", "/api/v1/application/reply", { token: owner, body: { message: "Here it is.", documentIds: [doc.id] } }));
    assert.equal(replied.status, "under_review");
    const timeline = await asTeam("GET", `/api/v1/companies/${companyId}/timeline`);
    assert.ok(timeline.events.some((e) => e.kind === "note" && e.internal));
    const theirs = data(await call("GET", "/api/v1/timeline", { token: owner })).events;
    assert.equal(theirs.some((e) => e.kind === "note"), false, "the team's notes stay with the team");
    assert.equal(theirs[0].kind, "info_replied");
    assert.equal(theirs[0].data.documents[0].name, "Municipality licence.pdf");
    // The team opens the documents too
    const file = await fetch(`${DASHBOARD_API_URL}/api/v1/files/${doc.id}`, { headers: { Authorization: `Bearer ${admin}` } });
    assert.equal(file.status, 200);
    assert.equal(file.headers.get("content-type"), "application/pdf");
  });

  test("approved: bank transfers open, and the team confirms or rejects them", async (t) => {
    if (!admin) return t.skip("needs the team");
    const approved = await asTeam("POST", `/api/v1/companies/${companyId}/approve`, {});
    assert.equal(approved.company.partnerStatus, "approved");
    assert.equal(approved.checklist.documents, true);
    assert.equal((await inbox()).kind, "approved");
    const settings = data(await call("GET", "/api/v1/wallets/transfers", { token: owner }));
    assert.equal(settings.canSend, true);
    const send = (fields, files = {}) => upload("POST", "/api/v1/wallets/transfers", { token: owner, fields, files });
    expectError(await send({ amount: 50, reference: "FT-E2E-0" }), 400, "BELOW_MINIMUM");
    expectError(await send({ amount: 300 }), 400, "REFERENCE_REQUIRED");
    expectError(await send({ amount: 300.555, reference: "FT-E2E-0" }), 400, "AMOUNT_INVALID");
    const wrong = data(await send({ amount: 300, reference: "FT-E2E-1" }), 201);
    assert.equal(wrong.transfer.status, "pending");
    const right = data(await send({ amount: 500, reference: "FT-E2E-2" }, { slip: { body: png(400, 300), type: "image/png", name: "slip.png" } }), 201);
    assert.ok(right.transfer.slip, "the slip is kept with it");
    assert.equal((await inbox()).kind, "transfer_received");

    const pending = (await asTeam("GET", `/api/v1/transfers?companyId=${companyId}`)).transfers;
    assert.equal(pending.length, 2);
    await asTeam("POST", `/api/v1/transfers/${wrong.transfer.id}/reject`, { reason: "Not found in the account." });
    const confirmed = await asTeam("POST", `/api/v1/transfers/${right.transfer.id}/confirm`);
    assert.equal(confirmed.transfer.status, "successful");
    assert.equal(confirmed.transfer.balanceAfter, 500);
    expectError(await team("POST", `/api/v1/transfers/${right.transfer.id}/confirm`, { token: admin }), 400, "ALREADY_DECIDED");
    const after = data(await call("GET", "/api/v1/wallets/transfers", { token: owner }));
    assert.deepEqual(after.transfers.map((x) => x.status).sort(), ["failed", "successful"]);
    assert.equal(after.transfers.find((x) => x.status === "failed").reason, "Not found in the account.");
    assert.equal((await inbox()).kind, "funds_added");
    const me = data(await call("GET", "/api/v1/me", { token: owner }));
    assert.equal(me.checklist.funded, true);
    assert.equal(me.checklist.ready, false, "the agreement is still to come");
  });

  test("the agreement: sent with the company's terms, signed online, corrected, verified", async (t) => {
    if (!admin) return t.skip("needs the team");
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Qatar" });
    await asTeam("POST", `/api/v1/companies/${companyId}/agreement`, { commissionPct: 12.5, settlementDays: 10, noticeDays: 30, termMonths: 12, startDate: today, message: "Welcome!" });
    assert.equal((await inbox()).kind, "agreement_sent");
    const view = data(await call("GET", "/api/v1/agreement", { token: owner }));
    assert.equal(view.agreement.status, "sent");
    assert.equal(view.agreement.canSign, true);
    assert.equal(view.agreement.terms.commissionPct, 12.5);
    assert.match(view.agreement.document.parties.en, /E2E Shine Services W\.L\.L\., Commercial Registration No\. \d+/);
    assert.match(JSON.stringify(view.agreement.document.clauses), /12\.5%/);
    const sign = {
      signatoryName: "Aisha Test",
      signatoryTitle: "General manager",
      legalName: "E2E Shine Services W.L.L.",
      crNumber: cr,
      address: "C Ring Road, Building 5, Doha",
      bankName: "Qatar National Bank",
      accountName: "E2E Shine Services W.L.L.",
      iban: "QA78 QNBA 0000 0000 0123 4567 8901 2",
      swift: "QNBAQAQA",
      signature: `data:image/png;base64,${png(320, 120).toString("base64")}`,
      accept: true,
    };
    expectError(await call("POST", "/api/v1/agreement/sign", { token: owner, body: { ...sign, iban: "QA79QNBA000000000123456789012" } }), 400, "IBAN_INVALID");
    expectError(await call("POST", "/api/v1/agreement/sign", { token: owner, body: { ...sign, swift: "QNB" } }), 400, "SWIFT_INVALID");
    expectError(await call("POST", "/api/v1/agreement/sign", { token: owner, body: { ...sign, signature: `data:image/png;base64,${png(20, 10).toString("base64")}` } }), 400, "SIGNATURE_INVALID");
    const signed = data(await call("POST", "/api/v1/agreement/sign", { token: owner, body: sign }));
    assert.equal(signed.agreement.status, "signed");
    assert.equal(signed.partnerStatus, "contract_submitted");
    assert.ok(signed.agreement.signature?.id);
    assert.equal(signed.agreement.details.iban, "QA78 QNBA 0000 0000 0123 4567 8901 2");
    expectError(await call("POST", "/api/v1/agreement/sign", { token: owner, body: sign }), 400, "AGREEMENT_NOT_FOUND");

    const detail = await asTeam("GET", `/api/v1/companies/${companyId}`);
    assert.equal(detail.agreement.status, "signed");
    assert.match(detail.agreement.documentHash, /^[0-9a-f]{64}$/);
    assert.equal(detail.can.verify, true);
    await asTeam("POST", `/api/v1/companies/${companyId}/agreement/review`);
    await asTeam("POST", `/api/v1/companies/${companyId}/agreement/corrections`, { message: "The address should match the CR." });
    assert.equal((await inbox()).kind, "agreement_corrections");
    const again = data(await call("GET", "/api/v1/agreement", { token: owner }));
    assert.equal(again.agreement.status, "corrections");
    assert.equal(again.agreement.corrections.note, "The address should match the CR.");
    data(await call("POST", "/api/v1/agreement/sign", { token: owner, body: { ...sign, address: "C Ring Road, Building 5, Zone 40, Doha" } }));
    expectError(await team("POST", `/api/v1/companies/${companyId}/agreement/verify`, { token: admin, body: { checks: { details: true, bank: true } } }), 400, "CHECKS_REQUIRED");
    const verified = await asTeam("POST", `/api/v1/companies/${companyId}/agreement/verify`, { checks: { details: true, bank: true, signature: true } });
    assert.equal(verified.company.partnerStatus, "contract_verified");
    assert.equal(verified.company.commissionPct, 12.5, "the agreement's commission is the order fee now");
    assert.equal(verified.company.settlementDays, 10);
    assert.equal(verified.checklist.ready, true, "documents, agreement and the activation amount are in place");
    assert.equal((await inbox()).kind, "agreement_verified");
    const sig = await fetch(`${API_URL}/api/v1/files/${verified.agreement.signature.id}`, { headers: { Authorization: `Bearer ${owner}` } });
    assert.equal(sig.headers.get("content-type"), "image/png");
  });

  test("the profile: built by the company, published by Cleany; then activated", async (t) => {
    if (!admin) return t.skip("needs the team");
    let p = data(await call("GET", "/api/v1/profile", { token: owner }));
    assert.equal(p.editable, true);
    assert.equal(p.status, "draft");
    p = data(
      await call("PUT", "/api/v1/profile", {
        token: owner,
        body: { taglineEn: "Spotless homes", aboutEn: "We clean homes in Lusail.", aboutAr: "ننظف المنازل في لوسيل.", color: "#3e7c6b", contactTitle: "Manager" },
      }),
    );
    assert.equal(p.profile.color, "#3E7C6B");
    assert.equal(p.partnerStatus, "profile_creation", "saving starts the profile");
    assert.deepEqual(p.gaps, ["logo", "services"]);
    expectError(await call("POST", "/api/v1/profile/submit", { token: owner }), 400, "PROFILE_INCOMPLETE");
    p = data(await upload("POST", "/api/v1/profile/pictures/logo", { token: owner, files: { file: { body: png(240, 240), type: "image/png", name: "logo.png" } } }));
    assert.ok(p.pictures.logo?.small);
    // A service: the category's wallet needs money first
    data(await call("POST", "/api/v1/wallets/move", { token: owner, body: { from: "main", to: "residential_cleaning", amount: 200 } }));
    const service = data(await call("POST", "/api/v1/services", { token: owner, body: { typeKey: "res_regular", priceType: "hourly", price: 40 } }), 201);
    assert.equal(service.reviewStatus, "pending");
    p = data(await call("POST", "/api/v1/profile/submit", { token: owner }));
    assert.equal(p.status, "in_review");
    assert.equal(p.partnerStatus, "profile_review");
    expectError(await call("POST", "/api/v1/profile/submit", { token: owner }), 400, "ALREADY_SENT");

    // The team sends it back once, then publishes it
    const sent = await asTeam("GET", `/api/v1/companies/${companyId}`);
    assert.equal(sent.can.publishProfile, true);
    await asTeam("POST", `/api/v1/companies/${companyId}/profile/return`, { message: "Add a tagline in Arabic.", sentAt: sent.profile.sentAt });
    p = data(await call("GET", "/api/v1/profile", { token: owner }));
    assert.equal(p.status, "draft");
    assert.equal(p.note, "Add a tagline in Arabic.");
    assert.equal((await inbox()).kind, "profile_returned");
    data(await call("PUT", "/api/v1/profile", { token: owner, body: { taglineAr: "منازل نظيفة" } }));
    data(await call("POST", "/api/v1/profile/submit", { token: owner }));
    const toPublish = await asTeam("GET", `/api/v1/companies/${companyId}`);
    expectError(await team("POST", `/api/v1/companies/${companyId}/profile/publish`, { token: admin, body: { sentAt: sent.profile.sentAt } }), 400, "REVIEW_CHANGED");
    const published = await asTeam("POST", `/api/v1/companies/${companyId}/profile/publish`, { sentAt: toPublish.profile.sentAt });
    assert.equal(published.company.partnerStatus, "active");
    assert.equal(published.company.profileStatus, "published");
    assert.equal((await inbox()).kind, "profile_published");

    // Activation, once everything is in place
    const activated = await asTeam("POST", `/api/v1/companies/${companyId}/activate`);
    assert.equal(activated.company.accountStatus, "active");
    assert.equal(activated.checklist.activated, true);
    expectError(await team("POST", `/api/v1/companies/${companyId}/activate`, { token: admin }), 400, "ALREADY_ACTIVE");
    await asTeam("POST", `/api/v1/service-reviews/${service.id}/approve`, {});
    const me = data(await call("GET", "/api/v1/me", { token: owner }));
    assert.equal(me.visible, true, "published, active and a service that shows");
    assert.equal((await inbox()).kind, "service_approved");
  });

  test("a published profile's changes wait for Cleany; a new photo too", async (t) => {
    if (!admin) return t.skip("needs the team");
    let p = data(await call("PUT", "/api/v1/profile", { token: owner, body: { taglineEn: "Spotless homes, every week" } }));
    assert.equal(p.profile.taglineEn, "Spotless homes, every week");
    assert.equal(p.live.taglineEn, "Spotless homes", "customers keep the published tagline");
    assert.deepEqual(p.pending.fields, ["taglineEn"]);
    p = data(await upload("POST", "/api/v1/profile/pictures/cover", { token: owner, files: { file: { body: png(800, 400), type: "image/png", name: "cover.png" } } }));
    assert.equal(p.pending.cover, true);
    assert.equal(p.pictures.cover, null);
    expectError(await call("DELETE", "/api/v1/profile/pictures/logo", { token: owner }), 400, "LOGO_REQUIRED");
    p = data(await call("POST", "/api/v1/profile/submit", { token: owner }));
    assert.equal(p.status, "changes_in_review");
    await asTeam("POST", `/api/v1/companies/${companyId}/profile/return`, { message: "Use a brighter cover." });
    p = data(await call("GET", "/api/v1/profile", { token: owner }));
    assert.equal(p.status, "published");
    assert.deepEqual(p.pending.fields, ["taglineEn"], "the changes are kept for the company to fix");
    data(await upload("POST", "/api/v1/profile/pictures/cover", { token: owner, files: { file: { body: png(900, 450), type: "image/png", name: "cover2.png" } } }));
    data(await call("POST", "/api/v1/profile/submit", { token: owner }));
    const done = await asTeam("POST", `/api/v1/companies/${companyId}/profile/publish`, {});
    assert.equal(done.profile.live.taglineEn, "Spotless homes, every week");
    assert.ok(done.profile.pictures.cover, "the new cover is the cover now");
    assert.equal(done.profile.pending, null);

    // A service photo waits like a new name
    const list = data(await call("GET", "/api/v1/services", { token: owner }));
    const regular = list.categories.flatMap((c) => c.types).find((x) => x.key === "res_regular").service;
    const withPhoto = data(await upload("POST", `/api/v1/services/${regular.id}/photo`, { token: owner, files: { file: { body: png(600, 400), type: "image/png", name: "team.png" } } }));
    assert.ok(withPhoto.pendingPhoto?.small);
    assert.equal(withPhoto.photo, null);
    const review = (await asTeam("GET", "/api/v1/service-reviews")).reviews.find((r) => r.id === regular.id);
    assert.equal(review.kind, "changes");
    assert.ok(review.pendingPhoto);
    await asTeam("POST", `/api/v1/service-reviews/${regular.id}/approve`, { submittedAt: review.submittedAt });
    const live = data(await call("GET", "/api/v1/services", { token: owner })).categories.flatMap((c) => c.types).find((x) => x.key === "res_regular").service;
    assert.ok(live.photo?.small);
    assert.equal(live.pendingPhoto, null);
  });

  test("suspended and reinstated; the terms and the categories change with a reason", async (t) => {
    if (!admin) return t.skip("needs the team");
    await asTeam("POST", `/api/v1/companies/${companyId}/suspend`, { reason: "Customer complaints to look into." });
    assert.equal(data(await call("GET", "/api/v1/me", { token: owner })).visible, false);
    assert.equal((await inbox()).kind, "suspended");
    const back = await asTeam("POST", `/api/v1/companies/${companyId}/reinstate`);
    assert.equal(back.company.accountStatus, "active");
    const terms = await asTeam("PUT", `/api/v1/companies/${companyId}/terms`, { commissionPct: 10, settlementDays: 7, reason: "Launch offer." });
    assert.equal(terms.company.commissionPct, 10);
    assert.equal((await inbox()).kind, "terms_changed");
    // Taking a category away gives its wallet's money back to the main wallet
    const before = data(await call("GET", "/api/v1/wallets", { token: owner }));
    const cats = await asTeam("PUT", `/api/v1/companies/${companyId}/categories`, { categories: ["deep_cleaning"], message: "Residential is full for now." });
    assert.deepEqual(cats.categories.map((c) => c.key), ["deep_cleaning"]);
    const after = data(await call("GET", "/api/v1/wallets", { token: owner }));
    assert.equal(after.main.balance, Math.round((before.main.balance + 200) * 100) / 100);
    assert.equal(after.total, before.total);
    assert.equal((await inbox()).kind, "categories_changed");
  });

  test("colleagues: the owner invites a manager, who accepts and signs in", async () => {
    const colleague = `e2e-desk-${randomUUID().slice(0, 8)}@example.qa`;
    expectError(await call("POST", "/api/v1/users", { token: owner, body: { email: "ops@sidra.qa", name: "Someone", role: "manager" } }), 400, "EMAIL_TAKEN");
    const invited = data(await call("POST", "/api/v1/users", { token: owner, body: { email: colleague, name: "Desk Person", role: "manager" } }), 201);
    assert.equal(invited.user.status, "invited");
    const mail = await latestMailTo(colleague, /accept-invite\?token=/);
    const token = tokenIn(mail);
    const who = data(await call("GET", `/api/v1/auth/invite?token=${encodeURIComponent(token)}`));
    assert.equal(who.email, colleague);
    assert.equal(who.company.nameEn, "E2E Shine");
    expectError(await call("POST", "/api/v1/auth/accept-invite", { body: { token, name: "Desk Person", password: "short" } }), 400, "WEAK_PASSWORD");
    const accepted = data(await call("POST", "/api/v1/auth/accept-invite", { body: { token, name: "Desk Person", password: "desk2026x" } }));
    assert.equal(accepted.account.user.role, "manager");
    expectError(await call("POST", "/api/v1/auth/accept-invite", { body: { token, name: "Desk Person", password: "desk2026x" } }), 400, "BAD_LINK");
    const manager = accepted.accessToken;
    expectError(await call("GET", "/api/v1/users", { token: manager }), 200, "OWNER_ONLY");
    expectError(await call("POST", "/api/v1/wallets/transfers", { token: manager, body: {} }), 400, "OWNER_ONLY");

    const users = data(await call("GET", "/api/v1/users", { token: owner })).users;
    const me = users.find((u) => u.you);
    expectError(await call("DELETE", `/api/v1/users/${me.id}`, { token: owner }), 400, "NOT_YOURSELF");
    const desk = users.find((u) => u.email === colleague);
    data(await call("PATCH", `/api/v1/users/${desk.id}`, { token: owner, body: { status: "suspended" } }));
    expectError(await call("GET", "/api/v1/me", { token: manager }), 401, "SESSION_ENDED");
    data(await call("DELETE", `/api/v1/users/${desk.id}`, { token: owner }));
    assert.equal(data(await call("GET", "/api/v1/users", { token: owner })).users.some((u) => u.email === colleague), false);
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
