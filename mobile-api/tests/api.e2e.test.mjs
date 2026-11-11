// End-to-end tests against a running Mobile API and a migrated, seeded database.
//
// Sign-up codes go by SMS to a catcher this file starts, so run the API with
//   SMS_PROVIDER=webhook SMS_WEBHOOK_URL=http://127.0.0.1:<TEST_SMS_PORT>/sms
// and then
//   API_URL=http://localhost:4130 TEST_SMS_PORT=4199 npm test
//
// They create members (and delete one), so point them at a disposable database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import http from "node:http";
import { after, before, describe, test } from "node:test";

const API_URL = (process.env.API_URL || "http://localhost:4130").replace(/\/$/, "");
const SMS_PORT = Number(process.env.TEST_SMS_PORT) || 4199;
const DEVICE = { "X-Device-Id": randomUUID(), "X-Platform": "android", "X-App-Version": "1.0.0" };

async function call(method, path, { token, body, lang = "en" } = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "Accept-Language": lang, ...DEVICE, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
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

// ---------------------------------------------------------------- SMS catcher
const sms = [];
let server;
before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      sms.push(JSON.parse(raw));
      res.writeHead(200, { "Content-Type": "application/json" }).end("{}");
    });
  });
  await new Promise((resolve) => server.listen(SMS_PORT, "127.0.0.1", resolve));
});
after(() => server?.close());

