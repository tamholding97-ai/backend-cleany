// End-to-end tests against a running Companies API and a migrated, seeded database with the demo data
// (npm run db:seed:demo: Sidra, Marjan, Najma, Rawda and Areej).
//
// The emails (applicants' codes, password links, the welcome) go to a catcher this file starts, so run the API with
//   MAIL_CATCHER_URL=http://127.0.0.1:<TEST_MAIL_PORT>/mail
// and then
//   API_URL=http://localhost:4230 TEST_MAIL_PORT=4299 npm run test:partner
//
// They create applications and company logins, so point them at a disposable database. The limits live in the
// API's memory (30 sign-ins per address in 15 minutes, 10 code requests an hour): after many runs, restart the API.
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

/**
 * A sample company login's access token, signed in once and kept for 10 minutes: the API allows 30 sign-ins per address
 * in 15 minutes, and the file's other tests sign in plenty (the sign-in tests themselves don't use this).
 */
const signedIn = new Map();
async function signIn(email, password = "cleany123") {
  const hit = signedIn.get(email);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.token;
  const res = await call("POST", "/api/v1/auth/login", { body: { email, password } });
  const token = res.body?.data?.accessToken;
  if (token) signedIn.set(email, { token, at: Date.now() });
  return token;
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

/**
 * The latest email to `email` matching `pattern`, among those after the `since`-th one (mails.length before the call).
 * `tries` × 100 ms: longer for an email that carries a printed PDF (up to 90 s: a slow CI machine prints for a while).
 */
async function latestMailTo(email, pattern, since = 0, tries = 50) {
  for (let i = 0; i < tries; i++) {
    const mail = mails.slice(since).findLast((m) => m.to === email && pattern.test(m.text));
    if (mail) return mail;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`No email to ${email}`);
}
const codeIn = (mail) => mail.text.match(/\b\d{6}\b/)[0];

/** The application form's options (the Partner terms' version to accept among them) */
const options = async () => data(await call("GET", "/api/v1/apply/options"));

/** An applicant (no login): the code emailed to `email` (POST /apply/start), then POST /apply/verify */
async function applyAs(email, lang = "en") {
  const since = mails.length;
  const { handle } = data(await call("POST", "/api/v1/apply/start", { body: { email, lang } }));
  const mail = await latestMailTo(email, /\b\d{6}\b/, since);
  return data(await call("POST", "/api/v1/apply/verify", { body: { email, code: codeIn(mail), handle } }), 201);
}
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

/** Adds a team member (POST /team: multipart, the member as JSON in `data` and its photo, required) */
const addMember = (token, member) => upload("POST", "/api/v1/team", { token, fields: { data: JSON.stringify(member) }, files: { photo: { body: png(400, 300), type: "image/png", name: "member.png" } } });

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

describe("applying without a login", () => {
  const email = `e2e-${randomUUID().slice(0, 8)}@example.qa`;
  let handle;
  let token;
  let since;

  test("start answers a handle and emails a code", async () => {
    since = mails.length;
    const d = data(await call("POST", "/api/v1/apply/start", { body: { email, lang: "en" } }));
    assert.equal(d.verify, true);
    assert.ok(d.handle.length > 20);
    handle = d.handle;
    await latestMailTo(email, /\b\d{6}\b/, since);
  });

  test("a wrong code or another handle is refused", async () => {
    expectError(await call("POST", "/api/v1/apply/verify", { body: { email, code: "000000", handle } }), 400, "BAD_CODE");
    const mail = await latestMailTo(email, /\b\d{6}\b/, since);
    expectError(await call("POST", "/api/v1/apply/verify", { body: { email, code: codeIn(mail), handle: "x".repeat(43) } }), 400, "BAD_CODE");
  });

  test("the right code opens a new application: a draft, with the confirmed email", async () => {
    const mail = await latestMailTo(email, /\b\d{6}\b/, since);
    const d = data(await call("POST", "/api/v1/apply/verify", { body: { email, code: codeIn(mail), handle } }), 201);
    token = d.token;
    assert.equal(d.expiresIn, 24 * 3600);
    assert.equal(d.application.status, "draft");
    assert.equal(d.application.application.contactEmail, email);
    assert.match(d.application.ref, /^CP-\d{4}-\d{4}$/);
    assert.equal(d.application.login, null);
    expectError(await call("POST", "/api/v1/apply/verify", { body: { email, code: codeIn(mail), handle } }), 400, "BAD_CODE");
  });

  test("the same email opens the same application again, from another device", async () => {
    const first = data(await call("GET", "/api/v1/apply/application", { token }));
    const again = await applyAs(email);
    assert.equal(again.application.ref, first.ref);
  });

  test("the applicant token opens the application only; a login's doesn't open it", async () => {
    expectError(await call("GET", "/api/v1/me", { token }), 401, "TOKEN_INVALID");
    const sidra = await signIn("ops@sidra.qa");
    expectError(await call("GET", "/api/v1/apply/application", { token: sidra }), 401, "TOKEN_INVALID");
    expectError(await call("GET", "/api/v1/apply/application"), 401, "AUTH_REQUIRED");
  });

  test("an applicant has no login, and there's no sign-up", async () => {
    expectError(await call("POST", "/api/v1/auth/login", { body: { email, password: "shine2026" } }), 400, "INVALID_CREDENTIALS");
    assert.equal((await call("POST", "/api/v1/auth/register", { body: { email, password: "shine2026" } })).body.code, "ROUTE_NOT_FOUND");
  });

  test("an email with a login gets an email saying so, not a code", async (t) => {
    const at = mails.length;
    const res = await call("POST", "/api/v1/apply/start", { body: { email: "desk@sidra.qa" } });
    if (res.body.code === "TOO_MANY_ATTEMPTS") return t.skip("5 code requests today for this email: run again tomorrow");
    assert.equal(data(res).verify, true, "the answer is the same");
    await latestMailTo("desk@sidra.qa", /already has a login/, at);
  });
});

describe("an approved company without a login gets its first one (Najma)", () => {
  test("its application on the website emails the link to set the owner's password", async (t) => {
    const email = "hello@najma.qa";
    const password = "najma2026";
    // An earlier run made the login: it signs in, and the website sends no code any more
    const earlier = await call("POST", "/api/v1/auth/login", { body: { email, password } });
    if (earlier.status === 200) {
      assert.equal(earlier.body.data.account.company.nameEn, "Najma Home Services");
      return;
    }
    const start = await call("POST", "/api/v1/apply/start", { body: { email } });
    if (start.body.code === "TOO_MANY_ATTEMPTS") return t.skip("5 code requests today for this email");
    const since = mails.length;
    const mail = await latestMailTo(email, /\b\d{6}\b/);
    const applicant = data(await call("POST", "/api/v1/apply/verify", { body: { email, code: codeIn(mail), handle: start.body.data.handle } }), 201);
    assert.equal(applicant.application.status, "active");
    assert.notEqual(applicant.application.login, "active");
    const sent = data(await call("POST", "/api/v1/apply/welcome", { token: applicant.token }));
    assert.equal(sent.sent, true);
    const token = tokenIn(await latestMailTo(email, /accept-invite\?token=/, since));
    const who = data(await call("GET", `/api/v1/auth/invite?token=${encodeURIComponent(token)}`));
    assert.equal(who.welcome, true);
    assert.equal(who.role, "owner");
    const d = data(await call("POST", "/api/v1/auth/accept-invite", { body: { token, name: "Mona Al Thani", password } }));
    assert.equal(d.account.company.nameEn, "Najma Home Services");
    assert.equal(d.account.visible, true);
    assert.deepEqual(data(await call("POST", "/api/v1/apply/welcome", { token: applicant.token })), { sent: false, login: "active" });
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
    owner = await signIn("ops@sidra.qa");
    manager = await signIn("desk@sidra.qa");
    assert.ok(owner && manager, "Sidra's owner and manager sign in");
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
    expectError(await move({ from: "main", to: "office_cleaning", amount: 25 }, manager), 400, "NOT_ALLOWED"); // the wallet's money: owners and accounts (Mart step 5)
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

describe("the partner program, from the website's application to an active partner", () => {
  const email = `e2e-partner-${randomUUID().slice(0, 8)}@example.qa`;
  const cr = String(Math.floor(100000 + Math.random() * 899999));
  let applicant; // the applicant token (no login before the approval)
  let owner; // the owner's login, made by the approval
  let companyId;
  let crDocument;
  let admin = null;
  const app = async () => data(await call("GET", "/api/v1/apply/application", { token: applicant }));
  // The dashboard's bell (the wallet's notices too; the Team app's leaves them out)
  const inbox = async () => data(await call("GET", "/api/v1/notices", { token: owner, headers: { "X-Client": "dashboard" } })).notices[0];
  const asTeam = async (method, path, body) => data(await team(method, path, { token: admin, body }));

  before(async () => {
    applicant = (await applyAs(email)).token;
    if (ADMIN.password) {
      const res = await team("POST", "/api/v1/auth/login", { body: ADMIN });
      admin = res.body.data?.accessToken ?? null;
    }
  });

  test("the form's lists: the catalogue's categories and areas, and the kit's options (no sign-in)", async () => {
    const o = data(await call("GET", "/api/v1/apply/options"));
    assert.equal(o.categories.length, 11);
    assert.ok(o.categories.some((c) => c.key === "residential_cleaning" && c.nameAr));
    assert.ok(o.areas.some((a) => a.key === "lusail"));
    assert.deepEqual(o.documents.map((d) => d.kind), ["cr", "trade", "profile", "license", "other"], "the trade licence too (Mart step 6)");
    assert.deepEqual(o.documents.filter((d) => d.required).map((d) => d.kind), ["cr", "trade"], "the CR certificate and the trade licence are required");
    assert.equal(o.upload.maxMb, 10);
    // The Partner terms to accept, and their text for the website's page
    assert.equal(o.terms.version >= 1, true);
    const terms = data(await call("GET", "/api/v1/apply/terms"));
    assert.deepEqual([terms.version, terms.titleEn, typeof terms.bodyAr], [o.terms.version, o.terms.titleEn, "string"]);
    assert.match(terms.bodyEn, /trade licence/);
  });

  test("a new application: everything still to fill in", async () => {
    const a = await app();
    assert.equal(a.status, "draft");
    assert.equal(a.editable, true);
    assert.equal(a.canSubmit, true);
    assert.ok(a.gaps.includes("legalName"));
    assert.equal(a.gaps.includes("crNumber"), false, "the CR number is optional");
    assert.ok(["contactQid", "doc_cr", "doc_trade"].every((g) => a.gaps.includes(g)), "the QID, the CR certificate and the trade licence are required");
    assert.equal(a.application.contactEmail, email, "the confirmed email is the contact email");
  });

  test("saving it as it is filled in, checked field by field", async () => {
    expectError(await call("PUT", "/api/v1/apply/application", { token: applicant, body: { categories: ["no_such_category"] } }), 400, "CATEGORY_NOT_FOUND");
    expectError(await call("PUT", "/api/v1/apply/application", { token: applicant, body: { companyType: "llc" } }), 400, "VALIDATION_ERROR");
    expectError(await call("PUT", "/api/v1/apply/application", { token: applicant, body: {} }), 400, "VALIDATION_ERROR");
    expectError(await call("PUT", "/api/v1/apply/application", { token: applicant, body: { contactEmail: "someone@else.qa" } }), 400, "VALIDATION_ERROR");
    const a = data(
      await call("PUT", "/api/v1/apply/application", {
        token: applicant,
        body: {
          legalName: "E2E Shine Services W.L.L.",
          nameEn: "E2E Shine",
          nameAr: "شاين",
          companyType: "wll",
          address: "C Ring Road, Building 5",
          city: "doha",
          contactName: "Aisha Test",
          contactPhone: "+974 5500 1122",
          contactQid: "2876 340",
          categories: ["residential_cleaning", "deep_cleaning"],
          areas: ["lusail", "the_pearl"],
          employees: "11_50",
          hours: { days: "sat_thu", from: "08:00" },
          emergency: "no",
        },
      }),
    );
    assert.equal(a.application.contactPhone, "+97455001122");
    assert.equal(a.application.contactQid, "2876340");
    assert.deepEqual(a.gaps, ["hours", "contactQid", "doc_cr", "doc_trade"], "the closing time is missing, a QID has 11 digits, the two documents to come");
    const b = data(await call("PUT", "/api/v1/apply/application", { token: applicant, body: { hours: { to: "20:00" }, contactQid: "28763400123" } }));
    assert.deepEqual(b.application.hours, { days: "sat_thu", from: "08:00", to: "20:00" }, "hours are filled in bit by bit");
    assert.deepEqual(b.gaps, ["doc_cr", "doc_trade"], "the form is complete without a CR number; the two documents are still to upload");
    const c = data(await call("PUT", "/api/v1/apply/application", { token: applicant, body: { crNumber: "CR-1" } }));
    assert.deepEqual(c.gaps, ["crNumber", "doc_cr", "doc_trade"], "a CR number, when given, is checked");
    assert.deepEqual(data(await call("PUT", "/api/v1/apply/application", { token: applicant, body: { crNumber: cr } })).gaps, ["doc_cr", "doc_trade"]);
  });

  test("documents: the CR certificate and the trade licence required, read by their content, one CR certificate at a time", async () => {
    const txt = { body: Buffer.from("not a document at all, just some text"), type: "application/pdf", name: "fake.pdf" };
    expectError(await upload("POST", "/api/v1/apply/documents", { token: applicant, fields: { kind: "cr" }, files: { file: txt } }), 400, "FILE_NOT_ALLOWED");
    expectError(await upload("POST", "/api/v1/apply/documents", { token: applicant, fields: { kind: "passport" }, files: { file: { body: PDF, type: "application/pdf", name: "x.pdf" } } }), 400, "VALIDATION_ERROR");
    data(await upload("POST", "/api/v1/apply/documents", { token: applicant, fields: { kind: "cr" }, files: { file: { body: PDF, type: "application/pdf", name: "CR old.pdf" } } }), 201);
    crDocument = data(await upload("POST", "/api/v1/apply/documents", { token: applicant, fields: { kind: "cr" }, files: { file: { body: PDF, type: "application/pdf", name: "CR 2026.pdf" } } }), 201);
    const licence = data(await upload("POST", "/api/v1/apply/documents", { token: applicant, fields: { kind: "license" }, files: { file: { body: png(300, 200), type: "image/png", name: "licence.png" } } }), 201);
    const extra = data(await upload("POST", "/api/v1/apply/documents", { token: applicant, fields: { kind: "other" }, files: { file: { body: PDF, type: "application/pdf", name: "extra.pdf" } } }), 201);
    data(await call("DELETE", `/api/v1/apply/documents/${extra.id}`, { token: applicant }));
    const a = await app();
    assert.deepEqual(a.documents.map((d) => [d.kind, d.name]), [["cr", "CR 2026.pdf"], ["license", "licence.png"]], "a new CR certificate replaces the old one");
    assert.ok(licence.id);
    assert.deepEqual(a.gaps, ["doc_trade"], "the trade licence is still missing");
    expectError(await call("POST", "/api/v1/apply/submit", { token: applicant, body: { consent: true, termsVersion: (await options()).terms.version } }), 400, "APPLICATION_INCOMPLETE");
    data(await upload("POST", "/api/v1/apply/documents", { token: applicant, fields: { kind: "trade", expiresOn: "2030-01-31" }, files: { file: { body: PDF, type: "application/pdf", name: "Trade licence.pdf" } } }), 201);
    assert.deepEqual((await app()).gaps, []);
  });

  test("sending it: consent to the Partner terms in force, then locked while Cleany reviews it; the email links to the website", async () => {
    const since = mails.length;
    const { version } = (await options()).terms;
    expectError(await call("POST", "/api/v1/apply/submit", { token: applicant, body: {} }), 400, "CONSENT_REQUIRED");
    expectError(await call("POST", "/api/v1/apply/submit", { token: applicant, body: { consent: true } }), 400, "TERMS_OUTDATED");
    expectError(await call("POST", "/api/v1/apply/submit", { token: applicant, body: { consent: true, termsVersion: version + 1 } }), 400, "TERMS_OUTDATED");
    const a = data(await call("POST", "/api/v1/apply/submit", { token: applicant, body: { consent: true, termsVersion: version } }));
    assert.equal(a.status, "submitted");
    assert.equal(a.editable, false);
    assert.ok(a.submittedAt);
    expectError(await call("POST", "/api/v1/apply/submit", { token: applicant, body: { consent: true, termsVersion: version } }), 400, "WRONG_STEP");
    expectError(await call("PUT", "/api/v1/apply/application", { token: applicant, body: { nameEn: "Changed" } }), 400, "APPLICATION_LOCKED");
    expectError(await upload("POST", "/api/v1/apply/documents", { token: applicant, fields: { kind: "other" }, files: { file: { body: PDF, type: "application/pdf", name: "late.pdf" } } }), 400, "APPLICATION_LOCKED");
    const mail = await latestMailTo(email, /Application received/, since);
    assert.match(mail.text, /\/en\/partner/, "its button opens the application on the website");
    expectError(await call("POST", "/api/v1/apply/welcome", { token: applicant }), 400, "WRONG_STEP");
  });

  test("Cleany asks for more information; the applicant answers on the website with a document", async (t) => {
    if (!admin) return t.skip("set DASHBOARD_API_URL, ADMIN_EMAIL and ADMIN_PASSWORD to test the team's side");
    const list = await asTeam("GET", `/api/v1/applications?tab=waiting&q=${encodeURIComponent((await app()).ref)}`);
    const row = list.applications.find((x) => x.contactEmail === email);
    assert.ok(row && row.waitingFor === "cleany");
    companyId = row.id;
    assert.equal((await asTeam("GET", `/api/v1/companies/${companyId}`)).company.termsVersion, (await options()).terms.version, "the Partner terms' version accepted");
    await asTeam("POST", `/api/v1/companies/${companyId}/review`);
    await asTeam("POST", `/api/v1/companies/${companyId}/notes`, { text: "Checked the CR online (e2e)." });
    const since = mails.length;
    const asked = await asTeam("POST", `/api/v1/companies/${companyId}/request-info`, { message: "Please add your municipality licence." });
    assert.equal(asked.company.partnerStatus, "info_required");
    const mail = await latestMailTo(email, /Please add your municipality licence\./, since);
    assert.match(mail.text, /\/en\/partner/, "the reply is on the website");
    const a = await app();
    assert.equal(a.request.message, "Please add your municipality licence.");
    assert.equal(a.editable, true, "the applicant can change the application when asked");
    const doc = data(await upload("POST", "/api/v1/apply/documents", { token: applicant, fields: { kind: "other" }, files: { file: { body: PDF, type: "application/pdf", name: "Municipality licence.pdf" } } }), 201);
    const replied = data(await call("POST", "/api/v1/apply/reply", { token: applicant, body: { message: "Here it is.", documentIds: [doc.id] } }));
    assert.equal(replied.status, "under_review");
    const timeline = (await asTeam("GET", `/api/v1/companies/${companyId}/timeline`)).events;
    assert.ok(timeline.some((e) => e.kind === "note" && e.internal));
    const reply = timeline.find((e) => e.kind === "info_replied");
    assert.equal(reply.data.documents[0].name, "Municipality licence.pdf");
    assert.equal(reply.actor.name, "Aisha Test", "the applicant, by the contact person's name");
    // The team opens the documents
    const file = await fetch(`${DASHBOARD_API_URL}/api/v1/files/${doc.id}`, { headers: { Authorization: `Bearer ${admin}` } });
    assert.equal(file.status, 200);
    assert.equal(file.headers.get("content-type"), "application/pdf");
  });

  test("approved: the owner's login comes with the welcome email, and signs in", async (t) => {
    if (!admin) return t.skip("needs the team");
    const since = mails.length;
    const approved = await asTeam("POST", `/api/v1/companies/${companyId}/approve`, { message: "Welcome aboard." });
    assert.equal(approved.company.partnerStatus, "approved");
    assert.equal(approved.checklist.documents, true);
    const mail = await latestMailTo(email, /accept-invite\?token=/, since);
    assert.match(mail.text, /Welcome aboard\./, "the team's message is in it");
    const token = tokenIn(mail);
    assert.equal((await app()).login, "invited");
    const who = data(await call("GET", `/api/v1/auth/invite?token=${encodeURIComponent(token)}`));
    assert.deepEqual([who.welcome, who.role, who.email, who.name], [true, "owner", email, "Aisha Test"]);
    // The website sends the link again (the first one stops)
    const again = data(await call("POST", "/api/v1/apply/welcome", { token: applicant }));
    assert.equal(again.sent, true);
    const fresh = tokenIn(await latestMailTo(email, /accept-invite\?token=/, since + 1));
    assert.notEqual(fresh, token);
    expectError(await call("GET", `/api/v1/auth/invite?token=${encodeURIComponent(token)}`), 200, "BAD_LINK");
    const signedIn = data(await call("POST", "/api/v1/auth/accept-invite", { body: { token: fresh, name: "Aisha Test", password: "shine2026" } }));
    owner = signedIn.accessToken;
    assert.equal(signedIn.account.user.role, "owner");
    assert.equal(signedIn.account.company.partnerStatus, "approved");
    assert.equal((await app()).login, "active");
    assert.equal((await inbox()).kind, "approved");
    data(await call("POST", "/api/v1/auth/login", { body: { email, password: "shine2026" } }));
    // Its documents, read with its login; another company can't
    const res = await fetch(`${API_URL}/api/v1/files/${crDocument.id}`, { headers: { Authorization: `Bearer ${owner}` } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "application/pdf");
    const sidra = await signIn("ops@sidra.qa");
    expectError(await call("GET", `/api/v1/files/${crDocument.id}`, { token: sidra }), 200, "FILE_NOT_FOUND");
    // Its application, as it was sent; services wait for the verified agreement
    assert.equal(data(await call("GET", "/api/v1/application", { token: owner })).application.contactQid, "28763400123");
    expectError(await call("POST", "/api/v1/services", { token: owner, body: { typeKey: "res_regular", priceType: "hourly", price: 40 } }), 400, "SERVICES_NOT_YET");
    const me = data(await call("GET", "/api/v1/me", { token: owner }));
    assert.equal(me.checklist.applied, true);
  });

  test("approved: bank transfers open, and the team confirms or rejects them", async (t) => {
    if (!admin) return t.skip("needs the team");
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
    const teamApp = data(await call("GET", "/api/v1/notices", { token: owner }));
    assert.ok(!teamApp.notices.some((n) => n.kind === "transfer_received"), "the Team app's bell has no wallet notices");
    const [inApp, inDashboard] = [data(await call("GET", "/api/v1/me", { token: owner })), data(await call("GET", "/api/v1/me", { token: owner, headers: { "X-Client": "dashboard" } }))];
    assert.ok(inDashboard.unreadNotices > inApp.unreadNotices, "the dashboard counts them unread");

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
    expectError(await call("GET", "/api/v1/agreement/pdf", { token: owner }), 200, "AGREEMENT_NOT_SIGNED");
    const beforeSign = mails.length;
    const signed = data(await call("POST", "/api/v1/agreement/sign", { token: owner, body: sign }));
    assert.equal(signed.agreement.status, "signed");
    assert.equal(signed.partnerStatus, "contract_submitted");
    assert.ok(signed.agreement.signature?.id);
    assert.equal(signed.agreement.details.iban, "QA78 QNBA 0000 0000 0123 4567 8901 2");
    expectError(await call("POST", "/api/v1/agreement/sign", { token: owner, body: sign }), 400, "AGREEMENT_NOT_FOUND");

    // Its copy of what it signed: in its bell, emailed as a PDF, and downloaded by the company and by the team
    const thanks = await latestMailTo(email, /Thank you for signing/, beforeSign, 900);
    assert.equal(thanks.attachments?.length, 1, "the signed copy goes with the email");
    assert.equal(thanks.attachments[0].pdf, true);
    assert.match(thanks.attachments[0].filename, /^Cleany-Partnership-Agreement-CP-\d{4}-\d{4}\.pdf$/);
    assert.equal((await inbox()).kind, "agreement_signed");
    const pdf = await fetch(`${API_URL}/api/v1/agreement/pdf`, { headers: { Authorization: `Bearer ${owner}` } });
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get("content-type"), "application/pdf");
    assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString("latin1"), "%PDF-");
    const teamPdf = await fetch(`${DASHBOARD_API_URL}/api/v1/companies/${companyId}/agreement/pdf`, { headers: { Authorization: `Bearer ${admin}` } });
    assert.equal(teamPdf.status, 200);
    assert.match(teamPdf.headers.get("content-disposition") ?? "", /Cleany-Partnership-Agreement-CP-\d{4}-\d{4}\.pdf/);
    const sidraPdf = await signIn("ops@sidra.qa");
    // Another company can't download it
    expectError(await call("GET", `/api/v1/agreement/pdf?id=${signed.agreement.id}`, { token: sidraPdf }), 200, "AGREEMENT_NOT_SIGNED");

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
    const beforeVerify = mails.length;
    const verified = await asTeam("POST", `/api/v1/companies/${companyId}/agreement/verify`, { checks: { details: true, bank: true, signature: true } });
    // The verified copy, countersigned by Cleany, goes with the email
    const verifiedMail = await latestMailTo(email, /Your agreement is verified/, beforeVerify, 900);
    assert.equal(verifiedMail.attachments?.length, 1);
    assert.match(verifiedMail.attachments[0].filename, /-verified\.pdf$/);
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

  test("colleagues: the owner invites a manager, who accepts and signs in", async (t) => {
    if (!admin) return t.skip("needs the team (the owner's login comes with the approval)");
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
    expectError(await call("POST", "/api/v1/wallets/transfers", { token: manager, body: {} }), 400, "NOT_ALLOWED");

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

describe("declined: its logins stop, and it applies again on the website", () => {
  const email = `e2e-declined-${randomUUID().slice(0, 8)}@example.qa`;
  let admin = null;
  let applicant;
  let companyId;

  before(async () => {
    if (!ADMIN.password) return;
    admin = (await team("POST", "/api/v1/auth/login", { body: ADMIN })).body.data?.accessToken ?? null;
  });

  test("a company declined after its approval can't sign in; its email opens the application again", async (t) => {
    if (!admin) return t.skip("needs the team");
    applicant = (await applyAs(email, "ar")).token;
    data(
      await call("PUT", "/api/v1/apply/application", {
        token: applicant,
        body: {
          legalName: "E2E Declined W.L.L.",
          nameEn: "E2E Declined",
          companyType: "wll",
          address: "Salwa Road",
          city: "doha",
          contactName: "Omar Test",
          contactPhone: "+974 5500 3344",
          contactQid: "28763400456",
          categories: ["plumbing"],
          areas: ["al_waab"],
          employees: "1_10",
          hours: { days: "sun_thu", from: "08:00", to: "17:00" },
          emergency: "no",
        },
      }),
    );
    for (const kind of ["cr", "trade"]) {
      data(await upload("POST", "/api/v1/apply/documents", { token: applicant, fields: { kind, expiresOn: "2030-01-31" }, files: { file: { body: PDF, type: "application/pdf", name: `${kind}.pdf` } } }), 201);
    }
    const sent = data(await call("POST", "/api/v1/apply/submit", { token: applicant, body: { consent: true, termsVersion: (await options()).terms.version } }));
    companyId = (await team("GET", `/api/v1/applications?tab=waiting&q=${encodeURIComponent(sent.ref)}`, { token: admin })).body.data.applications[0].id;
    let since = mails.length;
    await team("POST", `/api/v1/companies/${companyId}/approve`, { token: admin, body: {} });
    const token = tokenIn(await latestMailTo(email, /accept-invite\?token=/, since));
    const login = data(await call("POST", "/api/v1/auth/accept-invite", { body: { token, name: "Omar Test", password: "omar2026x" } }));

    since = mails.length;
    const declined = await team("POST", `/api/v1/companies/${companyId}/decline`, { token: admin, body: { message: "Not in our areas yet." } });
    assert.equal(declined.body.data.company.partnerStatus, "declined");
    const mail = await latestMailTo(email, /Not in our areas yet\./, since);
    assert.match(mail.text, /\/ar\/partner/, "the email opens the website, in the company's language");
    expectError(await call("GET", "/api/v1/me", { token: login.accessToken }), 401, "SESSION_ENDED");
    expectError(await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: login.refreshToken } }), 401, "SESSION_ENDED");
    expectError(await call("POST", "/api/v1/auth/login", { body: { email, password: "omar2026x" } }), 400, "COMPANY_DECLINED");

    // The website: the same email opens the declined application, to change it and send it again
    const again = await applyAs(email);
    assert.equal(again.application.status, "declined");
    assert.equal(again.application.declined.message, "Not in our areas yet.");
    assert.equal(again.application.editable, true);
    const resent = data(await call("POST", "/api/v1/apply/submit", { token: again.token, body: { consent: true, termsVersion: (await options()).terms.version } }));
    assert.equal(resent.status, "submitted");
    const events = (await team("GET", `/api/v1/companies/${companyId}/timeline`, { token: admin })).body.data.events;
    assert.equal(events[0].kind, "reapplied");
  });
});

describe("Cleany adds companies, and changes a contact email", () => {
  const tag = randomUUID().slice(0, 8);
  let admin = null;
  // The company added directly: its owner's email and password
  let direct = { id: null, email: `e2e-direct-${tag}@example.qa`, password: "direct2026" };

  before(async () => {
    if (!ADMIN.password) return;
    admin = (await team("POST", "/api/v1/auth/login", { body: ADMIN })).body.data?.accessToken ?? null;
  });

  test("invited: the email opens the partner page with the address filled in, and applying opens that company", async (t) => {
    if (!admin) return t.skip("needs the team");
    const email = `e2e-invited-${tag}@example.qa`;
    let since = mails.length;
    const added = data(
      await team("POST", "/api/v1/companies", { token: admin, body: { mode: "invite", email, legalName: "E2E Invited W.L.L.", contactName: "Noor Test", lang: "en", message: "We'd love to have you." } }),
      201,
    );
    assert.equal(added.company.partnerStatus, "draft");
    assert.equal(added.company.source, "dashboard");
    assert.equal(added.invited, true);
    const mail = await latestMailTo(email, /\/en\/partner\?email=/, since);
    assert.match(mail.text, /We'd love to have you\./, "the team's message is in it");
    // Waiting for the company, in Applications
    const listed = (await team("GET", `/api/v1/applications?tab=company&q=${encodeURIComponent(email)}`, { token: admin })).body.data.applications;
    assert.equal(listed[0]?.id, added.company.id);
    assert.equal(listed[0].invited, true);
    // Sent again
    since = mails.length;
    data(await team("POST", `/api/v1/companies/${added.company.id}/invite`, { token: admin, body: {} }));
    await latestMailTo(email, /partner\?email=/, since);
    // The website: that email opens the company Cleany started, its details filled in
    const opened = await applyAs(email);
    assert.equal(opened.application.ref, added.company.ref);
    assert.equal(opened.application.application.legalName, "E2E Invited W.L.L.");
    assert.equal(opened.application.status, "draft");
    // It fills in its application from there
    data(await call("PUT", "/api/v1/apply/application", { token: opened.token, body: { nameEn: "E2E Invited" } }));
    // An email another company uses can't be invited (its contact, or a login)
    expectError(await team("POST", "/api/v1/companies", { token: admin, body: { mode: "invite", email } }), 400, "EMAIL_IN_USE");
    expectError(await team("POST", "/api/v1/companies", { token: admin, body: { mode: "invite", email: "ops@sidra.qa" } }), 400, "EMAIL_IN_USE");
  });

  test("added directly: approved at once, its owner sets a password and signs in", async (t) => {
    if (!admin) return t.skip("needs the team");
    const fields = {
      mode: "direct",
      lang: "ar",
      legalName: "E2E Direct Services W.L.L.",
      nameEn: "E2E Direct",
      nameAr: "إي تو إي دايركت",
      companyType: "wll",
      address: "Al Waab Street, Building 9",
      city: "doha",
      contactName: "Huda Test",
      contactPhone: "+974 5500 7788",
      contactEmail: direct.email,
      categories: ["plumbing"],
      areas: ["al_waab"],
      employees: "11_50",
      hours: { days: "sun_thu", from: "08:00", to: "18:00" },
      emergency: "no",
      message: "Glad to work with you.",
    };
    expectError(await team("POST", "/api/v1/companies", { token: admin, body: { ...fields, emergency: null } }), 400, "APPLICATION_INCOMPLETE");
    expectError(await team("POST", "/api/v1/companies", { token: admin, body: { ...fields, areas: ["nowhere"] } }), 400, "AREA_NOT_FOUND");
    const since = mails.length;
    const added = data(await team("POST", "/api/v1/companies", { token: admin, body: fields }), 201);
    direct.id = added.company.id;
    assert.equal(added.company.partnerStatus, "approved");
    assert.equal(added.company.source, "dashboard");
    assert.equal(added.can.sendAgreement, true, "the agreement comes next");
    assert.equal(added.logins[0].status, "invited");
    const welcome = await latestMailTo(direct.email, /accept-invite\?token=/, since);
    assert.match(welcome.text, /Glad to work with you\./);
    assert.match(welcome.text, /\/ar\/company\/accept-invite/, "in the company's language first");
    const signedIn = data(await call("POST", "/api/v1/auth/accept-invite", { body: { token: tokenIn(welcome), name: "Huda Test", password: direct.password } }));
    assert.equal(signedIn.account.user.role, "owner");
    assert.equal(signedIn.account.company.partnerStatus, "approved");
    const events = (await team("GET", `/api/v1/companies/${direct.id}/timeline`, { token: admin })).body.data.events.map((e) => e.kind);
    assert.ok(events.includes("added_by_cleany") && events.includes("approved"));
    expectError(await team("POST", "/api/v1/companies", { token: admin, body: fields }), 400, "EMAIL_IN_USE");
  });

  test("contact email: the new address confirms it, the owner's login follows, the old address is told", async (t) => {
    if (!admin || !direct.id) return t.skip("needs the team and the company added directly");
    const next = `e2e-moved-${tag}@example.qa`;
    const ask = (body) => team("POST", `/api/v1/companies/${direct.id}/contact-email`, { token: admin, body });
    const confirm = (token) => call("POST", "/api/v1/auth/confirm-email", { body: { token } });
    expectError(await ask({ email: direct.email }), 400, "EMAIL_SAME");
    expectError(await ask({ email: "ops@sidra.qa" }), 400, "EMAIL_IN_USE");

    let since = mails.length;
    const asked = data(await ask({ email: next, reason: "Huda's new address" }));
    assert.equal(asked.emailChange.email, next);
    const first = tokenIn(await latestMailTo(next, /company\/confirm-email\?token=/, since));
    // Nothing changes before it's confirmed
    data(await call("POST", "/api/v1/auth/login", { body: { email: direct.email, password: direct.password } }));
    // Asking again replaces the link; cancelling stops it
    since = mails.length;
    data(await ask({ email: next }));
    const second = tokenIn(await latestMailTo(next, /company\/confirm-email\?token=/, since));
    expectError(await confirm(first), 400, "BAD_LINK");
    const cancelled = data(await team("DELETE", `/api/v1/companies/${direct.id}/contact-email`, { token: admin }));
    assert.equal(cancelled.emailChange, null);
    expectError(await confirm(second), 400, "BAD_LINK");
    expectError(await team("DELETE", `/api/v1/companies/${direct.id}/contact-email`, { token: admin }), 400, "NO_EMAIL_CHANGE");

    since = mails.length;
    data(await ask({ email: next }));
    const third = tokenIn(await latestMailTo(next, /company\/confirm-email\?token=/, since));
    const done = data(await confirm(third));
    assert.deepEqual([done.email, done.applying], [next, false]);
    expectError(await confirm(third), 400, "BAD_LINK");
    await latestMailTo(direct.email, /was changed/, since);
    // The owner signs in with the new address; the old one no longer works
    data(await call("POST", "/api/v1/auth/login", { body: { email: next, password: direct.password } }));
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: direct.email, password: direct.password } }), 400, "INVALID_CREDENTIALS");
    const page = (await team("GET", `/api/v1/companies/${direct.id}`, { token: admin })).body.data;
    assert.equal(page.application.fields.contactEmail, next);
    assert.equal(page.logins[0].email, next);
    assert.equal(page.emailChange, null);
    // The company sees the change, not the team's steps before it
    const owner = data(await call("POST", "/api/v1/auth/login", { body: { email: next, password: direct.password } })).accessToken;
    const kinds = data(await call("GET", "/api/v1/timeline", { token: owner })).events.map((e) => e.kind);
    assert.ok(kinds.includes("contact_email_changed"));
    assert.ok(!kinds.includes("email_change_requested"), "the team's own steps stay with the team");
    direct.email = next;
  });
});

describe("the company's team and schedule", () => {
  // Sidra's demo team: Maria and Joy Sat–Thu 08:00–17:00, Grace Sun–Thu 12:00–20:00
  let sidra, manager, id;
  before(async () => {
    sidra = await signIn("ops@sidra.qa");
    manager = await signIn("desk@sidra.qa");
  });

  test("its team, and the services of its categories to train for", async () => {
    const team = data(await call("GET", "/api/v1/team", { token: sidra }));
    assert.deepEqual(team.members.map((m) => m.name).sort(), ["Grace Wanjiru", "Joy Mendoza", "Maria Santos"]);
    assert.ok(team.services.some((s) => s.key === "res_regular"));
    assert.ok(!team.services.some((s) => s.categoryKey === "plumbing"), "only its categories");
  });

  test("a manager adds a member, changes them, and can't train them for another category", async () => {
    const token = manager ?? sidra;
    const lina = { name: "Lina Test", nameAr: "لينا", skills: ["res_regular"], shift: { days: ["fri"], from: "13:00", to: "20:00" }, qatarSince: 2019, lastJob: "Housekeeper, Hilton Doha" };
    // A new member comes with their photo (25 November 2026)
    expectError(await call("POST", "/api/v1/team", { token, body: lina }), 400, "MEMBER_PHOTO_REQUIRED");
    expectError(await upload("POST", "/api/v1/team", { token, fields: { data: JSON.stringify(lina) } }), 400, "MEMBER_PHOTO_REQUIRED");
    expectError(await addMember(token, { ...lina, qatarSince: new Date().getFullYear() + 1 }), 400, "VALIDATION_ERROR");
    const m = data(await addMember(token, lina), 201);
    id = m.id;
    assert.deepEqual([m.qatarSince, m.lastJob, typeof m.photo?.url], [2019, "Housekeeper, Hilton Doha", "string"]);
    const shown = await fetch(`${API_URL}${m.photo.url}`, { headers: { Authorization: `Bearer ${token}` } });
    assert.deepEqual([shown.status, shown.headers.get("content-type")], [200, "image/webp"], "square WebP, private");
    // Changed or removed later, at once
    const again = data(await upload("POST", `/api/v1/team/${id}/photo`, { token, files: { photo: { body: png(300, 300), type: "image/png", name: "new.png" } } }));
    assert.notEqual(again.photo.url, m.photo.url, "a new photo, a new address");
    assert.equal(data(await call("DELETE", `/api/v1/team/${id}/photo`, { token })).photo, null);
    expectError(await call("DELETE", `/api/v1/team/${id}/photo`, { token }), 400, "PICTURE_NOT_FOUND");
    data(await upload("POST", `/api/v1/team/${id}/photo`, { token, files: { photo: { body: png(300, 300), type: "image/png", name: "back.png" } } }));
    assert.deepEqual(data(await call("PATCH", `/api/v1/team/${id}`, { token, body: { qatarSince: null, lastJob: "" } })).qatarSince, null);
    expectError(await addMember(token, { name: "X", skills: ["plumb_leak"], shift: { days: ["sun"], from: "08:00", to: "12:00" } }), 400, "SKILL_NOT_OFFERED");
    const changed = data(await call("PATCH", `/api/v1/team/${id}`, { token, body: { skills: ["res_regular", "deep_home"] } }));
    assert.deepEqual(changed.skills, ["res_regular", "deep_home"]);
  });

  test("the schedule: shifts, off days and days off, day by day; who's free", async () => {
    // The next Friday: only the new member works
    const d = new Date(Date.now() + 2 * 86400_000);
    while (d.getUTCDay() !== 5) d.setUTCDate(d.getUTCDate() + 1);
    const friday = d.toISOString().slice(0, 10);
    const week = data(await call("GET", `/api/v1/schedule?from=${friday}&days=2`, { token: sidra }));
    assert.deepEqual(week.days, [friday, new Date(Date.parse(friday) + 86400_000).toISOString().slice(0, 10)]);
    const lina = week.members.find((m) => m.id === id);
    assert.deepEqual(lina.days[0].shift, { from: "13:00", to: "20:00", special: false });
    assert.equal(week.members.find((m) => m.name === "Maria Santos").days[0].shift, "off");
    const free = data(await call("GET", `/api/v1/team/free?start=${friday}T11:00:00Z&end=${friday}T13:00:00Z&types=deep_home`, { token: sidra }));
    assert.deepEqual(free.members.map((m) => m.id), [id], "14:00–16:00 in Qatar on a Friday");
    // A day off takes them out
    data(await call("PATCH", `/api/v1/team/${id}`, { token: sidra, body: { daysOff: [friday] } }));
    const off = data(await call("GET", `/api/v1/schedule?from=${friday}&days=1`, { token: sidra }));
    assert.equal(off.members.find((m) => m.id === id).days[0].shift, "day_off");
    assert.deepEqual(data(await call("GET", `/api/v1/team/free?start=${friday}T11:00:00Z&end=${friday}T13:00:00Z`, { token: sidra })).members, []);
  });

  test("another company can't reach its team; removed", async () => {
    const najma = await signIn("team@najma.qa");
    if (najma) expectError(await call("PATCH", `/api/v1/team/${id}`, { token: najma, body: { name: "Hacked" } }), 400, "STAFF_NOT_FOUND");
    data(await call("DELETE", `/api/v1/team/${id}`, { token: sidra }));
    assert.ok(!data(await call("GET", "/api/v1/team", { token: sidra })).members.some((m) => m.id === id));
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

describe("the wallet's history and receipts (Sidra)", () => {
  test("month by month, filtered, with a printable receipt for a successful row", async () => {
    const sidra = await signIn("ops@sidra.qa");
    const h = data(await call("GET", "/api/v1/wallets/history?pageSize=50", { token: sidra }));
    assert.ok(h.months.length >= 1 && h.items.length >= 1);
    for (const m of h.months) assert.match(m.month, /^\d{4}-\d{2}$/);
    const deposits = data(await call("GET", "/api/v1/wallets/history?kind=deposit", { token: sidra }));
    assert.ok(deposits.items.every((r) => r.kind === "deposit"));
    const main = data(await call("GET", "/api/v1/wallets/history?wallet=main", { token: sidra }));
    assert.ok(main.items.every((r) => r.wallet === null));
    const done = h.items.find((r) => r.receipt);
    const res = await fetch(`${API_URL}/api/v1/wallets/history/${done.id}/receipt`, { headers: { Authorization: `Bearer ${sidra}` } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/html/);
    assert.match(await res.text(), new RegExp(done.ref));
    expectError(await call("GET", "/api/v1/wallets/history/00000000-0000-4000-8000-000000000000/receipt", { token: sidra }), 200, "TX_NOT_FOUND");
    expectError(await call("GET", "/api/v1/wallets/history?month=2026-13", { token: sidra }), 200, "VALIDATION_ERROR");
  });
});

describe("[m1] Cleany Mart: a new partner shop in setup, its branches and own categories, kept to its company", () => {
  test("the company sees what's missing, adds branches (one main) and subcategories, can't reach another company's; Cleany can't make it active before it's ready", async (t) => {
    if (!ADMIN.password) return t.skip("set DASHBOARD_API_URL, ADMIN_EMAIL and ADMIN_PASSWORD to add the shop");
    const admin = data(await team("POST", "/api/v1/auth/login", { body: ADMIN })).accessToken;
    const marjanId = "5a1d0000-0000-4000-8000-000000000002";
    const key = `e2e-m1-${Date.now().toString(36)}`;
    data(await team("POST", "/api/v1/shop/stores", { token: admin, body: { key, companyId: marjanId, nameEn: "E2E Marjan Shop" } }), 201);
    const marjan = await signIn("hello@marjan.qa");
    const sidra = await signIn("ops@sidra.qa");
    try {
      const mine = data(await call("GET", "/api/v1/shop/stores", { token: marjan })).find((s) => s.key === key);
      assert.deepEqual([mine.status, mine.live], ["setup", false]);
      assert.ok(["company", "branch", "products", "logo"].every((k) => mine.readiness.missing.includes(k)), "Marjan isn't onboarded yet, and the shop is empty");
      // Branches: checked, the first is the main one, one main at a time
      expectError(await call("POST", "/api/v1/shop/branches", { token: marjan, body: { store: key, nameEn: "X", location: { lat: 40.7, lng: -74 } } }), 400, "VALIDATION_ERROR");
      expectError(await call("POST", "/api/v1/shop/branches", { token: marjan, body: { store: key, nameEn: "X", phone: "123" } }), 400, "VALIDATION_ERROR");
      expectError(await call("POST", "/api/v1/shop/branches", { token: marjan, body: { store: key, nameEn: "X", zones: ["atlantis"] } }), 400, "AREA_NOT_FOUND");
      expectError(await call("POST", "/api/v1/shop/branches", { token: marjan, body: { store: "sidra-mart", nameEn: "X" } }), 400, "STORE_NOT_FOUND");
      const a = data(await call("POST", "/api/v1/shop/branches", { token: marjan, body: { store: key, nameEn: "Old Airport", nameAr: "المطار القديم", area: "old_airport", location: { lat: 25.25, lng: 51.55 }, phone: "+974 4455 6677", zones: ["old_airport", "al_wakrah"], prepMinutes: 25 } }), 201);
      assert.deepEqual([a.main, a.phone, a.location, a.prepMinutes], [true, "+97444556677", { lat: 25.25, lng: 51.55 }, 25]);
      const b = data(await call("POST", "/api/v1/shop/branches", { token: marjan, body: { store: key, nameEn: "Al Wakrah", opensAt: "09:00", closesAt: "21:00" } }), 201);
      assert.equal(b.main, false);
      data(await call("PATCH", `/api/v1/shop/branches/${b.id}`, { token: marjan, body: { main: true } }));
      const list = data(await call("GET", `/api/v1/shop/branches?store=${key}`, { token: marjan }));
      assert.deepEqual(list.map((x) => [x.id, x.main]), [[b.id, true], [a.id, false]], "the main one first");
      // Another company's branch and shop stay out of reach
      const [theirs] = data(await call("GET", "/api/v1/shop/branches?store=sidra-mart", { token: sidra }));
      expectError(await call("PATCH", `/api/v1/shop/branches/${theirs.id}`, { token: marjan, body: { nameEn: "Mine now" } }), 400, "BRANCH_NOT_FOUND");
      expectError(await call("DELETE", `/api/v1/shop/branches/${theirs.id}`, { token: marjan }), 400, "BRANCH_NOT_FOUND");
      expectError(await call("GET", "/api/v1/shop/branches?store=sidra-mart", { token: marjan }), 200, "STORE_NOT_FOUND");
      expectError(await call("PATCH", `/api/v1/shop/branches/${a.id}`, { token: sidra, body: { nameEn: "Mine now" } }), 400, "BRANCH_NOT_FOUND");
      // Its own categories (Mart step 3): a new shop has none; the company adds them (the key from the name), in its order
      assert.deepEqual(data(await call("GET", `/api/v1/shop/categories?store=${key}`, { token: marjan })), []);
      const tools = data(await call("POST", "/api/v1/shop/categories", { token: marjan, body: { store: key, nameEn: "Mops & Brushes", nameAr: "ممسحات وفرش", icon: "brush" } }), 201);
      const bath = data(await call("POST", "/api/v1/shop/categories", { token: marjan, body: { store: key, key: "bath", nameEn: "Bathroom" } }), 201);
      assert.deepEqual([tools.key, tools.store, tools.nameAr, tools.sortOrder, bath.key, bath.sortOrder], ["mops_brushes", key, "ممسحات وفرش", 1, "bath", 2]);
      expectError(await call("POST", "/api/v1/shop/categories", { token: marjan, body: { store: key, key: "bath", nameEn: "Again" } }), 400, "CATEGORY_KEY_TAKEN");
      expectError(await call("POST", "/api/v1/shop/categories", { token: marjan, body: { store: "sidra-mart", nameEn: "X" } }), 400, "STORE_NOT_FOUND");
      const [sidraCat] = data(await call("GET", "/api/v1/shop/categories?store=sidra-mart", { token: sidra }));
      expectError(await call("PATCH", `/api/v1/shop/categories/${sidraCat.id}`, { token: marjan, body: { nameEn: "Mine" } }), 400, "SHOP_CATEGORY_NOT_FOUND");
      expectError(await call("DELETE", `/api/v1/shop/categories/${sidraCat.id}`, { token: marjan }), 400, "SHOP_CATEGORY_NOT_FOUND");
      // A photo for the app's tile
      let tile = data(await upload("POST", `/api/v1/shop/categories/${tools.id}/photo`, { token: marjan, files: { file: { body: png(320, 320), type: "image/png", name: "c.png" } } }));
      assert.ok(tile.photo?.medium);
      tile = data(await call("DELETE", `/api/v1/shop/categories/${tools.id}/photo`, { token: marjan }));
      assert.equal(tile.photo, null);
      // Subcategories under them; a product's category is one of its shop's, its subcategory one in it
      const sub = data(await call("POST", "/api/v1/shop/subcategories", { token: marjan, body: { store: key, category: tools.key, nameEn: "Mops", nameAr: "ممسحات" } }), 201);
      const other = data(await call("POST", "/api/v1/shop/subcategories", { token: marjan, body: { store: key, category: bath.key, nameEn: "Tiles" } }), 201);
      expectError(await call("POST", "/api/v1/shop/subcategories", { token: marjan, body: { store: key, category: "cleaning_tools", nameEn: "X" } }), 400, "SHOP_CATEGORY_NOT_FOUND");
      expectError(await call("POST", "/api/v1/shop/products", { token: marjan, body: { store: key, category: "cleaning_tools", nameEn: "E2E Mop", price: 25 } }), 400, "SHOP_CATEGORY_NOT_FOUND");
      expectError(await call("POST", "/api/v1/shop/products", { token: marjan, body: { store: key, category: tools.key, subcategory: other.id, nameEn: "E2E Mop", price: 25 } }), 400, "SUBCATEGORY_NOT_FOUND");
      const mop = data(await call("POST", "/api/v1/shop/products", { token: marjan, body: { store: key, category: tools.key, subcategory: sub.id, nameEn: "E2E Mop", price: 25, stock: 4 } }), 201);
      assert.deepEqual([mop.category.key, mop.category.nameEn, mop.subcategory], [tools.key, "Mops & Brushes", { id: sub.id, nameEn: "Mops", nameAr: "ممسحات" }]);
      // A new order; one with products in it can't go (switch it off instead); an empty one goes, with its subcategories
      const ordered = data(await call("PUT", "/api/v1/shop/categories/order", { token: marjan, body: { store: key, ids: [bath.id, tools.id] } }));
      assert.deepEqual(ordered.map((c) => [c.key, c.sortOrder, c.allProducts, c.subcategories.length]), [["bath", 1, 0, 1], ["mops_brushes", 2, 1, 1]]);
      expectError(await call("DELETE", `/api/v1/shop/categories/${tools.id}`, { token: marjan }), 400, "CATEGORY_IN_USE");
      assert.equal(data(await call("PATCH", `/api/v1/shop/categories/${tools.id}`, { token: marjan, body: { active: false } })).active, false);
      data(await call("PATCH", `/api/v1/shop/categories/${tools.id}`, { token: marjan, body: { active: true } }));
      data(await call("DELETE", `/api/v1/shop/categories/${bath.id}`, { token: marjan }));
      assert.deepEqual(data(await call("GET", `/api/v1/shop/categories?store=${key}`, { token: marjan })).map((c) => c.key), ["mops_brushes"]);
      expectError(await call("PATCH", `/api/v1/shop/subcategories/${other.id}`, { token: marjan, body: { nameEn: "Back" } }), 400, "SUBCATEGORY_NOT_FOUND");
      expectError(await call("PATCH", `/api/v1/shop/subcategories/${sub.id}`, { token: sidra, body: { nameEn: "Mine" } }), 400, "SUBCATEGORY_NOT_FOUND");
      // A count from the stock as it is now
      assert.equal(data(await call("POST", `/api/v1/shop/products/${mop.id}/stock`, { token: marjan, body: { reason: "count", qty: 7 } })).stock, 7);
      expectError(await call("POST", `/api/v1/shop/products/${mop.id}/stock`, { token: marjan, body: { reason: "count", qty: 7 } }), 400, "NO_CHANGE");
      // Cleany can't make it active yet (Marjan isn't onboarded, no logo, the Cleany Mart annex not signed); suspending it tells the company why
      const early = await team("PATCH", `/api/v1/shop/stores/${key}`, { token: admin, body: { status: "active" } });
      expectError(early, 400, "STORE_NOT_READY");
      assert.deepEqual(early.body.details.missing.sort(), ["annex", "company", "logo"]);
      data(await team("PATCH", `/api/v1/shop/stores/${key}`, { token: admin, body: { status: "suspended", statusReason: "E2E: waiting for the contract" } }));
      const after = data(await call("GET", "/api/v1/shop/stores", { token: marjan })).find((s) => s.key === key);
      assert.deepEqual([after.status, after.statusReason], ["suspended", "E2E: waiting for the contract"]);
      // Removing the main branch makes the other the main one
      data(await call("DELETE", `/api/v1/shop/branches/${b.id}`, { token: marjan }));
      assert.equal(data(await call("GET", `/api/v1/shop/branches?store=${key}`, { token: marjan }))[0].main, true);
    } finally {
      data(await team("DELETE", `/api/v1/shop/stores/${key}`, { token: admin }));
    }
  });
});

describe("[m2] Cleany Mart: sizes and packs, more photos, each branch's stock, an import from Excel or CSV, Cleany's review", () => {
  test("a product's details and its sizes; photos; stock kept per branch (a removed branch's goes to the main one); a file imported after its preview; Cleany approves, turns down and hides", async (t) => {
    if (!ADMIN.password) return t.skip("set DASHBOARD_API_URL, ADMIN_EMAIL and ADMIN_PASSWORD to add the shop");
    const admin = data(await team("POST", "/api/v1/auth/login", { body: ADMIN })).accessToken;
    const marjanId = "5a1d0000-0000-4000-8000-000000000002";
    const stamp = Date.now().toString(36);
    const key = `e2e-m2-${stamp}`;
    data(await team("POST", "/api/v1/shop/stores", { token: admin, body: { key, companyId: marjanId, nameEn: "E2E Marjan Mart" } }), 201);
    const marjan = await signIn("hello@marjan.qa");
    const product = (body, status = 201) => call("POST", "/api/v1/shop/products", { token: marjan, body: { store: key, category: "cleaning_solutions", ...body } }).then((r) => (status ? data(r, status) : r));
    const stock = (id, body) => call("POST", `/api/v1/shop/products/${id}/stock`, { token: marjan, body });
    const one = async (id) => data(await call("GET", `/api/v1/shop/products/${id}`, { token: marjan }));
    try {
      // The shop's own category its products go in (Mart step 3)
      data(await call("POST", "/api/v1/shop/categories", { token: marjan, body: { store: key, key: "cleaning_solutions", nameEn: "Cleaning Solutions" } }), 201);
      // The details: brand, unit, SKU (one per shop, any case), barcode, warnings, the safety data sheet, a limit per order
      const small = await product({ nameEn: "E2E Floor Cleaner", sizeEn: "1 L", price: 12, stock: 6, sku: `FC1-${stamp}`, barcode: "6281000000017", brandEn: "Sparkle", brandAr: "سباركل", unit: "bottle", warningEn: "Keep away from children.", warningAr: "يحفظ بعيدًا عن الأطفال.", sdsUrl: "https://example.com/fc.pdf", maxPerOrder: 4 });
      assert.deepEqual([small.sku, small.unit, small.brandAr, small.maxPerOrder, small.sdsUrl, small.group, small.review], [`FC1-${stamp}`, "bottle", "سباركل", 4, "https://example.com/fc.pdf", null, { status: "approved", note: null }]);
      expectError(await product({ nameEn: "Again", price: 1, sku: `fc1-${stamp}` }, 0), 400, "SKU_TAKEN");
      expectError(await product({ nameEn: "X", price: 1, unit: "gallon" }, 0), 400, "VALIDATION_ERROR");
      expectError(await product({ nameEn: "X", price: 1, sdsUrl: "http://example.com/fc.pdf" }, 0), 400, "VALIDATION_ERROR");
      // Another size of it: one group
      const big = await product({ nameEn: "E2E Floor Cleaner", sizeEn: "5 L", price: 45, stock: 2, sku: `FC5-${stamp}`, variantOf: small.id });
      assert.ok(big.group);
      assert.deepEqual((await one(small.id)).variants.map((v) => [v.id, v.sizeEn, v.price]), [[big.id, "5 L", 45]]);
      assert.equal((await one(small.id)).group, big.group);
      // Another company's (Cleany's team looks them up: no more sign-ins for Sidra)
      const theirs = data(await team("GET", "/api/v1/shop/products?store=sidra-mart", { token: admin })).items[0];
      expectError(await product({ nameEn: "X", price: 1, variantOf: theirs.id }, 0), 400, "VARIANT_NOT_FOUND");
      const alone = data(await call("PATCH", `/api/v1/shop/products/${big.id}`, { token: marjan, body: { leaveGroup: true } }));
      assert.equal(alone.group, null);
      assert.deepEqual([(await one(small.id)).group, (await one(small.id)).variants], [null, []], "one left alone isn't a group");
      data(await call("PATCH", `/api/v1/shop/products/${small.id}`, { token: marjan, body: { sku: `FC1-${stamp}`, price: 12 } }), 200);
      // More photos: up to 5, each removable
      const photo = () => ({ file: { body: png(320, 320), type: "image/png", name: "p.png" } });
      let p = data(await upload("POST", `/api/v1/shop/products/${small.id}/gallery`, { token: marjan, files: photo() }));
      assert.equal(p.gallery.length, 1);
      p = data(await call("DELETE", `/api/v1/shop/products/${small.id}/gallery/${p.gallery[0].id}`, { token: marjan }));
      assert.equal(p.gallery.length, 0);
      expectError(await call("DELETE", `/api/v1/shop/products/${small.id}/gallery/${randomUUID()}`, { token: marjan }), 400, "PICTURE_NOT_FOUND");
      for (let i = 0; i < 5; i++) p = data(await upload("POST", `/api/v1/shop/products/${small.id}/gallery`, { token: marjan, files: photo() }));
      assert.equal(p.gallery.length, 5);
      expectError(await upload("POST", `/api/v1/shop/products/${small.id}/gallery`, { token: marjan, files: photo() }), 400, "TOO_MANY_PHOTOS");

      // Each branch's stock: the first branch takes the stock there is; a delivery to the second; a removed branch's goes to the main one
      const a = data(await call("POST", "/api/v1/shop/branches", { token: marjan, body: { store: key, nameEn: "E2E Old Airport", area: "old_airport" } }), 201);
      const b = data(await call("POST", "/api/v1/shop/branches", { token: marjan, body: { store: key, nameEn: "E2E Al Waab", area: "al_waab" } }), 201);
      assert.deepEqual((await one(small.id)).branches.map((x) => [x.id, x.main, x.stock]), [[a.id, true, 6], [b.id, false, 0]]);
      p = data(await stock(small.id, { reason: "received", qty: 4, branch: b.id, note: "E2E delivery" }));
      assert.deepEqual([p.stock, p.branches.map((x) => x.stock), p.moves[0].branch.nameEn], [10, [6, 4], "E2E Al Waab"]);
      expectError(await stock(small.id, { reason: "damaged", qty: 5, branch: b.id }), 400, "OUT_OF_STOCK");
      p = data(await stock(small.id, { reason: "count", qty: 2 }));
      assert.deepEqual([p.stock, p.branches.map((x) => x.stock)], [6, [2, 4]], "no branch: the main one");
      const [sidraBranch] = data(await team("GET", "/api/v1/shop/branches?store=sidra-mart", { token: admin }));
      expectError(await stock(small.id, { reason: "received", qty: 1, branch: sidraBranch.id }), 400, "BRANCH_NOT_FOUND");
      data(await call("DELETE", `/api/v1/shop/branches/${b.id}`, { token: marjan }));
      p = await one(small.id);
      assert.deepEqual([p.stock, p.branches.map((x) => [x.id, x.stock]), p.moves[0].reason, p.moves[0].change], [6, [[a.id, 6]], "transfer", 4]);

      // An import: the template, then a file checked (nothing saved) and applied (the rows that are fine)
      const tpl = await fetch(`${API_URL}/api/v1/shop/products/import-template`, { headers: { Authorization: `Bearer ${marjan}` } });
      assert.match(tpl.headers.get("content-type"), /text\/csv/);
      const raw = Buffer.from(await tpl.arrayBuffer());
      assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], "a byte-order mark: Excel opens it as UTF-8 (Arabic)");
      assert.match(raw.toString("utf8"), /^\uFEFFsku,group,name_en,/);
      const csv = [
        "SKU,Group,Name (English),name_ar,category,size_en,unit,brand,price,stock,max_per_order,subcategory",
        `GC1-${stamp},glass-${stamp},E2E Glass Cleaner,منظف الزجاج,Cleaning Solutions,500 ml,bottle,Shine,9.5,20,,E2E Sprays`,
        `GC2-${stamp},glass-${stamp},E2E Glass Cleaner,منظف الزجاج,cleaning_solutions,1 L,Bottle,Shine,15,12,6,E2E Sprays`,
        "",
        `FC1-${stamp},,,,,,,,13,9,,`,
        `BAD-${stamp},,E2E Bad Row,,no_such_category,,,,abc,,,`,
      ].join("\r\n");
      const file = (body, name = "products.csv", type = "text/csv") => ({ file: { body: Buffer.from(body), type, name } });
      const preview = data(await upload("POST", `/api/v1/shop/products/import?store=${key}`, { token: marjan, files: file(csv) }));
      assert.deepEqual([preview.applied, preview.summary], [false, { rows: 4, create: 2, update: 1, errors: 1 }]);
      assert.deepEqual(preview.rows.map((r) => [r.line, r.action, r.errors.length > 0]), [[2, "create", false], [3, "create", false], [5, "update", false], [6, "create", true]], "the lines as the file numbers them (an empty one skipped)");
      assert.ok(preview.rows[3].errors.some((e) => e.startsWith("price")) && preview.rows[3].notes.includes('New category "no_such_category"'), "another name: a new category (not made: the row is left out)");
      assert.equal(data(await call("GET", `/api/v1/shop/products?store=${key}&q=Glass`, { token: marjan })).total, 0, "a preview saves nothing");
      const done = data(await upload("POST", `/api/v1/shop/products/import?store=${key}&apply=true`, { token: marjan, files: file(csv) }));
      assert.deepEqual([done.applied, done.summary.create, done.summary.update], [true, 2, 1]);
      const glass = data(await call("GET", `/api/v1/shop/products?store=${key}&q=Glass`, { token: marjan })).items;
      assert.equal(glass.length, 2);
      assert.equal(new Set(glass.map((g) => g.group)).size, 1, "one group: two sizes");
      assert.ok(glass.every((g) => g.subcategory?.nameEn === "E2E Sprays" && g.brandEn === "Shine" && g.unit === "bottle"));
      assert.equal(new Set(glass.map((g) => g.subcategory.id)).size, 1, "the new subcategory made once");
      assert.deepEqual(glass.map((g) => [g.sizeEn, g.price, g.stock, g.maxPerOrder]).sort(), [["1 L", 15, 12, 6], ["500 ml", 9.5, 20, null]]);
      p = await one(small.id);
      assert.deepEqual([p.price, p.stock, p.moves[0].reason], [13, 9, "count"], "an SKU the shop has: changed, its stock counted");
      // The same from an Excel file (shared and inline strings, numbers)
      const book = xlsx([
        ["sku", "name_en", "category", "price", "stock", "active"],
        [`MOP-${stamp}`, "E2E Excel Mop", "Mops & Tools", 25, 3, "yes"],
      ]);
      const fromExcel = data(await upload("POST", `/api/v1/shop/products/import?store=${key}&apply=true`, { token: marjan, files: file(book, "products.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") }));
      assert.deepEqual([fromExcel.summary, fromExcel.rows[0].line, fromExcel.rows[0].notes[0]], [{ rows: 1, create: 1, update: 0, errors: 0 }, 2, 'New category "Mops & Tools"']);
      const mop = data(await call("GET", `/api/v1/shop/products?store=${key}&q=MOP-${stamp}`, { token: marjan })).items;
      assert.deepEqual(mop.map((m) => [m.nameEn, m.price, m.stock, m.category.key, m.category.nameEn]), [["E2E Excel Mop", 25, 3, "mops_tools", "Mops & Tools"]], "found by its SKU, in the new category");
      assert.deepEqual(data(await call("GET", `/api/v1/shop/categories?store=${key}`, { token: marjan })).map((c) => c.key), ["cleaning_solutions", "mops_tools"]);
      expectError(await upload("POST", `/api/v1/shop/products/import?store=${key}`, { token: marjan, files: file("colour,weight\r\nred,2") }), 400, "IMPORT_NO_HEADER");
      expectError(await upload("POST", `/api/v1/shop/products/import?store=${key}`, { token: marjan, files: file("sku,name_en,price\r\n") }), 400, "IMPORT_EMPTY");
      expectError(await upload("POST", `/api/v1/shop/products/import?store=sidra-mart`, { token: marjan, files: file(csv) }), 400, "STORE_NOT_FOUND");

      // Cleany's review: a shop whose new products wait; turned down (the company is told why), changed, approved; any product hidden
      data(await team("PATCH", `/api/v1/shop/stores/${key}`, { token: admin, body: { reviewProducts: true } }));
      const waiting = await product({ nameEn: "E2E Waiting Spray", price: 7, stock: 5 });
      assert.deepEqual(waiting.review, { status: "pending", note: null });
      const tab = data(await call("GET", `/api/v1/shop/products?store=${key}&stock=review`, { token: marjan }));
      assert.deepEqual([tab.items.map((x) => x.id), tab.counts.review], [[waiting.id], 1]);
      assert.equal(tab.stores.find((s) => s.key === key).reviewProducts, true);
      const queue = data(await team("GET", `/api/v1/shop/products?store=${key}&stock=review`, { token: admin }));
      assert.deepEqual([queue.items.map((x) => x.id), queue.counts.review], [[waiting.id], 1]);
      let r = data(await team("POST", `/api/v1/shop/products/${waiting.id}/moderate`, { token: admin, body: { action: "reject", note: "E2E: the photo is blurry" } }));
      assert.deepEqual(r.review, { status: "rejected", note: "E2E: the photo is blurry" });
      assert.deepEqual((await one(waiting.id)).review, { status: "rejected", note: "E2E: the photo is blurry" });
      const told = data(await call("GET", "/api/v1/notices", { token: marjan })).notices.find((n) => n.kind === "shop_product_review" && n.data.productId === waiting.id);
      assert.ok(told && told.body.includes("blurry"), "the company is told why");
      assert.equal(data(await call("PATCH", `/api/v1/shop/products/${waiting.id}`, { token: marjan, body: { price: 6.5 } })).review.status, "pending", "changed: back to Cleany");
      expectError(await team("POST", `/api/v1/shop/products/${small.id}/moderate`, { token: admin, body: { action: "approve" } }), 400, "NOT_PENDING");
      r = data(await team("POST", `/api/v1/shop/products/${waiting.id}/moderate`, { token: admin, body: { action: "approve" } }));
      assert.deepEqual(r.review, { status: "approved", note: null });
      r = data(await team("POST", `/api/v1/shop/products/${small.id}/moderate`, { token: admin, body: { action: "hide", note: "E2E: check the label" } }));
      assert.deepEqual(r.cleanyHidden, { hidden: true, note: "E2E: check the label" });
      assert.deepEqual((await one(small.id)).cleanyHidden, { hidden: true, note: "E2E: check the label" });
      assert.equal(data(await team("GET", `/api/v1/shop/products?store=${key}&stock=hidden`, { token: admin })).counts.hidden, 1);
      assert.deepEqual(data(await call("GET", `/api/v1/shop/products?store=${key}&stock=review`, { token: marjan })).items.map((x) => x.id), [small.id], "hidden by Cleany: in the company's Review tab");
      r = data(await team("POST", `/api/v1/shop/products/${small.id}/moderate`, { token: admin, body: { action: "show" } }));
      assert.deepEqual(r.cleanyHidden, { hidden: false, note: null });
    } finally {
      data(await team("DELETE", `/api/v1/shop/stores/${key}`, { token: admin }));
    }
  });
});

describe("[m5] Cleany Mart: who does what (roles, by branch), the Team app's invitation, drivers, the shop's profile and settings", () => {
  // Sidra (sidra-mart; ops@sidra.qa its owner) with a second branch, and a login made here for each role
  let owner, main, other, bm, products, accounts, member, staffToken;
  /** A colleague invited with this role (and branches) who accepts: { id, token, account } */
  async function colleague(role, branches) {
    const email = `e2e-${role.replace("_", "-")}-${randomUUID().slice(0, 8)}@example.qa`;
    const since = mails.length;
    const invited = data(await call("POST", "/api/v1/users", { token: owner, body: { email, name: `E2E ${role}`, role, ...(branches ? { branches } : {}) } }), 201);
    const token = tokenIn(await latestMailTo(email, /accept-invite\?token=/, since));
    const accepted = data(await call("POST", "/api/v1/auth/accept-invite", { body: { token, name: `E2E ${role}`, password: "roles2026x" } }));
    return { id: invited.user.id, token: accepted.accessToken, account: accepted.account };
  }
  before(async () => {
    owner = await signIn("ops@sidra.qa");
    [main] = data(await call("GET", "/api/v1/shop/branches?store=sidra-mart", { token: owner }));
    other = data(await call("POST", "/api/v1/shop/branches", { token: owner, body: { store: "sidra-mart", nameEn: "E2E Branch B" } }), 201);
  });
  after(async () => {
    for (const u of [bm, products, accounts].filter(Boolean)) await call("DELETE", `/api/v1/users/${u.id}`, { token: owner });
    if (member) await call("DELETE", `/api/v1/team/${member.id}`, { token: owner });
    if (other) await call("DELETE", `/api/v1/shop/branches/${other.id}`, { token: owner });
  });

  test("each role does its part (NOT_ALLOWED otherwise); a branch manager covers one branch at least, of the company's own", async () => {
    expectError(await call("POST", "/api/v1/users", { token: owner, body: { email: "e2e-nobranch@example.qa", name: "No Branch", role: "branch_manager" } }), 400, "BRANCHES_REQUIRED");
    expectError(await call("POST", "/api/v1/users", { token: owner, body: { email: "e2e-nobranch@example.qa", name: "No Branch", role: "branch_manager", branches: [randomUUID()] } }), 400, "BRANCH_NOT_FOUND");
    bm = await colleague("branch_manager", [other.id]);
    const me = bm.account.user;
    assert.deepEqual([me.role, me.roleName.en, me.branches.map((b) => b.id), me.can.shopOrders, me.can.stock, me.can.drivers], ["branch_manager", "Branch manager", [other.id], true, true, true]);
    assert.deepEqual([me.can.catalogue, me.can.money, me.can.walletView, me.can.shopSettings, me.can.logins, me.can.bookings], [false, false, false, false, false, false]);
    products = await colleague("products");
    accounts = await colleague("accounts");
    // A branch manager: not the catalogue, the wallet, the shop's settings, the cleaning orders or the logins
    expectError(await call("GET", "/api/v1/wallets", { token: bm.token }), 200, "NOT_ALLOWED");
    expectError(await call("POST", "/api/v1/shop/categories", { token: bm.token, body: { store: "sidra-mart", nameEn: "X" } }), 400, "NOT_ALLOWED");
    expectError(await call("PATCH", "/api/v1/shop/stores/sidra-mart", { token: bm.token, body: { promoEn: "X" } }), 400, "NOT_ALLOWED");
    expectError(await call("GET", "/api/v1/orders", { token: bm.token }), 200, "NOT_ALLOWED");
    expectError(await call("GET", "/api/v1/users", { token: bm.token }), 200, "OWNER_ONLY");
    data(await call("GET", "/api/v1/shop/products?store=sidra-mart", { token: bm.token }));
    data(await call("GET", "/api/v1/notices", { token: bm.token }));
    // Products: the catalogue and its stock; not the orders or the wallet
    expectError(await call("GET", "/api/v1/shop/orders", { token: products.token }), 200, "NOT_ALLOWED");
    expectError(await call("GET", "/api/v1/wallets", { token: products.token }), 200, "NOT_ALLOWED");
    const cat = data(await call("POST", "/api/v1/shop/categories", { token: products.token, body: { store: "sidra-mart", nameEn: "E2E Roles" } }), 201);
    data(await call("DELETE", `/api/v1/shop/categories/${cat.id}`, { token: products.token }));
    // Accounts: the wallet (its money too) and the reports; not the shop
    data(await call("GET", "/api/v1/wallets", { token: accounts.token }));
    expectError(await call("GET", "/api/v1/shop/orders", { token: accounts.token }), 200, "NOT_ALLOWED");
    expectError(await call("POST", "/api/v1/shop/products", { token: accounts.token, body: {} }), 400, "NOT_ALLOWED");
    // Delivery 7: the shop's reports go with the reports (accounts), not with the catalogue or a branch's orders
    assert.ok(data(await call("GET", "/api/v1/shop/reports", { token: accounts.token })).cards);
    expectError(await call("GET", "/api/v1/shop/reports", { token: products.token }), 200, "NOT_ALLOWED");
    expectError(await call("GET", "/api/v1/shop/reports/orders", { token: bm.token }), 200, "NOT_ALLOWED");
    // Delivery 7: the change log is the owner's and the managers' (not a role's)
    for (const role of [accounts, products, bm]) expectError(await call("GET", "/api/v1/change-log", { token: role.token }), 200, "NOT_ALLOWED");
    // Delivery 7: the returns go with the shop's orders (a branch manager: its branches' only)
    assert.ok(data(await call("GET", "/api/v1/shop/returns?tab=done", { token: bm.token })).returns.every((r) => r.branch?.id === other.id));
    expectError(await call("GET", "/api/v1/shop/returns", { token: products.token }), 200, "NOT_ALLOWED");
    expectError(await call("POST", `/api/v1/shop/returns/${randomUUID()}/accept`, { token: accounts.token, body: {} }), 400, "NOT_ALLOWED");
    // A role that isn't a branch one has no branches
    const listed = data(await call("GET", "/api/v1/users", { token: owner })).users.find((u) => u.id === products.id);
    assert.deepEqual([listed.role, listed.branches], ["products", []]);
  });

  test("a branch manager sees and hears its branches' orders only, and changes their stock", async () => {
    const mine = data(await call("GET", "/api/v1/shop/orders?tab=past", { token: bm.token }));
    assert.deepEqual(Object.values(mine.counts), [0, 0, 0, 0, 0, 0, 0], "the new branch has no orders");
    const live = await call("GET", "/api/v1/shop/live", { token: bm.token });
    if (live.body.success) assert.deepEqual(live.body.data.rooms, [`branch:${other.id}`]);
    else assert.equal(live.body.code, "LIVE_OFF");
    // Another branch's order is out of reach
    const theirs = ["current", "past"].map(async (tab) => data(await call("GET", `/api/v1/shop/orders?tab=${tab}&pageSize=1`, { token: owner })).orders[0]);
    const order = (await Promise.all(theirs)).find(Boolean);
    if (order) {
      expectError(await call("GET", `/api/v1/shop/orders/${order.id}`, { token: bm.token }), 200, "SHOP_ORDER_NOT_FOUND");
      expectError(await call("POST", `/api/v1/shop/orders/${order.id}/ready`, { token: bm.token }), 400, "SHOP_ORDER_NOT_FOUND");
    }
    // Stock: its own branch's, named
    const [product] = data(await call("GET", "/api/v1/shop/products?store=sidra-mart", { token: owner })).items;
    expectError(await call("POST", `/api/v1/shop/products/${product.id}/stock`, { token: bm.token, body: { reason: "received", qty: 2 } }), 400, "BRANCH_NOT_YOURS");
    expectError(await call("POST", `/api/v1/shop/products/${product.id}/stock`, { token: bm.token, body: { reason: "received", qty: 2, branch: main.id } }), 400, "BRANCH_NOT_YOURS");
    const got = data(await call("POST", `/api/v1/shop/products/${product.id}/stock`, { token: bm.token, body: { reason: "received", qty: 2, branch: other.id } }));
    assert.equal(got.branches.find((b) => b.id === other.id)?.stock, 2);
    data(await call("POST", `/api/v1/shop/products/${product.id}/stock`, { token: bm.token, body: { reason: "damaged", qty: 2, branch: other.id } }));
    // Now the main branch's manager: its orders come into reach
    const moved = data(await call("PATCH", `/api/v1/users/${bm.id}`, { token: owner, body: { branches: [main.id] } })).user;
    assert.deepEqual(moved.branches.map((b) => b.id), [main.id]);
    if (order?.branch?.id === main.id) assert.equal(data(await call("GET", `/api/v1/shop/orders/${order.id}`, { token: bm.token })).id, order.id);
  });

  test("a member's invitation to the Team app: a link to share, their own password, once; a newer one ends the last", async () => {
    member = data(await addMember(owner, { name: "E2E Driver", nameAr: "سائق", phone: "+974 5512 9999", shift: { days: ["sun"], from: "08:00", to: "16:00" } }), 201);
    assert.deepEqual([member.invite, member.driver.isDriver], [null, false]);
    expectError(await call("POST", `/api/v1/team/${member.id}/invite`, { token: bm.token }), 400, "NOT_ALLOWED");
    const first = data(await call("POST", `/api/v1/team/${member.id}/invite`, { token: owner }));
    assert.match(first.code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    assert.ok(first.link.en.endsWith(`/en/company/join?code=${first.code}`) && first.link.ar.endsWith(`/ar/company/join?code=${first.code}`));
    assert.ok(first.message.en.includes(first.link.en) && first.message.en.includes(first.employeeId) && first.message.ar.includes(first.code));
    const second = data(await call("POST", `/api/v1/team/${member.id}/invite`, { token: owner }));
    assert.equal(second.employeeId, first.employeeId);
    expectError(await call("GET", `/api/v1/staff/auth/join?code=${first.code}`), 200, "INVITE_INVALID");
    // The code as someone might type it
    const who = data(await call("GET", `/api/v1/staff/auth/join?code=${encodeURIComponent(second.code.toLowerCase().replace("-", " "))}`));
    assert.deepEqual([who.employeeId, who.name, who.nameAr, typeof who.company.nameEn], [second.employeeId, "E2E Driver", "سائق", "string"]);
    assert.equal(data(await call("GET", "/api/v1/team", { token: owner })).members.find((m) => m.id === member.id).invite.status, "waiting");
    expectError(await call("POST", "/api/v1/staff/auth/join", { body: { code: second.code, password: "short" } }), 400, "WEAK_PASSWORD");
    assert.deepEqual(data(await call("POST", "/api/v1/staff/auth/join", { body: { code: second.code, password: "Driver2026", signIn: false } })), { employeeId: second.employeeId, signedIn: false });
    expectError(await call("POST", "/api/v1/staff/auth/join", { body: { code: second.code, password: "Driver2026" } }), 400, "INVITE_INVALID");
    const signedIn = data(await call("POST", "/api/v1/staff/auth/login", { body: { employeeId: second.employeeId, password: "Driver2026" } }));
    staffToken = signedIn.accessToken;
    assert.equal(signedIn.staff.driver, null);
    const listed = data(await call("GET", "/api/v1/team", { token: owner })).members.find((m) => m.id === member.id);
    assert.deepEqual([listed.invite.status, listed.login.enabled, listed.login.employeeId], ["used", true, second.employeeId]);
    // A new one, then withdrawn
    const third = data(await call("POST", `/api/v1/team/${member.id}/invite`, { token: owner }));
    assert.deepEqual(data(await call("DELETE", `/api/v1/team/${member.id}/invite`, { token: owner })), { ok: true, cancelled: true });
    expectError(await call("GET", `/api/v1/staff/auth/join?code=${third.code}`), 200, "INVITE_INVALID");
  });

  test("a driver's details and its switch in the Team app; a branch manager keeps its own drivers' details", async () => {
    expectError(await call("POST", "/api/v1/staff/availability", { token: staffToken, body: { available: false } }), 400, "NOT_A_DRIVER");
    const soon = new Date(Date.now() + 10 * 86400_000).toISOString().slice(0, 10);
    expectError(await call("PATCH", `/api/v1/team/${member.id}/driver`, { token: owner, body: { isDriver: true, branches: [randomUUID()] } }), 400, "BRANCH_NOT_FOUND");
    expectError(await call("PATCH", `/api/v1/team/${member.id}/driver`, { token: owner, body: { vehicle: "plane" } }), 400, "VALIDATION_ERROR");
    let d = data(await call("PATCH", `/api/v1/team/${member.id}/driver`, { token: owner, body: { isDriver: true, vehicle: "van", plate: "ab 123", licenceNo: "QL-1", licenceExpiry: soon, branches: [main.id] } })).driver;
    assert.deepEqual([d.isDriver, d.vehicle, d.plate, d.licenceNo, d.licenceExpiry, d.licence, d.branches, d.available], [true, "van", "AB 123", "QL-1", soon, "expiring", [main.id], true]);
    const me = data(await call("POST", "/api/v1/staff/availability", { token: staffToken, body: { available: false } }));
    assert.deepEqual([me.driver.isDriver, me.driver.available, me.driver.vehicle, typeof me.driver.availableAt], [true, false, "van", "string"]);
    assert.equal(data(await call("GET", "/api/v1/staff/me", { token: staffToken })).driver.available, false);
    // The main branch's manager: its driver's details and availability, not who drives where
    d = data(await call("PATCH", `/api/v1/team/${member.id}/driver`, { token: bm.token, body: { plate: "XY 9", available: true } })).driver;
    assert.deepEqual([d.plate, d.available], ["XY 9", true]);
    expectError(await call("PATCH", `/api/v1/team/${member.id}/driver`, { token: bm.token, body: { isDriver: false } }), 400, "NOT_ALLOWED");
    data(await call("PATCH", `/api/v1/team/${member.id}/driver`, { token: owner, body: { branches: [other.id] } }));
    expectError(await call("PATCH", `/api/v1/team/${member.id}/driver`, { token: bm.token, body: { plate: "ZZ 1" } }), 400, "BRANCH_NOT_YOURS");
    expectError(await call("PATCH", `/api/v1/team/${member.id}/driver`, { token: products.token, body: { plate: "P 1" } }), 400, "NOT_ALLOWED");
    const listed = data(await call("GET", "/api/v1/team", { token: owner })).members.find((m) => m.id === member.id);
    assert.deepEqual([listed.driver.plate, listed.driver.branches], ["XY 9", [other.id]]);
  });

  test("the shop's profile, pictures and delivery settings: its company changes them, live at once; not Cleany's fee", async () => {
    const before = data(await call("GET", "/api/v1/shop/stores/sidra-mart", { token: owner }));
    assert.equal(before.key, "sidra-mart");
    expectError(await call("GET", "/api/v1/shop/stores/cleany", { token: owner }), 200, "STORE_NOT_FOUND");
    expectError(await call("PATCH", "/api/v1/shop/stores/sidra-mart", { token: owner, body: { etaMin: 50, etaMax: 40 } }), 400, "VALIDATION_ERROR");
    expectError(await call("PATCH", "/api/v1/shop/stores/sidra-mart", { token: owner, body: { opensAt: "08:00", closesAt: "08:00" } }), 400, "VALIDATION_ERROR");
    expectError(await call("PATCH", "/api/v1/shop/stores/sidra-mart", { token: owner, body: { commissionPct: 1 } }), 400, "VALIDATION_ERROR");
    try {
      const after = data(await call("PATCH", "/api/v1/shop/stores/sidra-mart", { token: owner, body: { promoEn: "E2E 10% off", promoAr: "خصم 10%", tagsEn: ["Fast", "Local"], minOrder: 25 } }));
      assert.deepEqual([after.promoEn, after.promoAr, after.tagsEn, after.minOrder, after.commissionPct], ["E2E 10% off", "خصم 10%", ["Fast", "Local"], 25, before.commissionPct]);
      if (ADMIN.password) {
        const admin = data(await team("POST", "/api/v1/auth/login", { body: ADMIN })).accessToken;
        assert.equal(data(await team("GET", "/api/v1/shop/stores/sidra-mart", { token: admin })).promoEn, "E2E 10% off", "Cleany's team sees it at once");
      }
      let p = data(await upload("POST", "/api/v1/shop/stores/sidra-mart/cover", { token: owner, files: { file: { body: png(1200, 400), type: "image/png", name: "cover.png" } } }));
      assert.ok(p.cover?.large);
      p = data(await call("DELETE", "/api/v1/shop/stores/sidra-mart/cover", { token: owner }));
      assert.equal(p.cover, null);
      expectError(await call("DELETE", "/api/v1/shop/stores/sidra-mart/cover", { token: owner }), 400, "PICTURE_NOT_FOUND");
      // Delivery settings
      const s0 = data(await call("GET", "/api/v1/shop/settings?store=sidra-mart", { token: owner }));
      assert.equal(s0.store, "sidra-mart");
      const s1 = data(await call("PUT", "/api/v1/shop/settings?store=sidra-mart", { token: owner, body: { ...s0.settings, fee: s0.settings.fee + 1 } }));
      assert.equal(s1.settings.fee, s0.settings.fee + 1);
      data(await call("PUT", "/api/v1/shop/settings", { token: owner, body: s0.settings }));
      // A products login sees them and can't change them
      data(await call("GET", "/api/v1/shop/stores/sidra-mart", { token: products.token }));
      expectError(await call("PATCH", "/api/v1/shop/stores/sidra-mart", { token: products.token, body: { promoEn: "X" } }), 400, "NOT_ALLOWED");
      expectError(await call("PUT", "/api/v1/shop/settings?store=sidra-mart", { token: products.token, body: s0.settings }), 400, "NOT_ALLOWED");
    } finally {
      data(await call("PATCH", "/api/v1/shop/stores/sidra-mart", { token: owner, body: { promoEn: before.promoEn, promoAr: before.promoAr, tagsEn: before.tagsEn, minOrder: before.minOrder } }));
    }
  });
});

describe("[m6] Cleany Mart: a shop added with a new company (only a shop), its agreement with the annex; a cleaning partner's updated agreement", () => {
  let admin = null;
  const asTeam = async (method, path, body) => data(await team(method, path, { token: admin, body }));
  before(async () => {
    if (!ADMIN.password) return;
    admin = (await team("POST", "/api/v1/auth/login", { body: ADMIN })).body.data?.accessToken ?? null;
  });
  const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Qatar" });
  const bell = async (token) => data(await call("GET", "/api/v1/notices", { token, headers: { "X-Client": "dashboard" } })).notices;
  const signBody = (who, legalName) => ({
    signatoryName: who,
    signatoryTitle: "Owner",
    legalName,
    crNumber: "154321",
    address: "Old Airport Road, Building 2, Doha",
    bankName: "Qatar National Bank",
    accountName: legalName,
    iban: "QA78 QNBA 0000 0000 0123 4567 8901 2",
    swift: "QNBAQAQA",
    signature: `data:image/png;base64,${png(320, 120).toString("base64")}`,
    accept: true,
  });
  const checks = { checks: { details: true, bank: true, signature: true } };

  test("the super admin adds a shop with its company: the owner's welcome, an agreement with the annex and no services, verified: done", async (t) => {
    if (!admin) return t.skip("set DASHBOARD_API_URL, ADMIN_EMAIL and ADMIN_PASSWORD to add the shop");
    const stamp = Date.now().toString(36);
    const key = `e2e-m6-${stamp}`;
    const email = `m6.${stamp}@example.com`;
    const since = mails.length;
    const made = data(
      await team("POST", "/api/v1/shop/stores", {
        token: admin,
        body: {
          key,
          nameEn: "E2E Corner Shop",
          nameAr: "متجر الزاوية",
          commissionPct: 9,
          company: { legalName: "E2E Corner Trading W.L.L.", nameEn: "E2E Corner Trading", contactName: "Omar Test", contactPhone: "+974 5512 3456", contactEmail: email, lang: "en", message: "Glad to have your shop." },
          branch: { nameEn: "Main branch", area: "old_airport", phone: "+974 4455 0000" },
        },
      }),
      201,
    );
    const companyId = made.company.id;
    try {
      assert.deepEqual([made.status, made.commissionPct], ["setup", 9]);
      assert.ok(made.readiness.missing.includes("annex") && !made.readiness.missing.includes("branch"), "its first branch came with it; the annex is to sign");
      // The owner's welcome email: its first login
      const mail = await latestMailTo(email, /accept-invite\?token=/, since);
      assert.match(mail.text, /Glad to have your shop\./);
      const owner = data(await call("POST", "/api/v1/auth/accept-invite", { body: { token: tokenIn(mail), name: "Omar Test", password: "shine2026" } })).accessToken;
      let me = data(await call("GET", "/api/v1/me", { token: owner }));
      assert.deepEqual([me.company.offersServices, me.company.partnerStatus, me.company.shop, me.user.can.bookings, me.user.can.catalogue], [false, "approved", true, false, true]);
      const kinds = (await bell(owner)).map((n) => n.kind);
      assert.ok(kinds.includes("shop_added") && kinds.includes("approved"), kinds.join());
      // Its agreement: its shop's purpose instead of the services, and the Cleany Mart annex with Cleany's fee
      await asTeam("POST", `/api/v1/companies/${companyId}/agreement`, { commissionPct: 9, settlementDays: 7, noticeDays: 30, termMonths: 12, startDate: today() });
      const view = data(await call("GET", "/api/v1/agreement", { token: owner })).agreement;
      assert.deepEqual([view.status, view.update, view.canSign], ["sent", false, true]);
      assert.match(view.document.clauses[0].p.en, /Cleany Mart/);
      assert.ok(!view.document.clauses.some((c) => c.h.en === "Services and areas"), "no cleaning services");
      assert.match(view.document.annex.intro.en, /E2E Corner Shop \(9%\)/);
      const signed = data(await call("POST", "/api/v1/agreement/sign", { token: owner, body: signBody("Omar Test", "E2E Corner Trading W.L.L.") }));
      assert.deepEqual([signed.partnerStatus, signed.agreement.status, Boolean(signed.agreement.document.annex)], ["contract_submitted", "signed", true]);
      // Verified: only a shop, so no profile to build
      const verified = await asTeam("POST", `/api/v1/companies/${companyId}/agreement/verify`, checks);
      assert.deepEqual([verified.company.partnerStatus, verified.annex.inForce, verified.annex.needed, verified.company.commissionPct], ["active", true, false, 9]);
      assert.equal((await bell(owner))[0].kind, "agreement_verified_shop");
      me = data(await call("GET", "/api/v1/me", { token: owner }));
      assert.deepEqual([me.checklist.agreement, me.checklist.activated, me.visible], [true, false, false]);
      assert.match(data(await call("GET", "/api/v1/application", { token: owner })).info.en, /Your shop shows in the Cleany app/);
      const shop = data(await team("GET", `/api/v1/shop/stores/${key}`, { token: admin }));
      assert.deepEqual([shop.readiness.checks.annex, shop.readiness.checks.company], [true, false], "the annex is in force; Cleany activates the company next");
    } finally {
      data(await team("DELETE", `/api/v1/shop/stores/${key}`, { token: admin }));
    }
  });

  test("a cleaning partner that runs a shop (Sidra) signs an updated agreement with the annex: its status stays, the one in force stays until verified", async (t) => {
    if (!admin) return t.skip("set DASHBOARD_API_URL, ADMIN_EMAIL and ADMIN_PASSWORD to send the agreement");
    const sidraId = "5a1d0000-0000-4000-8000-000000000001";
    const owner = await signIn("ops@sidra.qa");
    const before = await asTeam("GET", `/api/v1/companies/${sidraId}`);
    assert.deepEqual([before.annex.needed, before.annex.inForce, before.can.sendUpdate, before.can.sendAgreement], [true, false, true, false]);
    const status = before.company.partnerStatus;
    const terms = { commissionPct: before.company.commissionPct, settlementDays: before.company.settlementDays, noticeDays: 30, termMonths: 12, startDate: today() };
    const sent = await asTeam("POST", `/api/v1/companies/${sidraId}/agreement`, terms);
    assert.deepEqual([sent.company.partnerStatus, sent.agreement.status, sent.agreement.update], [status, "sent", true]);
    assert.equal((await bell(owner))[0].kind, "agreement_update");
    const view = data(await call("GET", "/api/v1/agreement", { token: owner }));
    assert.deepEqual([view.partnerStatus, view.agreement.status, view.agreement.update, view.agreement.canSign], [status, "sent", true, true]);
    assert.match(view.agreement.document.annex.intro.en, /Sidra Mart/);
    assert.ok(view.agreement.document.clauses.some((c) => c.h.en === "Services and areas"), "a cleaning partner keeps its services");
    assert.ok(view.history.some((h) => h.status === "verified"), "the one in force is still there");
    const signed = data(await call("POST", "/api/v1/agreement/sign", { token: owner, body: signBody("Hamad Al Kuwari", "Sidra Cleaning Services W.L.L.") }));
    assert.deepEqual([signed.partnerStatus, signed.agreement.status, signed.agreement.update], [status, "signed", true]);
    const waiting = await asTeam("GET", `/api/v1/companies/${sidraId}`);
    assert.deepEqual([waiting.can.verify, waiting.can.corrections, waiting.can.sendUpdate, waiting.annex.inForce], [true, true, false, false]);
    expectError(await team("POST", `/api/v1/companies/${sidraId}/agreement`, { token: admin, body: terms }), 400, "WRONG_STEP");
    const verified = await asTeam("POST", `/api/v1/companies/${sidraId}/agreement/verify`, checks);
    assert.deepEqual([verified.company.partnerStatus, verified.agreement.status, verified.annex.inForce, verified.annex.needed], [status, "verified", true, false]);
    assert.ok(!verified.agreementHistory.some((h) => h.status === "verified"), "the one before no longer stands");
    assert.equal((await bell(owner))[0].kind, "agreement_update_verified");
    const shop = data(await team("GET", "/api/v1/shop/stores/sidra-mart", { token: admin }));
    assert.equal(shop.readiness.checks.annex, true);
  });
});

describe("[d7] documents that expire: dates, renewals Cleany reviews, the reminders (the drivers' licences too)", () => {
  const SIDRA = "5a1d0000-0000-4000-8000-000000000001";
  const MARIA = "5a1d0000-0000-4000-8002-000000000001";
  let admin = null;
  let sidra = null;
  const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Qatar" });
  const plus = (n) => new Date(Date.parse(`${today()}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
  const bell = async () => data(await call("GET", "/api/v1/notices?limit=100", { token: sidra, headers: { "X-Client": "dashboard" } })).notices;
  const docs = async () => data(await call("GET", "/api/v1/documents", { token: sidra }));
  const cr = async () => (await docs()).expiring.find((e) => e.kind === "cr");
  const pdf = (name) => ({ file: { body: PDF, type: "application/pdf", name } });
  const renew = (fields, files = pdf("CR renewed.pdf")) => upload("POST", "/api/v1/documents/renew", { token: sidra, fields, files });
  const setDate = (docId, expiresOn) => team("PUT", `/api/v1/companies/${SIDRA}/documents/${docId}/expiry`, { token: admin, body: { expiresOn } });
  const remind = async () => {
    const run = data(await team("POST", "/api/v1/jobs/expiry-reminders", { token: admin }));
    assert.equal(run.status, "succeeded", JSON.stringify(run));
    return run.result;
  };
  const tab = async (name) => data(await team("GET", `/api/v1/partners/documents?tab=${name}&q=Sidra&pageSize=100`, { token: admin }));
  before(async () => {
    sidra = await signIn("ops@sidra.qa");
    if (ADMIN.password) admin = (await team("POST", "/api/v1/auth/login", { body: ADMIN })).body.data?.accessToken ?? null;
  });

  test("[d7a] the CR certificate's missing date, added once; a renewal sent, turned down with why, sent again and approved with its date corrected", async (t) => {
    if (!admin) return t.skip("set DASHBOARD_API_URL, ADMIN_EMAIL and ADMIN_PASSWORD");
    // A known start: Sidra's CR certificate in force, without a date (sent before the dates came in)
    let entry = await cr();
    assert.ok(entry.current, "the sample's CR certificate");
    data(await setDate(entry.current.id, null));
    entry = await cr();
    assert.deepEqual([entry.current.expiresOn, entry.current.expiry, entry.current.daysLeft, entry.can], [null, "missing", null, { renew: true, addDate: true, addNumber: false }]);
    const all = await docs();
    assert.deepEqual([all.documents.find((d) => d.id === entry.current.id).expiry, all.today], ["missing", today()]);
    assert.deepEqual(all.expiring.map((e) => e.kind), ["cr", "trade"]);
    assert.ok(all.documents.filter((d) => !["cr", "trade"].includes(d.kind)).every((d) => d.expiry === null), "the other documents don't expire");

    // The company adds it, once: after today, a real date, within 10 years
    const put = (id, expiresOn) => call("PUT", `/api/v1/documents/${id}/expiry`, { token: sidra, body: { expiresOn } });
    expectError(await put(entry.current.id, today()), 400, "EXPIRY_PAST");
    expectError(await put(entry.current.id, "2027-02-30"), 400, "EXPIRY_INVALID");
    expectError(await put(entry.current.id, plus(4000)), 400, "EXPIRY_TOO_FAR");
    expectError(await put(randomUUID(), plus(20)), 400, "DOCUMENT_NOT_FOUND");
    let out = data(await put(entry.current.id, plus(20)));
    entry = out.expiring.find((e) => e.kind === "cr");
    assert.deepEqual([entry.current.expiresOn, entry.current.expiry, entry.current.daysLeft, entry.can.addDate], [plus(20), "expiring", 20, false]);
    expectError(await put(entry.current.id, plus(30)), 400, "EXPIRY_SET");
    const inForce = entry.current.id;

    // The renewal: a CR certificate or trade licence, with its date after today
    expectError(await renew({ kind: "cr" }), 400, "EXPIRY_REQUIRED");
    expectError(await renew({ kind: "cr", expiresOn: today() }), 400, "EXPIRY_PAST");
    expectError(await renew({ kind: "profile", expiresOn: plus(365) }), 400, "VALIDATION_ERROR");
    expectError(await renew({ kind: "cr", expiresOn: plus(365) }, { file: { body: Buffer.from("not a pdf"), type: "text/plain", name: "x.txt" } }), 400, "FILE_NOT_ALLOWED");
    expectError(await renew({ kind: "cr", expiresOn: plus(365) }, {}), 400, "FILE_REQUIRED");
    data(await renew({ kind: "cr", expiresOn: plus(300) }, pdf("CR first try.pdf")), 201);
    out = data(await renew({ kind: "cr", expiresOn: plus(365) }), 201);
    entry = out.expiring.find((e) => e.kind === "cr");
    assert.deepEqual([entry.current.id, entry.renewal.status, entry.renewal.name, entry.renewal.expiresOn, entry.renewal.open], [inForce, "pending", "CR renewed.pdf", plus(365), true], "sent again: the one before is replaced; the one in force stays");
    assert.ok(!out.documents.some((d) => d.id === entry.renewal.id), "a renewal isn't one of the documents in force");
    const first = entry.renewal.id;
    const file = await fetch(`${API_URL}/api/v1/files/${first}`, { headers: { Authorization: `Bearer ${sidra}` } });
    assert.equal(file.status, 200);

    // Cleany's team: Partners -> Documents, renewals to review (with the one in force), the menu's badge
    let review = await tab("review");
    const item = review.items.find((i) => i.id === first);
    assert.deepEqual([item.kind, item.company.id, item.expiresOn, item.current.id, item.current.expiresOn, item.current.daysLeft], ["cr", SIDRA, plus(365), inForce, plus(20), 20]);
    assert.equal(review.items.filter((i) => i.company.id === SIDRA && i.kind === "cr").length, 1, "one renewal waiting");
    assert.ok(data(await team("GET", "/api/v1/partners/counts", { token: admin })).documents >= 1);
    assert.ok((await tab("expiring")).items.some((i) => i.id === inForce && i.daysLeft === 20));
    const page = data(await team("GET", `/api/v1/companies/${SIDRA}`, { token: admin }));
    assert.deepEqual([page.expiring[0].kind, page.expiring[0].renewal.id, page.application.documents.find((d) => d.id === inForce).expiresOn], ["cr", first, plus(20)]);

    // Turned down, with why: the one in force stays; the company reads why and sends it again
    expectError(await team("POST", `/api/v1/companies/${SIDRA}/documents/${first}/review`, { token: admin, body: { decision: "reject" } }), 400, "VALIDATION_ERROR");
    const since = mails.length;
    data(await team("POST", `/api/v1/companies/${SIDRA}/documents/${first}/review`, { token: admin, body: { decision: "reject", note: "The file is blurred: send a clear scan" } }));
    expectError(await team("POST", `/api/v1/companies/${SIDRA}/documents/${first}/review`, { token: admin, body: { decision: "approve" } }), 400, "RENEWAL_NOT_FOUND");
    entry = await cr();
    assert.deepEqual([entry.current.id, entry.renewal.id, entry.renewal.status, entry.renewal.note, entry.renewal.open], [inForce, first, "rejected", "The file is blurred: send a clear scan", false]);
    const no = (await bell()).find((n) => n.kind === "document_rejected");
    assert.ok(no && no.body.includes("The file is blurred"), "told, with why");
    assert.match((await latestMailTo("ops@sidra.qa", /wasn't approved/, since)).text, /The file is blurred/);

    // Sent again, approved with the date as the document shows it: it becomes the one in force
    const second = data(await renew({ kind: "cr", expiresOn: plus(366) }, pdf("CR 2027 clear.pdf")), 201).expiring.find((e) => e.kind === "cr").renewal.id;
    const approved = data(await team("POST", `/api/v1/companies/${SIDRA}/documents/${second}/review`, { token: admin, body: { decision: "approve", expiresOn: plus(365) } }));
    assert.deepEqual([approved.expiring[0].current.id, approved.expiring[0].current.expiresOn, approved.expiring[0].renewal], [second, plus(365), null]);
    entry = await cr();
    assert.deepEqual([entry.current.id, entry.current.name, entry.current.expiry, entry.renewal, entry.can.addDate], [second, "CR 2027 clear.pdf", "valid", null, false]);
    assert.ok((await bell()).some((n) => n.kind === "document_renewed" && n.data.documentId === second));
    assert.equal((await (await fetch(`${API_URL}/api/v1/files/${inForce}`, { headers: { Authorization: `Bearer ${sidra}` } })).json()).code, "FILE_NOT_FOUND", "the old one is gone");
    review = await tab("review");
    assert.ok(!review.items.some((i) => i.id === second));
    const events = data(await call("GET", "/api/v1/timeline", { token: sidra })).events.map((e) => e.kind);
    for (const k of ["document_date_set", "document_renewal_sent", "document_renewal_rejected", "document_renewed"]) assert.ok(events.includes(k), k);
  });

  test("[d7c] the trade licence's number: sent with it, corrected by Cleany's team, kept by a renewal, added once by the company; never on the CR certificate", async (t) => {
    if (!admin) return t.skip("set DASHBOARD_API_URL, ADMIN_EMAIL and ADMIN_PASSWORD");
    const trade = async () => (await docs()).expiring.find((e) => e.kind === "trade");
    const review = (id, body) => team("POST", `/api/v1/companies/${SIDRA}/documents/${id}/review`, { token: admin, body });
    const setNumber = (id, number) => team("PUT", `/api/v1/companies/${SIDRA}/documents/${id}/number`, { token: admin, body: { number } });
    const put = (id, number) => call("PUT", `/api/v1/documents/${id}/number`, { token: sidra, body: { number } });
    // Sent with its number (spaces in a row made one); not for the CR certificate; letters, digits, spaces and - / . only
    expectError(await renew({ kind: "cr", expiresOn: plus(365), number: "123" }), 400, "NUMBER_NOT_TAKEN");
    expectError(await renew({ kind: "trade", expiresOn: plus(365), number: "TL#1" }, pdf("Trade licence.pdf")), 400, "NUMBER_INVALID");
    let entry = data(await renew({ kind: "trade", expiresOn: plus(365), number: "TL 2026/001" }, pdf("Trade licence.pdf")), 201).expiring.find((e) => e.kind === "trade");
    assert.equal(entry.renewal.number, "TL 2026/001");
    // Cleany's team corrects it while approving (Partners -> Documents shows it, and finds it)
    const found = data(await team("GET", "/api/v1/partners/documents?tab=review&q=TL%202026&pageSize=100", { token: admin })).items.find((i) => i.id === entry.renewal.id);
    assert.deepEqual([found?.kind, found?.number], ["trade", "TL 2026/001"]);
    expectError(await review(entry.renewal.id, { decision: "approve", number: "TL--" + "9".repeat(40) }), 400, "NUMBER_INVALID");
    data(await review(entry.renewal.id, { decision: "approve", number: "TL-2026-001" }));
    entry = await trade();
    assert.deepEqual([entry.current.number, entry.can.addNumber], ["TL-2026-001", false]);
    const licence = entry.current.id;
    assert.equal((await docs()).documents.find((d) => d.id === licence).number, "TL-2026-001");
    assert.equal(data(await team("GET", `/api/v1/companies/${SIDRA}`, { token: admin })).application.documents.find((d) => d.id === licence).number, "TL-2026-001");
    // The company adds it once: it has one; the CR certificate takes none
    expectError(await put(licence, "TL-X"), 400, "NUMBER_SET");
    expectError(await put((await cr()).current.id, "123"), 400, "NUMBER_NOT_TAKEN");
    expectError(await setNumber((await cr()).current.id, "123"), 400, "NUMBER_NOT_TAKEN");
    // Not known (removed by the team): the company adds it
    assert.equal(data(await setNumber(licence, null)).number, null);
    entry = await trade();
    assert.deepEqual([entry.current.number, entry.can.addNumber], [null, true]);
    expectError(await put(licence, "   "), 400, "NUMBER_REQUIRED");
    entry = data(await put(licence, "  TL-2026-002 ")).expiring.find((e) => e.kind === "trade");
    assert.deepEqual([entry.current.number, entry.can.addNumber], ["TL-2026-002", false]);
    // A renewal without a number keeps the one in force's; turned down, the one in force keeps its own
    entry = data(await renew({ kind: "trade", expiresOn: plus(700) }, pdf("Trade licence 2028.pdf")), 201).expiring.find((e) => e.kind === "trade");
    assert.equal(entry.renewal.number, "TL-2026-002");
    data(await review(entry.renewal.id, { decision: "reject", note: "Test: not needed" }));
    assert.equal((await trade()).current.number, "TL-2026-002");
    // On the company's timeline
    const events = data(await call("GET", "/api/v1/timeline", { token: sidra })).events;
    assert.ok(events.some((e) => e.kind === "document_number_set" && e.data.number === "TL-2026-002"), "the company's own");
    assert.ok(events.some((e) => e.kind === "document_renewed" && e.data.number === "TL-2026-001" && e.data.sentNumber === "TL 2026/001"), "corrected while approving");
  });

  test("[d7b] the reminders: within 30 days, 7 days, on the day, a late one; once each, none while a renewal waits; the drivers' licences", async (t) => {
    if (!admin) return t.skip("set DASHBOARD_API_URL, ADMIN_EMAIL and ADMIN_PASSWORD");
    const doc = (await cr()).current;
    const notices = async (kind) => (await bell()).filter((n) => n.kind === kind && n.data.documentId === doc.id);
    // Within 30 days: one reminder, not twice
    data(await setDate(doc.id, plus(25)));
    await remind();
    await remind();
    let soon = await notices("document_expiring");
    assert.deepEqual([soon.length, soon[0].data.stage, soon[0].title], [1, 30, "Your CR certificate expires in 25 days"]);
    // 7 days: the next one; on the day
    data(await setDate(doc.id, plus(5)));
    await remind();
    soon = await notices("document_expiring");
    assert.deepEqual(soon.map((n) => [n.data.stage, n.data.expiresOn]).sort(), [[30, plus(25)], [7, plus(5)]].sort());
    data(await setDate(doc.id, today()));
    await remind();
    assert.ok((await notices("document_expiring")).some((n) => n.data.stage === 0 && n.title === "Your CR certificate expires today"));
    assert.ok((await tab("expiring")).items.some((i) => i.id === doc.id && i.daysLeft === 0), "still valid on its last day");
    // A date that has passed: expired (the badge, the tab), one late notice
    data(await setDate(doc.id, plus(-3)));
    const since = mails.length;
    await remind();
    await remind();
    const late = await notices("document_expired");
    assert.deepEqual([late.length, late[0].title], [1, "Your CR certificate has expired"]);
    assert.match((await latestMailTo("ops@sidra.qa", /has expired/, since)).text, /Documents & agreement/);
    assert.ok((await tab("expired")).items.some((i) => i.id === doc.id && i.expiry === "expired" && i.daysLeft === -3));
    assert.equal((await cr()).current.expiry, "expired");
    // Nothing while a renewal waits for Cleany's team
    const waiting = data(await renew({ kind: "cr", expiresOn: plus(365) }, pdf("CR next.pdf")), 201).expiring.find((e) => e.kind === "cr").renewal.id;
    data(await setDate(doc.id, plus(6)));
    await remind();
    assert.ok(!(await notices("document_expiring")).some((n) => n.data.expiresOn === plus(6)), "the company did its part");
    data(await team("POST", `/api/v1/companies/${SIDRA}/documents/${waiting}/review`, { token: admin, body: { decision: "reject", note: "Test: not needed" } }));
    await remind();
    assert.ok((await notices("document_expiring")).some((n) => n.data.expiresOn === plus(6) && n.data.stage === 7), "turned down: reminded again");
    // Date missing: the tab (Cleany's team adds or corrects it)
    data(await setDate(doc.id, null));
    assert.ok((await tab("missing")).items.some((i) => i.id === doc.id));
    expectError(await setDate(doc.id, "1999-12-31"), 400, "EXPIRY_PAST");
    data(await setDate(doc.id, plus(365)));

    // A driver's licence: the company is told 30 and 7 days before and on the day
    const team_ = data(await call("GET", "/api/v1/team", { token: sidra })).members;
    const before_ = team_.find((m) => m.id === MARIA).driver.licenceExpiry;
    try {
      data(await call("PATCH", `/api/v1/team/${MARIA}/driver`, { token: sidra, body: { licenceExpiry: plus(7) } }));
      await remind();
      await remind();
      const told = (await bell()).filter((n) => n.kind === "driver_licence_expiring" && n.data.staffId === MARIA && n.data.expiresOn === plus(7));
      assert.deepEqual([told.length, told[0].title], [1, "Maria Santos's driving licence expires in 7 days"]);
    } finally {
      data(await call("PATCH", `/api/v1/team/${MARIA}/driver`, { token: sidra, body: { licenceExpiry: before_ } }));
    }
  });
});

describe("[d73] the shop's reports: the numbers and how they add up, the filters, every order, Excel and PDF", () => {
  let owner;
  const today = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
  /** A file from the API: its headers and bytes (a refusal answers JSON) */
  const file = async (path, lang = "en") => {
    const res = await fetch(`${API_URL}${path}`, { headers: { Authorization: `Bearer ${owner}`, "Accept-Language": lang } });
    return { status: res.status, type: res.headers.get("content-type") ?? "", name: res.headers.get("content-disposition") ?? "", body: Buffer.from(await res.arrayBuffer()) };
  };
  /** One file in a zip (an .xlsx), as text */
  const entry = (buf, name) => {
    for (let at = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])), n = buf.readUInt16LE(at + 10), c = buf.readUInt32LE(at + 16), i = 0; i < n; i++) {
      const size = buf.readUInt32LE(c + 20);
      const nameLen = buf.readUInt16LE(c + 28);
      const local = buf.readUInt32LE(c + 42);
      const own = buf.subarray(c + 46, c + 46 + nameLen).toString();
      c += 46 + nameLen + buf.readUInt16LE(c + 30) + buf.readUInt16LE(c + 32);
      if (own !== name) continue;
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const raw = buf.subarray(start, start + size);
      return (buf.readUInt16LE(local + 8) === 8 ? zlib.inflateRawSync(raw) : raw).toString("utf8");
    }
    return null;
  };
  before(async () => {
    owner = await signIn("ops@sidra.qa");
  });

  test("the report: each number now and before, adding up as its definitions say; the filters' choices; the company's shops only", async () => {
    const r = data(await call("GET", `/api/v1/shop/reports?from=2026-01-01&to=${today()}`, { token: owner }));
    assert.equal(r.period.to, today());
    assert.deepEqual(Object.keys(r.cards), ["orders", "grossSales", "discounts", "returns", "netSales", "deliveryFees", "collected", "owed", "cleanyFees", "keeps"]);
    for (const c of ["now", "before"]) {
      const v = (k) => r.cards[k][c];
      assert.equal(v("netSales"), r2(v("grossSales") - v("discounts") - v("returns")), `net sales (${c})`);
      assert.equal(v("keeps"), r2(v("netSales") + v("deliveryFees") - v("cleanyFees")), `what the shop keeps (${c})`);
    }
    assert.equal(r.cards.orders.now, Object.values(r.orders.byStatus).reduce((a, b) => a + b, 0));
    assert.equal(r.cards.cleanyFees.now, r2(r.cleany.charged - r.cleany.back));
    assert.equal(r.returns.count, r.returns.whole + r.returns.partial);
    assert.equal(r.cards.returns.now, r.returns.products);
    assert.equal(r.byMethod.reduce((a, m) => r2(a + m.collected), 0), r.cards.collected.now);
    // Sidra's shop only: its choices, no other shop, no table of shops (Cleany's team only)
    assert.deepEqual(r.options.stores.map((s) => s.key), ["sidra-mart"]);
    assert.ok(r.options.branches.every((b) => b.store === "sidra-mart"));
    assert.deepEqual(r.options.methods.map((m) => m.key), ["cash", "card_on_delivery", "online"]);
    assert.equal(r.shops, null);
    assert.equal(r.timeline.length, r.period.step === "day" ? r.period.days : new Set(r.timeline.map((x) => x.key)).size);
    assert.equal(r.definitions.length, 10);
    assert.ok(r.definitions.every((d) => d.label.en && d.label.ar && d.text.en && d.text.ar));
    expectError(await call("GET", "/api/v1/shop/reports?store=cleany", { token: owner }), 200, "STORE_NOT_FOUND");
    expectError(await call("GET", "/api/v1/shop/reports?from=2026-02-01&to=2026-01-01", { token: owner }), 200, "INVALID_PERIOD");
    expectError(await call("GET", "/api/v1/shop/reports?from=2025-01-01&to=2026-06-30", { token: owner }), 200, "PERIOD_TOO_LONG");
    expectError(await call("GET", "/api/v1/shop/reports?method=bitcoin", { token: owner }), 200, "VALIDATION_ERROR");
    // A filter narrows it: one payment method, one driver
    const cash = data(await call("GET", `/api/v1/shop/reports?from=2026-01-01&to=${today()}&method=cash`, { token: owner }));
    assert.ok(cash.byMethod.every((m) => m.key === "cash" || m.orders === 0));
    assert.ok(cash.cards.orders.now <= r.cards.orders.now);
    const driver = r.options.drivers[0];
    if (driver) {
      const one = data(await call("GET", `/api/v1/shop/reports?from=2026-01-01&to=${today()}&driver=${driver.id}`, { token: owner }));
      assert.ok(one.drivers.every((d) => d.id === driver.id));
    }
  });

  test("every order of the period, a page at a time, by where it is now", async () => {
    const all = data(await call("GET", `/api/v1/shop/reports/orders?from=2026-01-01&to=${today()}&pageSize=2`, { token: owner }));
    assert.deepEqual([all.page, all.pageSize, all.pages], [1, 2, Math.max(1, Math.ceil(all.total / 2))]);
    assert.ok(all.orders.length <= 2);
    for (const o of all.orders) {
      assert.equal(o.store.key, "sidra-mart");
      assert.equal(o.total, r2(o.subtotal + o.deliveryFee));
      assert.ok(["new", "accepted", "ready", "out", "delivered", "cancelled"].includes(o.group));
    }
    const delivered = data(await call("GET", `/api/v1/shop/reports/orders?from=2026-01-01&to=${today()}&status=delivered&pageSize=100`, { token: owner }));
    assert.ok(delivered.orders.every((o) => o.status === "delivered" && o.deliveredAt));
    assert.ok(delivered.total <= all.total);
    const pageTwo = data(await call("GET", `/api/v1/shop/reports/orders?from=2026-01-01&to=${today()}&pageSize=1&page=2`, { token: owner }));
    if (all.total > 1) assert.notEqual(pageTwo.orders[0].id, all.orders[0].id);
  });

  test("the downloads: Excel with every sheet (Arabic reads right to left), the PDF (or PDF_UNAVAILABLE without a browser)", async () => {
    const query = `from=2026-01-01&to=${today()}`;
    const xlsx = await file(`/api/v1/shop/reports/file?format=xlsx&${query}`);
    assert.equal(xlsx.status, 200);
    assert.equal(xlsx.type, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    assert.match(xlsx.name, new RegExp(`filename="cleany-shop-report-sidra-mart-2026-01-01-to-${today()}.xlsx"`));
    assert.equal(xlsx.body.subarray(0, 2).toString(), "PK");
    const sheets = [...entry(xlsx.body, "xl/workbook.xml").matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(sheets, ["Summary", "By month", "Orders", "Products", "Categories", "Branches", "Drivers", "Employees", "Returns", "Low stock", "How each number is counted"]);
    assert.match(entry(xlsx.body, "xl/worksheets/sheet1.xml"), /Shop report: Sidra Mart/);
    // In Arabic: the login's language, or `lang`
    const ar = await file(`/api/v1/shop/reports/file?format=xlsx&store=sidra-mart&${query}`, "ar");
    assert.deepEqual([...entry(ar.body, "xl/workbook.xml").matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]).slice(0, 3), ["الملخص", "حسب الشهر", "الطلبات"]);
    assert.match(entry(ar.body, "xl/worksheets/sheet3.xml"), /rightToLeft="1"/);
    assert.match(ar.name, /cleany-shop-report-sidra-mart-/);
    const en = await file(`/api/v1/shop/reports/file?format=xlsx&lang=en&${query}`, "ar");
    assert.equal([...entry(en.body, "xl/workbook.xml").matchAll(/<sheet name="([^"]+)"/g)][0][1], "Summary");
    const pdf = await file(`/api/v1/shop/reports/file?format=pdf&${query}`);
    if (pdf.type.includes("json")) assert.equal(JSON.parse(pdf.body.toString()).code, "PDF_UNAVAILABLE");
    else assert.deepEqual([pdf.type, pdf.body.subarray(0, 5).toString()], ["application/pdf", "%PDF-"]);
    expectError(await call("GET", `/api/v1/shop/reports/file?format=docx&${query}`, { token: owner }), 200, "VALIDATION_ERROR");
  });
});

describe("[d74] the change log: who changed what, each field before and after, never a password or a code; Cleany's team as Cleany", () => {
  // Sidra (ops@sidra.qa its owner, desk@sidra.qa a manager): a product and a team member made here, so the entries are known
  const stamp = randomUUID().slice(0, 6);
  const name = `E2E Log ${stamp}`;
  const person = `E2E Log Staff ${stamp}`;
  let owner, manager, me, main, product, member;
  const log = (query = {}, token = owner) => call("GET", `/api/v1/change-log?${new URLSearchParams({ q: name, ...query })}`, { token });
  const field = (entry, key) => entry.changes.find((c) => c.field === key);
  before(async () => {
    owner = await signIn("ops@sidra.qa");
    manager = await signIn("desk@sidra.qa");
    me = data(await call("GET", "/api/v1/me", { token: owner }));
    [main] = data(await call("GET", "/api/v1/shop/branches?store=sidra-mart", { token: owner }));
    const [category] = data(await call("GET", "/api/v1/shop/categories?store=sidra-mart", { token: owner }));
    product = data(await call("POST", "/api/v1/shop/products", { token: owner, body: { store: "sidra-mart", category: category.key, nameEn: name, price: 20 } }), 201);
  });
  after(async () => {
    if (product) await call("DELETE", `/api/v1/shop/products/${product.id}`, { token: owner });
    if (member) await call("DELETE", `/api/v1/team/${member.id}`, { token: owner });
  });

  test("a login's changes: what it added, each field it changed, the stock with its reason; by area, person and day, a page at a time", async () => {
    data(await call("PATCH", `/api/v1/shop/products/${product.id}`, { token: owner, body: { price: 22.5 } }));
    data(await call("POST", `/api/v1/shop/products/${product.id}/stock`, { token: owner, body: { reason: "received", qty: 3, branch: main.id, note: "E2E log" } }));
    // An edit that changes nothing isn't written
    data(await call("PATCH", `/api/v1/shop/products/${product.id}`, { token: owner, body: { price: 22.5 } }));
    const all = data(await log());
    assert.deepEqual(all.items.map((e) => e.action), ["shop_product.stock", "shop_product.update", "shop_product.create"]);
    assert.deepEqual([all.total, all.page, all.pages], [3, 1, 1]);
    for (const e of all.items) {
      assert.deepEqual([e.by.type, e.by.id, e.by.name, e.by.label], ["company_user", me.user.id, me.user.name, null]);
      assert.deepEqual([e.entity.type, e.entity.id, e.entity.name, e.store.key], ["shop_product", product.id, name, "sidra-mart"]);
      assert.ok(e.actionText.en && e.actionText.ar && e.store.nameEn);
    }
    const [stock, update, create] = all.items;
    assert.deepEqual([create.area, field(create, "nameEn").before, field(create, "nameEn").after, field(create, "price").after], ["products", null, name, 20]);
    const price = field(update, "price");
    assert.deepEqual([price.before, price.after, price.kind, price.label.en, price.label.ar], [20, 22.5, "money", "Price", "السعر"]);
    assert.equal(stock.area, "stock");
    assert.deepEqual([field(stock, "stock").before, field(stock, "stock").after], [0, 3]);
    assert.deepEqual([field(stock, "reason").after, field(stock, "qty").after, field(stock, "note").after, field(stock, "branch").after.en], ["received", 3, "E2E log", main.nameEn]);
    // Who appears (the filter's choices)
    assert.ok(all.people.some((p) => p.type === "company_user" && p.id === me.user.id && p.name === me.user.name));
    // The filters
    assert.deepEqual(data(await log({ area: "stock" })).items.map((e) => e.action), ["shop_product.stock"]);
    assert.deepEqual(data(await log({ area: "products" })).items.map((e) => e.action), ["shop_product.update", "shop_product.create"]);
    assert.equal(data(await log({ area: "team" })).total, 0);
    assert.equal(data(await log({ by: me.user.id })).total, 3);
    assert.equal(data(await log({ by: "cleany" })).total, 0);
    const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
    assert.equal(data(await log({ from: today, to: today })).total, 3);
    assert.equal(data(await log({ to: "2026-01-01" })).total, 0);
    const paged = data(await log({ pageSize: 2, page: 2 }));
    assert.deepEqual([paged.items.map((e) => e.action), paged.pages], [["shop_product.create"], 2]);
    expectError(await log({ area: "money" }), 200, "VALIDATION_ERROR");
    // A manager reads it too
    assert.equal(data(await log({}, manager)).total, 3);
  });

  test("the team and the Team app: a sign-in turned on says a new password was set, never the password; an invitation, never its code", async () => {
    member = data(await addMember(owner, { name: person, skills: ["res_regular"], shift: { days: ["sun"], from: "08:00", to: "16:00" } }), 201);
    const password = `Log-${stamp}-pass77`;
    data(await call("POST", `/api/v1/team/${member.id}/login`, { token: owner, body: { password } }));
    const invite = data(await call("POST", `/api/v1/team/${member.id}/invite`, { token: owner }));
    const entries = data(await log({ q: person, area: "team" }));
    assert.deepEqual(entries.items.map((e) => e.action), ["staff.invite", "staff.login_on", "staff.create"]);
    const on = entries.items[1];
    assert.deepEqual([field(on, "teamApp").before, field(on, "teamApp").after, field(on, "newPassword").after], [false, true, true]);
    assert.equal(field(entries.items[2], "name").after, person);
    const text = JSON.stringify(entries);
    assert.ok(!text.includes(password), "never the password");
    assert.ok(!text.includes(invite.code), "never the invitation's code");
  });

  test("Cleany's team's change to the shop: the company reads Cleany, the team the person; System -> Audit log by who and by company", async (t) => {
    if (!ADMIN.password) return t.skip("set DASHBOARD_API_URL, ADMIN_EMAIL and ADMIN_PASSWORD");
    const admin = data(await team("POST", "/api/v1/auth/login", { body: ADMIN })).accessToken;
    data(await team("PATCH", `/api/v1/shop/products/${product.id}`, { token: admin, body: { price: 24 } }));
    // The same price again: nothing written
    data(await team("PATCH", `/api/v1/shop/products/${product.id}`, { token: admin, body: { price: 24 } }));
    const ours = data(await log({ by: "cleany" }));
    assert.equal(ours.total, 1);
    const [entry] = ours.items;
    assert.deepEqual([entry.action, entry.by.type, entry.by.id, entry.by.name, entry.by.label], ["shop_product.update", "cleany", null, null, { en: "Cleany", ar: "كليني" }]);
    assert.deepEqual([field(entry, "price").before, field(entry, "price").after], [22.5, 24]);
    assert.ok(data(await log()).people.some((p) => p.type === "cleany" && p.id === null && p.name === null));
    // The team: the company's page -> Change log, with the person's name
    const theirs = data(await team("GET", `/api/v1/companies/${me.company.id}/change-log?${new URLSearchParams({ q: name })}`, { token: admin }));
    assert.equal(theirs.total, data(await log()).total);
    assert.deepEqual([theirs.items[0].by.type, theirs.items[0].by.label], ["cleany", null]);
    assert.ok(theirs.items[0].by.id && theirs.items[0].by.name);
    // The company can't find the team's entries by the person's name; "Cleany" finds them
    assert.equal(data(await log({ q: theirs.items[0].by.name, by: "cleany" })).total, 0);
    assert.ok(data(await log({ q: "cleany", by: "cleany" })).items.some((e) => e.id === entry.id));
    expectError(await team("GET", `/api/v1/companies/${randomUUID()}/change-log`, { token: admin }), 400, "COMPANY_NOT_FOUND");
    // System -> Audit log: the companies' logins' entries and the team's, each with the company
    const audit = (query) => team("GET", `/api/v1/audit-log?${new URLSearchParams({ search: name, companyId: me.company.id, ...query })}`, { token: admin });
    const companies = data(await audit({ actor: "companies" }));
    assert.equal(companies.total, 3);
    assert.ok(companies.items.every((r) => r.actor.type === "company_user" && r.actor.name === me.user.name && r.company.id === me.company.id && r.by === null));
    const byTeam = data(await audit({ actor: "team" }));
    assert.deepEqual(byTeam.items.map((r) => [r.action, r.actor.type, r.actor.id === r.by.id, r.store]), [["shop_product.update", "user", true, "sidra-mart"]]);
    assert.ok(data(await team("GET", "/api/v1/audit-log/actions", { token: admin })).companies.some((c) => c.id === me.company.id && c.nameEn));
  });
});

describe("[d75] Buy X, get Y free on a product: its days, one offer at a time, in the change log", () => {
  const name = `E2E Offer ${randomUUID().slice(0, 6)}`;
  let owner, product;
  before(async () => {
    owner = await signIn("ops@sidra.qa");
    const [category] = data(await call("GET", "/api/v1/shop/categories?store=sidra-mart", { token: owner }));
    product = data(
      await call("POST", "/api/v1/shop/products", { token: owner, body: { store: "sidra-mart", category: category.key, nameEn: name, price: 10, offer: { buy: 2, get: 1, from: "2030-01-01", to: "2030-01-31" } } }),
      201,
    );
  });
  after(async () => {
    if (product) await call("DELETE", `/api/v1/shop/products/${product.id}`, { token: owner });
  });

  test("the offer's days (not on before them), its checks, a price before the offer ending it and back, each change in the change log", async () => {
    assert.deepEqual([product.offer.buy, product.offer.get, product.offer.from, product.offer.to, product.offer.on, product.offer.text.en], [2, 1, "2030-01-01", "2030-01-31", false, "Buy 2, get 1 free"]);
    const patch = (body) => call("PATCH", `/api/v1/shop/products/${product.id}`, { token: owner, body });
    expectError(await patch({ offer: { buy: 1, get: 1, from: "2030-02-01", to: "2030-01-01" } }), 400, "VALIDATION_ERROR");
    expectError(await patch({ offer: { buy: 11, get: 1 } }), 400, "VALIDATION_ERROR");
    expectError(await patch({ offer: { buy: 1, get: 1, to: "2030-02-30" } }), 400, "VALIDATION_ERROR");
    // A price before the offer ends it; Buy 1 get 1 (from now, until taken off) ends the price before the offer
    const was = data(await patch({ wasPrice: 12 }));
    assert.deepEqual([was.wasPrice, was.offer], [12, null]);
    const on = data(await patch({ offer: { buy: 1, get: 1 } }));
    assert.deepEqual([on.wasPrice, on.offer.on, on.offer.from, on.offer.to], [null, true, null, null]);
    // The change log: each change of the offer, before and after
    const log = data(await call("GET", `/api/v1/change-log?${new URLSearchParams({ q: name, area: "products" })}`, { token: owner })).items;
    const offer = (e) => e.changes.find((c) => c.field === "offer");
    assert.deepEqual(log.map((e) => e.action), ["shop_product.update", "shop_product.update", "shop_product.create"]);
    assert.deepEqual([offer(log[0]).kind, offer(log[0]).label.en, offer(log[0]).before, offer(log[0]).after], ["offer", "Buy X, get Y free", null, { buy: 1, get: 1, from: null, to: null }]);
    assert.deepEqual([offer(log[1]).before, offer(log[1]).after], [{ buy: 2, get: 1, from: "2030-01-01", to: "2030-01-31" }, null]);
    assert.deepEqual(log[1].changes.find((c) => c.field === "wasPrice").after, 12);
    assert.deepEqual(log[0].changes.find((c) => c.field === "wasPrice").after, null);
    assert.deepEqual(offer(log[2]).after, { buy: 2, get: 1, from: "2030-01-01", to: "2030-01-31" });
  });
});

describe("[o1] the shop's overview on the company's home: the lists' and the report's numbers, each part by role, a branch login's branches", () => {
  // Sidra (sidra-mart; ops@sidra.qa its owner) with a branch of its own for a branch manager, and a login for each role
  const MARIA = "5a1d0000-0000-4000-8002-000000000001";
  const today = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const plus = (n) => new Date(Date.parse(`${today()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  let owner, branch;
  const logins = [];
  /** A colleague invited with this role (and branches) who accepts: { id, token } */
  async function colleague(role, branches) {
    const email = `e2e-o1-${role.replace("_", "-")}-${randomUUID().slice(0, 8)}@example.qa`;
    const since = mails.length;
    const invited = data(await call("POST", "/api/v1/users", { token: owner, body: { email, name: `E2E ${role}`, role, ...(branches ? { branches } : {}) } }), 201);
    const token = tokenIn(await latestMailTo(email, /accept-invite\?token=/, since));
    const accepted = data(await call("POST", "/api/v1/auth/accept-invite", { body: { token, name: `E2E ${role}`, password: "overview2026x" } }));
    logins.push(invited.user.id);
    return { id: invited.user.id, token: accepted.accessToken };
  }
  const overview = async (token) => data(await call("GET", "/api/v1/shop/overview", { token }));
  before(async () => {
    owner = await signIn("ops@sidra.qa");
    branch = data(await call("POST", "/api/v1/shop/branches", { token: owner, body: { store: "sidra-mart", nameEn: "E2E Overview Branch" } }), 201);
  });
  after(async () => {
    for (const id of logins) await call("DELETE", `/api/v1/users/${id}`, { token: owner });
    if (branch) await call("DELETE", `/api/v1/shop/branches/${branch.id}`, { token: owner });
  });

  test("the owner: what needs the shop as its lists count it, the report's numbers, its stock, card money and documents", async () => {
    const o = await overview(owner);
    assert.equal(o.today, today());
    // Needs you now: the Shop orders and Returns tabs' own counts
    const orders = data(await call("GET", "/api/v1/shop/orders?tab=new&pageSize=1", { token: owner })).counts;
    assert.equal(o.needs.orders.new, orders.new);
    assert.equal(o.needs.orders.out, orders.out);
    assert.equal(o.needs.orders.late, orders.late, "running late: the Late tab's count");
    assert.ok(o.needs.orders.noDriver + o.needs.orders.failed <= orders.ready);
    const returns = data(await call("GET", "/api/v1/shop/returns?tab=new&pageSize=1", { token: owner })).counts;
    assert.deepEqual([o.needs.returns.decide, o.needs.returns.withCleany], [returns.new, returns.escalated]);
    assert.ok(o.needs.returns.collect <= returns.accepted);
    // The numbers: today and this month as the report counts them, against the period before; the last 30 days
    const day = data(await call("GET", `/api/v1/shop/reports?from=${today()}&to=${today()}`, { token: owner }));
    const month = data(await call("GET", "/api/v1/shop/reports", { token: owner }));
    assert.deepEqual(o.numbers.today.cards, day.cards);
    assert.deepEqual([o.numbers.today.previous, o.numbers.month.cards, o.numbers.month.previous], [day.period.previous, month.cards, month.period.previous]);
    assert.deepEqual([o.numbers.days.length, o.numbers.days[0].key, o.numbers.days.at(-1).key], [30, plus(-29), today()]);
    assert.deepEqual(o.numbers.definitions.map((d) => d.key), Object.keys(day.cards));
    // Stock: as Products & stock counts it
    const products = data(await call("GET", "/api/v1/shop/products?pageSize=1", { token: owner })).counts;
    assert.deepEqual([o.stock.low, o.stock.out, o.stock.waiting + o.stock.turnedDown], [products.low, products.out, products.review]);
    // Card money: as on the Wallet page
    const cards = data(await call("GET", "/api/v1/wallets", { token: owner })).cards;
    assert.deepEqual(o.cards, cards ? { payableNow: cards.payableNow, coming: cards.coming, nextAt: cards.nextAt } : null);
    // Documents: the ones Documents & agreement shows as expired, running out, without a date, or turned down
    const docs = data(await call("GET", "/api/v1/documents", { token: owner })).expiring;
    assert.deepEqual(
      o.alerts.documents.map((d) => d.kind),
      docs.filter((e) => e.current && (e.current.expiry !== "valid" || e.renewal?.status === "rejected")).map((e) => e.kind),
    );
    assert.ok(!o.alerts.shops.some((s) => s.key === "sidra-mart"), "Sidra Mart is in the app");
  });

  test("a driver's licence running out shows, with its days left", async () => {
    const before_ = data(await call("GET", "/api/v1/team", { token: owner })).members.find((m) => m.id === MARIA).driver.licenceExpiry;
    try {
      data(await call("PATCH", `/api/v1/team/${MARIA}/driver`, { token: owner, body: { licenceExpiry: plus(1) } }));
      const maria = (await overview(owner)).alerts.drivers.find((d) => d.id === MARIA);
      assert.deepEqual([maria.name, maria.licence, maria.daysLeft, maria.licenceExpiry], ["Maria Santos", "expiring", 1, plus(1)]);
    } finally {
      data(await call("PATCH", `/api/v1/team/${MARIA}/driver`, { token: owner, body: { licenceExpiry: before_ } }));
    }
    assert.ok(!(await overview(owner)).alerts.drivers.some((d) => d.id === MARIA && d.licenceExpiry === plus(1)));
  });

  test("each role gets its parts only; a branch manager counts its branches' orders and returns", async () => {
    const full = await overview(owner);
    const parts = (o) => ["needs", "stock", "numbers", "cards"].filter((k) => o[k] !== null).concat(o.alerts.documents ? ["documents"] : [], o.alerts.drivers ? ["drivers"] : []);
    const accounts = await colleague("accounts");
    const a = await overview(accounts.token);
    assert.deepEqual(parts(a), ["numbers", ...(full.cards ? ["cards"] : [])]);
    assert.deepEqual([a.numbers.today.cards, a.cards], [full.numbers.today.cards, full.cards]);
    const products = await colleague("products");
    assert.deepEqual(parts(await overview(products.token)), ["stock"]);
    const orders = await colleague("orders");
    const o = await overview(orders.token);
    assert.deepEqual(parts(o), ["needs", "drivers"]);
    assert.deepEqual(o.needs, full.needs);
    // A branch manager of a branch with no orders yet: none waiting there; the company's stock as Products & stock shows it
    const bm = await colleague("branch_manager", [branch.id]);
    const b = await overview(bm.token);
    assert.deepEqual(parts(b), ["needs", "stock", "drivers"]);
    assert.deepEqual(b.needs, { orders: { new: 0, noDriver: 0, failed: 0, out: 0, late: 0, noPhoto: 0 }, returns: { decide: 0, collect: 0, withCleany: 0 } });
    assert.deepEqual(b.stock, full.stock);
  });

  test("Cleany's own company: its shop's orders and numbers; no stock, card money or documents (kept in Cleany's dashboard)", async () => {
    const cleany = await overview(await signIn("ops@cleany.qa"));
    assert.ok(cleany.needs && cleany.numbers);
    assert.deepEqual([cleany.stock, cleany.cards, cleany.alerts.documents], [null, null, null]);
  });
});

describe("[r2] the shop's reports: by product, category or employee; each employee's work, card payments and card money", () => {
  // Sidra (sidra-mart; ops@sidra.qa its owner), from the start of the year to today
  const today = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
  let owner, worker;
  const report = async (q = "") => data(await call("GET", `/api/v1/shop/reports?from=2026-01-01&to=${today()}${q}`, { token: owner }));
  before(async () => {
    owner = await signIn("ops@sidra.qa");
  });
  after(async () => {
    if (worker) await call("DELETE", `/api/v1/users/${worker.id}`, { token: owner });
  });

  test("a product or a category: the money of its lines, the numbers counted per order null; the card money stays the company's", async () => {
    const all = await report();
    assert.equal(all.byLine, false);
    const top = all.products.top[0];
    assert.ok(top, "a product was sold");
    const one = await report(`&product=${top.id}`);
    assert.equal(one.byLine, true);
    for (const k of ["deliveryFees", "collected", "owed", "cleanyFees", "keeps"]) assert.deepEqual(one.cards[k], { now: null, before: null }, k);
    assert.deepEqual(one.products.top.map((p) => p.id), [top.id]);
    assert.equal(r2(one.cards.grossSales.now - one.cards.discounts.now), top.sales, "its lines at the price paid");
    assert.equal(one.cards.netSales.now, r2(top.sales - top.returnedValue));
    assert.ok(one.cards.orders.now <= all.cards.orders.now);
    assert.ok(one.byMethod.every((m) => m.collected === null && m.owed === null) && one.drivers.every((d) => d.cash === null));
    assert.deepEqual([one.payments, one.cardMoney, one.filters.product], [null, all.cardMoney, top.id]);
    // A category: its products' lines
    const cat = all.categories[0];
    const id = all.options.categories.find((c) => c.store === cat.store && c.nameEn === cat.nameEn).id;
    const byCat = await report(`&category=${id}`);
    assert.deepEqual(byCat.categories.map((c) => c.key), [cat.key]);
    assert.equal(r2(byCat.cards.grossSales.now - byCat.cards.discounts.now), cat.sales);
    expectError(await call("GET", "/api/v1/shop/reports?product=nope", { token: owner }), 200, "VALIDATION_ERROR");
  });

  test("each employee's work: a products login's stock changes count; an employee's filter keeps to them", async () => {
    const email = `e2e-r2-${randomUUID().slice(0, 8)}@example.qa`;
    const since = mails.length;
    const invited = data(await call("POST", "/api/v1/users", { token: owner, body: { email, name: "E2E Stock Keeper", role: "products" } }), 201);
    const token = tokenIn(await latestMailTo(email, /accept-invite\?token=/, since));
    worker = { id: invited.user.id, token: data(await call("POST", "/api/v1/auth/accept-invite", { body: { token, name: "E2E Stock Keeper", password: "reports2026x" } })).accessToken };
    const product = (await report()).options.products[0];
    data(await call("POST", `/api/v1/shop/products/${product.id}/stock`, { token: worker.token, body: { reason: "received", qty: 1 } }));
    data(await call("POST", `/api/v1/shop/products/${product.id}/stock`, { token: worker.token, body: { reason: "damaged", qty: 1 } }));
    const mine = await report(`&employee=${worker.id}`);
    assert.deepEqual(
      mine.employees.map((u) => [u.id, u.role, u.stockChanges, u.accepted]),
      [[worker.id, "products", 2, 0]],
    );
    assert.equal(mine.cards.orders.now, 0, "the orders they accepted or rejected: none");
    assert.ok(mine.options.employees.some((u) => u.id === worker.id));
    const all = await report();
    const hamad = all.employees.find((u) => u.role === "owner");
    assert.ok(hamad && hamad.accepted > 0 && hamad.minutesToAccept !== null, "the owner accepted orders");
    const theirs = await report(`&employee=${hamad.id}`);
    assert.deepEqual(theirs.employees.map((u) => u.id), [hamad.id]);
    assert.ok(theirs.cards.orders.now > 0 && theirs.cards.orders.now <= all.cards.orders.now);
  });

  test("card payments and card money: as the wallet shows them; the Excel has the employees and both", async () => {
    const all = await report();
    for (const k of ["paid", "failed", "waiting", "unpaidOrders", "refunded", "refundsWaiting"]) assert.ok(all.payments[k].count >= 0 && all.payments[k].amount >= 0, k);
    // Paid in cash only: no card payments
    const cash = await report("&method=cash");
    assert.ok(Object.values(cash.payments).every((v) => v.count === 0));
    // Card money: now as on the Wallet page; the payouts made in the period as in the wallet's history
    const wallet = data(await call("GET", "/api/v1/wallets", { token: owner })).cards;
    assert.deepEqual([all.cardMoney.payableNow, all.cardMoney.coming, all.cardMoney.nextAt], [wallet.payableNow, wallet.coming, wallet.nextAt]);
    const payouts = data(await call("GET", "/api/v1/wallets/history?kind=payout&pageSize=100", { token: owner })).items.filter((x) => x.status === "successful" && x.paidOn >= "2026-01-01");
    assert.deepEqual([all.cardMoney.payouts.count, all.cardMoney.payouts.amount], [payouts.length, r2(payouts.reduce((a, x) => a - x.amount, 0))]);
    const xlsx = await fetch(`${API_URL}/api/v1/shop/reports/file?format=xlsx&from=2026-01-01&to=${today()}`, { headers: { Authorization: `Bearer ${owner}` } });
    assert.equal(xlsx.status, 200);
    const book = Buffer.from(await xlsx.arrayBuffer());
    /** One file in the zip, as text */
    const entry = (name) => {
      for (let at = book.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])), n = book.readUInt16LE(at + 10), c = book.readUInt32LE(at + 16), i = 0; i < n; i++) {
        const size = book.readUInt32LE(c + 20);
        const nameLen = book.readUInt16LE(c + 28);
        const local = book.readUInt32LE(c + 42);
        const own = book.subarray(c + 46, c + 46 + nameLen).toString();
        c += 46 + nameLen + book.readUInt16LE(c + 30) + book.readUInt16LE(c + 32);
        if (own !== name) continue;
        const start = local + 30 + book.readUInt16LE(local + 26) + book.readUInt16LE(local + 28);
        const raw = book.subarray(start, start + size);
        return (book.readUInt16LE(local + 8) === 8 ? zlib.inflateRawSync(raw) : raw).toString("utf8");
      }
      return null;
    };
    assert.match(entry("xl/workbook.xml"), /<sheet name="Drivers"[^>]*\/><sheet name="Employees"/);
    const summary = entry("xl/worksheets/sheet1.xml");
    for (const words of ["Card payments", "Card money (the whole company)", "Cleany can pay out now", "Employee"]) assert.ok(summary.includes(words), words);
  });
});

/** CRC-32 (a zip's entries) */
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** A .zip of these files (deflated) */
function zip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, "utf8");
    const body = zlib.deflateRawSync(raw);
    const file = Buffer.from(name, "utf8");
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc32(raw), 14);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt32LE(raw.length, 22);
    head.writeUInt16LE(file.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc32(raw), 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(file.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(head, file, body);
    central.push(entry, file);
    offset += head.length + file.length + body.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

/** A small Excel file: one sheet, the texts of its first row as shared strings and the others inline, numbers as numbers */
function xlsx(rows) {
  const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const shared = rows[0].map(String);
  const cell = (v, r, c) => {
    const ref = `${String.fromCharCode(65 + c)}${r + 1}`;
    if (r === 0) return `<c r="${ref}" t="s"><v>${c}</v></c>`;
    return typeof v === "number" ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`;
  };
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r, c)).join("")}</row>`).join("")}</sheetData></worksheet>`;
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  return zip({
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${rel}"><sheets><sheet name="Products" sheetId="1" r:id="rId7"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="${rel}/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId7" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/sharedStrings.xml": `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${shared.length}" uniqueCount="${shared.length}">${shared.map((s) => `<si><t>${esc(s)}</t></si>`).join("")}</sst>`,
    "xl/worksheets/sheet1.xml": sheet,
  });
}

describe("paid promotion (25 November 2026): a company buys Featured from its main wallet", () => {
  const SIDRA = "5a1d0000-0000-4000-8000-000000000001";
  let owner;
  let manager;
  let admin;
  before(async () => {
    owner = await signIn("ops@sidra.qa");
    manager = await signIn("desk@sidra.qa");
    if (ADMIN.password) admin = (await team("POST", "/api/v1/auth/login", { body: ADMIN })).body.data?.accessToken ?? null;
  });

  test("seen with the wallet, bought with its money: too little refused; paid, it runs now and ends by itself", async (t) => {
    if (!admin) return t.skip("needs the team, to put the wallet back as it was");
    const page = data(await call("GET", "/api/v1/promotion", { token: owner }));
    assert.deepEqual([page.canBuy, page.periods], [true, { week: 7, month: 30 }]);
    assert.ok(page.prices.featured.week >= 0 && page.prices.premium.month >= page.prices.premium.week);
    assert.equal(data(await call("GET", "/api/v1/promotion", { token: manager })).wallet, page.wallet, "a manager sees it");
    expectError(await call("POST", "/api/v1/promotion", { token: manager, body: { level: "featured", period: "week" } }), 400, "NOT_ALLOWED");
    expectError(await call("POST", "/api/v1/promotion", { token: owner, body: { level: "gold", period: "week" } }), 400, "VALIDATION_ERROR");
    // Just enough for a Featured week: a credit from Cleany's team first (taken back at the end)
    const price = page.prices.featured.week;
    const topUp = Math.max(0, price - page.wallet) + 1;
    const credit = (await team("POST", `/api/v1/companies/${SIDRA}/wallet/adjustments`, { token: admin, body: { amount: topUp, reason: "E2E promotion" } })).body.data;
    const before = data(await call("GET", "/api/v1/promotion", { token: owner })).wallet;
    if (before < page.prices.premium.month) {
      expectError(await call("POST", "/api/v1/promotion", { token: owner, body: { level: "premium", period: "month" } }), 400, "WALLET_TOO_LOW");
    }
    const bought = data(await call("POST", "/api/v1/promotion", { token: owner, body: { level: "featured", period: "week" } }), 201);
    assert.deepEqual([bought.level, bought.days, bought.price, bought.source, bought.status], ["featured", 7, price, price > 0 ? "purchase" : "cleany", "running"]);
    assert.equal(Math.round((Date.parse(bought.endsAt) - Date.parse(bought.startsAt)) / 86_400_000), 7);
    const after = data(await call("GET", "/api/v1/promotion", { token: owner }));
    assert.equal(after.listing, "featured");
    assert.equal(after.wallet, Math.round((before - price) * 100) / 100, "paid from the main wallet");
    const history = data(await call("GET", "/api/v1/wallets/history?kind=promotion&pageSize=5", { token: owner }));
    if (price > 0) assert.ok(history.items.some((r) => r.kind === "promotion" && r.amount === -price));
    // Cleany's team stops it (running: nothing back) and puts the wallet back
    const out = (await team("POST", `/api/v1/companies/${SIDRA}/promotions/${bought.id}/cancel`, { token: admin, body: { reason: "E2E" } })).body.data;
    assert.deepEqual([out.promotion.status, out.refunded], ["cancelled", 0]);
    // Paid `price`, credited `topUp`: the difference back
    const back = Math.round((price - topUp) * 100) / 100;
    if (back !== 0) await team("POST", `/api/v1/companies/${SIDRA}/wallet/adjustments`, { token: admin, body: { amount: back, reason: "E2E promotion back" } });
    assert.ok(credit?.id);
    assert.equal(data(await call("GET", "/api/v1/promotion", { token: owner })).wallet, page.wallet, "the wallet as it was");
  });

  test("Cleany's own company: its listing is Cleany's team's to set", async () => {
    const cleany = await signIn("ops@cleany.qa");
    assert.equal(data(await call("GET", "/api/v1/promotion", { token: cleany })).canBuy, false);
    expectError(await call("POST", "/api/v1/promotion", { token: cleany, body: { level: "featured", period: "week" } }), 400, "CLEANY_LISTING");
  });
});
