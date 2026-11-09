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
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import http from "node:http";
import { after, before, describe, test } from "node:test";

const API_URL = (process.env.API_URL || "http://localhost:4230").replace(/\/$/, "");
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

describe("the envelope", () => {
  test("an unknown route answers ROUTE_NOT_FOUND", async () => {
    const res = await call("GET", "/api/v1/nope");
    assert.equal(res.body.code, "ROUTE_NOT_FOUND");
  });

  test("no token answers 401 AUTH_REQUIRED", async () => {
    expectError(await call("GET", "/api/v1/me"), 401, "AUTH_REQUIRED");
  });
});