/** The 6-digit code in the latest SMS to this number */
async function codeSentTo(phone) {
  const digits = phone.replace(/\D/g, "");
  for (let i = 0; i < 50; i++) {
    const msg = sms.findLast((m) => String(m.to).replace(/\D/g, "") === digits);
    if (msg) return msg.message.match(/\b\d{6}\b/)[0];
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no SMS to ${phone}: run the API with SMS_PROVIDER=webhook SMS_WEBHOOK_URL=http://127.0.0.1:${SMS_PORT}/sms`);
}

const uniquePhone = () => `+1555${String(Date.now()).slice(-7)}`;
const PASSWORD = "Secret-123!";

describe("public", () => {
  test("unknown routes answer ROUTE_NOT_FOUND in the envelope", async () => {
    expectError(await call("POST", "/api/v1/nope"), 400, "ROUTE_NOT_FOUND");
  });

  test("app version check", async () => {
    const v = data(await call("GET", "/api/v1/app/version"));
    assert.equal(v.platform, "android");
    assert.equal(typeof v.updateRequired, "boolean");
  });

  test("the Terms of use, in English and Arabic", async () => {
    const en = data(await call("GET", "/api/v1/legal/terms"));
    assert.equal(en.kind, "terms");
    assert.ok(en.version >= 1);
    const ar = data(await call("GET", "/api/v1/legal/terms", { lang: "ar" }));
    assert.equal(ar.version, en.version);
    assert.notEqual(ar.title, en.title);
  });

  test("errors come back in the app's language", async () => {
    const ar = await call("POST", "/api/v1/auth/login", { body: { phone: "+15550000000", password: "Wrong-123!" }, lang: "ar" });
    assert.equal(ar.body.code, "INVALID_CREDENTIALS");
    assert.match(ar.body.message, /[؀-ۿ]/);
  });

  test("Sign in with Apple answers its own code when it isn't set up", async (t) => {
    const res = await call("POST", "/api/v1/auth/apple", { body: { identityToken: "x".repeat(40) } });
    if (res.body.code !== "APPLE_SIGN_IN_DISABLED") return t.skip("Apple is set up on this API");
    expectError(res, 400, "APPLE_SIGN_IN_DISABLED");
  });

  test("no token is a 401 AUTH_REQUIRED", async () => {
    expectError(await call("GET", "/api/v1/profile"), 401, "AUTH_REQUIRED");
  });
});

describe("services and prices", () => {
  // The demo data's partners (npm run db:seed:demo): Sidra and Najma show in Residential and Deep cleaning;
  // Sidra's Office cleaning wallet is empty, so it doesn't show there
  const SIDRA = "5a1d0000-0000-4000-8000-000000000001";
  const nextWeekday = (day) => {
    const d = new Date(Date.now() + 2 * 86400_000);
    while (d.getUTCDay() !== day) d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  };

  test("the catalog: categories with photos, who offers them and the booking rules", async () => {
    const c = data(await call("GET", "/api/v1/catalog"));
    const residential = c.categories.find((x) => x.key === "residential_cleaning");
    assert.ok(residential.photo?.small);
    assert.ok(residential.providers >= 3, "Cleany and the two partners");
    assert.ok(residential.lowest.hourly > 0);
    assert.ok(c.booking.windows.length === 3 && c.booking.maxTypes >= 1);
    assert.ok(Array.isArray(c.booking.closedDays));
    const ar = data(await call("GET", "/api/v1/catalog", { lang: "ar" }));
    assert.match(ar.categories[0].name, /[؀-ۿ]/);
  });

  test("a category: its services and its companies, Cleany first", async () => {
    const r = data(await call("GET", "/api/v1/catalog/residential_cleaning"));
    assert.equal(r.category.key, "residential_cleaning");
    assert.ok(r.types.some((t) => t.key === "res_regular"));
    assert.equal(r.providers[0].company.kind, "cleany");
    const sidra = r.providers.find((p) => p.company.id === SIDRA);
    assert.ok(sidra.services.every((s) => s.price === null || s.price > 0));
    const office = data(await call("GET", "/api/v1/catalog/office_cleaning"));
    assert.equal(office.providers.some((p) => p.company.id === SIDRA), false, "an empty category wallet hides the company there");
    expectError(await call("GET", "/api/v1/catalog/nope"), 200, "CATEGORY_NOT_FOUND");
  });

  test("the price: Cleany's by default, a partner's own, one discount and quotations", async () => {
    const body = { category: "residential_cleaning", types: ["res_regular"], rooms: 3, bathrooms: 2 };
    const cleany = data(await call("POST", "/api/v1/estimate", { body }));
    assert.equal(cleany.company.kind, "cleany");
    assert.equal(cleany.pricing, "estimate");
    const [line] = cleany.lines;
    assert.equal(line.amount, line.h * line.n * line.rate);
    assert.ok(line.name);
    assert.equal(cleany.total, cleany.services + cleany.materials);
    assert.equal(cleany.firstBooking, false, "a guest gets no first-booking discount");

    const morning = data(await call("POST", "/api/v1/estimate", { body: { ...body, companyId: SIDRA, date: nextWeekday(0), window: "morning", materials: "customer" } }));
    assert.equal(morning.materials, 0);
    assert.equal(morning.discount.kind, "morning");
    assert.equal(morning.total, Math.round((morning.services - morning.discount.amount) * 100) / 100);
    assert.notEqual(morning.lines[0].rate, line.rate, "each company sets its own price");

    const mixed = data(await call("POST", "/api/v1/estimate", { body: { category: "deep_cleaning", types: ["deep_home", "deep_upholstery"] } }));
    assert.equal(mixed.pricing, "quote");
    assert.equal(mixed.quote, "mixed");
    const asked = data(await call("POST", "/api/v1/estimate", { body: { ...body, wantsQuote: true } }));
    assert.equal(asked.pricing, "quote");

    expectError(await call("POST", "/api/v1/estimate", { body: { companyId: SIDRA, category: "office_cleaning", types: ["off_regular"] } }), 400, "SERVICE_NOT_OFFERED");
    expectError(await call("POST", "/api/v1/estimate", { body: { ...body, types: ["deep_home"] } }), 400, "SERVICE_NOT_OFFERED");
    expectError(await call("POST", "/api/v1/estimate", { body: { ...body, types: [] } }), 400, "VALIDATION_ERROR");
  });

  test("the partner companies customers can book, and a company's page", async () => {
    const MARJAN = "5a1d0000-0000-4000-8000-000000000002"; // its agreement isn't signed yet: not shown
    const { companies } = data(await call("GET", "/api/v1/companies"));
    const sidra = companies.find((c) => c.id === SIDRA);
    assert.ok(sidra, "an active partner with live services shows");
    assert.equal(companies.some((c) => c.id === MARJAN), false);
    assert.ok(sidra.services > 0 && sidra.categories.length > 0);
    assert.ok(sidra.hours.from && sidra.partnerSince);
    assert.equal(sidra.categories.some((k) => k.key === "office_cleaning"), false, "only the categories it can be booked in");
    const inCategory = data(await call("GET", "/api/v1/companies?category=residential_cleaning")).companies;
    assert.ok(inCategory.some((c) => c.id === SIDRA));
    assert.equal(data(await call("GET", "/api/v1/companies?category=office_cleaning")).companies.some((c) => c.id === SIDRA), false);

    const page = data(await call("GET", `/api/v1/companies/${SIDRA}`, { lang: "ar" }));
    assert.match(page.company.name, /[؀-ۿ]/);
    assert.ok(page.categories.length > 0 && page.categories.every((k) => k.services.length > 0));
    assert.ok(page.materialsPerHour >= 0);
    expectError(await call("GET", `/api/v1/companies/${MARJAN}`), 200, "COMPANY_NOT_FOUND");
    expectError(await call("GET", "/api/v1/companies/nope"), 200, "COMPANY_NOT_FOUND");
  });
});

describe("a member, from sign-up to deleting the account", () => {
  const phone = uniquePhone();
  let tokens;
  let legal;

  test("sign up by mobile number, accepting the latest terms", async () => {
    legal = {
      terms: data(await call("GET", "/api/v1/legal/terms")).version,
      privacy: data(await call("GET", "/api/v1/legal/privacy")).version,
    };
    const sent = data(await call("POST", "/api/v1/auth/register", { body: { name: "Test Member", phone, password: PASSWORD, acceptedLegal: legal } }));
    assert.equal(sent.channel, "sms");
    const code = await codeSentTo(phone);
    expectError(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: code === "000000" ? "111111" : "000000" } }), 400, "OTP_INVALID");
    tokens = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code } }), 201);
    assert.ok(tokens.accessToken && tokens.refreshToken);
    assert.equal(tokens.member.status, "active");
    assert.equal(tokens.member.phoneVerified, true);
  });

  test("an old terms version is refused at sign-up", async () => {
    if (legal.terms < 2) return;
    expectError(
      await call("POST", "/api/v1/auth/register", { body: { name: "Old Terms", phone: uniquePhone(), password: PASSWORD, acceptedLegal: { terms: legal.terms - 1 } } }),
      400,
      "LEGAL_VERSION_OUTDATED",
    );
  });

  test("the profile: nothing left to accept", async () => {
    const me = data(await call("GET", "/api/v1/profile", { token: tokens.accessToken }));
    assert.equal(me.name, "Test Member");
    assert.deepEqual(me.legalPending, []);
    assert.deepEqual(data(await call("GET", "/api/v1/legal/status", { token: tokens.accessToken })), { pending: [] });
  });

  test("refresh rotates the refresh token; the old one is refused", async () => {
    const next = data(await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: tokens.refreshToken } }));
    assert.notEqual(next.refreshToken, tokens.refreshToken);
    assert.ok(next.serverTime);
    expectError(await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: tokens.refreshToken } }), 401, "REFRESH_TOKEN_REUSED");
    // the reuse ended that sign-in: sign in again with the password
    tokens = data(await call("POST", "/api/v1/auth/login", { body: { phone, password: PASSWORD } }));
  });

  test("a wrong password", async () => {
    expectError(await call("POST", "/api/v1/auth/login", { body: { phone, password: "Wrong-123!" } }), 400, "INVALID_CREDENTIALS");
  });

  test("feedback, activity and time in the app", async () => {
    const fb = data(await call("POST", "/api/v1/feedback", { token: tokens.accessToken, body: { type: "improvement", message: "A test idea from the e2e tests." } }));
    assert.equal(fb.received, true);
    const screen = data(await call("POST", "/api/v1/app/activity", { token: tokens.accessToken, body: { type: "screen", screen: "profile" } }));
    assert.equal(screen.recorded, true);
    const event = data(await call("POST", "/api/v1/app/activity", { token: tokens.accessToken, body: { type: "event", name: "test_event", detail: "e2e" } }));
    assert.equal(event.recorded, true);
    expectError(await call("POST", "/api/v1/app/activity", { token: tokens.accessToken, body: { type: "event", name: "screen" } }), 400, "VALIDATION_ERROR");
    const usage = data(await call("POST", "/api/v1/app/usage", { token: tokens.accessToken, body: { sessionId: randomUUID(), durationSeconds: 90 } }));
    assert.ok(usage.totalSeconds >= 90);
  });

  test("the inbox and notification switches", async () => {
    const inbox = data(await call("GET", "/api/v1/notifications", { token: tokens.accessToken }));
    assert.ok(Array.isArray(inbox.items));
    const switches = data(await call("GET", "/api/v1/notifications/settings", { token: tokens.accessToken }));
    assert.ok(switches.items.every((s) => s.key !== "account"), "account can't be turned off");
  });

  test("a first booking's price has its discount", async () => {
    const est = data(await call("POST", "/api/v1/estimate", { token: tokens.accessToken, body: { category: "residential_cleaning", types: ["res_regular"], rooms: 2, bathrooms: 1 } }));
    assert.equal(est.firstBooking, true);
    assert.equal(est.discount.kind, "first");
    assert.equal(est.discount.amount, Math.round(est.services * est.discount.pct) / 100);
    expectError(await call("POST", "/api/v1/estimate", { token: "not-a-token", body: { category: "residential_cleaning", types: ["res_regular"] } }), 401, "TOKEN_INVALID");
  });

  test("accepting an outdated legal version is refused", async () => {
    expectError(await call("POST", "/api/v1/legal/accept", { token: tokens.accessToken, body: { kind: "terms", version: legal.terms + 100 } }), 400, "LEGAL_VERSION_OUTDATED");
  });

  test("delete the account: signing in no longer works", async () => {
    const res = data(await call("DELETE", "/api/v1/profile", { token: tokens.accessToken, body: { confirm: true, password: PASSWORD } }));
    assert.equal(res.deleted, true);
    const again = await call("POST", "/api/v1/auth/login", { body: { phone, password: PASSWORD } });
    assert.equal(again.body.success, false);
  });
});

describe("free times of day (Team & schedule)", () => {
  // Sidra's demo team: Maria and Joy Sat–Thu 08:00–17:00, Grace Sun–Thu 12:00–20:00; only Joy does bathrooms
  const SIDRA = "5a1d0000-0000-4000-8000-000000000001";
  const next = (weekday) => {
    const d = new Date(Date.now() + 2 * 86400_000);
    while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  };
  const windows = async (query) => {
    const res = data(await call("GET", `/api/v1/availability?company=${SIDRA}&days=1&${query}`));
    return Object.fromEntries(res.days[0].windows.map((w) => [w.k, w]));
  };

  test("a day: who's on shift, trained and free decides each time of day", async () => {
    const sunday = next(0);
    const one = await windows(`from=${sunday}&types=res_regular&hours=2&teamSize=1`);
    assert.equal(one.morning.ok, true);
    assert.equal(one.morning.start, `${sunday}T05:00:00.000Z`, "08:00 in Qatar");
    assert.equal(one.evening.ok, true, "Grace works until 20:00");
    const three = await windows(`from=${sunday}&types=res_regular&hours=2&teamSize=3`);
    assert.equal(three.afternoon.ok, true, "all three from 12:00 to 14:00");
    assert.equal(three.evening.reason, "full", "only Grace in the evening");
    const bath = await windows(`from=${sunday}&types=deep_bath&hours=2&teamSize=2`);
    assert.ok(Object.values(bath).every((w) => w.reason === "full"), "only Joy is trained for bathrooms");
  });

  test("Fridays open at 13:00, and Sidra's team doesn't work then", async () => {
    const friday = await windows(`from=${next(5)}&types=res_regular`);
    assert.equal(friday.morning.reason, "closed");
    assert.equal(friday.afternoon.reason, "full");
  });

  test("the next free times, and what's refused", async () => {
    const res = data(await call("GET", `/api/v1/availability?company=${SIDRA}&types=res_regular,deep_home&hours=3`));
    assert.ok(res.next.length > 0 && res.next.length <= 4);
    assert.ok(res.days.length === 7);
    expectError(await call("GET", `/api/v1/availability?company=${SIDRA}&types=nope`), 200, "SERVICE_NOT_FOUND");
    expectError(await call("GET", "/api/v1/availability?company=00000000-0000-4000-8000-000000000000"), 200, "COMPANY_NOT_FOUND");
  });
});
