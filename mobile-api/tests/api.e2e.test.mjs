// End-to-end tests against a running Mobile API and a migrated, seeded database.
//
// Sign-up codes go by SMS to a catcher this file starts, and emails to a small SMTP catcher it starts too, so run
// the API with
//   SMS_PROVIDER=webhook SMS_WEBHOOK_URL=http://127.0.0.1:<TEST_SMS_PORT>/sms SMTP_HOST=127.0.0.1 SMTP_PORT=<TEST_SMTP_PORT>
// and then
//   API_URL=http://localhost:4130 TEST_SMS_PORT=4199 TEST_SMTP_PORT=4198 npm test
//
// They create members (and delete one), so point them at a disposable database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import http from "node:http";
import net from "node:net";
import { after, before, describe, test } from "node:test";
import zlib from "node:zlib";

const API_URL = (process.env.API_URL || "http://localhost:4130").replace(/\/$/, "");
const SMS_PORT = Number(process.env.TEST_SMS_PORT) || 4199;
const DEVICE = { "X-Device-Id": randomUUID(), "X-Platform": "android", "X-App-Version": "1.0.0" };

async function call(method, path, { token, body, lang = "en", headers = {} } = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "Accept-Language": lang, ...DEVICE, ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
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

// A Qatar mobile number (sign-up takes only those)
const uniquePhone = () => `+9745${String(Date.now()).slice(-7)}`;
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

  test("an unknown number gets the same answer as a real one (forgot password, sign-in by code), then a wrong code", async () => {
    const phone = "+97455990001";
    for (const path of ["/api/v1/auth/forgot-password", "/api/v1/auth/otp/send"]) {
      const sent = data(await call("POST", path, { body: { phone } }));
      assert.deepEqual([sent.otpSent, sent.channel, typeof sent.resendAfterSeconds], [true, "sms", "number"], path);
    }
    expectError(await call("POST", "/api/v1/auth/forgot-password/verify", { body: { phone, code: "123456" } }), 400, "OTP_INVALID");
    expectError(await call("POST", "/api/v1/auth/otp/verify", { body: { phone, code: "123456" } }), 400, "OTP_INVALID");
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
    // C108: each family with its subtitle and photo (null until Cleany's team sets them)
    const cleaning = c.families.find((f) => f.key === "cleaning");
    assert.equal(cleaning.name, "Cleaning");
    assert.ok("subtitle" in cleaning && "photo" in cleaning);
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
    const { items: companies } = data(await call("GET", "/api/v1/companies"));
    const sidra = companies.find((c) => c.id === SIDRA);
    assert.ok(sidra, "an active partner with live services shows");
    assert.equal(companies.some((c) => c.id === MARJAN), false);
    assert.ok(sidra.services > 0 && sidra.categories.length > 0);
    assert.ok(sidra.hours.from && sidra.partnerSince);
    assert.equal(sidra.categories.some((k) => k.key === "office_cleaning"), false, "only the categories it can be booked in");
    const inCategory = data(await call("GET", "/api/v1/companies?category=residential_cleaning")).items;
    assert.ok(inCategory.some((c) => c.id === SIDRA));
    assert.equal(data(await call("GET", "/api/v1/companies?category=office_cleaning")).items.some((c) => c.id === SIDRA), false);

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
    assert.equal(switches.items.find((s) => s.key === "account")?.locked, true, "account can't be turned off");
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
  // A week ahead: clear of the test data's visits (they're within the next few days)
  const next = (weekday) => {
    const d = new Date(Date.now() + 8 * 86400_000);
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
    assert.equal(three.evening.reason, "no_team", "only Grace works in the evening: not a team of three");
    const bath = await windows(`from=${sunday}&types=deep_bath&hours=2&teamSize=2`);
    assert.ok(Object.values(bath).every((w) => w.reason === "no_team"), "only Joy is trained for bathrooms");
  });

  test("Fridays open at 13:00, and Sidra's team doesn't work then", async () => {
    const friday = await windows(`from=${next(5)}&types=res_regular`);
    assert.equal(friday.morning.reason, "closed");
    assert.equal(friday.afternoon.reason, "no_team", "open, but nobody works then");
  });

  test("the next free times, and what's refused", async () => {
    const res = data(await call("GET", `/api/v1/availability?company=${SIDRA}&types=res_regular,deep_home&hours=3`));
    assert.ok(res.next.length > 0 && res.next.length <= 4);
    assert.ok(res.days.length === 7);
    expectError(await call("GET", `/api/v1/availability?company=${SIDRA}&types=nope`), 200, "SERVICE_NOT_FOUND");
    expectError(await call("GET", "/api/v1/availability?company=00000000-0000-4000-8000-000000000000"), 200, "COMPANY_NOT_FOUND");
  });
});

// ---------------------------------------------------------------- bookings, run by the company (the Companies API)

const PARTNER_API_URL = (process.env.PARTNER_API_URL || "http://localhost:4230").replace(/\/$/, "");
async function company(method, path, { token, body, lang } = {}) {
  const res = await fetch(`${PARTNER_API_URL}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(lang ? { "Accept-Language": lang } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
/**
 * A company user's access token, reused for a few minutes (it lasts 15): the Companies API allows 10 sign-ins per email
 * and 30 per address in 15 minutes, and this file signs Sidra and Cleany in many times
 */
const companyTokens = new Map();
const companyLogin = async (email) => {
  const kept = companyTokens.get(email);
  if (kept && Date.now() - kept.at < 5 * 60_000) return kept.token;
  const token = data(await company("POST", "/api/v1/auth/login", { body: { email, password: "cleany123" } })).accessToken;
  companyTokens.set(email, { token, at: Date.now() });
  return token;
};
/** A day of the week (0 Sunday … 6 Saturday) at least `ahead` days away */
const nextDay = (weekday, ahead = 3) => {
  const d = new Date(Date.now() + ahead * 86400_000);
  while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
async function guest(method, path, token, body) {
  const res = await fetch(`${API_URL}${path}`, { method, headers: { "Content-Type": "application/json", "X-Booking-Token": token }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

describe("a booking priced by estimate, from the request to paid (Sidra)", () => {
  const SIDRA = "5a1d0000-0000-4000-8000-000000000001";
  let sidra, id, total;
  const day = nextDay(0, 4);

  test("the request: priced here, a free time of day, the order fee from the category's wallet", async () => {
    sidra = await companyLogin("ops@sidra.qa");
    const before = data(await company("GET", "/api/v1/me", { token: sidra })).company.balance;
    const body = {
      companyId: SIDRA,
      category: "residential_cleaning",
      types: ["res_regular"],
      rooms: 2,
      bathrooms: 1,
      schedule: { type: "scheduled", date: day, window: "morning" },
      contact: { name: "E2E Customer", phone: "+974 5555 0101" },
      address: { area: "al_sadd", street: "Street 5" },
      payment: "cash",
    };
    expectError(await call("POST", "/api/v1/bookings", { body: { ...body, address: { area: "al_waab" } } }), 400, "AREA_NOT_SERVED");
    const b = data(await call("POST", "/api/v1/bookings", { body }), 201);
    assert.equal(b.status, "received");
    assert.ok(b.trackingToken, "a guest gets the private link's token");
    id = b.id;
    total = b.total;
    const after = data(await company("GET", "/api/v1/me", { token: sidra })).company.balance;
    assert.ok(Math.abs(before - after - Math.round(total * 15) / 100) < 0.011, "15% of the total from the wallet");
  });

  test("the company: accept inside the time of day, a free trained team, the job steps, paid", async () => {
    const O = `/api/v1/orders/${id}`;
    const order = data(await company("GET", O, { token: sidra }));
    assert.equal(order.can.accept, true);
    expectError(await company("POST", `${O}/accept`, { token: sidra, body: { start: `${day}T13:00:00+03:00` } }), 400, "TIME_OUTSIDE_WINDOW");
    assert.equal(data(await company("POST", `${O}/accept`, { token: sidra, body: { start: `${day}T09:00:00+03:00` } })).order.status, "confirmed");
    // Sent again (a retry): the order as it is, not WRONG_STEP
    assert.equal(data(await company("POST", `${O}/accept`, { token: sidra, body: { start: `${day}T09:00:00+03:00` } })).order.status, "confirmed");
    const c = data(await company("GET", `${O}/candidates`, { token: sidra }));
    const free = c.members.filter((m) => m.free).map((m) => m.id);
    assert.ok(free.length >= c.needed);
    expectError(await company("POST", `${O}/start`, { token: sidra }), 400, "WRONG_STEP");
    assert.equal(data(await company("POST", `${O}/assign`, { token: sidra, body: { staffIds: free.slice(0, c.needed) } })).order.status, "assigned");
    for (const step of ["on-the-way", "arrived", "start"]) data(await company("POST", `${O}/${step}`, { token: sidra }));
    const lines = data(await company("GET", O, { token: sidra })).lines;
    data(await company("POST", `${O}/checklist`, { token: sidra, body: { done: lines.map((l) => l.id) } }));
    assert.equal(data(await company("POST", `${O}/finish`, { token: sidra })).order.status, "completed");
    const paid = data(await company("POST", `${O}/payment`, { token: sidra, body: { method: "cash", amount: total } }));
    assert.equal(paid.order.money.paymentStatus, "collected");
    const past = data(await company("GET", "/api/v1/orders?tab=past", { token: sidra }));
    assert.deepEqual([past.page, past.pageSize, past.total], [1, 50, past.counts.past]);
    const one = data(await company("GET", "/api/v1/orders?tab=past&pageSize=1&sort=newest", { token: sidra }));
    assert.equal(one.orders.length, 1);
    assert.equal(one.pages, past.counts.past);
    assert.ok(data(await company("GET", "/api/v1/orders?tab=past&category=nope", { token: sidra })).orders.length === 0);
    assert.ok(past.orders.some((o) => o.id === id));
  });
});

describe("a request priced by quotation: the site visit straight away, the technician's inspection and quotation, then the work (Cleany's own company)", () => {
  let cleany, id, guestToken, rahulId, rahul;
  const visitDay = nextDay(0, 4);
  const C = () => `/api/v1/bookings/${id}`;
  const O = () => `/api/v1/orders/${id}`;
  const J = () => `/api/v1/staff/jobs/${id}`;

  test("the request; the company books the free site visit with a trained technician (no initial quotation)", async () => {
    const b = data(
      await call("POST", "/api/v1/bookings", {
        body: {
          category: "ac_maintenance",
          types: ["ac_repair"],
          wantsQuote: true,
          schedule: { type: "scheduled", date: visitDay, window: "afternoon" },
          contact: { name: "E2E Quote", phone: "+974 5555 0202" },
          address: { area: "west_bay" },
          description: "Water drips from the indoor unit.",
        },
      }),
      201,
    );
    assert.equal(b.pricing, "quote");
    id = b.id;
    guestToken = b.trackingToken;
    cleany = await companyLogin("ops@cleany.qa");
    expectError(await company("POST", `${O()}/accept`, { token: cleany, body: { start: `${visitDay}T13:00:00+03:00` } }), 400, "WRONG_STEP");
    const order = data(await company("GET", O(), { token: cleany }));
    assert.equal(order.can.scheduleVisit, true, "straight from received");
    assert.equal(order.can.sendInitial, undefined, "no initial quotation any more");
    assert.deepEqual(order.quoteRules, { vatRate: order.quoteRules.vatRate, validDays: 3, visitMinutes: 45 });
    const start = `${visitDay}T13:00:00+03:00`;
    const vc = data(await company("GET", `${O()}/visit-candidates?start=${encodeURIComponent(start)}`, { token: cleany }));
    assert.equal(vc.members.find((m) => m.name === "Ana Reyes")?.reason, "not_trained", "a cleaner isn't sent to an AC repair");
    const r = vc.members.find((m) => m.name === "Rahul Nair");
    assert.equal(r?.free, true);
    rahulId = r.id;
    const booked = data(await company("POST", `${O()}/site-visit`, { token: cleany, body: { start, staffId: rahulId } }));
    assert.deepEqual([booked.order.status, booked.siteVisit.staff], ["visit_scheduled", "Rahul Nair"]);
    assert.deepEqual([booked.can.scheduleVisit, booked.can.moveVisit], [false, true], "booked once, then moved");
    const row = data(await company("GET", `/api/v1/orders?tab=upcoming&q=${encodeURIComponent(b.ref)}`, { token: cleany })).orders.find((o) => o.id === id);
    assert.equal(row?.visitAt, new Date(Date.parse(start)).toISOString(), "the list row's site visit time");
    expectError(await guest("GET", C(), "not-the-token"), 200, "BOOKING_NOT_FOUND");
    const seen = data(await guest("GET", C(), guestToken));
    assert.deepEqual([seen.booking.status, seen.siteVisit.technician, seen.quotes.initial, seen.can.approveVisit], ["visit_scheduled", "Rahul Nair", null, false]);
  });

  test("Rahul, in the Team app: the inspection with photos, then the final quotation", async () => {
    const on = data(await company("POST", `/api/v1/team/${rahulId}/login`, { token: cleany, body: { password: "cleany123" } }));
    rahul = data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: on.employeeId, password: "cleany123" } })).accessToken;
    let job = data(await company("GET", J(), { token: rahul }));
    assert.deepEqual([job.role, job.can.inspect, job.can.sendFinal, job.quoteRules.validDays], ["site_visit", true, false, 3]);
    const quote = { issue: "Blocked drain line", work: ["Clear the line", "Replace the tray"], materials: [{ name: "Tray", qty: 1, price: 85 }, { name: "Pipe (m)", qty: 2, price: 12.5 }], labour: 180, duration: { value: 3, unit: "hours" } };
    expectError(await company("POST", `${J()}/final-quote`, { token: rahul, body: quote }), 400, "WRONG_STEP");
    const form = new FormData();
    form.append("issue", "Blocked drain line");
    form.append("findings", "The drain tray is cracked.");
    for (const n of ["tray", "line"]) form.append("photos", new Blob([png(800, 600)], { type: "image/png" }), `${n}.png`);
    const res = await fetch(`${PARTNER_API_URL}${J()}/inspection`, { method: "POST", headers: { Authorization: `Bearer ${rahul}` }, body: form });
    job = data({ status: res.status, body: await res.json() });
    assert.deepEqual([job.order.status, job.siteVisit.issue, job.siteVisit.photos.length, job.can.sendFinal], ["inspected", "Blocked drain line", 2, true]);
    assert.ok(job.siteVisit.photos.every((f) => f.url === `${J()}/files/${f.id}` && f.mimeType === "image/webp"));
    const photo = await fileAt(PARTNER_API_URL, job.siteVisit.photos[0].url, rahul);
    assert.deepEqual([photo.status, photo.type], [200, "image/webp"]);
    expectError(await company("POST", `${J()}/final-quote`, { token: rahul, body: { ...quote, labour: 1_000_000 } }), 400, "QUOTE_TOO_HIGH");
    job = data(await company("POST", `${J()}/final-quote`, { token: rahul, body: quote }));
    assert.deepEqual([job.order.status, job.quotes.final.amount], ["quote_sent", 290], "85 + 2 × 12.5 + 180");
    const f = job.quotes.final;
    assert.deepEqual([f.subtotal, Math.round((f.subtotal + f.vat) * 100) / 100, f.total, f.parts], [290, f.amount, f.amount, 110], "subtotal + vat = total; parts: the materials' total");
    const order = data(await company("GET", O(), { token: cleany }));
    assert.ok(order.events.some((e) => e.kind === "quote.final_sent" && e.actorType === "staff"), "sent by the technician");
    assert.equal(order.siteVisit.photos[0].url, `${O()}/files/${order.siteVisit.photos[0].id}`);
    // The customer sees the inspection's photos with the visit
    const seen = data(await guest("GET", C(), guestToken));
    assert.equal(seen.siteVisit.photos.length, 2);
    const res2 = await fetch(`${API_URL}${seen.siteVisit.photos[1].url}`, { headers: { "X-Booking-Token": guestToken } });
    assert.deepEqual([res2.status, res2.headers.get("content-type")], [200, "image/webp"]);
  });

  test("the customer accepts; the work is booked from the day after the visit", async () => {
    const accepted = data(await guest("POST", `${C()}/quote/accept`, guestToken, {}));
    assert.deepEqual([accepted.booking.status, accepted.booking.money.total, accepted.booking.hours], ["quote_accepted", 290, 3]);
    const slots = data(await company("GET", `${O()}/slots`, { token: cleany }));
    assert.deepEqual([slots.window?.key, slots.days[0] > visitDay], ["afternoon", true], "the customer's time of day, from the day after the visit");
    expectError(await company("POST", `${O()}/accept`, { token: cleany, body: { start: `${visitDay}T15:00:00+03:00` } }), 400, "TIME_OUTSIDE_WINDOW");
    // two days after the visit (the day after can clash with the demo data's booked jobs)
    const next = new Date(Date.parse(visitDay) + 2 * 86400_000).toISOString().slice(0, 10);
    const booked = data(await company("POST", `${O()}/accept`, { token: cleany, body: { start: `${next}T13:00:00+03:00` } }));
    assert.equal(booked.order.status, "confirmed");
    const events = data(await guest("GET", C(), guestToken)).events.map((e) => e.kind);
    for (const k of ["visit.scheduled", "visit.inspected", "quote.final_sent", "quote.accepted"]) assert.ok(events.includes(k), k);
    // Rahul's bell: the site visit given to him, then the customer's answer to his quotation
    const kinds = data(await company("GET", "/api/v1/staff/notices", { token: rahul })).notices.filter((n) => n.data.bookingId === id).map((n) => n.kind);
    assert.ok(kinds.includes("visit_assigned") && kinds.includes("quote_accepted"), kinds.join(","));
  });
});

describe("moving and cancelling a booking (Sidra), and Cleany's own visits", () => {
  let sidra, id, token, balance;
  const day = nextDay(0, 4);
  const later = nextDay(0, 11);
  const C = () => `/api/v1/bookings/${id}`;
  const O = () => `/api/v1/orders/${id}`;
  const balanceNow = async () => data(await company("GET", "/api/v1/me", { token: sidra })).company.balance;

  test("the customer moves it: back to received, the company accepts it again", async () => {
    sidra = await companyLogin("ops@sidra.qa");
    balance = await balanceNow();
    const b = data(
      await call("POST", "/api/v1/bookings", {
        body: {
          companyId: "5a1d0000-0000-4000-8000-000000000001",
          category: "residential_cleaning",
          types: ["res_regular"],
          rooms: 1,
          bathrooms: 1,
          schedule: { type: "scheduled", date: day, window: "afternoon" },
          contact: { name: "E2E Mover", phone: "+974 5555 0102" },
          address: { area: "al_sadd", street: "Street 7" },
          payment: "cash",
        },
      }),
      201,
    );
    id = b.id;
    token = b.trackingToken;
    data(await company("POST", `${O()}/accept`, { token: sidra, body: { start: `${day}T13:00:00+03:00` } }));
    const policy = data(await guest("GET", `${C()}/policy`, token));
    assert.deepEqual([policy.reschedule.allowed, policy.cancel.allowed, policy.cancel.fee], [true, true, 0]);
    expectError(await guest("POST", `${C()}/reschedule`, token, { date: "2020-01-01", window: "morning" }), 400, "DATE_OUT_OF_RANGE");
    const moved = data(await guest("POST", `${C()}/reschedule`, token, { date: later, window: "morning" }));
    assert.deepEqual([moved.booking.status, moved.booking.preferredDate, moved.booking.timeWindow], ["received", later, "morning"]);
    const order = data(await company("GET", O(), { token: sidra }));
    assert.equal(order.can.accept, true);
    assert.equal(data(await company("POST", `${O()}/accept`, { token: sidra, body: { start: `${later}T09:00:00+03:00` } })).order.status, "confirmed");
  });

  test("a cancellation request: declined, asked again, accepted; the order fee back", async () => {
    data(await guest("POST", `${C()}/cancel-request`, token, { reason: "plans" }));
    expectError(await guest("POST", `${C()}/cancel-request`, token, { reason: "plans" }), 400, "CANCEL_PENDING");
    expectError(await guest("POST", `${C()}/reschedule`, token, { date: later, window: "afternoon" }), 400, "CANCEL_PENDING");
    const o = data(await company("GET", O(), { token: sidra }));
    assert.deepEqual([o.cancellation.status, o.cancellation.fee, o.can.decideCancel, o.order.tab], ["pending", 0, true, "new"]);
    assert.ok(data(await company("GET", "/api/v1/orders?tab=new", { token: sidra })).orders.find((x) => x.id === id).cancelPending);
    assert.equal(data(await company("POST", `${O()}/cancellation`, { token: sidra, body: { decision: "decline" } })).order.status, "confirmed");
    expectError(await company("POST", `${O()}/cancellation`, { token: sidra, body: { decision: "accept" } }), 400, "NO_CANCEL_REQUEST");
    data(await guest("POST", `${C()}/cancel-request`, token, { reason: "mistake", note: "Wrong week" }));
    const done = data(await company("POST", `${O()}/cancellation`, { token: sidra, body: { decision: "accept" } }));
    assert.deepEqual([done.order.status, done.order.money.paymentStatus, done.cancellation.status], ["cancelled", "void", "accepted"]);
    assert.ok(Math.abs((await balanceNow()) - balance) < 0.011, "the order fee came back");
    expectError(await guest("POST", `${C()}/reschedule`, token, { date: later, window: "afternoon" }), 400, "WRONG_STEP");
  });

  test("Cleany's own visits are moved, never cancelled here", async () => {
    const b = data(
      await call("POST", "/api/v1/bookings", {
        body: {
          category: "residential_cleaning",
          types: ["res_regular"],
          rooms: 1,
          bathrooms: 1,
          schedule: { type: "scheduled", date: later, window: "afternoon" },
          contact: { name: "E2E Cleany", phone: "+974 5555 0103" },
          address: { area: "al_sadd", street: "Street 8" },
          payment: "cash",
        },
      }),
      201,
    );
    const policy = data(await guest("GET", `/api/v1/bookings/${b.id}/policy`, b.trackingToken));
    assert.deepEqual([policy.reschedule.allowed, policy.cancel.allowed, policy.cancel.reason], [true, false, "cleany"]);
    expectError(await guest("POST", `/api/v1/bookings/${b.id}/cancel-request`, b.trackingToken, { reason: "plans" }), 400, "CANNOT_CANCEL");
  });
});

describe("a team member signs in to the Team app and runs the job (Sidra)", () => {
  let sidra, id, total, staffId, staff;
  const day = nextDay(2, 4);
  const O = () => `/api/v1/orders/${id}`;
  const J = () => `/api/v1/staff/jobs/${id}`;

  test("booked, accepted and assigned; the member's sign-in turned on", async () => {
    sidra = await companyLogin("ops@sidra.qa");
    const b = data(
      await call("POST", "/api/v1/bookings", {
        body: {
          companyId: "5a1d0000-0000-4000-8000-000000000001",
          category: "residential_cleaning",
          types: ["res_regular"],
          rooms: 1,
          bathrooms: 1,
          schedule: { type: "scheduled", date: day, window: "morning" },
          contact: { name: "E2E Staff", phone: "+974 5555 0104" },
          address: { area: "al_sadd", street: "Street 9" },
          payment: "cash",
        },
      }),
      201,
    );
    id = b.id;
    total = b.total;
    data(await company("POST", `${O()}/accept`, { token: sidra, body: { start: `${day}T09:00:00+03:00` } }));
    const c = data(await company("GET", `${O()}/candidates`, { token: sidra }));
    const free = c.members.filter((m) => m.free).map((m) => m.id);
    data(await company("POST", `${O()}/assign`, { token: sidra, body: { staffIds: free.slice(0, c.needed) } }));
    staffId = free[0];
    const on = data(await company("POST", `/api/v1/team/${staffId}/login`, { token: sidra, body: {} }));
    assert.match(on.employeeId, /^E\d{4,}$/);
    assert.ok(on.password, "a made-up password, shown once");
    expectError(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: on.employeeId, password: "wrong-one" } }), 400, "WRONG_EMPLOYEE_LOGIN");
    const login = data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: on.employeeId.toLowerCase(), password: on.password } }));
    assert.equal(login.staff.id, staffId);
    staff = login.accessToken;
  });

  test("only their own: the schedule shows the job; company endpoints and other jobs are closed to them", async () => {
    const s = data(await company("GET", `/api/v1/staff/schedule?from=${day}&days=1`, { token: staff }));
    assert.ok(s.days[0].items.some((i) => i.bookingId === id));
    expectError(await company("GET", "/api/v1/team", { token: staff }), 401, "TOKEN_INVALID");
    expectError(await company("GET", "/api/v1/staff/me", { token: sidra }), 401, "TOKEN_INVALID");
    expectError(await company("GET", "/api/v1/staff/jobs/00000000-0000-4000-8000-000000000000", { token: staff }), 200, "ORDER_NOT_FOUND");
    const job = data(await company("GET", J(), { token: staff }));
    assert.equal(job.role, "work");
    assert.equal(job.order.money.fee, undefined, "no order fee for the team");
    assert.equal(job.can.onTheWay, true);
  });

  test("the job steps from on the way to paid; an issue reported to the office; the sign-in turned off", async () => {
    for (const s of ["on-the-way", "arrived", "start"]) data(await company("POST", `${J()}/${s}`, { token: staff }));
    const lines = data(await company("GET", J(), { token: staff })).lines;
    data(await company("POST", `${J()}/checklist`, { token: staff, body: { done: lines.map((l) => l.id) } }));
    assert.equal(data(await company("POST", `${J()}/finish`, { token: staff })).order.status, "completed");
    const paid = data(await company("POST", `${J()}/payment`, { token: staff, body: { method: "cash", amount: total } }));
    assert.equal(paid.order.money.paymentStatus, "collected");
    data(await company("POST", `${J()}/issue`, { token: staff, body: { note: "The gate code didn't work at first" } }));
    const events = data(await company("GET", O(), { token: sidra })).events;
    assert.ok(events.some((e) => e.kind === "staff.issue" && e.actorType === "staff"));
    assert.ok(events.some((e) => e.status === "completed" && e.actorType === "staff"), "the steps are the member's in the timeline");
    data(await company("DELETE", `/api/v1/team/${staffId}/login`, { token: sidra }));
    expectError(await company("GET", "/api/v1/staff/me", { token: staff }), 401, "SESSION_ENDED");
  });
});

describe("a customer's addresses, rating a visit, the receipt and payments", () => {
  let token, home, office, sidra, id, total;
  const day = nextDay(3, 4);

  test("saved addresses: the first is the default; another made default; deleting the default passes it on", async () => {
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Aisha Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    expectError(await call("POST", "/api/v1/addresses", { token, body: { area: "nowhere" } }), 400, "AREA_NOT_SERVED");
    home = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", zone: "38", street: "Al Sadd St", building: "12", unit: "Flat 4" } }), 201);
    assert.equal(home.isDefault, true);
    office = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Office", area: "al_sadd", street: "C Ring Rd", isDefault: true } }), 201);
    let list = data(await call("GET", "/api/v1/addresses", { token })).items;
    assert.deepEqual(list.map((a) => [a.label, a.isDefault]), [["Office", true], ["Home", false]]);
    assert.equal(data(await call("PATCH", `/api/v1/addresses/${home.id}`, { token, body: { label: "My home", isDefault: true } })).isDefault, true);
    data(await call("DELETE", `/api/v1/addresses/${home.id}`, { token }));
    list = data(await call("GET", "/api/v1/addresses", { token })).items;
    assert.deepEqual(list.map((a) => [a.label, a.isDefault]), [["Office", true]]);
    expectError(await call("DELETE", `/api/v1/addresses/${home.id}`, { token }), 400, "ADDRESS_NOT_FOUND");
  });

  test("booking with a saved address; done and paid; the receipt; rated once; the company's reviews", async () => {
    sidra = await companyLogin("ops@sidra.qa");
    const b = data(
      await call("POST", "/api/v1/bookings", {
        token,
        body: {
          companyId: "5a1d0000-0000-4000-8000-000000000001",
          category: "residential_cleaning",
          types: ["res_regular"],
          rooms: 1,
          bathrooms: 1,
          schedule: { type: "scheduled", date: day, window: "morning" },
          contact: { name: "Aisha Customer", phone: "+974 5555 0105" },
          addressId: office.id,
          payment: "cash",
        },
      }),
      201,
    );
    id = b.id;
    total = b.total;
    const C = `/api/v1/bookings/${id}`;
    const O = `/api/v1/orders/${id}`;
    assert.equal(data(await call("GET", C, { token })).booking.address.street, "C Ring Rd");
    expectError(await call("GET", `${C}/receipt`, { token }), 200, "NO_RECEIPT_YET");
    expectError(await call("POST", `${C}/review`, { token, body: { rating: 5 } }), 400, "CANNOT_REVIEW");
    data(await company("POST", `${O}/accept`, { token: sidra, body: { start: `${day}T09:00:00+03:00` } }));
    const c = data(await company("GET", `${O}/candidates`, { token: sidra }));
    data(await company("POST", `${O}/assign`, { token: sidra, body: { staffIds: c.members.filter((m) => m.free).map((m) => m.id).slice(0, c.needed) } }));
    for (const s of ["on-the-way", "arrived", "start", "finish"]) data(await company("POST", `${O}/${s}`, { token: sidra }));
    data(await company("POST", `${O}/payment`, { token: sidra, body: { method: "cash", amount: total } }));

    const receipt = data(await call("GET", `${C}/receipt`, { token }));
    assert.deepEqual([receipt.number, receipt.money.total, receipt.paid, receipt.due], [b.ref, total, total, 0]);
    const page = await fetch(`${API_URL}${C}/receipt?format=html`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type"), /text\/html/);
    assert.match(await page.text(), new RegExp(b.ref));

    expectError(await call("POST", `${C}/review`, { token, body: { rating: 5, tags: ["On time"] } }), 400, "VALIDATION_ERROR");
    const rated = data(await call("POST", `${C}/review`, { token, body: { rating: 5, tags: ["punctual"], comment: "Very careful team" } }));
    assert.deepEqual([rated.review.rating, rated.review.status, rated.can.review], [5, "published", false]);
    expectError(await call("POST", `${C}/review`, { token, body: { rating: 4 } }), 400, "ALREADY_REVIEWED");
    const reviews = data(await call("GET", "/api/v1/companies/5a1d0000-0000-4000-8000-000000000001/reviews"));
    assert.ok(reviews.items.some((r) => r.comment === "Very careful team" && r.name === "Aisha"));
    assert.ok(reviews.average >= 1 && reviews.count >= 1);
    // The company sees it on its Reviews page, with its average, and replies; customers see the reply
    const own = data(await company("GET", "/api/v1/reviews", { token: sidra }));
    const mine = own.items.find((r) => r.booking.ref === b.ref);
    assert.ok(mine && own.average >= 1 && own.spread["5"] >= 1);
    expectError(await company("PUT", "/api/v1/reviews/00000000-0000-4000-8000-000000000000/reply", { token: sidra, body: { reply: "Thanks" } }), 400, "REVIEW_NOT_FOUND");
    assert.equal(data(await company("PUT", `/api/v1/reviews/${mine.id}/reply`, { token: sidra, body: { reply: "Thank you, Aisha!" } })).reply, "Thank you, Aisha!");
    assert.ok(data(await call("GET", "/api/v1/companies/5a1d0000-0000-4000-8000-000000000001/reviews")).items.some((r) => r.reply === "Thank you, Aisha!"));
    const payments = data(await call("GET", "/api/v1/payments", { token }));
    assert.deepEqual([payments.total, payments.items[0].ref, payments.items[0].amount], [1, b.ref, total]);
  });
});

describe("support requests (the app's Help → Requests)", () => {
  let token, id, photoId;

  test("a request with a photo, about nothing in particular; the photo is private to the customer", async () => {
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Support Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    expectError(await call("POST", "/api/v1/support-requests", { token, body: { type: "other", description: "Hi" } }), 400, "VALIDATION_ERROR");
    expectError(await call("POST", "/api/v1/support-requests", { token, body: { type: "booking", description: "About my visit", bookingId: "00000000-0000-4000-8000-000000000000" } }), 400, "BOOKING_NOT_FOUND");

    const sharp = (await import("sharp")).default;
    const png = await sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 200, g: 120, b: 40 } } }).png().toBuffer();
    const form = new FormData();
    form.set("type", "damage");
    form.set("description", "A scratch on the kitchen table after the visit.");
    form.set("contactPhone", "+974 5555 0199");
    form.append("photos", new Blob([png], { type: "image/png" }), "table.png");
    const res = await fetch(`${API_URL}/api/v1/support-requests`, { method: "POST", headers: { Authorization: `Bearer ${token}`, ...DEVICE }, body: form });
    const made = data({ status: res.status, body: await res.json() }, 201);
    assert.match(made.ref, /^SR-\d{4,}$/);
    assert.deepEqual([made.status, made.type, made.contactPhone, made.photos.length], ["open", "damage", "+97455550199", 1]);
    id = made.id;
    photoId = made.photos[0].id;
    const photo = await fetch(`${API_URL}${made.photos[0].url}`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(photo.status, 200);
    assert.equal(photo.headers.get("content-type"), "image/webp");
  });

  test("listed, opened, and added to; another customer can't open it", async () => {
    const list = data(await call("GET", "/api/v1/support-requests", { token }));
    assert.equal(list.items[0].id, id);
    const added = data(await call("POST", `/api/v1/support-requests/${id}/messages`, { token, body: { body: "It's about 10 cm long." } }));
    assert.deepEqual(added.messages.map((m) => [m.from, m.body]), [["you", "It's about 10 cm long."]]);

    const other = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Other Customer", phone: other, password: PASSWORD, acceptedLegal: legal } }));
    const otherToken = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone: other, code: await codeSentTo(other) } }), 201).accessToken;
    expectError(await call("GET", `/api/v1/support-requests/${id}`, { token: otherToken }), 200, "REQUEST_NOT_FOUND");
    const photo = await fetch(`${API_URL}/api/v1/support-requests/${id}/photos/${photoId}`, { headers: { Authorization: `Bearer ${otherToken}` } });
    assert.notEqual(photo.headers.get("content-type"), "image/webp");
  });
});

describe("the app's config, and Offers & news", () => {
  test("the config: every active category once, the pop-up's rules and the Shop switches; the feed for a guest and a customer", async () => {
    const config = data(await call("GET", "/api/v1/app/config"));
    const keys = config.categories.map((c) => c.key);
    assert.equal(new Set(keys).size, keys.length);
    assert.ok(config.categories.some((c) => c.visible));
    assert.ok(["open", "browse"].includes(config.nextAvailable.when));
    assert.equal(typeof config.shop.enabled, "boolean");
    const guest = data(await call("GET", "/api/v1/updates"));
    assert.equal(guest.unseen, null);
    assert.ok(Array.isArray(guest.items));
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Feed Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
    const token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    assert.equal(typeof data(await call("GET", "/api/v1/updates", { token })).unseen, "number");
    data(await call("POST", "/api/v1/updates/seen", { token }));
    assert.equal(data(await call("GET", "/api/v1/updates", { token })).unseen, 0);
  });
});

describe("Cleany Shop: the catalogue, a guest's cart joining the customer's, checkout, cancelling and buying again", () => {
  let token, degreaser, order;
  const shop = (method, path, opts) => call(method, `/api/v1/shop${path}`, opts);

  test("the catalogue (public): six categories, search in both languages, a product with related ones, stock states", async () => {
    const all = data(await shop("GET", ""));
    assert.equal(all.open, true);
    assert.ok(all.categories.length >= 6);
    assert.deepEqual([all.settings.fee, all.settings.freeOver], [10, 150]);
    assert.ok(data(await shop("GET", "?q=oud")).products.some((p) => p.name === "Oud Room Spray"));
    assert.ok(data(await shop("GET", "?q=عود", { lang: "ar" })).products.some((p) => p.name === "بخاخ عود للغرف"));
    degreaser = data(await shop("GET", "?q=Degreaser")).products[0];
    const one = data(await shop("GET", `/products/${degreaser.id}`));
    assert.ok(one.howToUse && Array.isArray(one.related));
    const candle = data(await shop("GET", "?q=Scented Candle")).products[0];
    assert.deepEqual(candle.stock, { state: "out", left: 0, count: 0 });
    expectError(await shop("POST", "/cart", { body: { productId: candle.id, qty: 1 } }), 400, "OUT_OF_STOCK");
    expectError(await shop("POST", "/cart", { body: { productId: degreaser.id, qty: 11 } }), 400, "MAX_QTY");
  });

  test("a guest fills a cart; it joins the customer's at sign-in", async () => {
    const cart = data(await shop("POST", "/cart", { body: { productId: degreaser.id, qty: 2 } }));
    assert.deepEqual([cart.count, cart.subtotal, cart.fee, cart.total, cart.toFree], [2, 36, 10, 46, 114]);
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Shop Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    const mine = data(await shop("GET", "/cart", { token }));
    assert.deepEqual(mine.lines.map((l) => [l.id, l.qty]), [[degreaser.id, 2]]);
    assert.equal(data(await shop("POST", "/quote", { token, body: { delivery: { type: "standard" } } })).fee, 0);
  });

  test("checkout: refusals, then placed once with the same key; the cart emptied; tracked", async () => {
    const address = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", street: "Shop St" } }), 201);
    const times = data(await shop("GET", "/delivery", { token }));
    assert.equal(times.days.length, 7);
    const day = times.days.find((d) => d.slots.some((s) => s.open));
    const slot = day.slots.find((s) => s.open).id;
    const body = { delivery: { type: "window", day: day.day, slot }, addressId: address.id, payMethod: "cash", expectTotal: 46 };
    // Online only with the card gateway (Mart delivery 8: on test servers, PAYMENTS=test; [m10])
    if (!data(await call("GET", "/api/v1/app/config")).values.shopPaymentMethods.find((m) => m.key === "online").available)
      expectError(await shop("POST", "/orders", { token, body: { ...body, payMethod: "online" } }), 400, "ONLINE_PAYMENT_OFF");
    expectError(await shop("POST", "/orders", { token, body: { ...body, payMethod: "card_on_delivery" } }), 400, "CARD_PAYMENT_OFF");
    expectError(await shop("POST", "/orders", { token, body: { ...body, addressId: undefined } }), 400, "ADDRESS_REQUIRED");
    const closed = times.days[0].slots.find((s) => !s.open);
    if (closed) expectError(await shop("POST", "/orders", { token, body: { ...body, delivery: { type: "window", day: times.days[0].day, slot: closed.id } } }), 400, "WINDOW_CLOSED");
    const changed = await shop("POST", "/orders", { token, body: { ...body, expectTotal: 40 } });
    expectError(changed, 400, "PRICE_CHANGED");
    assert.equal(changed.body.data.total, 46);
    const key = randomUUID();
    order = data(await shop("POST", "/orders", { token, body, headers: { "Idempotency-Key": key } }), 201);
    assert.match(order.ref, /^CS-\d{4}-\d{4}$/);
    assert.deepEqual([order.status, order.total, order.fee, order.payment.status, order.items.length, order.can.cancel], ["placed", 46, 10, "due", 1, true]);
    assert.equal(data(await shop("POST", "/orders", { token, body, headers: { "Idempotency-Key": key } }), 201).id, order.id);
    assert.equal(data(await shop("GET", "/cart", { token })).count, 0);
    expectError(await shop("POST", "/orders", { token, body }), 400, "CART_EMPTY");
    assert.ok(data(await shop("GET", "/orders?active=true", { token })).items.some((o) => o.id === order.id));
    assert.equal(data(await shop("GET", `/orders/${order.id}/track`, { token })).tracking.phase, "waiting");
    assert.ok(data(await call("GET", "/api/v1/notifications", { token })).items.some((n) => n.kind === "shop_placed"));
    const bell = data(await call("GET", "/api/v1/notifications?group=shop", { token })).items;
    assert.ok(bell.length > 0 && bell.every((n) => n.kind.startsWith("shop_")));
    assert.ok(data(await call("GET", "/api/v1/notifications?group=bookings", { token })).items.every((n) => !n.kind.startsWith("shop_")));
  });

  test("cancelled until packed (the stock back), then bought again", async () => {
    const cancelled = data(await shop("POST", `/orders/${order.id}/cancel`, { token, body: { reason: "Changed my mind" } }));
    assert.deepEqual([cancelled.status, cancelled.payment.status, cancelled.can.buyAgain], ["cancelled", "void", true]);
    assert.deepEqual([cancelled.cancel.by, cancelled.cancel.reason, Boolean(cancelled.cancel.at)], ["you", "Changed my mind", true], "C144");
    expectError(await shop("POST", `/orders/${order.id}/cancel`, { token, body: {} }), 400, "ALREADY_CANCELLED");
    const again = data(await shop("POST", `/orders/${order.id}/buy-again`, { token }));
    assert.deepEqual([again.added, again.cart.count], [[degreaser.id], 2]);
    data(await shop("POST", "/cart", { token, body: { productId: degreaser.id, qty: 0 } }));
    expectError(await shop("GET", `/orders/${randomUUID()}`, { token }), 200, "SHOP_ORDER_NOT_FOUND");
  });
});

describe("Several shops (C170): the list, a shop's catalogue, one shop per basket, the minimum, an order with its shop, search", () => {
  const shop = (method, path, opts) => call(method, `/api/v1/shop${path}`, opts);
  let token, dish, degreaser, mart;

  test("the shops in order (Cleany's first); a shop's catalogue and delivery; an unknown shop", async () => {
    const stores = data(await shop("GET", "/stores"));
    assert.equal(stores[0].id, "cleany");
    mart = stores.find((s) => s.id === "sidra-mart");
    assert.ok(mart, "the sample shop (seeds/demo/007_shops_demo.sql)");
    assert.deepEqual([mart.eta, mart.deliveryFee, mart.freeOver, mart.minOrder, mart.promo], [{ min: 35, max: 50 }, 12, 100, 30, "Up to 20% off"]);
    assert.equal(data(await shop("GET", "/stores", { lang: "ar" })).find((s) => s.id === "sidra-mart").tags[0], "تنظيف");
    const cat = data(await shop("GET", "?store=sidra-mart"));
    assert.equal(cat.store.id, "sidra-mart");
    assert.ok(cat.products.length >= 5 && cat.products.every((p) => p.store.id === "sidra-mart"));
    assert.ok(cat.categories.every((c) => c.products > 0));
    assert.equal(cat.settings.minOrder, 30);
    dish = cat.products.find((p) => p.name === "Dishwashing Liquid, Lemon");
    assert.equal(cat.products.find((p) => p.name === "Floor Cleaner, Pine").wasPrice, 20);
    // Without a shop: Cleany's, as before
    assert.ok(data(await shop("GET", "")).products.every((p) => p.store.id === "cleany"));
    degreaser = data(await shop("GET", "?q=Degreaser")).products[0];
    assert.equal(data(await shop("GET", `/products/${dish.id}`)).store.id, "sidra-mart");
    assert.equal(data(await shop("GET", "/delivery?store=sidra-mart")).days.length, 7);
    expectError(await shop("GET", "?store=nowhere"), 200, "STORE_NOT_FOUND");
  });

  test("one shop per basket: another shop's product is 409 CART_OTHER_STORE until replace: true", async () => {
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Shops Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    const first = data(await shop("POST", "/cart", { token, body: { productId: degreaser.id, qty: 1 } }));
    assert.deepEqual([first.store.id, first.minOrder], ["cleany", null]);
    const clash = await shop("POST", "/cart", { token, body: { productId: dish.id, qty: 1, store: "sidra-mart" } });
    assert.equal(clash.status, 409);
    const body = clash.body;
    assert.deepEqual([body.success, body.code, body.details.store.id], [false, "CART_OTHER_STORE", "cleany"]);
    assert.match(body.message, /Cleany Shop/);
    const replaced = data(await shop("POST", "/cart", { token, body: { productId: dish.id, qty: 2, store: "sidra-mart", replace: true } }));
    assert.deepEqual([replaced.store.id, replaced.lines.map((l) => l.id), replaced.subtotal, replaced.fee, replaced.minOrder], ["sidra-mart", [dish.id], 22, 12, 30]);
  });

  test("ordering: below the shop's minimum, then placed with its shop (or STORE_CLOSED outside its hours)", async () => {
    const address = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", street: "Mart St" } }), 201);
    const body = { delivery: { type: "standard" }, addressId: address.id, payMethod: "cash", store: "sidra-mart" };
    const open = data(await shop("GET", "/stores")).find((s) => s.id === "sidra-mart").open;
    if (!open) return expectError(await shop("POST", "/orders", { token, body }), 400, "STORE_CLOSED");
    const low = await shop("POST", "/orders", { token, body });
    const refused = low.body;
    assert.deepEqual([low.status, refused.code, refused.details], [400, "BELOW_MIN_ORDER", { minOrder: 30, subtotal: 22 }]);
    data(await shop("POST", "/cart", { token, body: { productId: dish.id, qty: 3 } }));
    const order = data(await shop("POST", "/orders", { token, body }), 201);
    assert.deepEqual([order.store.id, order.subtotal, order.status], ["sidra-mart", 33, "placed"]);
    assert.equal(data(await shop("GET", "/orders", { token })).items[0].store.id, "sidra-mart");
    // Buying Cleany's again while the basket is empty is fine; a Sidra Mart order back into a Cleany basket clashes
    data(await shop("POST", "/cart", { token, body: { productId: degreaser.id, qty: 1 } }));
    const again = await shop("POST", `/orders/${order.id}/buy-again`, { token });
    assert.equal(again.status, 409);
    const moved = data(await shop("POST", `/orders/${order.id}/buy-again`, { token, body: { replace: true } }));
    assert.equal(moved.cart.store.id, "sidra-mart");
    data(await shop("POST", `/orders/${order.id}/cancel`, { token, body: {} }));
  });

  test("one search across the shops (English or Arabic), or within one", async () => {
    const all = data(await shop("GET", "/search?q=dish"));
    assert.ok(all.products.some((p) => p.store.id === "sidra-mart") && all.products.some((p) => p.store.id === "cleany"));
    assert.ok(data(await shop("GET", "/search?q=sidra")).shops.some((s) => s.id === "sidra-mart"));
    assert.ok(data(await shop("GET", "/search?q=" + encodeURIComponent("أدوات"))).shops.some((s) => s.id === "sidra-mart"));
    const one = data(await shop("GET", "/search?q=dish&store=sidra-mart"));
    assert.ok(one.shops.length === 0 && one.products.every((p) => p.store.id === "sidra-mart"));
    expectError(await shop("GET", "/search?q=d"), 200, "VALIDATION_ERROR");
  });
});

describe("[m1] Cleany Mart: the Mart page, a shop's branches and delivery areas, its own categories and subcategories, a suspended shop", () => {
  const shop = (method, path, opts) => call(method, `/api/v1/shop${path}`, opts);
  let token, sidra, branch, dish, addressId;

  test("[m1a] the Mart page: its title, Cleany's shop for the banner, the other shops; ?area says who delivers there", async () => {
    const mart = data(await shop("GET", "/mart"));
    assert.equal(mart.title, "Cleany Mart");
    assert.equal(data(await shop("GET", "/mart", { lang: "ar" })).title, "كليني مارت");
    assert.equal(mart.featured.id, "cleany");
    assert.ok(mart.stores.some((s) => s.id === "sidra-mart") && !mart.stores.some((s) => s.id === "cleany"));
    assert.ok(data(await shop("GET", "/stores")).every((s) => s.deliversHere === null));
    assert.ok(data(await shop("GET", "/stores?area=al_sadd")).every((s) => s.deliversHere === true), "the sample shop's branch delivers everywhere");
    const cat = data(await shop("GET", "?store=sidra-mart"));
    assert.ok(cat.categories.length && cat.categories.every((c) => Array.isArray(c.subcategories)));
    assert.ok(cat.products.every((p) => p.subcategory === null));
    dish = cat.products.find((p) => p.name === "Dishwashing Liquid, Lemon");
  });

  test("[m1b] a branch's delivery areas: another area isn't delivered to (NOT_DELIVERED_HERE); the order carries its branch", async () => {
    sidra = await companyLogin("ops@sidra.qa");
    const mine = data(await company("GET", "/api/v1/shop/stores", { token: sidra })).find((s) => s.key === "sidra-mart");
    assert.deepEqual([mine.status, mine.live, mine.readiness.checks.branch], ["active", true, true]);
    [branch] = data(await company("GET", "/api/v1/shop/branches?store=sidra-mart", { token: sidra }));
    assert.deepEqual([branch.nameEn, branch.main, branch.zones], ["Al Sadd", true, []]);
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Mart Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    addressId = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", street: "Mart St" } }), 201).id;
    data(await shop("POST", "/cart", { token, body: { productId: dish.id, qty: 3, store: "sidra-mart", replace: true } }));
    const body = { delivery: { type: "standard" }, addressId, payMethod: "cash", store: "sidra-mart" };
    try {
      const moved = data(await company("PATCH", `/api/v1/shop/branches/${branch.id}`, { token: sidra, body: { zones: ["al_wakrah"] } }));
      assert.deepEqual(moved.zones.map((z) => z.key), ["al_wakrah"]);
      assert.equal(data(await shop("GET", "/stores?area=al_sadd")).find((s) => s.id === "sidra-mart").deliversHere, false);
      assert.equal(data(await shop("GET", "/mart?area=al_wakrah")).stores.find((s) => s.id === "sidra-mart").deliversHere, true);
      const open = data(await shop("GET", "/stores")).find((s) => s.id === "sidra-mart").open;
      if (open) expectError(await shop("POST", "/orders", { token, body }), 400, "NOT_DELIVERED_HERE");
    } finally {
      data(await company("PATCH", `/api/v1/shop/branches/${branch.id}`, { token: sidra, body: { zones: [] } }));
    }
    const open = data(await shop("GET", "/stores")).find((s) => s.id === "sidra-mart").open;
    if (!open) return;
    const order = data(await shop("POST", "/orders", { token, body }), 201);
    assert.deepEqual(order.branch, { name: "Al Sadd", lat: 25.2849, lng: 51.4925 }, "C172: with its pin");
    const theirs = data(await company("GET", `/api/v1/shop/orders/${order.id}`, { token: sidra }));
    assert.equal(theirs.branch.id, branch.id);
    assert.ok(data(await company("GET", `/api/v1/shop/orders?tab=new&branch=${branch.id}`, { token: sidra })).orders.some((o) => o.id === order.id));
    data(await shop("POST", `/orders/${order.id}/cancel`, { token, body: {} }));
  });

  test("[m1c] the shop's own categories: a subcategory filters the catalogue; the shop's order; one switched off leaves the app with its products", async () => {
    const sub = data(await company("POST", "/api/v1/shop/subcategories", { token: sidra, body: { store: "sidra-mart", category: "kitchen_care", nameEn: "Dish care", nameAr: "العناية بالأطباق" } }), 201);
    try {
      const p = data(await company("PATCH", `/api/v1/shop/products/${dish.id}`, { token: sidra, body: { subcategory: sub.id } }));
      assert.equal(p.subcategory.id, sub.id);
      expectError(await company("PATCH", `/api/v1/shop/products/${dish.id}`, { token: sidra, body: { category: "laundry_care", subcategory: sub.id } }), 400, "SUBCATEGORY_NOT_FOUND");
      const cat = data(await shop("GET", `?store=sidra-mart&subcategory=${sub.id}`, { lang: "ar" }));
      assert.deepEqual(cat.products.map((x) => x.id), [dish.id]);
      assert.deepEqual(cat.products[0].subcategory, { id: sub.id, name: "العناية بالأطباق" });
      assert.deepEqual(cat.categories.find((c) => c.key === "kitchen_care").subcategories, [{ id: sub.id, name: "العناية بالأطباق", products: 1 }]);
      // The shop's own order (Mart step 3), and a category switched off: it and its products leave the app
      const mine = data(await company("GET", "/api/v1/shop/categories?store=sidra-mart", { token: sidra }));
      const ids = mine.map((c) => c.id);
      const inApp = (list) => list.filter((c) => c.active && !c.cleanyHidden && c.products > 0);
      const off = inApp(mine).find((c) => c.key !== "kitchen_care");
      const [inIt] = data(await shop("GET", `?store=sidra-mart&category=${off.key}`)).products;
      data(await company("PUT", "/api/v1/shop/categories/order", { token: sidra, body: { store: "sidra-mart", ids: [...ids].reverse() } }));
      data(await company("PATCH", `/api/v1/shop/categories/${off.id}`, { token: sidra, body: { active: false } }));
      try {
        const shown = data(await shop("GET", "?store=sidra-mart"));
        assert.deepEqual(shown.categories.map((c) => c.key), inApp([...mine].reverse()).filter((c) => c.id !== off.id).map((c) => c.key), "in the shop's order, the one switched off left out");
        assert.ok(shown.products.length && !shown.products.some((x) => x.category === off.key), "its products are out of the app too");
        expectError(await shop("GET", `/products/${inIt.id}`), 200, "PRODUCT_NOT_FOUND");
        expectError(await company("DELETE", `/api/v1/shop/categories/${off.id}`, { token: sidra }), 400, "CATEGORY_IN_USE");
      } finally {
        data(await company("PATCH", `/api/v1/shop/categories/${off.id}`, { token: sidra, body: { active: true } }));
        data(await company("PUT", "/api/v1/shop/categories/order", { token: sidra, body: { store: "sidra-mart", ids } }));
      }
    } finally {
      data(await company("DELETE", `/api/v1/shop/subcategories/${sub.id}`, { token: sidra }));
    }
    assert.equal(data(await company("GET", `/api/v1/shop/products/${dish.id}`, { token: sidra })).subcategory, null);
  });

  test("[m1d] a suspended shop leaves the app (its company told why), and comes back once it's ready", { skip: !process.env.DASHBOARD_API_URL || !process.env.ADMIN_EMAIL }, async (t) => {
    const adminToken = data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken;
    const store = data(await admin("GET", "/api/v1/shop/stores/sidra-mart", { token: adminToken }));
    // Mart delivery 6: active again needs its company's Cleany Mart annex in force (the Companies API's [m6] tests have
    // Sidra sign it); without it, suspending the sample shop would leave it out of the app for the tests after this one
    if (!store.readiness?.checks?.annex) return t.skip("Sidra's Cleany Mart annex isn't in force yet (the Companies API's [m6] tests)");
    if (!store.logo) {
      const form = new FormData();
      form.set("ownerType", "shop_store");
      form.set("ownerId", store.uuid);
      form.set("purpose", "logo");
      form.append("file", new Blob([png(256, 256)], { type: "image/png" }), "logo.png");
      const up = await fetch(`${DASHBOARD_API_URL}/api/v1/attachments`, { method: "POST", headers: { Authorization: `Bearer ${adminToken}` }, body: form });
      assert.equal(up.status, 201, await up.text());
    }
    try {
      const off = data(await admin("PATCH", "/api/v1/shop/stores/sidra-mart", { token: adminToken, body: { status: "suspended", statusReason: "E2E: documents to renew" } }));
      assert.deepEqual([off.status, off.live, off.statusReason], ["suspended", false, "E2E: documents to renew"]);
      assert.ok(!data(await shop("GET", "/stores")).some((s) => s.id === "sidra-mart"));
      assert.ok(!data(await shop("GET", "/mart")).stores.some((s) => s.id === "sidra-mart"));
      expectError(await shop("GET", "?store=sidra-mart"), 200, "STORE_NOT_FOUND");
      const theirs = data(await company("GET", "/api/v1/shop/stores", { token: sidra })).find((s) => s.key === "sidra-mart");
      assert.deepEqual([theirs.status, theirs.live, theirs.statusReason], ["suspended", false, "E2E: documents to renew"]);
    } finally {
      const back = data(await admin("PATCH", "/api/v1/shop/stores/sidra-mart", { token: adminToken, body: { status: "active" } }));
      assert.deepEqual([back.status, back.live, back.statusReason], ["active", true, null]);
    }
    assert.ok(data(await shop("GET", "/stores")).some((s) => s.id === "sidra-mart"));
  });
});

describe("[m2] Cleany Mart: a product's sizes listed once, its page, its own limit per order, Cleany's review, each branch's stock", () => {
  const shop = (method, path, opts) => call(method, `/api/v1/shop${path}`, opts);
  const stamp = Date.now().toString(36);
  const name = `E2E Pine Cleaner ${stamp}`;
  let sidra, small, big;

  test("[m2a] one product in two sizes: listed once (sizes, priceFrom); its page has both, its brand, unit, warning, safety data sheet and photos", async () => {
    sidra = await companyLogin("ops@sidra.qa");
    const add = async (body) => data(await company("POST", "/api/v1/shop/products", { token: sidra, body: { store: "sidra-mart", category: "cleaning_solutions", nameEn: name, nameAr: "منظف الصنوبر", ...body } }), 201);
    small = await add({ sizeEn: "1 L", sizeAr: "1 لتر", price: 12, stock: 10, sku: `PC1-${stamp}`, brandEn: "Sparkle", brandAr: "سباركل", unit: "bottle", warningEn: "Keep away from children.", warningAr: "يحفظ بعيدًا عن الأطفال.", sdsUrl: "https://example.com/pine.pdf", maxPerOrder: 3 });
    big = await add({ sizeEn: "5 L", sizeAr: "5 لتر", price: 45, wasPrice: 50, stock: 4, sku: `PC5-${stamp}`, brandEn: "Sparkle", unit: "bottle", variantOf: small.id });
    const cat = data(await shop("GET", `?store=sidra-mart&q=${encodeURIComponent(name)}`));
    assert.deepEqual(cat.products.map((p) => [p.id, p.sizes, p.priceFrom, p.brand, p.unit.key, p.maxPerOrder]), [[small.id, 2, 12, "Sparkle", "bottle", 3]]);
    assert.equal(cat.total, 1);
    assert.deepEqual(data(await shop("GET", `?store=sidra-mart&q=${encodeURIComponent(name)}&minPrice=40`)).products.map((p) => p.id), [big.id], "the size that matches is the one listed");
    assert.deepEqual(data(await shop("GET", `/search?q=${encodeURIComponent(name)}`)).products.map((p) => p.id), [small.id], "the shop search lists it once too");
    assert.deepEqual(data(await call("GET", `/api/v1/search?q=${encodeURIComponent(name)}&type=products`)).items.map((p) => p.id), [small.id], "and the app's search");
    const page = data(await shop("GET", `/products/${big.id}`, { lang: "ar" }));
    assert.deepEqual(page.variants.map((v) => [v.id, v.size, v.price, v.wasPrice, v.current]), [[small.id, "1 لتر", 12, null, false], [big.id, "5 لتر", 45, 50, true]]);
    assert.deepEqual([page.brand, page.unit, page.maxPerOrder], ["Sparkle", { key: "bottle", name: "عبوة" }, cat.settings.maxPerProduct], "no limit of its own: the shop's");
    const one = data(await shop("GET", `/products/${small.id}`));
    assert.deepEqual([one.brand, one.warning, one.sdsUrl, one.photos, one.maxPerOrder, one.sizes, one.priceFrom], ["Sparkle", "Keep away from children.", "https://example.com/pine.pdf", [], 3, 2, 12]);
    assert.ok(!one.related.some((r) => r.id === big.id), "its own sizes aren't You may also like");
  });

  test("[m2b] its own limit per order (MAX_QTY with the limit)", async () => {
    const res = await shop("POST", "/cart", { body: { productId: small.id, qty: 4, store: "sidra-mart" } });
    expectError(res, 400, "MAX_QTY");
    assert.deepEqual(res.body.data, { max: 3 });
    assert.match(res.body.message, /up to 3/);
  });

  test("[m2c] hidden by Cleany, or waiting for its review: not in the app", { skip: !process.env.DASHBOARD_API_URL || !process.env.ADMIN_EMAIL }, async () => {
    const adminToken = data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken;
    data(await admin("POST", `/api/v1/shop/products/${big.id}/moderate`, { token: adminToken, body: { action: "hide", note: "E2E: the label" } }));
    try {
      expectError(await shop("GET", `/products/${big.id}`), 200, "PRODUCT_NOT_FOUND");
      assert.deepEqual(data(await shop("GET", `?store=sidra-mart&q=${encodeURIComponent(name)}`)).products.map((p) => [p.id, p.sizes, p.priceFrom]), [[small.id, 1, null]], "one size left in the app");
      assert.deepEqual(data(await shop("GET", `/products/${small.id}`)).variants, []);
    } finally {
      data(await admin("POST", `/api/v1/shop/products/${big.id}/moderate`, { token: adminToken, body: { action: "show" } }));
    }
    data(await admin("PATCH", "/api/v1/shop/stores/sidra-mart", { token: adminToken, body: { reviewProducts: true } }));
    let waiting;
    try {
      waiting = data(await company("POST", "/api/v1/shop/products", { token: sidra, body: { store: "sidra-mart", category: "cleaning_solutions", nameEn: `E2E Waiting ${stamp}`, price: 5, stock: 3 } }), 201);
      assert.equal(waiting.review.status, "pending");
      expectError(await shop("GET", `/products/${waiting.id}`), 200, "PRODUCT_NOT_FOUND");
      data(await admin("POST", `/api/v1/shop/products/${waiting.id}/moderate`, { token: adminToken, body: { action: "approve" } }));
      assert.equal(data(await shop("GET", `/products/${waiting.id}`)).id, waiting.id, "approved: in the app");
    } finally {
      data(await admin("PATCH", "/api/v1/shop/stores/sidra-mart", { token: adminToken, body: { reviewProducts: false } }));
      if (waiting) data(await company("DELETE", `/api/v1/shop/products/${waiting.id}`, { token: sidra }));
    }
  });

  test("[m2d] each branch's stock: an order goes out from a branch that has it all (none: OUT_OF_STOCK)", async (t) => {
    const second = data(await company("POST", "/api/v1/shop/branches", { token: sidra, body: { store: "sidra-mart", nameEn: "E2E Al Waab", area: "al_waab" } }), 201);
    try {
      const [main] = data(await company("GET", "/api/v1/shop/branches?store=sidra-mart", { token: sidra }));
      data(await company("POST", `/api/v1/shop/products/${small.id}/stock`, { token: sidra, body: { reason: "count", qty: 1, branch: main.id } }));
      const p = data(await company("POST", `/api/v1/shop/products/${small.id}/stock`, { token: sidra, body: { reason: "received", qty: 5, branch: second.id } }));
      assert.deepEqual([p.stock, p.branches.map((b) => [b.id, b.stock])], [6, [[main.id, 1], [second.id, 5]]]);
      const open = data(await shop("GET", "/stores")).find((s) => s.id === "sidra-mart").open;
      if (!open) return t.skip("Sidra's shop is closed now");
      const phone = uniquePhone();
      const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
      data(await call("POST", "/api/v1/auth/register", { body: { name: "Mart Branch Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
      const token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
      const addressId = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", street: "Branch St" } }), 201).id;
      // 3 (its limit; QAR 36, over the shop's minimum of 30)
      data(await shop("POST", "/cart", { token, body: { productId: small.id, qty: 3, store: "sidra-mart", replace: true } }));
      const body = { delivery: { type: "standard" }, addressId, payMethod: "cash", store: "sidra-mart" };
      const order = data(await shop("POST", "/orders", { token, body }), 201);
      assert.deepEqual(order.branch, { name: "E2E Al Waab", lat: null, lng: null }, "the main branch has 1: the next one has the 3");
      const after = data(await company("GET", `/api/v1/shop/products/${small.id}`, { token: sidra }));
      assert.deepEqual([after.stock, after.branches.map((b) => b.stock)], [3, [1, 2]]);
      data(await shop("POST", `/orders/${order.id}/cancel`, { token, body: {} }));
      assert.deepEqual(data(await company("GET", `/api/v1/shop/products/${small.id}`, { token: sidra })).branches.map((b) => b.stock), [1, 5], "cancelled: back to its branch");
      data(await company("POST", `/api/v1/shop/products/${small.id}/stock`, { token: sidra, body: { reason: "count", qty: 2, branch: second.id } }));
      data(await shop("POST", "/cart", { token, body: { productId: small.id, qty: 3, store: "sidra-mart" } }));
      const short = await shop("POST", "/orders", { token, body });
      expectError(short, 400, "OUT_OF_STOCK");
      assert.deepEqual(short.body.data.items, [{ id: small.id, left: 1 }], "3 in stock, but no branch has all 3");
    } finally {
      data(await company("DELETE", `/api/v1/shop/branches/${second.id}`, { token: sidra }));
      for (const id of [big?.id, small?.id]) if (id) data(await company("DELETE", `/api/v1/shop/products/${id}`, { token: sidra }));
    }
  });
});

describe("[m3] Cleany Mart: the shops near the customer, a branch's own stock, delivered now with its arrival time, the basket's discount, search by shop", () => {
  const shop = (method, path, opts) => call(method, `/api/v1/shop${path}`, opts);
  // Sidra's main branch is in Al Sadd (25.2849, 51.4925), delivering within 15 km; a second one in Al Wakrah, within 5 km
  const NEAR_SADD = { lat: 25.29, lng: 51.5 };
  const NEAR_WAKRAH = { lat: 25.17, lng: 51.6 };
  const FAR = { lat: 25.68, lng: 51.5 };
  const at = (p) => `lat=${p.lat}&lng=${p.lng}`;
  let sidra;

  test("[m3a] the shops by location: its branch, distance, arrival time and fee by distance; a big brand; far away, it doesn't deliver (last)", async () => {
    const plain = data(await shop("GET", "/mart")).stores.find((s) => s.id === "sidra-mart");
    assert.deepEqual([plain.distanceKm, plain.deliversHere, plain.branch, plain.eta, plain.deliveryFee, plain.bigBrand], [null, null, null, { min: 35, max: 50 }, 12, true]);
    const mart = data(await shop("GET", `/mart?${at(NEAR_SADD)}`));
    const near = mart.stores.find((s) => s.id === "sidra-mart");
    assert.deepEqual([near.branch.name, near.deliversHere, near.deliveryFee, near.eta.max - near.eta.min], ["Al Sadd", true, 12, 15], "within 3 km: the base fee");
    assert.ok(near.distanceKm > 0 && near.distanceKm < 2 && near.eta.min >= 30);
    assert.ok(mart.brands.some((b) => b.id === "sidra-mart"), "a big brand near you");
    // 8 km away: QAR 12 for the first 3 km, QAR 2 for each km more (or part of one)
    const further = data(await shop("GET", "/stores?lat=25.35&lng=51.53")).find((s) => s.id === "sidra-mart");
    assert.ok(further.distanceKm > 5);
    assert.equal(further.deliveryFee, 12 + Math.ceil(further.distanceKm - 3) * 2);
    const far = data(await shop("GET", `/stores?${at(FAR)}`));
    assert.deepEqual([far.find((s) => s.id === "sidra-mart").deliversHere, far.at(-1).id], [false, "sidra-mart"]);
    expectError(await shop("GET", "/stores?lat=25.29"), 200, "VALIDATION_ERROR");
    assert.deepEqual(data(await shop("GET", "/delivery?store=cleany")).now, { offered: false, available: false, eta: null, why: "not_offered", largeOrder: null });
    assert.equal(data(await shop("GET", `/delivery?store=sidra-mart&${at(FAR)}`)).now.why, "not_delivered_here");
  });

  test("[m3b] a branch near the customer: its own stock in the catalogue and the basket; the discount; delivered now, the arrival time kept on the order", async (t) => {
    sidra = await companyLogin("ops@sidra.qa");
    expectError(await company("POST", "/api/v1/shop/branches", { token: sidra, body: { store: "sidra-mart", nameEn: "X", radiusKm: 5 } }), 400, "VALIDATION_ERROR");
    const wakrah = data(await company("POST", "/api/v1/shop/branches", { token: sidra, body: { store: "sidra-mart", nameEn: "E2E Al Wakrah", area: "al_wakrah", location: { lat: 25.1715, lng: 51.6034 }, radiusKm: 5 } }), 201);
    const list = data(await shop("GET", "?store=sidra-mart")).products;
    const dish = list.find((p) => p.name === "Dishwashing Liquid, Lemon");
    const floor = list.find((p) => p.name === "Floor Cleaner, Pine");
    try {
      assert.equal(wakrah.radiusKm, 5);
      data(await company("POST", `/api/v1/shop/products/${dish.id}/stock`, { token: sidra, body: { reason: "received", qty: 4, branch: wakrah.id } }));
      data(await company("POST", `/api/v1/shop/products/${floor.id}/stock`, { token: sidra, body: { reason: "received", qty: 2, branch: wakrah.id } }));
      const there = data(await shop("GET", `?store=sidra-mart&${at(NEAR_WAKRAH)}`));
      assert.equal(there.store.branch.name, "E2E Al Wakrah", "Al Sadd's 15 km don't reach it");
      assert.deepEqual([dish, floor].map((x) => there.products.find((p) => p.id === x.id).stock.count), [4, 2], "the branch's own stock");
      assert.equal(data(await shop("GET", `/products/${dish.id}?${at(NEAR_WAKRAH)}`)).stock.count, 4);
      assert.ok(data(await shop("GET", `/products/${dish.id}?${at(NEAR_SADD)}`)).stock.count > 4, "near Al Sadd: Al Sadd's");
      // A customer near it: the basket with its stock, the offer's discount, the fee by distance
      const phone = uniquePhone();
      const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
      data(await call("POST", "/api/v1/auth/register", { body: { name: "Mart Now Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
      const token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
      const addressId = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_wakrah", street: "Now St", ...NEAR_WAKRAH } }), 201).id;
      const over = await shop("POST", "/cart", { token, body: { productId: dish.id, qty: 5, store: "sidra-mart", replace: true, addressId } });
      expectError(over, 400, "OUT_OF_STOCK");
      assert.deepEqual(over.body.data, { left: 4 }, "the branch's 4");
      data(await shop("POST", "/cart", { token, body: { productId: dish.id, qty: 2, store: "sidra-mart", replace: true, addressId } }));
      const cart = data(await shop("POST", "/cart", { token, body: { productId: floor.id, qty: 2, store: "sidra-mart", addressId } }));
      assert.deepEqual([cart.subtotal, cart.subtotalBefore, cart.discount, cart.fee, cart.feeBefore, cart.total], [54, 62, 8, 12, 12, 66], "the pine cleaner on offer: QAR 16, was 20");
      assert.deepEqual([cart.deliversHere, cart.branch.name, cart.lines.map((l) => l.short)], [true, "E2E Al Wakrah", [false, false]]);
      // The address changed to one the shop doesn't deliver to: the app asks before emptying the basket
      const moved = data(await shop("GET", `/cart?${at(FAR)}`, { token }));
      assert.deepEqual([moved.deliversHere, moved.branch, moved.count], [false, null, 4]);
      const refused = await shop("POST", "/quote", { token, body: { delivery: { type: "now" }, ...FAR } });
      expectError(refused, 400, "NOT_DELIVERED_HERE");
      assert.equal(refused.body.data.deliversHere, false);
      const quote = data(await shop("POST", "/quote", { token, body: { delivery: { type: "now" }, addressId } }));
      assert.deepEqual([quote.fee, quote.branch.name, quote.eta.max - quote.eta.min], [12, "E2E Al Wakrah", 15]);
      const open = data(await shop("GET", "/stores")).find((s) => s.id === "sidra-mart").open;
      if (!open) return t.skip("Sidra's shop is closed now");
      const now = data(await shop("GET", `/delivery?store=sidra-mart&addressId=${addressId}`, { token })).now;
      assert.deepEqual([now.offered, now.available, now.eta], [true, true, quote.eta]);
      const order = data(await shop("POST", "/orders", { token, body: { delivery: { type: "now" }, addressId, payMethod: "cash", store: "sidra-mart", expectTotal: quote.total } }), 201);
      assert.deepEqual([order.delivery.type, order.delivery.slot, order.delivery.eta, order.branch, order.total, order.tracking.phase], ["now", null, quote.eta, { name: "E2E Al Wakrah", lat: 25.1715, lng: 51.6034 }, 66, "waiting"]);
      assert.match(order.delivery.label, /^As soon as possible \(\d+–\d+ min\)$/);
      assert.ok(order.delivery.distanceKm < 1);
      const theirs = data(await company("GET", `/api/v1/shop/orders/${order.id}`, { token: sidra }));
      assert.deepEqual([theirs.delivery.type, theirs.delivery.eta, theirs.branch.id], ["now", quote.eta, wakrah.id], "the company sees it, from its branch, with its arrival time");
      data(await shop("POST", `/orders/${order.id}/cancel`, { token, body: {} }));
      assert.equal(data(await shop("DELETE", "/cart", { token })).count, 0, "the basket emptied");
    } finally {
      // Its stock counted back to none, then the branch removed
      for (const x of [dish, floor]) await company("POST", `/api/v1/shop/products/${x.id}/stock`, { token: sidra, body: { reason: "count", qty: 0, branch: wakrah.id } });
      data(await company("DELETE", `/api/v1/shop/branches/${wakrah.id}`, { token: sidra }));
    }
  });

  test("[m3c] search from the Shop page, by shop: a shop's name brings its card and products first, the other shops after; a product, every shop that sells it", async () => {
    const byName = data(await shop("GET", `/search?q=sidra&${at(NEAR_SADD)}`));
    assert.deepEqual([byName.groups[0].store.id, byName.groups[0].nameMatch, byName.groups[0].store.branch.name], ["sidra-mart", true, "Al Sadd"]);
    assert.ok(byName.groups[0].products.length > 0 && byName.groups[0].total >= byName.groups[0].products.length);
    assert.ok(byName.others.some((s) => s.id === "cleany"), "other marts near you");
    const byProduct = data(await shop("GET", "/search?q=lemon"));
    const g = byProduct.groups.find((x) => x.store.id === "sidra-mart");
    assert.ok(g && !g.nameMatch && g.products.some((p) => p.name === "Dishwashing Liquid, Lemon") && g.total >= 1);
    assert.deepEqual(byProduct.others, []);
  });
});

describe("[m4] Cleany Mart: the order's steps by who does them, the delivery photo, a failed delivery, the driver's number and where they are", () => {
  const shop = (method, path, opts) => call(method, `/api/v1/shop${path}`, opts);
  // Sidra's drivers (the sample data: E1001, E1002; password cleany123)
  const MARIA = "5a1d0000-0000-4000-8002-000000000001";
  const JOY = "5a1d0000-0000-4000-8002-000000000002";
  const S = (id, path = "") => `/api/v1/shop/orders/${id}${path}`;
  const D = (id, path = "") => `/api/v1/staff/deliveries/${id}${path}`;
  // About 4 km from Sidra's branch in Al Sadd (25.2849, 51.4925)
  const HOME = { lat: 25.2867, lng: 51.5333 };
  let sidra, maria, joy, token, addressId, order;
  /** A driver's Team app sign-in (the company turns it on, with a password) */
  const staffLogin = async (staffId) => {
    const on = data(await company("POST", `/api/v1/team/${staffId}/login`, { token: sidra, body: { password: "cleany123" } }));
    return data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: on.employeeId, password: "cleany123" } })).accessToken;
  };
  const kinds = async () => data(await call("GET", "/api/v1/notifications", { token })).items.map((n) => n.kind);
  const isOpen = async () => data(await shop("GET", "/stores")).find((s) => s.id === "sidra-mart").open;
  /** The delivery photo (multipart), with where the phone is */
  const photo = async (id, staffToken, fields = {}) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, String(v));
    form.append("photos", new Blob([png(640, 480)], { type: "image/png" }), "door.png");
    const res = await fetch(`${PARTNER_API_URL}${D(id, "/photo")}`, { method: "POST", headers: { Authorization: `Bearer ${staffToken}` }, body: form });
    return { status: res.status, body: await res.json() };
  };
  /** A new Sidra Mart order from the customer's basket, delivered in a day window */
  const newOrder = async () => {
    const dish = data(await shop("GET", "?store=sidra-mart")).products.find((p) => p.name === "Dishwashing Liquid, Lemon");
    data(await shop("POST", "/cart", { token, body: { productId: dish.id, qty: 3, store: "sidra-mart", replace: true } }));
    return data(await shop("POST", "/orders", { token, body: { delivery: { type: "standard" }, addressId, payMethod: "cash", store: "sidra-mart" } }), 201);
  };

  test("[m4a] the shop: accepted, ready for pickup, its driver given; the stages and tabs; the customer told only when it's accepted", async (t) => {
    sidra = await companyLogin("ops@sidra.qa");
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Mart Steps Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    addressId = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", street: "Steps St", building: "4", ...HOME } }), 201).id;
    if (!(await isOpen())) return t.skip("Sidra's shop is closed now");
    order = await newOrder();
    assert.deepEqual([order.stage, order.stageLabel, order.failed, order.live], ["new", "Order placed", null, null]);
    assert.deepEqual(order.stages.map((s) => s.key), ["new", "accepted", "ready", "driver_assigned", "picked_up", "on_the_way", "delivered"]);
    let o = data(await company("GET", S(order.id), { token: sidra }));
    assert.deepEqual([o.stage, o.can], ["new", { accept: true, reject: true, ready: false, assign: false, collect: false, decideNoPhoto: false }]);
    expectError(await company("POST", S(order.id, "/ready"), { token: sidra }), 400, "WRONG_STEP");
    o = data(await company("POST", S(order.id, "/accept"), { token: sidra }));
    assert.deepEqual([o.stage, o.can.ready, o.can.assign], ["accepted", true, true]);
    o = data(await company("POST", S(order.id, "/ready"), { token: sidra }));
    assert.deepEqual([o.status, o.stage, o.can.ready, o.can.reject], ["packed", "ready", false, true], "a ready order can still be rejected");
    assert.equal(data(await company("POST", S(order.id, "/ready"), { token: sidra })).stage, "ready", "sent again: the order as it is");
    const ready = data(await company("GET", "/api/v1/shop/orders?tab=ready&store=sidra-mart&pageSize=50", { token: sidra }));
    assert.ok(ready.orders.some((x) => x.id === order.id && x.stage === "ready"));
    assert.ok(["new", "preparing", "ready", "out", "current", "past"].every((k) => typeof ready.counts[k] === "number"));
    assert.ok(ready.counts.current >= ready.counts.preparing + ready.counts.ready);
    const who = data(await company("GET", S(order.id, "/candidates"), { token: sidra }));
    assert.ok(who.members.some((m) => m.id === MARIA) && who.window.from < who.window.to);
    o = data(await company("POST", S(order.id, "/assign"), { token: sidra, body: { staffId: MARIA } }));
    assert.deepEqual([o.stage, o.driver.id, Boolean(o.times.assigned)], ["driver_assigned", MARIA, true]);
    assert.equal(o.stages.find((s) => s.current).label.ar, "تم تعيين السائق");
    const mine = data(await shop("GET", `/orders/${order.id}`, { token }));
    assert.deepEqual([mine.stage, mine.driver.name, mine.driver.phone], ["driver_assigned", "Maria Santos", null], "the driver's number only once it's under way");
    const told = await kinds();
    assert.ok(told.includes("shop_accepted") && !told.includes("shop_packed"));
  });

  test("[m4b] the driver: picked up, where they are (the customer sees their number and the map), on the way, arrived, the photo first, delivered", async (t) => {
    if (!order) return t.skip("no order: Sidra's shop was closed");
    maria = await staffLogin(MARIA);
    let d = data(await company("GET", D(order.id), { token: maria }));
    assert.deepEqual([d.role, d.stage, d.can.pickUp, d.can.fail, d.can.needsPhoto], ["driver", "driver_assigned", true, false, true]);
    assert.deepEqual(d.failReasons.map((r) => [r.key, r.noteRequired]), [["no_answer", false], ["wrong_address", false], ["refused", false], ["no_access", false], ["other", true]]);
    const row = data(await company("GET", "/api/v1/staff/jobs?tab=active&pageSize=100", { token: maria })).items.find((r) => r.shopOrderId === order.id);
    assert.equal(row.delivery.stage, "driver_assigned");
    // Nothing under way yet: the position isn't kept
    assert.equal(data(await company("POST", "/api/v1/staff/position", { token: maria, body: { lat: 25.285, lng: 51.493 } })).tracking, false);
    d = data(await company("POST", D(order.id, "/picked-up"), { token: maria }));
    assert.deepEqual([d.stage, d.can.photo, d.can.fail, d.can.onTheWay], ["picked_up", true, true, true]);
    expectError(await company("POST", S(order.id, "/assign"), { token: sidra, body: { staffId: JOY } }), 400, "WRONG_STEP");
    expectError(await company("POST", S(order.id, "/reject"), { token: sidra, body: { reason: "E2E" } }), 400, "TOO_LATE");
    // About 2 km from the address
    const pos = data(await company("POST", "/api/v1/staff/position", { token: maria, body: { lat: 25.29, lng: 51.513, heading: 90, speedKmh: 28, accuracyM: 8, at: new Date().toISOString() } }));
    assert.deepEqual([pos.tracking, pos.every], [true, 5]);
    const here = pos.orders.find((x) => x.id === order.id);
    assert.ok(here.km > 1 && here.km < 3 && here.etaMin >= 3, JSON.stringify(here));
    const track = data(await shop("GET", `/orders/${order.id}/track`, { token }));
    assert.deepEqual([track.stage, track.driver.phone, track.live.position.lat, track.live.km, track.live.etaMin], ["picked_up", "+974 5512 1001", 25.29, here.km, here.etaMin]);
    assert.equal(data(await company("GET", S(order.id), { token: sidra })).live.position.heading, 90, "the shop sees where its driver is");
    d = data(await company("POST", D(order.id, "/on-the-way"), { token: maria }));
    assert.equal(d.stage, "on_the_way");
    d = data(await company("POST", D(order.id, "/arrived"), { token: maria }));
    assert.deepEqual([d.stage, d.can.arrive], ["arrived", false]);
    assert.equal(data(await shop("GET", `/orders/${order.id}`, { token })).stageLabel, "Driver at your door");
    expectError(await company("POST", D(order.id, "/delivered"), { token: maria }), 400, "PHOTO_REQUIRED");
    // The photo, taken some 30 metres from the address's pin
    d = data(await photo(order.id, maria, { lat: 25.2869, lng: 51.5336 }));
    assert.deepEqual([d.deliveryPhotos.length, d.can.needsPhoto], [1, false]);
    d = data(await company("POST", D(order.id, "/delivered"), { token: maria }));
    assert.deepEqual([d.status, d.stage, d.payment.status], ["delivered", "delivered", "collected"]);
    const theirs = data(await company("GET", S(order.id), { token: sidra }));
    assert.ok(theirs.proof.distanceM >= 0 && theirs.proof.distanceM < 100, JSON.stringify(theirs.proof));
    assert.equal(theirs.live, null);
    const done = data(await shop("GET", `/orders/${order.id}`, { token }));
    assert.deepEqual([done.stage, done.driver.phone, done.live, done.stages.every((s) => s.done)], ["delivered", null, null, true]);
    const told = await kinds();
    assert.ok(told.includes("shop_out") && told.includes("shop_delivered"));
    assert.equal(data(await company("POST", "/api/v1/staff/position", { token: maria, body: { lat: 25.29, lng: 51.52, at: new Date().toISOString() } })).tracking, false, "delivered: not kept any more");
  });

  test("[m4c] a failed delivery: back at the shop with no driver, the customer and the shop told; given to a driver again, then rejected", async (t) => {
    if (!order || !(await isOpen())) return t.skip("Sidra's shop is closed now");
    joy = await staffLogin(JOY);
    const o2 = await newOrder();
    data(await company("POST", S(o2.id, "/accept"), { token: sidra }));
    data(await company("POST", S(o2.id, "/assign"), { token: sidra, body: { staffId: JOY } }));
    expectError(await company("POST", D(o2.id, "/failed"), { token: joy, body: { reason: "no_answer" } }), 400, "WRONG_STEP");
    data(await company("POST", D(o2.id, "/picked-up"), { token: joy }));
    expectError(await company("POST", D(o2.id, "/failed"), { token: joy, body: { reason: "other" } }), 400, "VALIDATION_ERROR");
    let d = data(await company("POST", D(o2.id, "/failed"), { token: joy, body: { reason: "no_answer", note: "Rang twice" } }));
    assert.deepEqual([d.role, d.stage, d.status, d.can.pickUp, d.failed.reason], ["was_driver", "failed", "packed", false, "no_answer"]);
    assert.equal(data(await company("POST", D(o2.id, "/failed"), { token: joy, body: { reason: "no_answer" } })).stage, "failed", "sent twice: as it is");
    const s = data(await company("GET", S(o2.id), { token: sidra }));
    assert.deepEqual([s.stage, s.driver, s.failed.count, s.failed.note, s.can.assign, s.can.reject], ["failed", null, 1, "Rang twice", true, true]);
    assert.ok(data(await company("GET", "/api/v1/shop/orders?tab=ready&store=sidra-mart&pageSize=50", { token: sidra })).orders.some((x) => x.id === o2.id && x.stage === "failed"));
    assert.ok(data(await company("GET", "/api/v1/notices", { token: sidra })).notices.some((n) => n.kind === "shop_failed" && n.data.shopOrderId === o2.id));
    const mine = data(await shop("GET", `/orders/${o2.id}`, { token }));
    assert.deepEqual([mine.stage, mine.failed.reasonText, mine.stages.at(-1).key, mine.driver], ["failed", "The customer didn't answer", "failed", null]);
    assert.ok((await kinds()).includes("shop_failed"));
    d = data(await company("POST", S(o2.id, "/assign"), { token: sidra, body: { staffId: JOY } }));
    assert.deepEqual([d.stage, d.failed.count], ["driver_assigned", 1]);
    const rejected = data(await company("POST", S(o2.id, "/reject"), { token: sidra, body: { reason: "E2E: we couldn't reach you" } }));
    assert.deepEqual([rejected.status, rejected.stage], ["cancelled", "rejected"]);
    assert.equal(data(await shop("GET", `/orders/${o2.id}`, { token })).stageLabel, "Rejected by the shop");
  });

  test("[m4d] the live service: each one's ticket; the customer hears their order change and where its driver is, the shop its driver", async (t) => {
    const mine = await shop("GET", "/live", { token });
    if (mine.body.code === "LIVE_OFF") {
      expectError(await company("GET", "/api/v1/shop/live", { token: sidra }), 200, "LIVE_OFF");
      return t.skip("the live service isn't set up here (LIVE_SECRET)");
    }
    const ticket = data(mine);
    assert.deepEqual([ticket.path, ticket.rooms.length, ticket.rooms[0].startsWith("member:"), ticket.events, ticket.expiresIn], ["/socket.io", 1, true, ["order", "position"], 120]);
    const theirs = data(await company("GET", "/api/v1/shop/live", { token: sidra }));
    assert.match(theirs.rooms[0], /^company:/);
    maria ??= await staffLogin(MARIA);
    assert.deepEqual(data(await company("GET", "/api/v1/staff/live", { token: maria })).rooms, [`staff:${MARIA}`]);
    if (!(await isOpen())) return t.skip("Sidra's shop is closed now");
    const { io } = await import("socket.io-client");
    const connect = (tk) =>
      new Promise((resolve, reject) => {
        const s = io(tk.url, { path: tk.path, auth: { ticket: tk.ticket }, transports: ["websocket"], reconnection: false });
        s.on("ready", () => resolve(s));
        s.on("connect_error", (e) => reject(new Error(`the live service at ${tk.url}: ${e.message}`)));
      });
    const customer = await connect(ticket);
    const company_ = await connect(theirs);
    const heard = { order: [], position: [], shop: [] };
    customer.on("order", (m) => heard.order.push(m));
    customer.on("position", (m) => heard.position.push(m));
    company_.on("position", (m) => heard.shop.push(m));
    const until = async (check, what) => {
      for (let i = 0; i < 40 && !check(); i++) await new Promise((r) => setTimeout(r, 100));
      assert.ok(check(), what);
    };
    try {
      const o3 = await newOrder();
      await until(() => heard.order.some((m) => m.id === o3.id && m.status === "placed"), "the customer hears the new order");
      data(await company("POST", S(o3.id, "/accept"), { token: sidra }));
      data(await company("POST", S(o3.id, "/assign"), { token: sidra, body: { staffId: MARIA } }));
      data(await company("POST", D(o3.id, "/picked-up"), { token: maria }));
      await until(() => heard.order.filter((m) => m.id === o3.id).length >= 3, "each step heard");
      data(await company("POST", "/api/v1/staff/position", { token: maria, body: { lat: 25.291, lng: 51.51, at: new Date().toISOString() } }));
      await until(() => heard.position.some((p) => p.orders.some((x) => x.id === o3.id)), "the customer hears where the driver is");
      const p = heard.position.find((x) => x.orders.some((y) => y.id === o3.id));
      assert.deepEqual([p.lat, p.staffId, p.orders.length, typeof p.orders[0].etaMin], [25.291, undefined, 1, "number"]);
      await until(() => heard.shop.some((x) => x.staffId === MARIA), "the shop hears its driver");
      // Put back: the delivery failed, and the shop rejects it (the stock back)
      data(await company("POST", D(o3.id, "/failed"), { token: maria, body: { reason: "other", note: "E2E" } }));
      data(await company("POST", S(o3.id, "/reject"), { token: sidra, body: { reason: "E2E" } }));
    } finally {
      customer.close();
      company_.close();
    }
  });
});

describe("Search: everything in one box, recent and trending searches, recently viewed, companies near you", () => {
  test("search all kinds in English and Arabic (letter forms don't matter); one kind a page at a time", async () => {
    const all = data(await call("GET", "/api/v1/search?q=clean"));
    assert.ok(all.total > 0);
    for (const k of ["categories", "services", "companies", "products"]) assert.equal(typeof all[k].total, "number");
    assert.ok(all.categories.items.some((c) => c.key === "residential_cleaning"));
    // أ / ا and diacritics: "منظف الزجاج" finds the glass cleaner
    const ar = data(await call("GET", "/api/v1/search?q=" + encodeURIComponent("مُنظف الزجاج") + "&type=products", { lang: "ar" }));
    assert.ok(ar.items.some((p) => p.name === "منظف الزجاج"));
    const services = data(await call("GET", "/api/v1/search?q=cleaning&type=services&pageSize=2"));
    assert.deepEqual([services.items.length, services.pageSize], [2, 2]);
    assert.ok(services.total > 2 && services.pages > 1);
    assert.ok(services.items[0].category.key);
    const cheap = data(await call("GET", "/api/v1/search?q=cleaner&type=products&sort=price_asc")).items.map((p) => p.price);
    assert.deepEqual(cheap, [...cheap].sort((a, b) => a - b));
    expectError(await call("GET", "/api/v1/search?q="), 200, "VALIDATION_ERROR");
  });

  test("suggestions as you type; recent searches (the ×, clear all); trending", async () => {
    const sug = data(await call("GET", "/api/v1/search/suggest?q=deep"));
    assert.ok(sug.items.length > 0 && sug.items.some((i) => i.kind === "category" || i.kind === "service"));
    data(await call("GET", "/api/v1/search?q=Sofa"));
    data(await call("GET", "/api/v1/search?q=oud"));
    data(await call("GET", "/api/v1/search?q=OUD"));
    data(await call("GET", "/api/v1/search?q=nothing-like-this&record=false"));
    let recent = data(await call("GET", "/api/v1/search/recent")).items;
    assert.deepEqual(recent.slice(0, 2).map((r) => r.query.toLowerCase()), ["oud", "sofa"]);
    assert.ok(!recent.some((r) => r.query === "nothing-like-this"));
    data(await call("DELETE", `/api/v1/search/recent/${recent[0].id}`));
    recent = data(await call("GET", "/api/v1/search/recent")).items;
    assert.ok(!recent.some((r) => r.query.toLowerCase() === "oud"));
    expectError(await call("DELETE", "/api/v1/search/recent/999999999"), 400, "SEARCH_NOT_FOUND");
    data(await call("DELETE", "/api/v1/search/recent"));
    assert.equal(data(await call("GET", "/api/v1/search/recent")).items.length, 0);
    assert.ok(data(await call("GET", "/api/v1/search/trending?days=1")).items.some((t) => t.query.toLowerCase() === "oud"));
  });

  test("recently viewed fills as pages open; the Search screen in one call; clearing", async () => {
    const product = data(await call("GET", "/api/v1/shop?q=Reed")).products[0];
    data(await call("GET", `/api/v1/shop/products/${product.id}`));
    data(await call("GET", "/api/v1/catalog/deep_cleaning"));
    const seen = data(await call("GET", "/api/v1/search/recently-viewed")).items;
    assert.deepEqual(seen.slice(0, 2).map((i) => i.kind), ["category", "product"]);
    assert.equal(data(await call("GET", "/api/v1/search/recently-viewed?kind=product")).items[0].item.id, product.id);
    const home = data(await call("GET", "/api/v1/search/home"));
    assert.ok(home.popular.length > 0 && home.categories.length > 0);
    assert.equal(home.recentlyViewed.length, seen.length);
    data(await call("DELETE", "/api/v1/search/recently-viewed"));
    assert.equal(data(await call("GET", "/api/v1/search/recently-viewed")).items.length, 0);
  });

  test("companies near you: by area; a signed-in customer's default address; none chosen", async () => {
    const near = data(await call("GET", "/api/v1/companies/nearby?area=al_sadd&sort=name"));
    assert.equal(near.area.key, "al_sadd");
    assert.ok(near.items.every((c) => c.areas.some((a) => a.key === "al_sadd")));
    expectError(await call("GET", "/api/v1/companies/nearby"), 200, "AREA_REQUIRED");
    expectError(await call("GET", "/api/v1/companies/nearby?area=nowhere"), 200, "AREA_NOT_FOUND");
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Near Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
    const token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    data(await call("POST", "/api/v1/addresses", { token, body: { area: "al_sadd", street: "Near St" } }), 201);
    assert.equal(data(await call("GET", "/api/v1/companies/nearby", { token })).area.key, "al_sadd");
    // signed in, their own recent searches
    data(await call("GET", "/api/v1/search?q=diffuser", { token }));
    assert.equal(data(await call("GET", "/api/v1/search/recent", { token })).items[0].query, "diffuser");
  });

  test("lists: the shop's sort, filters and pages; the bell's filter; a company's reviews by stars", async () => {
    const page = data(await call("GET", "/api/v1/shop?sort=price_desc&inStock=true&pageSize=3"));
    assert.equal(page.products.length, 3);
    assert.ok(page.total >= 3 && page.pages >= 1);
    assert.ok(page.products[0].price >= page.products[1].price && page.products.every((p) => p.stock.state !== "out"));
    assert.ok(data(await call("GET", "/api/v1/shop?bestSeller=true")).products.every((p) => p.bestSeller));
    assert.ok(data(await call("GET", "/api/v1/shop?minPrice=20&maxPrice=30")).products.every((p) => p.price >= 20 && p.price <= 30));
    const sidra = data(await call("GET", "/api/v1/companies?q=Sidra")).items[0];
    const five = data(await call("GET", `/api/v1/companies/${sidra.id}/reviews?rating=5&sort=lowest`));
    assert.ok(five.items.every((r) => r.rating === 5));
    assert.equal(typeof five.spread["5"], "number");
  });
});

// Cleany's team runs the order on the Dashboard API (skipped without DASHBOARD_API_URL and an admin's sign-in)
const DASHBOARD_API_URL = (process.env.DASHBOARD_API_URL || "").replace(/\/$/, "");
async function admin(method, path, { token, body } = {}) {
  const res = await fetch(`${DASHBOARD_API_URL}${path}`, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

describe("Cleany Shop: Cleany's team packs the order, sends it with a driver and delivers it", { skip: !DASHBOARD_API_URL || !process.env.ADMIN_EMAIL }, () => {
  test("packed → out for delivery (the driver shown, tracked) → delivered, cash collected; the customer told at each step", async () => {
    const adminToken = data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken;
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Shop Delivery", phone, password: PASSWORD, acceptedLegal: legal } }));
    const token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    const product = data(await call("GET", "/api/v1/shop?q=Microfiber")).products[0];
    data(await call("POST", "/api/v1/shop/cart", { token, body: { productId: product.id, qty: 1 } }));
    const address = data(await call("POST", "/api/v1/addresses", { token, body: { area: "al_sadd", street: "Driver St" } }), 201);
    const order = data(await call("POST", "/api/v1/shop/orders", { token, body: { delivery: { type: "standard" }, addressId: address.id, payMethod: "cash" } }), 201);
    assert.deepEqual([order.fee, order.delivery.type, order.payment.status], [0, "standard", "due"]);

    const driver = data(await admin("POST", "/api/v1/shop/drivers", { token: adminToken, body: { name: "E2E Rashid", phone: "+974 5555 0201", vanPlate: "777777" } }), 201);
    const step = (body) => admin("POST", `/api/v1/shop/orders/${order.id}/status`, { token: adminToken, body });
    expectError(await step({ status: "delivered" }), 400, "WRONG_STEP");
    expectError(await step({ status: "packed" }), 400, "WRONG_STEP");
    assert.equal(data(await step({ status: "confirmed" })).status, "confirmed");
    assert.equal(data(await step({ status: "packed" })).status, "packed");
    expectError(await call("POST", `/api/v1/shop/orders/${order.id}/cancel`, { token, body: {} }), 400, "TOO_LATE");
    expectError(await step({ status: "out_for_delivery" }), 400, "DRIVER_REQUIRED");
    assert.equal(data(await step({ status: "out_for_delivery", driverId: driver.id })).driver.name, "E2E Rashid");
    const track = data(await call("GET", `/api/v1/shop/orders/${order.id}/track`, { token }));
    assert.deepEqual([track.tracking.phase, track.driver.plate], ["driving", "777777"]);
    const done = data(await step({ status: "delivered" }));
    assert.deepEqual([done.status, done.payment.status, done.next, done.events.filter((e) => e.kind === "status").map((e) => e.status)], ["delivered", "collected", null, ["placed", "confirmed", "packed", "out_for_delivery", "delivered"]]);
    const kinds = data(await call("GET", "/api/v1/notifications", { token })).items.map((n) => n.kind);
    for (const k of ["shop_placed", "shop_accepted", "shop_out", "shop_delivered"]) assert.ok(kinds.includes(k), k);
    assert.ok(!kinds.includes("shop_packed"), "Mart step 4: not told when it's ready");
    data(await admin("DELETE", `/api/v1/shop/drivers/${driver.id}`, { token: adminToken }));
  });
});

// ---------------------------------------------------------------- the apps' requests (14 November: step 1)

// Emails: a minimal SMTP server that keeps each message (decoded enough to read the code and the link)
const SMTP_PORT = Number(process.env.TEST_SMTP_PORT) || 4198;
const mails = [];
let smtp;
const readable = (raw) => {
  const parts = [raw.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))];
  for (const m of raw.matchAll(/Content-Transfer-Encoding: base64\r?\n(?:[^\r\n]+\r?\n)*\r?\n([A-Za-z0-9+/=\r\n]+)/gi)) parts.push(Buffer.from(m[1].replace(/\s/g, ""), "base64").toString("utf8"));
  return parts.join("\n");
};
before(async () => {
  smtp = net.createServer((socket) => {
    let buf = "";
    let body = null;
    let to = [];
    socket.write("220 test\r\n");
    socket.on("data", (chunk) => {
      buf += chunk.toString("latin1");
      for (;;) {
        if (body !== null) {
          const end = buf.indexOf("\r\n.\r\n");
          if (end < 0) return;
          mails.push({ to, text: readable(body + buf.slice(0, end)) });
          buf = buf.slice(end + 5);
          body = null;
          to = [];
          socket.write("250 kept\r\n");
          continue;
        }
        const nl = buf.indexOf("\r\n");
        if (nl < 0) return;
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);
        const verb = line.slice(0, 4).toUpperCase();
        if (verb === "EHLO" || verb === "HELO") socket.write("250 test\r\n");
        else if (verb === "RCPT") (to.push(line.replace(/^RCPT TO:\s*<?([^>]*)>?.*$/i, "$1").toLowerCase()), socket.write("250 ok\r\n"));
        else if (verb === "DATA") (body = "", socket.write("354 go\r\n"));
        else if (verb === "QUIT") socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
    socket.on("error", () => {});
  });
  await new Promise((resolve) => smtp.listen(SMTP_PORT, "127.0.0.1", resolve));
});
after(() => smtp?.close());

/** The code and the button's token in the latest email to this address (after `since` emails) */
async function mailTo(email, since = 0) {
  for (let i = 0; i < 80; i++) {
    const m = mails.slice(since).findLast((x) => x.to.includes(email.toLowerCase()));
    if (m) return { code: m.text.match(/code in the app: (\d{6})/)?.[1], token: m.text.match(/confirm-email\?token=([A-Za-z0-9_.-]+)/)?.[1], count: mails.length };
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no email to ${email}: run the API with SMTP_HOST=127.0.0.1 SMTP_PORT=${SMTP_PORT}`);
}

/** A small PNG (w × h, one colour) and a file the server reads as an MP4 video */
function png(w, h) {
  const chunk = (type, d) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(d.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type), d])));
    return Buffer.concat([len, Buffer.from(type), d, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rows.set([200, 150, 100], y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}
const mp4 = (bytes) => {
  const b = Buffer.alloc(bytes);
  b.set([0, 0, 0, 0x18], 0);
  b.write("ftypisom", 4, "latin1");
  return b;
};

async function upload(path, token, files) {
  const form = new FormData();
  for (const f of files) form.append("files", new Blob([f.body], { type: f.type }), f.name);
  const res = await fetch(`${API_URL}${path}`, { method: "POST", headers: { "Accept-Language": "en", ...DEVICE, Authorization: `Bearer ${token}` }, body: form });
  return { status: res.status, body: await res.json() };
}
/** A private file: its HTTP status, type and size */
async function fileAt(base, url, token) {
  const res = await fetch(`${base}${url}`, { headers: { ...DEVICE, Authorization: `Bearer ${token}` } });
  const body = Buffer.from(await res.arrayBuffer());
  return { status: res.status, type: res.headers.get("content-type"), size: body.length, json: res.headers.get("content-type")?.includes("json") ? JSON.parse(body.toString()) : null };
}

describe("[step1] sign-up with the mobile number and the email; the email confirmed afterwards", () => {
  let legal, token, first;
  const phone = uniquePhone();
  const email = `both-${Date.now()}@example.com`;

  test("[step1] the code goes by SMS; the account starts with the email unconfirmed and one email with a button and a code", async () => {
    legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    const sent = data(await call("POST", "/api/v1/auth/register", { body: { name: "Both Contacts", phone, email, password: PASSWORD, acceptedLegal: legal } }));
    assert.equal(sent.channel, "sms");
    const before = mails.length;
    const tokens = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201);
    token = tokens.accessToken;
    assert.equal(tokens.member.phoneVerified, true);
    assert.equal(tokens.member.email, email);
    assert.equal(tokens.member.emailVerified, false);
    first = await mailTo(email, before);
    assert.match(first.code, /^\d{6}$/);
    assert.ok(first.token, "the button's link");
  });

  test("[step1] the email and the number can't be another account's", async () => {
    expectError(await call("POST", "/api/v1/auth/register", { body: { name: "Copy", phone: uniquePhone(), email, password: PASSWORD, acceptedLegal: legal } }), 400, "EMAIL_ALREADY_EXISTS");
    expectError(await call("POST", "/api/v1/auth/register", { body: { name: "Copy", phone, email: `x-${email}`, password: PASSWORD, acceptedLegal: legal } }), 400, "PHONE_ALREADY_EXISTS");
  });

  test("[step1] send it again: not within the minute (it says how long to wait); then confirm with the code", async () => {
    const before = mails.length;
    const soon = data(await call("POST", "/api/v1/profile/email/resend", { token }));
    assert.ok(soon.resendAfterSeconds > 0 && soon.resendAfterSeconds <= 60, "the sign-up email went a moment ago");
    assert.ok(soon.expiresInSeconds >= 86_000, "a day");
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(mails.length, before, "nothing sent within the minute");
    expectError(await call("POST", "/api/v1/profile/email/verify", { token, body: { code: first.code === "000000" ? "111111" : "000000" } }), 400, "OTP_INVALID");
    data(await call("POST", "/api/v1/profile/email/verify", { token, body: { code: first.code } }));
    assert.equal(data(await call("GET", "/api/v1/profile", { token })).emailVerified, true);
    expectError(await call("POST", "/api/v1/profile/email/resend", { token }), 400, "EMAIL_ALREADY_CONFIRMED");
  });

  test("[step1] or with the email's button: a page in both languages; a second click says it's done", async () => {
    const p2 = uniquePhone();
    const e2 = `button-${Date.now()}@example.com`;
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Button", phone: p2, email: e2, password: PASSWORD, acceptedLegal: legal } }));
    const before = mails.length;
    const t2 = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone: p2, code: await codeSentTo(p2) } }), 201).accessToken;
    const { token: link } = await mailTo(e2, before);
    const open = async (t) => {
      const res = await fetch(`${API_URL}/api/v1/auth/confirm-email?token=${encodeURIComponent(t)}`);
      return { status: res.status, type: res.headers.get("content-type"), html: await res.text() };
    };
    const first = await open(link);
    assert.equal(first.status, 200);
    assert.match(first.type, /text\/html/);
    assert.match(first.html, /lang="ar"|dir="rtl"/);
    assert.equal(data(await call("GET", "/api/v1/profile", { token: t2 })).emailVerified, true);
    assert.equal((await open(link)).status, 200, "a second click");
    assert.equal((await open(`${link.slice(0, -2)}xx`)).status, 400, "not valid");
  });
});

describe("[step1] the booking's answers, address details, photos and videos, and what each side sees", () => {
  const SIDRA = "5a1d0000-0000-4000-8000-000000000001";
  // A Monday: the other tests book Sundays to Wednesdays nearer
  const day = nextDay(1, 5);
  let token, other, sidra, id, home, staffId, staff;

  test("[step1] a saved address with its kind, property type and floor", async () => {
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    for (const who of ["me", "other"]) {
      const phone = uniquePhone();
      data(await call("POST", "/api/v1/auth/register", { body: { name: `Files ${who}`, phone, password: PASSWORD, acceptedLegal: legal } }));
      const t = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
      if (who === "me") token = t;
      else other = t;
      await new Promise((r) => setTimeout(r, 5));
    }
    expectError(await call("POST", "/api/v1/addresses", { token, body: { area: "the_pearl", propertyType: "townhouse" } }), 400, "VALIDATION_ERROR");
    home = data(
      await call("POST", "/api/v1/addresses", {
        token,
        body: { label: "Home", kind: "home", propertyType: "apartment", area: "the_pearl", zone: "66", street: "Porto Arabia", building: "9", buildingName: "Tower 9", unit: "1204", floor: "12", lat: 25.3701, lng: 51.5513 },
      }),
      201,
    );
    assert.deepEqual([home.kind, home.propertyType, home.floor, home.buildingName, home.lat, home.isDefault], ["home", "apartment", "12", "Tower 9", 25.3701, true]);
    const changed = data(await call("PATCH", `/api/v1/addresses/${home.id}`, { token, body: { kind: "work", floor: "14" } }));
    assert.deepEqual([changed.kind, changed.floor, changed.street], ["work", "14", "Porto Arabia"], "the whole address");
  });

  test("[step1] the request keeps every answer, the pin, the floor and the Terms version", async () => {
    expectError(
      await call("POST", "/api/v1/bookings", { token, body: { companyId: SIDRA, category: "residential_cleaning", types: ["res_regular"], frequency: "hourly", schedule: { type: "scheduled", date: day, window: "morning" }, contact: { name: "Files", phone: "+974 5555 0110" }, addressId: home.id } }),
      400,
      "VALIDATION_ERROR",
    );
    const b = data(
      await call("POST", "/api/v1/bookings", {
        token,
        body: {
          companyId: SIDRA,
          category: "residential_cleaning",
          types: ["res_regular"],
          rooms: 2,
          bathrooms: 1,
          workers: 1,
          schedule: { type: "scheduled", date: day, window: "morning" },
          contact: { name: "Files Customer", phone: "+974 5555 0110" },
          addressId: home.id,
          propertyType: "villa",
          frequency: "weekly",
          equipment: "customer",
          description: "The kitchen needs the most care.",
          termsVersion: 3,
          payment: "cash",
        },
      }),
      201,
    );
    id = b.id;
    const v = data(await call("GET", `/api/v1/bookings/${id}`, { token }));
    assert.deepEqual([v.booking.answers.propertyType, v.booking.answers.frequency, v.booking.answers.equipment, v.booking.answers.rooms], ["villa", "weekly", "customer", 2]);
    assert.equal(v.booking.answers.description, "The kitchen needs the most care.");
    assert.deepEqual([v.booking.address.floor, v.booking.address.buildingName, v.booking.address.lat, v.booking.address.lng], ["14", "Tower 9", 25.3701, 51.5513]);
    assert.equal(v.booking.termsVersion, 3);
    assert.equal(v.company.kind, "partner");
    assert.deepEqual(v.files, []);
    assert.equal(v.due, null);
    assert.equal(v.booking.customer, undefined, "no customer block for the customer");
    assert.equal(v.booking.money.fee, undefined, "no order fee for the customer");
  });

  test("[step1] photos (no videos since 15 November): checked by their content, within the limits, private", async () => {
    const P = `/api/v1/bookings/${id}/files`;
    expectError(await upload(P, token, [{ name: "notes.txt", type: "text/plain", body: Buffer.from("not a photo") }]), 400, "MEDIA_NOT_ALLOWED");
    expectError(await upload(P, token, [{ name: "leak.mp4", type: "video/mp4", body: mp4(1024 * 1024) }]), 400, "MEDIA_NOT_ALLOWED");
    expectError(await upload(P, token, [{ name: "clip.bin", type: "application/octet-stream", body: mp4(1024 * 1024) }]), 400, "MEDIA_NOT_ALLOWED");
    expectError(await upload(P, other, [{ name: "a.png", type: "image/png", body: png(40, 30) }]), 400, "BOOKING_NOT_FOUND");
    const sent = data(await upload(P, token, [{ name: "kitchen.png", type: "image/png", body: png(1200, 900) }, { name: "sink.png", type: "image/png", body: png(800, 600) }]), 201);
    assert.deepEqual(sent.files.map((f) => [f.kind, f.mimeType]), [["image", "image/webp"], ["image", "image/webp"]]);
    assert.ok(sent.files[0].width > 0 && sent.files[0].name === "kitchen.webp");
    assert.ok(sent.files.every((f) => f.url === `/api/v1/bookings/${id}/files/${f.id}`));
    const photo = await fileAt(API_URL, sent.files[0].url, token);
    assert.deepEqual([photo.status, photo.type], [200, "image/webp"]);
    const theirs = await fileAt(API_URL, sent.files[0].url, other);
    assert.equal(theirs.json?.code, "BOOKING_NOT_FOUND", "another customer can't open it");
    expectError(await upload(P, token, Array.from({ length: 3 }, (_, i) => ({ name: `p${i}.png`, type: "image/png", body: png(20, 20) }))), 400, "TOO_MANY_FILES");
    assert.equal(data(await call("GET", `/api/v1/bookings/${id}`, { token })).files.length, 2, "a refused upload saves none");
  });

  test("[step1] the list: the company as an object, the services, the address and each tab's count", async () => {
    const list = data(await call("GET", "/api/v1/bookings?tab=upcoming", { token }));
    const row = list.items.find((r) => r.id === id);
    assert.deepEqual([row.company.id, row.company.kind, typeof row.companyName], [SIDRA, "partner", "string"]);
    assert.ok(row.services.length === 1 && row.services[0].typeKey === "res_regular");
    assert.equal(row.address.zone, "66");
    assert.equal(row.reviewed, false);
    assert.deepEqual(list.counts, { upcoming: 1, active: 0, past: 0 });
  });

  test("[step1] the company sees the answers and the files; its team member too; Start straight from assigned", async () => {
    sidra = await companyLogin("ops@sidra.qa");
    const O = `/api/v1/orders/${id}`;
    let order = data(await company("GET", O, { token: sidra }));
    assert.equal(order.order.answers.equipment, "customer");
    assert.equal(order.files.length, 2);
    assert.ok(order.files.every((f) => f.url === `${O}/files/${f.id}`));
    const seen = await fileAt(PARTNER_API_URL, order.files[0].url, sidra);
    assert.deepEqual([seen.status, seen.type], [200, "image/webp"]);
    data(await company("POST", `${O}/accept`, { token: sidra, body: { start: `${day}T09:00:00+03:00` } }));
    const c = data(await company("GET", `${O}/candidates`, { token: sidra }));
    const free = c.members.filter((m) => m.free).map((m) => m.id);
    order = data(await company("POST", `${O}/assign`, { token: sidra, body: { staffIds: free.slice(0, c.needed) } }));
    assert.equal(order.order.status, "assigned");
    staffId = free[0];
    const on = data(await company("POST", `/api/v1/team/${staffId}/login`, { token: sidra, body: {} }));
    staff = data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: on.employeeId, password: on.password } })).accessToken;
    const J = `/api/v1/staff/jobs/${id}`;
    const job = data(await company("GET", J, { token: staff }));
    assert.equal(job.can.start, false, "Start opens an hour before the arrival");
    assert.ok(Date.parse(job.order.startOpensAt) > Date.now());
    assert.equal(job.files.length, 2);
    assert.ok(job.files.every((f) => f.url === `${J}/files/${f.id}`));
    const theirs = await fileAt(PARTNER_API_URL, job.files[1].url, staff);
    assert.deepEqual([theirs.status, theirs.type], [200, "image/webp"]);
    assert.equal(data(await company("POST", `${J}/start`, { token: staff })).order.status, "in_progress");
    expectError(await upload(`/api/v1/bookings/${id}/files`, token, [{ name: "late.png", type: "image/png", body: png(20, 20) }]), 400, "FILES_CLOSED");
    const active = data(await call("GET", "/api/v1/bookings?tab=active", { token }));
    assert.deepEqual(active.counts, { upcoming: 0, active: 1, past: 0 });
    assert.ok(active.items[0].arrivedAt, "Start records the arrival");
    // Done, so the member is free again for the next run
    assert.equal(data(await company("POST", `${J}/finish`, { token: staff })).order.status, "completed");
    data(await company("DELETE", `/api/v1/team/${staffId}/login`, { token: sidra }));
  });
});

// ---------------------------------------------------------------- the apps' requests, step 2: the end of a job

describe("[step2b] the end of a job: photos when finishing, cash against the total, unable with or without a reason", () => {
  const SIDRA = "5a1d0000-0000-4000-8000-000000000001";
  // A Thursday: the other tests book Sundays to Wednesdays
  const day = nextDay(4, 9);
  let sidra, token, id, staffId, staff, total;
  const O = () => `/api/v1/orders/${id}`;
  const J = () => `/api/v1/staff/jobs/${id}`;
  const book = async (window) =>
    data(
      await call("POST", "/api/v1/bookings", {
        token,
        body: {
          companyId: SIDRA,
          category: "residential_cleaning",
          types: ["res_regular"],
          rooms: 1,
          bathrooms: 1,
          workers: 1,
          schedule: { type: "scheduled", date: day, window },
          contact: { name: "End Of Job", phone: "+974 5555 0120" },
          address: { area: "al_sadd", street: "Street 12" },
          payment: "cash",
        },
      }),
      201,
    );

  test("[step2b] the member starts and finishes with two photos; everyone sees them", async () => {
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "End Of Job", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    const b = await book("morning");
    id = b.id;
    total = b.total;
    sidra = await companyLogin("ops@sidra.qa");
    data(await company("POST", `${O()}/accept`, { token: sidra, body: { start: `${day}T09:00:00+03:00` } }));
    const c = data(await company("GET", `${O()}/candidates`, { token: sidra }));
    const free = c.members.filter((m) => m.free).map((m) => m.id);
    data(await company("POST", `${O()}/assign`, { token: sidra, body: { staffIds: free.slice(0, c.needed) } }));
    staffId = free[0];
    const on = data(await company("POST", `/api/v1/team/${staffId}/login`, { token: sidra, body: {} }));
    staff = data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: on.employeeId, password: on.password } })).accessToken;
    data(await company("POST", `${J()}/start`, { token: staff }));
    const form = new FormData();
    for (const n of ["kitchen", "bathroom"]) form.append("photos", new Blob([png(900, 600)], { type: "image/png" }), `${n}.png`);
    const res = await fetch(`${PARTNER_API_URL}${J()}/finish`, { method: "POST", headers: { Authorization: `Bearer ${staff}` }, body: form });
    const job = data({ status: res.status, body: await res.json() });
    assert.deepEqual([job.order.status, job.finishPhotos.length], ["completed", 2]);
    assert.ok(job.finishPhotos.every((f) => f.url === `${J()}/files/${f.id}` && f.mimeType === "image/webp"));
    assert.equal((await fileAt(PARTNER_API_URL, job.finishPhotos[0].url, staff)).type, "image/webp");
    const order = data(await company("GET", O(), { token: sidra }));
    assert.deepEqual(order.finishPhotos.map((f) => f.url), order.finishPhotos.map((f) => `${O()}/files/${f.id}`));
    const mine = data(await call("GET", `/api/v1/bookings/${id}`, { token }));
    assert.equal(mine.finishPhotos.length, 2);
    assert.deepEqual([(await fileAt(API_URL, mine.finishPhotos[1].url, token)).status], [200]);
    assert.deepEqual(mine.files, [], "the team's photos aren't the customer's files");
  });

  test("[step2b] less cash than the total: kept as taken, the rest owed (collected X of Y), then collected", async () => {
    const part = Math.round((total - 20) * 100) / 100;
    let job = data(await company("POST", `${J()}/payment`, { token: staff, body: { method: "cash", amount: part } }));
    assert.deepEqual([job.order.money.paymentStatus, job.order.money.collected, job.order.money.balance, job.can.collect], ["outstanding", part, 20, true]);
    let mine = data(await call("GET", `/api/v1/bookings/${id}`, { token }));
    assert.deepEqual(mine.due, { amount: 20, reason: "outstanding", expiresAt: null });
    assert.deepEqual([mine.booking.money.collected, mine.booking.money.balance], [part, 20]);
    const events = data(await company("GET", O(), { token: sidra })).events;
    assert.ok(events.some((e) => e.kind === "payment.collected" && e.data.difference === -20), "the difference is in the timeline");
    expectError(await company("POST", `${J()}/payment`, { token: staff, body: { method: "cash", amount: 20.01 } }), 400, "AMOUNT_TOO_HIGH");
    job = data(await company("POST", `${J()}/payment`, { token: staff, body: { method: "cash", amount: 20 } }));
    assert.deepEqual([job.order.money.paymentStatus, job.order.money.balance, job.can.collect], ["collected", 0, false]);
    mine = data(await call("GET", `/api/v1/bookings/${id}`, { token }));
    assert.equal(mine.due, null);
    expectError(await company("POST", `${J()}/payment`, { token: staff, body: { method: "cash", amount: 5 } }), 400, "ALREADY_PAID");
    data(await company("DELETE", `/api/v1/team/${staffId}/login`, { token: sidra }));
  });

  test("[step2b] unable: without a reason, or with one the customer sees", async () => {
    const a = await book("afternoon");
    const b = await book("evening");
    assert.equal(data(await company("POST", `/api/v1/orders/${a.id}/unable`, { token: sidra, body: {} })).order.status, "unable");
    assert.equal(data(await call("GET", `/api/v1/bookings/${a.id}`, { token })).booking.cancelReason, null);
    data(await company("POST", `/api/v1/orders/${b.id}/unable`, { token: sidra, body: { reason: "No team that evening, sorry." } }));
    const seen = data(await call("GET", `/api/v1/bookings/${b.id}`, { token }));
    assert.equal(seen.booking.cancelReason, "No team that evening, sorry.");
    assert.ok(seen.events.some((e) => e.status === "unable" && e.note === "No team that evening, sorry."));
  });
});

describe("[step2c] the employee's My jobs and notices", () => {
  const SIDRA = "5a1d0000-0000-4000-8000-000000000001";
  // A Wednesday further ahead than the other tests' days (11 days or more, so never the same as nextDay(3, 4))
  const day = nextDay(3, 11);
  let sidra, id, first, second, firstToken, secondToken;
  const O = () => `/api/v1/orders/${id}`;
  const signIn = async (staffId) => {
    const on = data(await company("POST", `/api/v1/team/${staffId}/login`, { token: sidra, body: {} }));
    return data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: on.employeeId, password: on.password } })).accessToken;
  };

  test("[step2c] assigned: a notice with the job, and the job in Active with when Start opens", async () => {
    const b = data(
      await call("POST", "/api/v1/bookings", {
        body: {
          companyId: SIDRA,
          category: "residential_cleaning",
          types: ["res_regular"],
          rooms: 1,
          workers: 1,
          schedule: { type: "scheduled", date: day, window: "morning" },
          contact: { name: "My Jobs", phone: "+974 5555 0130" },
          address: { area: "al_sadd", street: "Street 30", buildingName: "Tower 30", floor: "3" },
        },
      }),
      201,
    );
    id = b.id;
    sidra = await companyLogin("ops@sidra.qa");
    const accepted = data(await company("POST", `${O()}/accept`, { token: sidra, body: { start: `${day}T09:00:00+03:00` } }));
    assert.equal(accepted.order.startOpensAt, new Date(Date.parse(`${day}T08:00:00+03:00`)).toISOString(), "an hour before the arrival");
    const c = data(await company("GET", `${O()}/candidates`, { token: sidra }));
    [first, second] = c.members.filter((m) => m.free).map((m) => m.id);
    assert.ok(first && second, "two free members");
    data(await company("POST", `${O()}/assign`, { token: sidra, body: { staffIds: [first] } }));
    firstToken = await signIn(first);
    const bell = data(await company("GET", "/api/v1/staff/notices", { token: firstToken }));
    const n = bell.notices.find((x) => x.data.bookingId === id);
    assert.deepEqual([n?.kind, n?.data.ref, n?.read, n?.data.start], ["job_assigned", b.ref, false, `${day}T06:00:00.000Z`]);
    assert.ok(bell.unread >= 1);
    const active = data(await company("GET", "/api/v1/staff/jobs?tab=active", { token: firstToken }));
    const row = active.items.find((r) => r.bookingId === id);
    assert.deepEqual([row?.kind, row?.status, row?.startOpensAt, row?.address.floor, row?.services[0].typeKey], ["job", "assigned", `${day}T05:00:00.000Z`, "3", "res_regular"]);
    assert.ok(active.counts.active >= 1);
    expectError(await company("GET", "/api/v1/staff/jobs?tab=soon", { token: firstToken }), 200, "VALIDATION_ERROR");
  });

  test("[step2c] given to someone else: the first is told and the job leaves their list; done, it's in the other's Past", async () => {
    data(await company("POST", `${O()}/assign`, { token: sidra, body: { staffIds: [second] } }));
    const bell = data(await company("GET", "/api/v1/staff/notices", { token: firstToken }));
    assert.ok(bell.notices.some((x) => x.kind === "job_removed" && x.data.bookingId === id));
    assert.ok(!data(await company("GET", "/api/v1/staff/jobs?tab=active", { token: firstToken })).items.some((r) => r.bookingId === id));
    secondToken = await signIn(second);
    for (const step of ["start", "finish"]) data(await company("POST", `/api/v1/staff/jobs/${id}/${step}`, { token: secondToken }));
    const past = data(await company("GET", "/api/v1/staff/jobs?tab=past", { token: secondToken }));
    const row = past.items.find((r) => r.bookingId === id);
    assert.ok(row?.doneAt && row.status === "completed");
    assert.deepEqual(data(await company("POST", "/api/v1/staff/notices/read-all", { token: secondToken })), { unread: 0 });
    assert.equal(data(await company("GET", "/api/v1/staff/notices", { token: secondToken })).unread, 0);
  });

  test("[step2c] the member's install for push", async () => {
    const register = (headers) => fetch(`${PARTNER_API_URL}/api/v1/staff/devices/register`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${secondToken}`, ...headers }, body: JSON.stringify({ fcmToken: "fcm-test-token-0123456789-abcdefghij" }) }).then(async (r) => ({ status: r.status, body: await r.json() }));
    expectError(await register({}), 400, "INVALID_DEVICE_HEADERS");
    assert.deepEqual(data(await register({ "X-Device-Id": randomUUID(), "X-Platform": "android", "X-App-Version": "1.0.0" })), { ok: true });
    for (const s of [first, second]) data(await company("DELETE", `/api/v1/team/${s}/login`, { token: sidra }));
  });
});

describe("[step2d] the admin's helpers: the times to offer, the time of day's hours, Home's totals, jobs today", () => {
  const SIDRA = "5a1d0000-0000-4000-8000-000000000001";
  // A Saturday further ahead than the other tests' days
  const day = nextDay(6, 9);
  let sidra, cleany, id, quoted;

  test("[step2d] accepting: the half hours of the customer's morning, free ones first offered, then accepted", async () => {
    const b = data(
      await call("POST", "/api/v1/bookings", {
        body: {
          companyId: SIDRA,
          category: "residential_cleaning",
          types: ["res_regular"],
          rooms: 1,
          workers: 1,
          schedule: { type: "scheduled", date: day, window: "morning" },
          contact: { name: "Helpers", phone: "+974 5555 0140" },
          address: { area: "al_sadd", street: "Street 40" },
        },
      }),
      201,
    );
    id = b.id;
    sidra = await companyLogin("ops@sidra.qa");
    const s = data(await company("GET", `/api/v1/orders/${id}/slots`, { token: sidra }));
    assert.deepEqual([s.days, s.day, s.window, s.needed], [[day], day, { key: "morning", from: "08:00", to: "12:00" }, 1]);
    assert.equal(s.slots.length, 8, "08:00 to 11:30");
    assert.equal(s.slots[0].start, `${day}T05:00:00.000Z`);
    const free = s.slots.find((x) => x.free);
    assert.ok(free, "a free time");
    const other = data(await company("GET", `/api/v1/orders/${id}/slots?day=${nextDay(0, 9)}`, { token: sidra }));
    assert.ok(other.slots.every((x) => !x.free && x.reason === "outside_window"), "not the customer's day");
    expectError(await company("GET", `/api/v1/orders/${id}/slots?day=soon`, { token: sidra }), 200, "VALIDATION_ERROR");
    const order = data(await company("POST", `/api/v1/orders/${id}/accept`, { token: sidra, body: { start: free.start } }));
    assert.deepEqual([order.order.status, order.order.window], ["confirmed", { key: "morning", from: "08:00", to: "12:00" }]);
    expectError(await company("GET", `/api/v1/orders/${id}/slots`, { token: sidra }), 200, "WRONG_STEP");
  });

  test("[step2d] Home's totals and each row's time of day; the team's jobs today", async () => {
    const list = data(await company("GET", "/api/v1/orders?tab=upcoming", { token: sidra }));
    const c = list.counts;
    assert.equal(c.total, c.new + c.upcoming + c.active + c.past);
    assert.ok(c.waiting >= 1, "this one waits for a team");
    assert.ok(typeof c.completed === "number");
    assert.deepEqual(list.orders.find((o) => o.id === id)?.window, { key: "morning", from: "08:00", to: "12:00" });
    const team = data(await company("GET", "/api/v1/team", { token: sidra }));
    assert.ok(team.members.length > 0 && team.members.every((m) => Number.isInteger(m.jobsToday)));
  });

  test("[step2d] a site visit's times: the customer's afternoon, with the technicians free", async () => {
    // A Sunday: Cleany's AC technician works Sunday to Friday afternoons
    const visitDay = nextDay(0, 9);
    const b = data(
      await call("POST", "/api/v1/bookings", {
        body: {
          category: "ac_maintenance",
          types: ["ac_repair"],
          wantsQuote: true,
          schedule: { type: "scheduled", date: visitDay, window: "afternoon" },
          contact: { name: "Helpers AC", phone: "+974 5555 0141" },
          address: { area: "west_bay" },
        },
      }),
      201,
    );
    quoted = b.id;
    cleany = await companyLogin("ops@cleany.qa");
    expectError(await company("GET", `/api/v1/orders/${quoted}/slots`, { token: cleany }), 200, "WRONG_STEP");
    const v = data(await company("GET", `/api/v1/orders/${quoted}/visit-slots`, { token: cleany }));
    assert.deepEqual([v.day, v.window, v.minutes], [visitDay, { key: "afternoon", from: "12:00", to: "16:00" }, 45]);
    const free = v.slots.find((x) => x.free);
    assert.ok(free && free.technicians >= 1, "Rahul works afternoons");
    const who = data(await company("GET", `/api/v1/orders/${quoted}/visit-candidates?start=${encodeURIComponent(free.start)}`, { token: cleany })).members.find((m) => m.free);
    const booked = data(await company("POST", `/api/v1/orders/${quoted}/site-visit`, { token: cleany, body: { start: free.start, staffId: who.id } }));
    assert.equal(booked.order.status, "visit_scheduled");
    expectError(await company("GET", `/api/v1/orders/${id}/visit-slots`, { token: sidra }), 200, "WRONG_STEP", "not a quoted request");
  });
});

// ---------------------------------------------------------------- the apps' requests: step 3, part 1

describe("[step3a] Cleany Shop in the Team app: Cleany's company accepts or rejects an order and gives its delivery to a team member", () => {
  const ANA = "5a1d0000-0000-4000-8102-000000000001";
  const RAHUL = "5a1d0000-0000-4000-8102-000000000002";
  const SIDRA_MARIA = "5a1d0000-0000-4000-8101-000000000001";
  let token, cleany, sidra, order, ana, rahul;
  const S = (path = "") => `/api/v1/shop/orders/${order.id}${path}`;
  const staffSignIn = async (staffId) => {
    const on = data(await company("POST", `/api/v1/team/${staffId}/login`, { token: cleany, body: { password: "cleany123" } }));
    return data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: on.employeeId, password: "cleany123" } })).accessToken;
  };
  const notices = async (staffToken) => data(await company("GET", "/api/v1/staff/notices", { token: staffToken })).notices.filter((n) => n.data.shopOrderId === order.id).map((n) => n.kind);

  test("[step3a] a new order waits to be accepted; Cleany's company sees it in New (another company's shop can't)", async () => {
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Shop Team App", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    const product = data(await call("GET", "/api/v1/shop?q=Microfiber")).products[0];
    data(await call("POST", "/api/v1/shop/cart", { token, body: { productId: product.id, qty: 2 } }));
    const address = data(await call("POST", "/api/v1/addresses", { token, body: { area: "al_sadd", street: "Team App St", building: "7" } }), 201);
    order = data(await call("POST", "/api/v1/shop/orders", { token, body: { delivery: { type: "standard" }, addressId: address.id, payMethod: "cash", contactPhone: "+974 5555 0150" } }), 201);
    assert.deepEqual([order.status, order.can.cancel, order.times.accepted], ["placed", true, null]);
    assert.ok(data(await call("GET", "/api/v1/shop/orders?active=true", { token })).items.some((o) => o.id === order.id));
    assert.equal(data(await call("GET", "/api/v1/shop/orders?status=placed", { token })).items[0].id, order.id);

    cleany = await companyLogin("ops@cleany.qa");
    const list = data(await company("GET", "/api/v1/shop/orders?tab=new&pageSize=50", { token: cleany }));
    const row = list.orders.find((o) => o.id === order.id);
    assert.ok(row, "in New");
    assert.deepEqual([row.tab, row.customer.phone, row.driver, row.delivery.type, row.itemCount], ["new", "+974 5555 0150", null, "standard", 2]);
    assert.ok(list.counts.new >= 1 && list.total === list.counts.new && typeof list.counts.current === "number");
    assert.ok(data(await company("GET", `/api/v1/shop/orders?tab=new&q=${order.ref}`, { token: cleany })).orders.length === 1);
    const bell = data(await company("GET", "/api/v1/notices", { token: cleany })).notices;
    assert.ok(bell.some((n) => n.kind === "shop_new" && n.data.shopOrderId === order.id), "Cleany's bell");

    sidra = await companyLogin("ops@sidra.qa");
    // A partner sees only its own shop's orders (Sidra runs the sample "Sidra Mart"; C170): not Cleany's
    const theirs = data(await company("GET", "/api/v1/shop/orders?tab=new&pageSize=50", { token: sidra })).orders;
    assert.ok(theirs.every((o) => o.store.id !== "cleany") && !theirs.some((o) => o.id === order.id));
    expectError(await company("GET", S(), { token: sidra }), 200, "SHOP_ORDER_NOT_FOUND");
    expectError(await company("POST", S("/accept"), { token: sidra }), 400, "SHOP_ORDER_NOT_FOUND");
  });

  test("[step3a] the order's details; accepted (the customer told); then given to Ana, then to Rahul", async () => {
    const one = data(await company("GET", S(), { token: cleany }));
    assert.deepEqual(one.can, { accept: true, reject: true, ready: false, assign: false, collect: false, decideNoPhoto: false });
    assert.deepEqual([one.items.length, one.items[0].qty, "photo" in one.items[0], one.address.street, one.customer.email, one.events[0].status], [1, 2, true, "Team App St", null, "placed"]);
    expectError(await company("POST", S("/assign"), { token: cleany, body: { staffId: ANA } }), 400, "WRONG_STEP");

    const accepted = data(await company("POST", S("/accept"), { token: cleany }));
    assert.deepEqual([accepted.status, accepted.tab, accepted.can], ["confirmed", "current", { accept: false, reject: true, ready: true, assign: true, collect: false, decideNoPhoto: false }]);
    assert.ok(accepted.times.accepted);
    assert.deepEqual(accepted.events.at(-1).by, { type: "company_user", name: accepted.events.at(-1).by.name });
    // Sent again (a retry): the order as it is, nothing done twice
    assert.equal(data(await company("POST", S("/accept"), { token: cleany })).status, "confirmed");
    const mine = data(await call("GET", `/api/v1/shop/orders/${order.id}`, { token }));
    assert.deepEqual([mine.status, mine.can.cancel], ["confirmed", true]);
    assert.ok(data(await call("GET", "/api/v1/notifications", { token })).items.some((n) => n.kind === "shop_accepted"));

    const c = data(await company("GET", S("/candidates"), { token: cleany }));
    assert.deepEqual([c.window.day, c.window.slot], [order.delivery.day, order.delivery.slot]);
    const a = c.members.find((m) => m.id === ANA);
    assert.ok(a && typeof a.onShift === "boolean" && a.jobs >= 0 && a.deliveries >= 0 && a.current === false);
    assert.ok(!c.members.some((m) => m.id === SIDRA_MARIA), "only Cleany's own team");

    ana = await staffSignIn(ANA);
    rahul = await staffSignIn(RAHUL);
    const toAna = data(await company("POST", S("/assign"), { token: cleany, body: { staffId: ANA } }));
    assert.deepEqual([toAna.driver.id, toAna.driver.name, toAna.events.at(-1).kind, toAna.events.at(-1).note], [ANA, "Ana Reyes", "driver", "Ana Reyes"]);
    assert.deepEqual(await notices(ana), ["delivery_assigned"]);
    assert.equal(data(await company("GET", S("/candidates"), { token: cleany })).members.find((m) => m.id === ANA).current, true);
    data(await company("POST", S("/assign"), { token: cleany, body: { staffId: ANA } }));
    assert.deepEqual(await notices(ana), ["delivery_assigned"], "the same member again: nothing new");
    assert.equal(data(await company("POST", S("/assign"), { token: cleany, body: { staffId: RAHUL } })).driver.name, "Rahul Nair");
    assert.deepEqual(await notices(ana), ["delivery_removed", "delivery_assigned"]);
    assert.deepEqual(await notices(rahul), ["delivery_assigned"]);
    expectError(await company("POST", S("/assign"), { token: cleany, body: { staffId: SIDRA_MARIA } }), 400, "STAFF_NOT_FOUND");
    expectError(await company("POST", S("/assign"), { token: cleany, body: {} }), 400, "VALIDATION_ERROR");
    const current = data(await company("GET", "/api/v1/shop/orders?tab=current&pageSize=50", { token: cleany })).orders.find((o) => o.id === order.id);
    assert.equal(current.driver.name, "Rahul Nair");
  });

  test("[step3a] rejected with a reason: cancelled, the customer told why, the driver told; too late after", async () => {
    expectError(await company("POST", S("/reject"), { token: cleany, body: { reason: " " } }), 400, "VALIDATION_ERROR");
    const reason = "Sorry, this product just ran out of stock.";
    const rejected = data(await company("POST", S("/reject"), { token: cleany, body: { reason } }));
    assert.deepEqual([rejected.status, rejected.tab, rejected.cancel.by, rejected.cancel.reason, rejected.payment.status, rejected.can], ["cancelled", "past", "company", reason, "void", { accept: false, reject: false, ready: false, assign: false, collect: false, decideNoPhoto: false }]);
    expectError(await company("POST", S("/reject"), { token: cleany, body: { reason } }), 400, "ALREADY_CANCELLED");
    expectError(await company("POST", S("/assign"), { token: cleany, body: { staffId: ANA } }), 400, "WRONG_STEP");
    const told = data(await call("GET", "/api/v1/notifications", { token })).items.find((n) => n.kind === "shop_cancelled");
    assert.ok(told && told.body.includes(reason), "the customer sees the reason");
    assert.deepEqual(await notices(rahul), ["delivery_cancelled", "delivery_assigned"]);
    assert.ok(data(await company("GET", "/api/v1/shop/orders?tab=past&pageSize=50", { token: cleany })).orders.some((o) => o.id === order.id));
    expectError(await company("GET", `/api/v1/shop/orders/${randomUUID()}`, { token: cleany }), 200, "SHOP_ORDER_NOT_FOUND");
  });

  test("[step3a] the customer cancels an order still waiting: Cleany's bell says so", async () => {
    const product = data(await call("GET", "/api/v1/shop?q=Microfiber")).products[0];
    data(await call("POST", "/api/v1/shop/cart", { token, body: { productId: product.id, qty: 1 } }));
    const address = data(await call("GET", "/api/v1/addresses", { token })).items[0];
    const second = data(await call("POST", "/api/v1/shop/orders", { token, body: { delivery: { type: "standard" }, addressId: address.id, payMethod: "cash" } }), 201);
    assert.equal(data(await call("POST", `/api/v1/shop/orders/${second.id}/cancel`, { token, body: {} })).status, "cancelled");
    const bell = data(await company("GET", "/api/v1/notices", { token: cleany })).notices.filter((n) => n.data.shopOrderId === second.id).map((n) => n.kind);
    assert.deepEqual(bell, ["shop_cancelled", "shop_new"]);
  });

  test("[step3a] the dashboard: To accept first, accepted there too; with a Team app driver it goes out without choosing one", { skip: !DASHBOARD_API_URL || !process.env.ADMIN_EMAIL }, async () => {
    const adminToken = data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken;
    const product = data(await call("GET", "/api/v1/shop?q=Microfiber")).products[0];
    data(await call("POST", "/api/v1/shop/cart", { token, body: { productId: product.id, qty: 1 } }));
    const address = data(await call("GET", "/api/v1/addresses", { token })).items[0];
    const third = data(await call("POST", "/api/v1/shop/orders", { token, body: { delivery: { type: "standard" }, addressId: address.id, payMethod: "cash" } }), 201);
    const first = data(await admin("GET", "/api/v1/shop/orders?pageSize=100", { token: adminToken }));
    assert.ok(first.items.some((o) => o.id === third.id) && first.counts.to_accept === first.total, "To accept is the default tab");
    const step = (body) => admin("POST", `/api/v1/shop/orders/${third.id}/status`, { token: adminToken, body });
    assert.equal(data(await admin("GET", `/api/v1/shop/orders/${third.id}`, { token: adminToken })).next, "confirmed");
    const accepted = data(await step({ status: "confirmed" }));
    assert.deepEqual([accepted.status, accepted.next, accepted.canCancel, accepted.events.at(-1).by.type], ["confirmed", "packed", true, "admin"]);
    data(await company("POST", `/api/v1/shop/orders/${third.id}/assign`, { token: cleany, body: { staffId: ANA } }));
    data(await step({ status: "packed" }));
    const out = data(await step({ status: "out_for_delivery" }));
    assert.deepEqual([out.status, out.driver, out.staff.name, out.events.find((e) => e.kind === "driver").by.type], ["out_for_delivery", null, "Ana Reyes", "company_user"]);
    assert.equal(data(await step({ status: "delivered" })).payment.status, "collected");
    assert.ok(data(await call("GET", "/api/v1/notifications", { token })).items.some((n) => n.kind === "shop_accepted" && n.body.includes(third.ref)));
  });
});

// ---------------------------------------------------------------- the apps' requests: step 3, part 2

describe("[step3b] Cleany Shop's deliveries: the driver's steps, the visit's team, and what the customer sees", () => {
  const ANA = "5a1d0000-0000-4000-8102-000000000001";
  const RAHUL = "5a1d0000-0000-4000-8102-000000000002";
  let token, cleany, ana, rahul, address, order;
  const D = (id, path = "") => `/api/v1/staff/deliveries/${id}${path}`;
  const staffSignIn = async (staffId) => {
    const on = data(await company("POST", `/api/v1/team/${staffId}/login`, { token: cleany, body: { password: "cleany123" } }));
    return data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: on.employeeId, password: "cleany123" } })).accessToken;
  };
  /** A new shop order from the cart, accepted by Cleany's company (and given to `staffId` unless it comes with a visit) */
  const newOrder = async (delivery, staffId) => {
    const product = data(await call("GET", "/api/v1/shop?q=Microfiber")).products[0];
    data(await call("POST", "/api/v1/shop/cart", { token, body: { productId: product.id, qty: 1 } }));
    const o = data(await call("POST", "/api/v1/shop/orders", { token, body: { delivery, ...(delivery.type === "visit" ? {} : { addressId: address.id }), payMethod: "cash" } }), 201);
    data(await company("POST", `/api/v1/shop/orders/${o.id}/accept`, { token: cleany }));
    if (staffId) data(await company("POST", `/api/v1/shop/orders/${o.id}/assign`, { token: cleany, body: { staffId } }));
    return o;
  };
  const kinds = async () => data(await call("GET", "/api/v1/notifications", { token })).items.map((n) => n.kind);

  test("[step3b] the delivery in the driver's My jobs; picked up, on the way (the customer sees the driver's name), delivered with photos and the payment", async () => {
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Shop Deliveries", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    address = data(await call("POST", "/api/v1/addresses", { token, body: { area: "al_sadd", street: "Driver Lane", building: "9" } }), 201);
    cleany = await companyLogin("ops@cleany.qa");
    ana = await staffSignIn(ANA);
    rahul = await staffSignIn(RAHUL);
    order = await newOrder({ type: "standard" }, ANA);

    const row = data(await company("GET", "/api/v1/staff/jobs?tab=active&pageSize=100", { token: ana })).items.find((r) => r.shopOrderId === order.id);
    assert.ok(row, "in Ana's My jobs");
    assert.deepEqual([row.kind, row.bookingId, row.ref, row.category, row.delivery.itemCount, row.delivery.payment.status], ["delivery", null, order.ref, null, 1, "due"]);
    assert.deepEqual(row.delivery.window, { from: order.delivery.slot === "w10" ? "10:00" : order.delivery.slot === "w14" ? "14:00" : "18:00", to: row.delivery.window.to });
    assert.ok(row.start && row.end && new Date(row.end) > new Date(row.start));

    let d = data(await company("GET", D(order.id), { token: ana }));
    assert.deepEqual([d.role, d.status, d.customer.name, d.can], [
      "driver",
      "confirmed",
      "Shop Deliveries",
      { pickUp: true, onTheWay: true, arrive: false, photo: false, deliver: true, fail: false, needsPhoto: true, askNoPhoto: false, collect: false },
    ]);
    assert.equal(d.address.street, "Driver Lane");
    expectError(await company("GET", D(order.id), { token: rahul }), 200, "SHOP_ORDER_NOT_FOUND");
    expectError(await company("POST", D(order.id, "/picked-up"), { token: rahul }), 400, "SHOP_ORDER_NOT_FOUND");

    d = data(await company("POST", D(order.id, "/picked-up"), { token: ana }));
    assert.deepEqual([d.status, d.can.pickUp, Boolean(d.times.pickedUp)], ["packed", false, true]);
    assert.equal(data(await company("POST", D(order.id, "/picked-up"), { token: ana })).status, "packed", "sent again: the delivery as it is");
    assert.ok(!(await kinds()).includes("shop_packed"), "Mart step 4: the customer isn't told at pickup");

    d = data(await company("POST", D(order.id, "/on-the-way"), { token: ana }));
    assert.deepEqual([d.status, d.can], ["out_for_delivery", { pickUp: false, onTheWay: false, arrive: true, photo: true, deliver: true, fail: true, needsPhoto: true, askNoPhoto: true, collect: false }]);
    const track = data(await call("GET", `/api/v1/shop/orders/${order.id}/track`, { token }));
    // Mart step 4: the driver's phone while it's under way; C174: what they drive and its plate, as Cleany's company set
    // them (the sample data: Ana drives a car)
    const set = data(await company("GET", "/api/v1/team", { token: cleany })).members.find((m) => m.id === ANA).driver;
    const vehicle = set?.vehicle ? { key: set.vehicle, name: { car: "Car", van: "Van", motorbike: "Motorbike", bicycle: "Bicycle" }[set.vehicle] } : null;
    assert.deepEqual([track.tracking.phase, track.driver, track.stage], ["driving", { name: "Ana Reyes", phone: "+974 5500 0201", plate: set?.plate || null, vehicle, photo: null }, "on_the_way"]);
    assert.equal(track.steps.find((x) => x.current).key, "out_for_delivery");
    expectError(await call("GET", `/api/v1/shop/orders/${order.id}/receipt`, { token }), 200, "SHOP_RECEIPT_NOT_READY");

    const form = new FormData();
    form.set("collected", "true");
    form.set("method", "card_on_delivery");
    for (const n of ["door", "bag"]) form.append("photos", new Blob([png(800, 600)], { type: "image/png" }), `${n}.png`);
    const res = await fetch(`${PARTNER_API_URL}${D(order.id, "/delivered")}`, { method: "POST", headers: { Authorization: `Bearer ${ana}` }, body: form });
    d = data({ status: res.status, body: await res.json() });
    assert.deepEqual([d.status, d.payment, d.deliveryPhotos.length, d.can.deliver], ["delivered", { method: "card_on_delivery", status: "collected" }, 2, false]);
    assert.equal((await fileAt(PARTNER_API_URL, d.deliveryPhotos[0].url, ana)).type, "image/webp");
    assert.equal(data(await company("POST", D(order.id, "/delivered"), { token: ana })).status, "delivered", "sent again: the delivery as it is");
    assert.ok(data(await company("GET", "/api/v1/staff/jobs?tab=past&pageSize=100", { token: ana })).items.some((r) => r.shopOrderId === order.id && r.doneAt));

    const admin = data(await company("GET", `/api/v1/shop/orders/${order.id}`, { token: cleany }));
    assert.deepEqual([admin.deliveryPhotos.length, admin.events.some((e) => e.kind === "picked_up" && e.by.type === "staff" && e.by.name === "Ana Reyes")], [2, true]);
    assert.equal((await fileAt(PARTNER_API_URL, admin.deliveryPhotos[1].url, cleany)).status, 200);
  });

  test("[step3b] the customer: the photos, the timeline, the receipt (and its printable page) and the order history", async () => {
    const mine = data(await call("GET", `/api/v1/shop/orders/${order.id}`, { token }));
    assert.deepEqual([mine.status, mine.can.receipt, mine.deliveryPhotos.length, mine.driver.phone], ["delivered", true, 2, null]);
    assert.ok(mine.driver.name, "C145: delivered by its team member, by name");
    assert.equal((await fileAt(API_URL, mine.deliveryPhotos[0].url, token)).status, 200);
    assert.deepEqual(mine.steps.map((x) => [x.key, x.done]), [["placed", true], ["confirmed", true], ["packed", true], ["out_for_delivery", true], ["delivered", true]]);
    assert.ok(mine.delivery.window.from && mine.delivery.window.to);
    assert.ok((await kinds()).includes("shop_delivered"));

    const r = data(await call("GET", `/api/v1/shop/orders/${order.id}/receipt`, { token }));
    assert.deepEqual([r.number, r.paid, r.due, r.items.length, r.payment.method, r.seller.nameEn.length > 0], [order.ref, mine.total, 0, 1, "card_on_delivery", true]);
    const html = await fetch(`${API_URL}/api/v1/shop/orders/${order.id}/receipt?format=html`, { headers: { Authorization: `Bearer ${token}`, ...DEVICE } });
    assert.match(html.headers.get("content-type"), /text\/html/);
    assert.match(await html.text(), new RegExp(order.ref));

    const past = data(await call("GET", "/api/v1/shop/orders?tab=past", { token }));
    assert.ok(past.items.some((o) => o.id === order.id) && past.counts.past >= 1 && typeof past.counts.active === "number");
    assert.ok(!data(await call("GET", "/api/v1/shop/orders?tab=active", { token })).items.some((o) => o.id === order.id));
  });

  test("[step3b] delivered without the money: it stays owed and Cleany's company is told", async () => {
    const o = await newOrder({ type: "standard" }, RAHUL);
    expectError(await company("POST", D(o.id, "/delivered"), { token: rahul, body: { collected: false } }), 400, "PHOTO_REQUIRED");
    data(await company("POST", D(o.id, "/picked-up"), { token: rahul }));
    const form = new FormData();
    form.append("photos", new Blob([png(640, 480)], { type: "image/png" }), "door.png");
    data({ status: 200, body: await (await fetch(`${PARTNER_API_URL}${D(o.id, "/photo")}`, { method: "POST", headers: { Authorization: `Bearer ${rahul}` }, body: form })).json() });
    const d = data(await company("POST", D(o.id, "/delivered"), { token: rahul, body: { collected: false } }));
    assert.deepEqual([d.status, d.payment.status, Boolean(d.times.packed)], ["delivered", "due", true]);
    const bell = data(await company("GET", "/api/v1/notices", { token: cleany })).notices;
    assert.ok(bell.some((n) => n.kind === "shop_unpaid" && n.data.shopOrderId === o.id));
    assert.equal(data(await call("GET", `/api/v1/shop/orders/${o.id}`, { token })).can.receipt, true);
    assert.equal(data(await call("GET", `/api/v1/shop/orders/${o.id}/receipt`, { token })).due, o.total);
    // P54: the cash recorded later, by its driver (once: nothing is owed after)
    assert.equal(d.can.collect, true);
    const paid = data(await company("POST", D(o.id, "/payment"), { token: rahul, body: { method: "cash" } }));
    assert.deepEqual([paid.payment.status, paid.can.collect], ["collected", false]);
    expectError(await company("POST", `/api/v1/shop/orders/${o.id}/payment`, { token: cleany, body: {} }), 400, "NOT_DUE");
    // P55: one notice read, by its id (the push's noticeId)
    const unpaid = bell.find((n) => n.kind === "shop_unpaid" && n.data.shopOrderId === o.id);
    const read = data(await company("POST", `/api/v1/notices/${unpaid.id}/read`, { token: cleany }));
    assert.equal(read.id, unpaid.id);
    assert.equal(data(await company("GET", "/api/v1/notices", { token: cleany })).notices.find((n) => n.id === unpaid.id).read, true);
    expectError(await company("POST", "/api/v1/notices/00000000-0000-4000-8000-000000000000/read", { token: cleany }), 400, "NOTICE_NOT_FOUND");
  });

  test("[step3b] with my next visit: on the visit's job, handed over by its team (no driver, no on the way)", async () => {
    // A Cleany visit within the week (Ana cleans Saturday to Thursday): the first morning still free
    let day = null;
    let res = null;
    for (let i = 2; i <= 6 && !day; i++) {
      const dt = new Date(Date.now() + i * 86400_000);
      if (dt.getUTCDay() === 5) continue;
      const date = dt.toISOString().slice(0, 10);
      res = await call("POST", "/api/v1/bookings", {
        token,
        body: { category: "residential_cleaning", types: ["res_regular"], rooms: 1, bathrooms: 1, workers: 1, schedule: { type: "scheduled", date, window: "morning" }, contact: { name: "Shop Visit", phone: "+974 5555 0160" }, addressId: address.id, payment: "cash" },
      });
      if (res.body.code !== "SLOT_TAKEN") day = date;
    }
    const b = data(res, 201);
    const O = `/api/v1/orders/${b.id}`;
    const slots = data(await company("GET", `${O}/slots?day=${day}`, { token: cleany }));
    const free = slots.slots.find((s) => s.free);
    assert.ok(free, "a free time for Cleany's team");
    data(await company("POST", `${O}/accept`, { token: cleany, body: { start: free.start } }));
    const c = data(await company("GET", `${O}/candidates`, { token: cleany }));
    assert.ok(c.members.find((m) => m.id === ANA)?.free, "Ana is free then");
    data(await company("POST", `${O}/assign`, { token: cleany, body: { staffIds: [ANA] } }));

    const times = data(await call("GET", "/api/v1/shop/delivery", { token }));
    assert.equal(times.visit?.bookingId, b.id);
    const o = await newOrder({ type: "visit", bookingId: b.id });
    expectError(await company("POST", `/api/v1/shop/orders/${o.id}/assign`, { token: cleany, body: { staffId: ANA } }), 400, "VISIT_DELIVERY");
    assert.equal(data(await company("GET", O, { token: cleany })).shopOrders[0].id, o.id);

    const job = data(await company("GET", `/api/v1/staff/jobs/${b.id}`, { token: ana }));
    assert.deepEqual(job.shopOrders.map((s) => [s.id, s.status, s.can.onTheWay, s.can.deliver]), [[o.id, "confirmed", false, true]]);
    assert.equal(data(await company("GET", "/api/v1/staff/jobs?tab=active&pageSize=100", { token: ana })).items.find((r) => r.bookingId === b.id).shopOrders, 1);
    assert.equal(data(await company("GET", D(o.id), { token: ana })).role, "visit_team");
    expectError(await company("GET", D(o.id), { token: rahul }), 200, "SHOP_ORDER_NOT_FOUND");
    expectError(await company("POST", D(o.id, "/on-the-way"), { token: ana }), 400, "WRONG_STEP");
    assert.equal(data(await company("POST", D(o.id, "/picked-up"), { token: ana })).status, "packed");
    const done = data(await company("POST", D(o.id, "/delivered"), { token: ana }));
    assert.deepEqual([done.status, done.payment.status], ["delivered", "collected"]);
    const mine = data(await call("GET", `/api/v1/shop/orders/${o.id}`, { token }));
    assert.equal(mine.steps.find((x) => x.key === "out_for_delivery").label, "With your team");
    assert.deepEqual(data(await company("GET", `/api/v1/staff/jobs/${b.id}`, { token: ana })).shopOrders.map((s) => s.status), ["delivered"]);
  });

  test("[step3b] the dashboard: the delivery photos and who picked it up", { skip: !DASHBOARD_API_URL || !process.env.ADMIN_EMAIL }, async () => {
    const adminToken = data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken;
    const o = data(await admin("GET", `/api/v1/shop/orders/${order.id}`, { token: adminToken }));
    assert.deepEqual([o.deliveryPhotos.length, o.staff.name, o.events.find((e) => e.kind === "picked_up").by.name], [2, "Ana Reyes", "Ana Reyes"]);
    const photo = await fileAt(DASHBOARD_API_URL, o.deliveryPhotos[0].url, adminToken);
    assert.deepEqual([photo.status, photo.type], [200, "image/webp"]);
  });
});

// ---------------------------------------------------------------- the customer app's other requests, group 1

describe("[g1] the customer's account and the app's start: signed-in devices, the profile photo, the config, the areas", () => {
  let token, phone;
  const phoneA = { "X-Device-Id": "g1-phone-a", "X-Platform": "ios", "X-App-Version": "1.4.0", "X-Device-Model": "iPhone 15" };
  const phoneB = { "X-Device-Id": "g1-phone-b", "X-Platform": "android", "X-App-Version": "1.3.9", "X-Device-Model": "Pixel 8" };
  const signIn = async (headers, deviceName) => data(await call("POST", "/api/v1/auth/login", { body: { phone, password: PASSWORD, deviceName }, headers })).accessToken;

  test("[g1] signed-in devices: listed with their details; one signed out from another stops at once; then all the others", async () => {
    phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Many Devices", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    const a = await signIn(phoneA, "Mariam's iPhone");
    const b = await signIn(phoneB, "Work phone");
    data(await call("GET", "/api/v1/profile", { token: b, headers: phoneB }));
    const list = data(await call("GET", "/api/v1/sessions", { token: a, headers: phoneA })).items;
    assert.equal(list.length, 3);
    assert.deepEqual([list[0].current, list[0].deviceName, list[0].platform, list[0].model, list[0].appVersion], [true, "Mariam's iPhone", "ios", "iPhone 15", "1.4.0"]);
    const other = list.find((s) => s.deviceName === "Work phone");
    assert.deepEqual([other.platform, other.model, other.current], ["android", "Pixel 8", false]);
    assert.ok(other.signedInAt && other.lastSeenAt);

    const left = data(await call("DELETE", `/api/v1/sessions/${other.id}`, { token: a, headers: phoneA })).items;
    assert.equal(left.length, 2);
    expectError(await call("GET", "/api/v1/profile", { token: b, headers: phoneB }), 401, "SESSION_ENDED");
    expectError(await call("DELETE", `/api/v1/sessions/${other.id}`, { token: a, headers: phoneA }), 400, "SESSION_NOT_FOUND");

    const out = data(await call("POST", "/api/v1/sessions/sign-out-others", { token: a, headers: phoneA }));
    assert.deepEqual([out.signedOut, out.items.length, out.items[0].current], [1, 1, true]);
    expectError(await call("GET", "/api/v1/profile", { token }), 401, "SESSION_ENDED");
    token = a;
  });

  test("[g1] the profile photo: added (square WebP, private), replaced, removed; refused when it isn't a picture", async () => {
    const send = async (blob, name) => {
      const form = new FormData();
      if (blob) form.append("photo", blob, name);
      const res = await fetch(`${API_URL}/api/v1/profile/photo`, { method: "POST", headers: { ...phoneA, Authorization: `Bearer ${token}` }, body: form });
      return { status: res.status, body: await res.json() };
    };
    const p = data(await send(new Blob([png(900, 600)], { type: "image/png" }), "me.png"));
    assert.match(p.photo.url, /^\/api\/v1\/profile\/photo\?v=/);
    const file = await fileAt(API_URL, p.photo.url, token);
    assert.deepEqual([file.status, file.type], [200, "image/webp"]);
    const again = data(await send(new Blob([png(300, 300)], { type: "image/png" }), "me2.png"));
    assert.notEqual(again.photo.url, p.photo.url);
    expectError(await send(new Blob(["not a picture"], { type: "image/png" }), "x.png"), 400, "FILE_NOT_ALLOWED");
    expectError(await send(null), 400, "FILE_REQUIRED");
    assert.equal(data(await call("DELETE", "/api/v1/profile/photo", { token, headers: phoneA })).photo, null);
    assert.equal((await fileAt(API_URL, "/api/v1/profile/photo", token)).status, 200, "a GET answers 200 with success: false");
  });

  test("[g1] the app's start: maintenance on /app/version; defaults, the pop-up's options and every list of values on /app/config", async () => {
    const v = data(await call("GET", "/api/v1/app/version"));
    assert.deepEqual(v.maintenance, { on: false, message: null, until: null });
    const c = data(await call("GET", "/api/v1/app/config", { lang: "ar" }));
    assert.equal(c.nextAvailable.max, 4);
    assert.deepEqual(c.options.max, [2, 3, 4, 6]);
    assert.ok(c.defaults.category && c.categories.find((x) => x.key === c.defaults.category).visible);
    assert.deepEqual(c.values.families.map((f) => f.key), ["cleaning", "maintenance", "repair", "facility", "other"]);
    assert.equal(c.values.families[0].name, "التنظيف");
    assert.ok(c.values.windows.every((w) => w.name && w.from && w.to));
    assert.deepEqual(c.values.reviewTags.map((t) => t.key), ["punctual", "thorough", "friendly", "respectful", "value", "missed", "late"]);
    assert.ok(c.values.paymentMethods.find((p) => p.key === "online").available === false);
  });

  test("[g1] the areas: listed with zones and outlines; a pin finds its area; an unknown area is refused by the companies list", async () => {
    const list = data(await call("GET", "/api/v1/areas")).items;
    const sadd = list.find((a) => a.key === "al_sadd");
    assert.ok(sadd && Array.isArray(sadd.zones) && "boundary" in sadd);
    expectError(await call("GET", "/api/v1/companies?area=nowhere"), 200, "AREA_NOT_FOUND");
    assert.deepEqual(data(await call("GET", "/api/v1/areas/lookup?lat=25.2&lng=51.0")), { area: null });
    if (!DASHBOARD_API_URL || !process.env.ADMIN_EMAIL) return;
    const adminToken = data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken;
    const square = { type: "Polygon", coordinates: [[[51.48, 25.27], [51.51, 25.27], [51.51, 25.3], [51.48, 25.3], [51.48, 25.27]]] };
    expectError(await admin("PATCH", "/api/v1/catalogue/areas/al_sadd", { token: adminToken, body: { boundary: { type: "Polygon", coordinates: [[[25.27, 51.48], [25.3, 51.48], [25.3, 51.5], [25.27, 51.48]]] } } }), 400, "VALIDATION_ERROR");
    data(await admin("PATCH", "/api/v1/catalogue/areas/al_sadd", { token: adminToken, body: { zones: [38, 39], boundary: JSON.stringify(square) } }));
    try {
      const hit = data(await call("GET", "/api/v1/areas/lookup?lat=25.285&lng=51.495", { lang: "ar" })).area;
      assert.deepEqual([hit.key, hit.name], ["al_sadd", "السد"]);
      const a = data(await call("GET", "/api/v1/areas")).items.find((x) => x.key === "al_sadd");
      assert.deepEqual([a.zones, a.bounds, a.center.lat.toFixed(3)], [[38, 39], { south: 25.27, west: 51.48, north: 25.3, east: 51.51 }, "25.285"]);
    } finally {
      data(await admin("PATCH", "/api/v1/catalogue/areas/al_sadd", { token: adminToken, body: { zones: [], boundary: null } }));
    }
  });
});

describe("[g2] the bell, the notification settings and Offers & news", { skip: !DASHBOARD_API_URL || !process.env.ADMIN_EMAIL }, () => {
  let token, memberId, adminToken, requestId;
  const message = (title) => ({ titleEn: title, titleAr: title, bodyEn: "From Cleany.", bodyAr: "من كليني.", type: "announcements", audience: "member", memberId });
  const history = async () => data(await admin("GET", `/api/v1/members/${memberId}/history/notifications?pageSize=50`, { token: adminToken })).items;

  test("[g2] the bell: each item's group and screen, unread per group, the offers filter (messages too) and pages", async () => {
    adminToken = data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken;
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Bell Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    memberId = data(await call("GET", "/api/v1/profile", { token })).id;

    const r = data(await call("POST", "/api/v1/support-requests", { token, body: { type: "app", description: "The app logs me out every morning." } }), 201);
    requestId = r.id;
    data(await admin("POST", `/api/v1/support-requests/${r.id}/messages`, { token: adminToken, body: { body: "Thanks, we're looking into it." } }));
    data(await admin("POST", "/api/v1/notifications", { token: adminToken, body: message("G2 news") }), 201);
    expectError(await admin("POST", "/api/v1/notifications", { token: adminToken, body: { ...message("No"), type: "bookings" } }), 400, "NOTIFICATION_TYPE_NOT_SENDABLE");

    const all = data(await call("GET", "/api/v1/notifications", { token }));
    assert.deepEqual([all.total, all.pages, all.unreadCount], [2, 1, 2]);
    assert.deepEqual(all.unreadByGroup, { bookings: 0, offers: 1, support: 1, shop: 0 });
    const reply = all.items.find((n) => n.kind === "support_request");
    assert.deepEqual([reply.group, reply.data.screen, reply.data.supportRequestId, reply.data.ref], ["support", "support_request", r.id, r.ref]);
    const news = all.items.find((n) => n.kind === "admin_message");
    assert.deepEqual([news.group, news.data.screen], ["offers", "none"]);
    for (const g of ["offers", "messages"]) assert.deepEqual(data(await call("GET", `/api/v1/notifications?group=${g}`, { token })).items.map((n) => n.kind), ["admin_message"]);
    assert.deepEqual(data(await call("GET", "/api/v1/notifications?group=support", { token })).items.map((n) => n.id), [reply.id]);
    const page = data(await call("GET", "/api/v1/notifications?pageSize=1&page=2", { token }));
    assert.deepEqual([page.items.length, page.pages, page.unreadByGroup.support], [1, 2, 1]);
  });

  test("[g2] settings: every type with its group, icon, lock and channels; always-on types stay on; push off keeps a message in the bell only", async () => {
    const s = data(await call("GET", "/api/v1/notifications/settings", { token, lang: "ar" }));
    assert.deepEqual(s.channels, ["push", "email"]);
    const by = Object.fromEntries(s.items.map((i) => [i.key, i]));
    assert.deepEqual([by.bookings.locked, by.bookings.group, by.bookings.icon, by.bookings.title, by.bookings.channels], [true, "bookings", "calendar", "الحجوزات", { push: true, email: null }]);
    assert.deepEqual([by.shop.locked, by.shop.channels], [true, { push: true, email: true }]);
    assert.deepEqual([by.support.locked, by.account.locked, by.announcements.locked, by.announcements.group], [true, true, false, "offers"]);
    expectError(await call("PATCH", "/api/v1/notifications/settings", { token, body: { key: "bookings", enabled: false } }), 400, "NOTIFICATION_TYPE_LOCKED");
    expectError(await call("PATCH", "/api/v1/notifications/settings", { token, body: { key: "announcements" } }), 400, "VALIDATION_ERROR");
    const shop = data(await call("PATCH", "/api/v1/notifications/settings", { token, body: { key: "shop", channels: { email: false } } })).items.find((i) => i.key === "shop");
    assert.deepEqual([shop.enabled, shop.channels], [true, { push: true, email: false }]);
    const ann = data(await call("PATCH", "/api/v1/notifications/settings", { token, body: { key: "announcements", channels: { push: false } } })).items.find((i) => i.key === "announcements");
    assert.deepEqual([ann.enabled, ann.channels.push], [true, false]);

    // Push off: the message is in the bell, not pushed ('off'); with push on and no phone it's "no_device"
    data(await admin("POST", "/api/v1/notifications", { token: adminToken, body: message("G2 quiet") }), 201);
    let row;
    for (let i = 0; i < 20 && row?.push !== "off"; i++) {
      await new Promise((ok) => setTimeout(ok, 150));
      row = (await history()).find((n) => n.title === "G2 quiet");
    }
    assert.equal(row?.push, "off");
    assert.ok((await history()).find((n) => n.title === "G2 news").push === "no_device");
    assert.ok(data(await call("GET", "/api/v1/notifications?group=offers", { token })).items.find((n) => n.title === "G2 quiet"));

    expectError(await admin("PATCH", "/api/v1/notifications/types/bookings", { token: adminToken, body: { isActive: false } }), 400, "NOTIFICATION_TYPE_ALWAYS_ON");
    const types = data(await admin("GET", "/api/v1/notifications/types", { token: adminToken })).items;
    assert.deepEqual(types.filter((t) => t.alwaysOn).map((t) => t.key).sort(), ["bookings", "shop", "support"]);
  });

  test("[g2] Offers & news: a pinned Book now offer from one company, with its button's words and its photo", async () => {
    const companyId = data(await call("GET", "/api/v1/companies?category=residential_cleaning")).items[0].id;
    const body = { kind: "offer", titleEn: "G2 offer", titleAr: "عرض", link: { kind: "book", value: "residential_cleaning" }, buttonEn: "Book now", buttonAr: "احجز الآن", companyId, status: "published", pinned: true };
    expectError(await admin("POST", "/api/v1/app-updates", { token: adminToken, body: { ...body, link: { kind: "url", value: "https://cleany.qa" } } }), 400, "VALIDATION_ERROR");
    expectError(await admin("POST", "/api/v1/app-updates", { token: adminToken, body: { ...body, link: { kind: "book", value: "nothing" } } }), 400, "LINK_NOT_FOUND");
    const made = data(await admin("POST", "/api/v1/app-updates", { token: adminToken, body }), 201);
    assert.deepEqual([made.link.kind, made.buttonAr, made.company.id], ["book", "احجز الآن", companyId]);
    try {
      const form = new FormData();
      form.set("ownerType", "app_update");
      form.set("ownerId", made.id);
      form.set("purpose", "photo");
      form.append("file", new Blob([png(800, 450)], { type: "image/png" }), "offer.png");
      const up = await fetch(`${DASHBOARD_API_URL}/api/v1/attachments`, { method: "POST", headers: { Authorization: `Bearer ${adminToken}` }, body: form });
      assert.equal(up.status, 201, await up.text());
      const item = data(await call("GET", "/api/v1/updates?kind=offer", { lang: "ar" })).items.find((u) => u.id === made.id);
      assert.deepEqual([item.link, item.button, item.companyId, item.pinned], [{ kind: "book", value: "residential_cleaning" }, "احجز الآن", companyId, true]);
      assert.ok(item.photo?.small, "the photo is in the feed");
      // A link that isn't a category's drops the company
      const moved = data(await admin("PATCH", `/api/v1/app-updates/${made.id}`, { token: adminToken, body: { link: { kind: "url", value: "https://cleany.qa/offers" } } }));
      assert.equal(moved.company, null);
    } finally {
      data(await admin("DELETE", `/api/v1/app-updates/${made.id}`, { token: adminToken }));
    }
  });
});

describe("[g3] Help & Support, support requests and the legal pages", { skip: !DASHBOARD_API_URL || !process.env.ADMIN_EMAIL }, () => {
  let adminToken, demo;
  const signInAdmin = async () => (adminToken ||= data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken);

  test("[g3] Help & Support: contact details, FAQ categories, request types with icons, statuses, resolutions and limits", async () => {
    await signInAdmin();
    const { updatedAt, ...keep } = data(await admin("GET", "/api/v1/support/contact", { token: adminToken }));
    assert.ok(updatedAt);
    const contact = { phone: "+974 4000 1234", whatsapp: "+974 5000 1234", addressEn: "West Bay, Doha", addressAr: "الخليج الغربي، الدوحة", hoursEn: "Sat–Thu, 8 am–8 pm", hoursAr: "السبت–الخميس، 8 ص–8 م" };
    data(await admin("PUT", "/api/v1/support/contact", { token: adminToken, body: { ...keep, ...contact } }));
    const faq = data(await admin("POST", "/api/v1/support/articles", { token: adminToken, body: { questionEn: "G3: where is my order?", questionAr: "أين طلبي؟", answerEn: "Open My orders.", answerAr: "افتح طلباتي.", category: "shop" } }), 201);
    try {
      const s = data(await call("GET", "/api/v1/support", { lang: "ar" }));
      assert.deepEqual([s.contact.phone, s.contact.whatsapp, s.contact.address, s.contact.hours], [contact.phone, contact.whatsapp, contact.addressAr, contact.hoursAr]);
      assert.equal(s.faqs.find((f) => f.id === faq.id).category, "shop");
      assert.ok(s.faqCategories.find((c) => c.key === "shop" && c.name === "متجر كليني"));
      const late = s.requestTypes.find((x) => x.key === "late");
      assert.deepEqual([late.name, late.icon, late.aboutBooking], ["تأخر الوصول", "clock", true]);
      assert.ok(s.requestTypes.find((x) => x.key === "quality"));
      assert.deepEqual(s.statuses.map((x) => x.key), ["open", "in_review", "resolved"]);
      assert.ok(s.resolutions.find((x) => x.key === "reclean"));
      assert.deepEqual([s.limits.description.max, s.limits.reply.max, s.limits.feedback.max, s.limits.photos], [2000, 2000, 1000, 4]);
    } finally {
      data(await admin("DELETE", `/api/v1/support/articles/${faq.id}`, { token: adminToken }));
      data(await admin("PUT", "/api/v1/support/contact", { token: adminToken, body: keep }));
    }
  });

  test("[g3] a late-arrival request about a booking: the row's fields, a reply with photos, signed links, the team's answer and resolution", async () => {
    await signInAdmin();
    demo = data(await call("POST", "/api/v1/auth/login", { body: { phone: "+974 5512 3456", password: "cleany123" } })).accessToken;
    const booking = data(await call("GET", "/api/v1/bookings?pageSize=1", { token: demo })).items[0];
    const r = data(await call("POST", "/api/v1/support-requests", { token: demo, body: { type: "late", description: "The team came an hour late.", bookingId: booking.id } }), 201);
    assert.deepEqual([r.type, r.booking.id, r.booking.ref, typeof r.booking.serviceName, r.lastMessage, r.resolution], ["late", booking.id, booking.ref, "string", null, null]);
    assert.ok(r.updatedAt && r.createdAt && "preferredDate" in r.booking);

    const form = new FormData();
    form.set("body", "Here is when they arrived.");
    form.append("photos", new Blob([png(1200, 900)], { type: "image/png" }), "a.png");
    form.append("photos", new Blob([png(600, 600)], { type: "image/png" }), "b.png");
    const res = await fetch(`${API_URL}/api/v1/support-requests/${r.id}/messages`, { method: "POST", headers: { ...DEVICE, Authorization: `Bearer ${demo}` }, body: form });
    const withPhotos = data({ status: res.status, body: await res.json() });
    const mine = withPhotos.messages.at(-1);
    assert.deepEqual([mine.from, mine.agent, mine.body, mine.photos.length, withPhotos.photos.length], ["you", null, "Here is when they arrived.", 2, 0]);
    // The signed links open without the token (the small copy is smaller); a forged one or the bare path doesn't
    const big = await fetch(`${API_URL}${mine.photos[0].url}`);
    const small = await fetch(`${API_URL}${mine.photos[0].thumbUrl}`);
    assert.deepEqual([big.status, big.headers.get("content-type"), small.status, small.headers.get("content-type")], [200, "image/webp", 200, "image/webp"]);
    assert.ok(Number(small.headers.get("content-length")) < Number(big.headers.get("content-length")));
    const forged = await fetch(`${API_URL}${mine.photos[0].url.replace(/sig=[^&]{4}/, "sig=AAAA")}`);
    assert.notEqual(forged.headers.get("content-type"), "image/webp");
    assert.equal((await fetch(`${API_URL}${mine.photos[0].url.split("?")[0]}`)).status, 401);
    expectError(await call("POST", `/api/v1/support-requests/${r.id}/messages`, { token: demo, body: { body: "  " } }), 400, "VALIDATION_ERROR");

    const team = data(await admin("POST", `/api/v1/support-requests/${r.id}/messages`, { token: adminToken, body: { body: "We'll send the team again on Sunday.", status: "resolved", resolution: "reclean" } }));
    assert.deepEqual([team.resolution, team.events.find((e) => e.photos.length === 2)?.from], ["reclean", "customer"]);
    const d = data(await call("GET", `/api/v1/support-requests/${r.id}`, { token: demo, lang: "ar" }));
    assert.deepEqual([d.status, d.resolution.key, d.resolution.name, d.messages.at(-1).kind, d.messages.at(-1).status], ["resolved", "reclean", "إعادة تنظيف مجانية", "status", "resolved"]);
    const answer = d.messages.find((m) => m.from === "cleany" && m.kind === "message");
    assert.ok(answer.agent && !answer.agent.includes(" "), "the team member's first name");
    const row = data(await call("GET", "/api/v1/support-requests", { token: demo })).items.find((x) => x.id === r.id);
    assert.deepEqual([row.lastMessage.from, row.lastMessage.body, row.hasReply, row.updatedAt >= row.createdAt], ["cleany", "We'll send the team again on Sunday.", true, true]);
  });

  test("[g3] the legal pages: the website's address and what changed, also in what's left to accept", async () => {
    await signInAdmin();
    const p = data(await call("GET", "/api/v1/legal/privacy", { lang: "ar" }));
    assert.deepEqual([p.url, "changes" in p], ["https://cleany.qa/ar/privacy", true]);
    expectError(await call("GET", "/api/v1/legal/cookies"), 200, "LEGAL_NOT_FOUND");
    const cur = data(await admin("GET", "/api/v1/legal", { token: adminToken })).items.find((i) => i.kind === "terms").current;
    const pub = data(
      await admin("POST", "/api/v1/legal/terms", {
        token: adminToken,
        body: { titleEn: cur.titleEn, titleAr: cur.titleAr, bodyEn: `${cur.bodyEn}\n\nG3.`, bodyAr: cur.bodyAr, requiresAcceptance: true, changesEn: "A line about G3.", changesAr: "سطر عن G3." },
      }),
      201,
    );
    assert.equal(pub.changesAr, "سطر عن G3.");
    // The latest versions are cached (CACHE_SECONDS, 30 by default): ask again for up to 40 seconds
    let pending, terms;
    for (let i = 0; i < 160 && (pending?.version !== pub.version || terms?.version !== pub.version); i++) {
      if (i) await new Promise((ok) => setTimeout(ok, 250));
      pending = data(await call("GET", "/api/v1/legal/status", { token: demo, lang: "ar" })).pending.find((x) => x.kind === "terms");
      terms = data(await call("GET", "/api/v1/legal/terms"));
    }
    assert.deepEqual([pending.version, pending.changes, pending.url, pending.title], [pub.version, "سطر عن G3.", "https://cleany.qa/ar/terms", cur.titleAr]);
    assert.deepEqual([terms.version, terms.changes], [pub.version, "A line about G3."]);
    data(await call("POST", "/api/v1/legal/accept", { token: demo, body: { kind: "terms", version: pub.version } }));
  });
});

describe("[g4] Home, the catalogue, companies and search", { skip: !DASHBOARD_API_URL || !process.env.ADMIN_EMAIL }, () => {
  const SIDRA = "5a1d0000-0000-4000-8000-000000000001";
  let adminToken;
  const signInAdmin = async () => (adminToken ||= data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken);
  /** The App API caches the catalogue and companies (CACHE_SECONDS): ask again until the change shows */
  const eventually = async (load, ready, ms = 40_000) => {
    const end = Date.now() + ms;
    for (;;) {
      const v = await load();
      if (ready(v) || Date.now() > end) return v;
      await new Promise((ok) => setTimeout(ok, 500));
    }
  };

  test("[g4] the catalogue: families, featured, named windows, the policy and the Auto team table, the first-booking offer, include=types,providers", async () => {
    const c = data(await call("GET", "/api/v1/catalog?include=types,providers", { lang: "ar" }));
    assert.deepEqual(c.families.map((f) => f.key), ["cleaning", "maintenance", "repair", "facility", "other"]);
    assert.ok(c.featured.find((f) => f.type === "res_regular" && f.category === "residential_cleaning" && f.photo));
    assert.ok(c.booking.windows.every((w) => w.name && w.k));
    assert.deepEqual(
      [c.booking.policy.rescheduleMinHours, c.booking.policy.freeCancelHours, c.booking.policy.lateCancelFeePct, c.booking.policy.siteVisitMinutes, c.booking.policy.siteVisitFee, c.booking.estimate.maxWorkers],
      [24, 24, 50, 45, 0, 5],
    );
    assert.ok(c.booking.estimate.autoWorkers.length && c.booking.estimate.roundTo);
    assert.ok(c.discounts.firstBooking.categories.includes("residential_cleaning") && !c.discounts.firstBooking.categories.includes("plumbing"));
    assert.equal(c.discounts.firstBooking.eligible, null, "a guest");
    const home = c.categories.find((x) => x.key === "residential_cleaning");
    assert.deepEqual([home.nameEn, home.nameAr, home.keywords.includes("maid"), home.types.length > 0, home.providers[0].company.kind], ["Residential Cleaning", "تنظيف المنازل", true, true, "cleany"]);
    assert.ok(Array.isArray(home.providers[0].company.areas) && "logo" in home.providers[0].company);
    const regular = home.types.find((t) => t.key === "res_regular");
    assert.deepEqual([regular.audience.key, regular.featured, regular.estimate.minHours, regular.estimate.room], ["home", true, 2, 0.75]);
    assert.equal(c.categories.find((x) => x.key === "plumbing").types[0].estimate, null, "a quoted service");

    const demo = data(await call("POST", "/api/v1/auth/login", { body: { phone: "+974 5512 3456", password: "cleany123" } })).accessToken;
    assert.equal(data(await call("GET", "/api/v1/catalog", { token: demo })).discounts.firstBooking.eligible, false, "the demo customer has bookings");
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "First Booking", phone, password: PASSWORD, acceptedLegal: legal } }));
    const fresh = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    assert.equal(data(await call("GET", "/api/v1/catalog", { token: fresh })).discounts.firstBooking.eligible, true);

    // Search finds a category by its search words
    assert.ok(data(await call("GET", "/api/v1/search?q=maid&type=categories")).items.find((x) => x.key === "residential_cleaning"));
  });

  test("[g4] the dashboard: a service's app fields, a category's tips, the note after booking", async () => {
    await signInAdmin();
    const rules = data(await admin("GET", "/api/v1/catalogue/booking-rules", { token: adminToken }));
    data(await admin("PATCH", "/api/v1/catalogue/types/res_move", { token: adminToken, body: { summaryEn: "G4 summary", summaryAr: "ملخص", includedEn: ["Inside cupboards", " "], excludedEn: ["Walls"], teamSize: 2, audience: "home", defaultHours: 5 } }));
    data(await admin("PATCH", "/api/v1/catalogue/categories/residential_cleaning", { token: adminToken, body: { tipsEn: ["G4: clear the floors first."], tipsAr: ["أخلِ الأرضيات أولًا."] } }));
    data(await admin("PUT", "/api/v1/catalogue/booking-rules", { token: adminToken, body: { ...rules, confirmationNoteEn: "G4: confirmed within 2 hours.", confirmationNoteAr: "خلال ساعتين." } }));
    expectError(await admin("PATCH", "/api/v1/catalogue/types/res_move", { token: adminToken, body: { audience: "everyone" } }), 400, "VALIDATION_ERROR");
    try {
      const cat = await eventually(
        () => call("GET", "/api/v1/catalog/residential_cleaning?record=false").then((r) => data(r)),
        (x) => x.types.find((t) => t.key === "res_move").summary === "G4 summary",
      );
      const move = cat.types.find((t) => t.key === "res_move");
      assert.deepEqual([move.summary, move.included, move.excluded, move.teamSize, move.defaultHours], ["G4 summary", ["Inside cupboards"], ["Walls"], 2, 5]);
      const all = await eventually(
        () => call("GET", "/api/v1/catalog", { lang: "ar" }).then((r) => data(r)),
        (x) => x.booking.policy.confirmationNote === "خلال ساعتين.",
      );
      assert.deepEqual([all.booking.policy.confirmationNote, all.categories.find((x) => x.key === "residential_cleaning").tips], ["خلال ساعتين.", ["أخلِ الأرضيات أولًا."]]);
    } finally {
      data(await admin("PATCH", "/api/v1/catalogue/types/res_move", { token: adminToken, body: { summaryEn: "", summaryAr: "", includedEn: [], excludedEn: [], teamSize: null, defaultHours: 4 } }));
      data(await admin("PATCH", "/api/v1/catalogue/categories/residential_cleaning", { token: adminToken, body: { tipsEn: [], tipsAr: [] } }));
      data(await admin("PUT", "/api/v1/catalogue/booking-rules", { token: adminToken, body: { ...rules, confirmationNoteEn: "", confirmationNoteAr: "" } }));
    }
  });

  test("[g4] companies: the listing set in the dashboard, premium first, rating and jobs; Cleany's own page; review ids; record=false", async () => {
    await signInAdmin();
    const before = data(await admin("GET", `/api/v1/companies/${SIDRA}/listing`, { token: adminToken }));
    expectError(await admin("PUT", `/api/v1/companies/${SIDRA}/listing`, { token: adminToken, body: { ...before, languages: ["xx"] } }), 400, "VALIDATION_ERROR");
    data(await admin("PUT", `/api/v1/companies/${SIDRA}/listing`, { token: adminToken, body: { badges: ["verified", "top_rated"], languages: ["en", "ar", "hi"], listing: "premium", promoEn: "G4 promo", promoAr: "عرض", coverPosition: "50% 30%" } }));
    try {
      const list = await eventually(
        () => call("GET", "/api/v1/companies", { lang: "ar" }).then((r) => data(r)),
        (x) => x.items[0]?.id === SIDRA && x.items[0].listing === "premium",
      );
      const sidra = list.items[0];
      assert.deepEqual([sidra.id, sidra.featured, sidra.promo, sidra.coverPosition, sidra.languages.map((l) => l.key)], [SIDRA, true, "عرض", "50% 30%", ["en", "ar", "hi"]]);
      assert.ok(sidra.badges.find((b) => b.key === "top_rated" && b.name === "الأعلى تقييمًا" && b.icon));
      assert.ok(typeof sidra.jobsDone === "number" && "rating" in sidra && "reviewsCount" in sidra && "responseMinutes" in sidra && sidra.materialsPerHour >= 0 && "about" in sidra);
    } finally {
      data(await admin("PUT", `/api/v1/companies/${SIDRA}/listing`, { token: adminToken, body: before }));
    }
    const cleanyId = data(await call("GET", "/api/v1/catalog/residential_cleaning?record=false")).providers[0].company.id;
    const cleany = data(await call("GET", `/api/v1/companies/${cleanyId}?record=false`)).company;
    assert.deepEqual([cleany.kind, cleany.badges.map((b) => b.key)], ["cleany", ["verified", "insured"]]);
    const reviews = data(await call("GET", `/api/v1/companies/${SIDRA}/reviews`));
    assert.ok(reviews.items.every((r) => r.id));

    const guest = { "X-Device-Id": `g4-${randomUUID()}`, "X-Platform": "android", "X-App-Version": "1.0.0" };
    data(await call("GET", `/api/v1/companies/${SIDRA}?record=false`, { headers: guest }));
    data(await call("GET", "/api/v1/catalog/deep_cleaning?record=false", { headers: guest }));
    assert.equal(data(await call("GET", "/api/v1/search/recently-viewed", { headers: guest })).items.length, 0);
    data(await call("GET", `/api/v1/companies/${SIDRA}`, { headers: guest }));
    assert.deepEqual(data(await call("GET", "/api/v1/search/recently-viewed", { headers: guest })).items.map((i) => i.kind), ["company"]);
  });
});

describe("[g5] booking: the form, availability by the form's answers and area, the policy, decline reasons, the checklist, reviews", () => {
  const SIDRA = "5a1d0000-0000-4000-8000-000000000001";

  test("[g5] GET /booking/form: the steps, each family's questions with their conditions, labels, options and limits", async () => {
    const f = data(await call("GET", "/api/v1/booking/form", { lang: "ar" }));
    assert.deepEqual(f.steps.map((s) => s.key), ["customer", "service", "property", "schedule", "extras", "review"]);
    assert.equal(f.steps[0].name, "بيانات العميل");
    assert.deepEqual(f.families.map((x) => x.key), ["cleaning", "maintenance", "repair", "facility", "other"]);
    assert.deepEqual(f.form.cleaning.property.find((q) => q.key === "rooms"), { key: "rooms", required: true, when: "home" });
    assert.deepEqual(f.conditions.home, { field: "property_type", in: ["apartment", "villa"] });
    assert.deepEqual([f.fields.size.unit, f.options.booking_type[1].key, f.limits.files], ["م²", "scheduled", 4]);
  });

  test("[g5] availability: hours and team from the form's answers, the customer's area, the morning promo; the estimate checks the area", async () => {
    const q = (extra) => call("GET", `/api/v1/availability?company=${SIDRA}&types=res_regular&days=7&${extra}`);
    const plain = data(await q(""));
    assert.deepEqual(plain.need, { hours: 2, teamSize: 1 });
    const big = data(await q("rooms=6&bathrooms=4&workers=auto"));
    assert.ok(big.need.hours * big.need.teamSize > 2, "a bigger home takes longer");
    assert.deepEqual(data(await q("hours=3&workers=2")).need, { hours: 3, teamSize: 2 });
    const day = plain.days.find((d) => ["sun", "mon", "tue", "wed"].includes(["sun", "mon", "tue", "wed", "thu", "fri", "sat"][new Date(`${d.day}T12:00:00Z`).getUTCDay()]));
    assert.deepEqual([day.windows.find((w) => w.k === "morning").promo?.kind, day.windows.find((w) => w.k === "afternoon").promo], ["morning", null]);
    expectError(await q("area=nowhere"), 200, "AREA_NOT_FOUND");
    const served = data(await call("GET", `/api/v1/companies/${SIDRA}?record=false`)).company.areas.map((a) => a.key);
    const other = data(await call("GET", "/api/v1/areas")).items.map((a) => a.key).find((k) => !served.includes(k));
    if (other) {
      expectError(await q(`area=${other}`), 200, "AREA_NOT_SERVED");
      expectError(await call("POST", "/api/v1/estimate", { body: { companyId: SIDRA, category: "residential_cleaning", types: ["res_regular"], rooms: 2, area: other } }), 400, "AREA_NOT_SERVED");
    }
    assert.ok(data(await q(`area=${served[0]}`)).days.length);
  });

  test("[g5] a visit: the policy's numbers and reasons, a service skipped with why, the team's ids, the review's id", async () => {
    const day = nextDay(2, 16);
    const b = data(
      await call("POST", "/api/v1/bookings", {
        body: { companyId: SIDRA, category: "residential_cleaning", types: ["res_regular", "res_move"], rooms: 2, bathrooms: 1, schedule: { type: "scheduled", date: day, window: "afternoon" }, contact: { name: "G5 Customer", phone: "+974 5555 0505" }, address: { area: "al_sadd", street: "Street 9" }, payment: "cash" },
      }),
      201,
    );
    const C = `/api/v1/bookings/${b.id}`;
    const policy = data(await call("GET", `${C}/policy`, { lang: "ar", headers: { "X-Booking-Token": b.trackingToken } }));
    assert.deepEqual([policy.reschedule.minHours, policy.cancel.freeCancelHours, policy.cancel.lateFeePct, policy.cancel.refund, policy.reasons.map((r) => r.key)], [24, 24, 50, 0, ["plans", "mistake", "time", "price", "other"]]);
    assert.equal(policy.reasons[0].name, "تغيّرت خططي");

    const sidra = await companyLogin("ops@sidra.qa");
    const O = `/api/v1/orders/${b.id}`;
    data(await company("POST", `${O}/accept`, { token: sidra, body: { start: `${day}T12:00:00+03:00` } }));
    const c = data(await company("GET", `${O}/candidates`, { token: sidra }));
    data(await company("POST", `${O}/assign`, { token: sidra, body: { staffIds: c.members.filter((m) => m.free).map((m) => m.id).slice(0, c.needed) } }));
    for (const step of ["on-the-way", "arrived", "start"]) data(await company("POST", `${O}/${step}`, { token: sidra }));
    const lines = data(await company("GET", O, { token: sidra })).lines;
    expectError(await company("POST", `${O}/checklist`, { token: sidra, body: { done: [lines[0].id], skipped: [{ id: lines[1].id, reason: "" }] } }), 400, "VALIDATION_ERROR");
    data(await company("POST", `${O}/checklist`, { token: sidra, body: { done: [lines[0].id], skipped: [{ id: lines[1].id, reason: "The customer asked us to skip it." }] } }));
    let seen = data(await guest("GET", C, b.trackingToken));
    assert.deepEqual(seen.lines.map((l) => [l.state, l.skipReason]), [["done", null], ["skipped", "The customer asked us to skip it."]]);
    assert.ok(seen.team.length && seen.team.every((m) => m.id && !("phone" in m)));
    data(await company("POST", `${O}/finish`, { token: sidra }));
    data(await company("POST", `${O}/payment`, { token: sidra, body: { method: "cash", amount: seen.booking.money.total } }));
    expectError(await guest("POST", `${C}/review`, b.trackingToken, { rating: 5, comment: "x".repeat(1001) }), 400, "VALIDATION_ERROR");
    seen = data(await guest("POST", `${C}/review`, b.trackingToken, { rating: 4, tags: ["punctual", "missed"], comment: "Good, one room left." }));
    assert.deepEqual([typeof seen.review.id, seen.review.status, seen.review.tags, Boolean(seen.review.createdAt)], ["string", "published", ["punctual", "missed"], true]);
  });

  test("[g5] a quotation declined with one of the reasons: kept with the words, priced after the site visit", async () => {
    const day = nextDay(1, 15);
    const b = data(
      await call("POST", "/api/v1/bookings", {
        body: { category: "ac_maintenance", types: ["ac_repair"], wantsQuote: true, schedule: { type: "scheduled", date: day, window: "afternoon" }, contact: { name: "G5 Quote", phone: "+974 5555 0506" }, address: { area: "west_bay" }, description: "The AC is noisy." },
      }),
      201,
    );
    const cleany = await companyLogin("ops@cleany.qa");
    const O = `/api/v1/orders/${b.id}`;
    const start = `${day}T13:00:00+03:00`;
    const tech = data(await company("GET", `${O}/visit-candidates?start=${encodeURIComponent(start)}`, { token: cleany })).members.find((m) => m.free);
    data(await company("POST", `${O}/site-visit`, { token: cleany, body: { start, staffId: tech.id } }));
    data(await company("POST", `${O}/inspection`, { token: cleany, body: { issue: "A loose fan" } }));
    data(await company("POST", `${O}/final-quote`, { token: cleany, body: { issue: "A loose fan", work: ["Fix the fan"], materials: [{ name: "Fan clip", qty: 1, price: 20 }], labour: 100, duration: { value: 1, unit: "hours" } } }));
    const C = `/api/v1/bookings/${b.id}`;
    expectError(await guest("POST", `${C}/quote/decline`, b.trackingToken, { reasonKey: "too_much" }), 400, "VALIDATION_ERROR");
    const seen = data(await guest("POST", `${C}/quote/decline`, b.trackingToken, { reason: "Another company was cheaper.", reasonKey: "other_co" }));
    assert.deepEqual(
      [seen.booking.status, seen.quotes.final.status, seen.quotes.final.declineReasonKey, seen.quotes.final.declineReason, seen.quotes.final.basis, seen.quotes.final.materials[0].nameAr, seen.policy.siteVisitFee],
      ["quote_declined", "declined", "other_co", "Another company was cheaper.", "site_visit", "Fan clip", 0],
    );
  });
});

describe("[g6] payments, receipts and the shop's extras", () => {
  const shop = (method, path, opts) => call(method, `/api/v1/shop${path}`, opts);
  let demo;

  test("[g6] payments: each with what it was for, who took it and its receipt; the receipt's signed page and its new fields", async () => {
    demo = data(await call("POST", "/api/v1/auth/login", { body: { phone: "+974 5512 3456", password: "cleany123" } })).accessToken;
    const list = data(await call("GET", "/api/v1/payments", { token: demo }));
    const p = list.items.find((x) => x.source === "booking" && x.hasReceipt);
    assert.ok(p, "a paid booking");
    assert.deepEqual([p.kind, p.status, p.receiptNo, p.card, typeof p.booking.company.name, Array.isArray(p.booking.services), Boolean(p.collectedBy), Boolean(p.paidAt)], ["charge", "succeeded", p.ref, null, "string", true, true, true]);
    const r = data(await call("GET", `/api/v1/bookings/${p.bookingId}/receipt`, { token: demo }));
    assert.ok("address" in r.company && "phone" in r.company && r.company.vatNumber === null && "end" in r.visit && Array.isArray(r.refunds) && r.payments[0].collectedBy);
    const page = await fetch(`${API_URL}${r.htmlUrl}`);
    assert.deepEqual([page.status, page.headers.get("content-type")?.startsWith("text/html")], [200, true]);
    const forged = await fetch(`${API_URL}${r.htmlUrl.replace(/sig=[^&]{4}/, "sig=AAAA")}`);
    assert.notEqual(forged.status, 200);
  });

  test("[g6] the shop: category tiles, stock counts and the team's products; an order's items, payment, history and map link; cancel without a reason", async () => {
    const all = data(await shop("GET", "", { lang: "ar" }));
    const kitchen = all.categories.find((c) => c.key === "kitchen_care");
    assert.deepEqual([kitchen.icon, kitchen.tint, kitchen.nameEn, kitchen.nameAr.length > 0, typeof kitchen.order, "photo" in kitchen], ["utensils", "#b38446", "Kitchen Care", true, "number", true]);
    const product = all.products.find((x) => x.stock.state !== "out");
    assert.ok(typeof product.stock.count === "number" && product.stock.count > 0 && typeof product.usedByTeam === "boolean");

    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "G6 Shopper", phone, password: PASSWORD, acceptedLegal: legal } }));
    const token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    expectError(await call("GET", "/api/v1/shop/cart", { headers: { "X-Device-Id": "", "X-Platform": "android", "X-App-Version": "1.0.0" } }), 200, "CART_NEEDS_DEVICE");
    data(await shop("POST", "/cart", { token, body: { productId: product.id, qty: 1 } }));
    const address = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", street: "G6 St", lat: 25.2854, lng: 51.531 } }), 201);
    const order = data(await shop("POST", "/orders", { token, body: { delivery: { type: "standard" }, addressId: address.id, payMethod: "cash" } }), 201);
    const row = data(await shop("GET", "/orders", { token })).items.find((o) => o.id === order.id);
    assert.deepEqual([row.summary.items[0].productId, row.summary.items[0].qty, row.summary.more], [product.id, 1, 0]);
    const one = data(await shop("GET", `/orders/${order.id}`, { token }));
    assert.deepEqual([one.payment.status, one.payment.amount, one.payment.paidAt, one.payment.receiptNo, one.payment.cardLast4], ["due", one.total, null, null, null]);
    assert.deepEqual([one.items[0].category, one.history[0].kind, one.history[0].status, one.history[0].by], [product.category, "status", "placed", "you"]);
    assert.equal(one.mapUrl, "https://www.google.com/maps?q=25.2854,51.531");
    assert.equal(data(await shop("GET", `/orders/${order.id}/track`, { token })).mapUrl, one.mapUrl);
    expectError(await shop("GET", `/orders/${order.id}/receipt`, { token }), 200, "SHOP_RECEIPT_NOT_READY");
    const cancelled = data(await shop("POST", `/orders/${order.id}/cancel`, { token }));
    assert.deepEqual([cancelled.status, cancelled.payment.status], ["cancelled", "void"]);
    const times = data(await shop("GET", "/delivery", { token }));
    assert.ok(times.visit === null || ("endAt" in times.visit && "address" in times.visit));
  });
});

describe("[d2] the list of 15 November, delivery 2: sign-up numbers, cash only, the team the company can send", () => {
  test("sign-up takes Qatar mobiles only; cash only for now; auto never picks a bigger team than the company has", async () => {
    const acceptedLegal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    expectError(await call("POST", "/api/v1/auth/register", { body: { name: "Not Mobile", phone: "+974 1234 5678", password: PASSWORD, acceptedLegal } }), 400, "NOT_QATAR_MOBILE");
    const config = data(await call("GET", "/api/v1/app/config"));
    assert.deepEqual(config.values.paymentMethods.filter((m) => m.available).map((m) => m.key), ["cash"]);
    const est = data(await call("POST", "/api/v1/estimate", { body: { category: "residential_cleaning", types: ["res_regular", "res_move"], rooms: 8, bathrooms: 5 } }));
    assert.ok(est.maxWorkers >= 1 && est.maxWorkers <= 5 && est.workers <= est.maxWorkers, `${est.workers} of ${est.maxWorkers}`);
    // C127: an Immediate booking is never offered the morning discount
    const now = data(await call("GET", "/api/v1/availability?types=res_regular&rooms=1&bathrooms=1&days=7&bookingType=immediate"));
    assert.ok(now.days.every((d) => d.windows.every((w) => w.promo === null)));
  });
});

describe("[d3] the list of 15 November, delivery 3: the booking form, a repair's places, this visit's notes, the shop's cut-off, Home's texts", () => {
  test("[d3] the booking form, the shop's cut-off and Home's texts", async () => {
    const form = data(await call("GET", "/api/v1/booking/form"));
    assert.ok(form.form.cleaning.property.some((q) => q.key === "workers") && !form.form.cleaning.extras.some((q) => q.key === "workers"), "workers before the schedule");
    assert.ok(!form.common.location.some((q) => q.key === "map"), "no map link");
    assert.equal(form.fields.attachments.name, "Photos");
    assert.ok(!("video_mb" in form.limits) && form.limits.fields.size.max === 100000 && form.limits.saved_address.zone.max === 10 && form.limits.cancel_note.max === 500);
    assert.ok(form.options.access_suggestions.length > 0 && form.options.request_suggestions.every((o) => o.key && o.name));
    assert.match(JSON.stringify(form.text.confirm_note), /\{company\}/);
    const config = data(await call("GET", "/api/v1/app/config", { lang: "ar" }));
    assert.ok(["brandLine", "welcomeTitle", "welcomeText"].every((k) => typeof config.texts[k] === "string" && config.texts[k].length > 0));
    const times = data(await call("GET", "/api/v1/shop/delivery"));
    assert.equal(times.cutoffMinutes, 120);
    const d = times.days[1];
    assert.equal(Date.parse(d.slots[0].closesAt), Date.parse(`${d.day}T${d.slots[0].from}:00+03:00`) - 2 * 3600_000);
  });

  test("[d3] a repair's places as a list, and this visit's notes with a saved address", async () => {
    const phone = uniquePhone();
    const acceptedLegal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Delivery Three", phone, password: PASSWORD, acceptedLegal } }));
    const token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    const home = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", zone: "38", street: "Al Sadd St", building: "12", accessNotes: "Ask the concierge" } }), 201);
    const b = data(
      await call("POST", "/api/v1/bookings", {
        token,
        body: {
          category: "residential_cleaning",
          types: ["res_regular"],
          rooms: 1,
          bathrooms: 1,
          schedule: { type: "scheduled", date: nextDay(6, 16), window: "morning" },
          contact: { name: "Delivery Three", phone },
          addressId: home.id,
          address: { notes: "Gate code 4512" },
          problemLocation: ["kitchen", "bathroom"],
        },
      }),
      201,
    );
    const seen = data(await call("GET", `/api/v1/bookings/${b.id}`, { token }));
    assert.deepEqual(seen.booking.answers.problemLocation, ["kitchen", "bathroom"]);
    assert.equal(seen.booking.address.notes, "Ask the concierge · Gate code 4512");
  });
});

describe("[d4] the list of 15 November, delivery 4: the Companies API's fields", () => {
  test("[d4] refused fields named by their path, in Arabic too; whole durations; Arabic titles; icons; My jobs' money", async () => {
    const cleany = await companyLogin("ops@cleany.qa");
    const O = `/api/v1/orders/${randomUUID()}/final-quote`;
    const quote = { issue: "A leak", work: ["Fix it"], materials: [{ name: "Pipe", qty: 2.5, price: 10 }, { name: "Tape", qty: 1, price: -5 }], labour: 100, duration: { value: 2, unit: "hours" } };
    let res = await company("POST", O, { token: cleany, body: quote, lang: "ar" });
    assert.deepEqual([res.status, res.body.code, res.body.field], [400, "VALIDATION_ERROR", "materials[1].price"]);
    // P58 (17 November): the message is the reason alone, in the app's language; `field` names it
    assert.ok(!res.body.message.includes("materials") && /[\u0600-\u06FF]/.test(res.body.message) && res.body.message === res.body.reason, res.body.message);
    // P30 (21 November): the limit is in the message, a limit of 0 too
    assert.equal(res.body.message, "\u064A\u062C\u0628 \u0623\u0644\u0627 \u064A\u0642\u0644 \u0639\u0646 0");
    assert.equal((await company("POST", O, { token: cleany, body: quote })).body.message, "At least 0.");
    res = await company("POST", O, { token: cleany, body: { ...quote, materials: [{ ...quote.materials[0], qty: 0 }] } });
    assert.deepEqual([res.body.field, res.body.message], ["materials[0].qty", "More than 0."]);
    res = await company("POST", O, { token: cleany, body: { ...quote, materials: [quote.materials[0]], duration: { value: 1.5, unit: "hours" } } });
    assert.deepEqual([res.body.code, res.body.field], ["VALIDATION_ERROR", "duration.value"], "whole hours or days");
    // P58: plain English, `reason` without the field's name, `field` on a GET and on a field the code checks itself
    const big = await company("GET", "/api/v1/orders?pageSize=500", { token: cleany });
    assert.deepEqual([big.body.code, big.body.field, big.body.reason], ["VALIDATION_ERROR", "pageSize", "Up to 100."]);
    const noStart = await company("GET", `/api/v1/orders/${randomUUID()}/visit-candidates`, { token: cleany });
    assert.ok(noStart.body.code !== "VALIDATION_ERROR" || noStart.body.field === "start", JSON.stringify(noStart.body));
    const me = data(await company("PATCH", "/api/v1/me", { token: cleany, body: { nameAr: "نورة" } }));
    assert.equal(me.user.nameAr, "نورة");
    const team = data(await company("GET", "/api/v1/team", { token: cleany }));
    assert.ok(team.members.every((m) => typeof m.jobTitleAr === "string"));
    const services = data(await company("GET", "/api/v1/services", { token: cleany }));
    assert.ok(services.categories.some((c) => c.types?.some((t) => "icon" in t)), "the catalogue's icon key");
    const staff = data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: "E1003", password: "cleany123" } })).accessToken;
    assert.equal(typeof data(await company("GET", "/api/v1/staff/me", { token: staff })).jobTitleAr, "string");
    const jobs = data(await company("GET", "/api/v1/staff/jobs?tab=active", { token: staff })).items;
    const job = jobs.find((j) => j.kind === "job");
    assert.ok(job && job.createdAt && job.money && job.money.balance === Math.round((job.money.total - job.money.collected) * 100) / 100);
  });
});

describe("[m7] Cleany Mart returns: asked in the app, decided by the shop or Cleany, collected by the driver, refunded in cash", { skip: !DASHBOARD_API_URL || !process.env.ADMIN_EMAIL }, () => {
  const MARIA = "5a1d0000-0000-4000-8002-000000000001";
  const JOY = "5a1d0000-0000-4000-8002-000000000002";
  const shop = (method, path, opts) => call(method, `/api/v1/shop${path}`, opts);
  let token, sidra, adminToken, maria, joy, order, dish, floor, first;
  const kinds = async () => data(await call("GET", "/api/v1/notifications", { token })).items.map((n) => n.kind);
  const staffSignIn = async (staffId) => {
    const on = data(await company("POST", `/api/v1/team/${staffId}/login`, { token: sidra, body: { password: "sidra123" } }));
    return data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: on.employeeId, password: "sidra123" } })).accessToken;
  };
  /** A return asked with photos (multipart) */
  const ask = async (orderId, fields, photos = 1) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, typeof v === "string" ? v : JSON.stringify(v));
    for (let i = 0; i < photos; i++) form.append("photos", new Blob([png(640, 480)], { type: "image/png" }), `problem-${i}.png`);
    const res = await fetch(`${API_URL}/api/v1/shop/orders/${orderId}/returns`, { method: "POST", headers: { ...DEVICE, Authorization: `Bearer ${token}` }, body: form });
    return { status: res.status, body: await res.json() };
  };
  const feeBacks = async () => data(await company("GET", "/api/v1/wallets/history?kind=refund&pageSize=50", { token: sidra })).items.filter((t) => t.note?.includes(order.ref));
  /** A driver's licence (delivery 7: an expired one can't be given deliveries or return pickups) */
  const licenceOf = async (staffId) => data(await company("GET", "/api/v1/team", { token: sidra })).members.find((m) => m.id === staffId).driver.licenceExpiry;
  const setLicence = async (staffId, day) => assert.equal(data(await company("PATCH", `/api/v1/team/${staffId}/driver`, { token: sidra, body: { licenceExpiry: day } })).driver.licenceExpiry, day);
  const yesterday = () => new Date(Date.now() + 3 * 3600_000 - 86400_000).toISOString().slice(0, 10);
  const stockOf = async (id) => data(await company("GET", `/api/v1/shop/products/${id}`, { token: sidra })).stock;
  const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

  after(async () => {
    // Sidra Mart's hours as the sample has them
    if (sidra) await company("PATCH", "/api/v1/shop/stores/sidra-mart", { token: sidra, body: { opensAt: "07:00", closesAt: "23:00" } });
  });

  test("[m7a] a delivered order of a partner shop: returnable within its days; the reasons; what's refused", async () => {
    sidra = await companyLogin("ops@sidra.qa");
    adminToken = data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken;
    // Open all day for the test (its hours back after)
    data(await company("PATCH", "/api/v1/shop/stores/sidra-mart", { token: sidra, body: { opensAt: null, closesAt: null } }));
    const cat = data(await shop("GET", "?store=sidra-mart"));
    dish = cat.products.find((p) => p.name === "Dishwashing Liquid, Lemon");
    floor = cat.products.find((p) => p.name === "Floor Cleaner, Pine");
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Returns Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    const addressId = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", street: "Return St" } }), 201).id;
    data(await shop("POST", "/cart", { token, body: { productId: dish.id, qty: 2, store: "sidra-mart", replace: true } }));
    data(await shop("POST", "/cart", { token, body: { productId: floor.id, qty: 1, store: "sidra-mart" } }));
    const times = data(await shop("GET", "/delivery?store=sidra-mart", { token }));
    const day = times.days.find((d) => d.slots.some((s) => s.open));
    order = data(await shop("POST", "/orders", { token, body: { delivery: { type: "window", day: day.day, slot: day.slots.find((s) => s.open).id }, addressId, payMethod: "cash", store: "sidra-mart" } }), 201);
    assert.ok(order.fee > 0, "a window's delivery fee");
    assert.deepEqual([order.returns.state, order.returns.canAsk, order.returns.why, order.can.return], ["none", false, "not_delivered", false]);
    expectError(await ask(order.id, { reason: "damaged", items: [{ productId: dish.id, qty: 1 }] }), 400, "RETURN_NOT_DELIVERED");

    // Sidra accepts (its fee from the wallet), gives it to Maria, who delivers it and collects the cash
    data(await company("POST", `/api/v1/shop/orders/${order.id}/accept`, { token: sidra }));
    // Delivery 7: not while Maria's driving licence has expired (greyed out in the list, refused)
    const licence = await licenceOf(MARIA);
    await setLicence(MARIA, yesterday());
    try {
      const who = data(await company("GET", `/api/v1/shop/orders/${order.id}/candidates`, { token: sidra }));
      const m = who.members.find((x) => x.id === MARIA);
      assert.deepEqual([m.assignable, m.driver.licence, who.members.at(-1).assignable], [false, "expired", false], "listed last");
      const refused = await company("POST", `/api/v1/shop/orders/${order.id}/assign`, { token: sidra, body: { staffId: MARIA } });
      expectError(refused, 400, "LICENCE_EXPIRED");
      assert.equal(refused.body.details.expiredOn, yesterday());
    } finally {
      await setLicence(MARIA, licence);
    }
    data(await company("POST", `/api/v1/shop/orders/${order.id}/assign`, { token: sidra, body: { staffId: MARIA } }));
    maria = await staffSignIn(MARIA);
    data(await company("POST", `/api/v1/staff/deliveries/${order.id}/picked-up`, { token: maria }));
    const form = new FormData();
    form.set("collected", "true");
    form.append("photos", new Blob([png(640, 480)], { type: "image/png" }), "door.png");
    const res = await fetch(`${PARTNER_API_URL}/api/v1/staff/deliveries/${order.id}/delivered`, { method: "POST", headers: { Authorization: `Bearer ${maria}` }, body: form });
    assert.equal(data({ status: res.status, body: await res.json() }).status, "delivered");

    order = data(await shop("GET", `/orders/${order.id}`, { token }));
    const delivered = new Date(order.times.delivered).getTime();
    assert.deepEqual([order.returns.state, order.returns.canAsk, order.returns.why, order.returns.days, order.can.return], ["none", true, null, 7, true]);
    assert.equal(new Date(order.returns.until).getTime(), delivered + 7 * 86400_000);
    assert.deepEqual(order.items.map((i) => [i.productId, i.returnable]).sort(), [[dish.id, 2], [floor.id, 1]].sort());
    assert.deepEqual(order.returns.list, []);

    const reasons = data(await shop("GET", "/returns/reasons", { token, lang: "ar" }));
    assert.deepEqual(reasons.reasons.map((r) => [r.key, r.photoRequired]), [["damaged", true], ["wrong_item", true], ["missing", false], ["expired", true]]);
    assert.equal(reasons.reasons[0].label, "تالف أو يسرّب");
    assert.equal(reasons.photosMax, 4);

    expectError(await ask(order.id, { reason: "damaged", items: [{ productId: dish.id, qty: 1 }] }, 0), 400, "RETURN_PHOTO_REQUIRED");
    const tooMany = await ask(order.id, { reason: "damaged", items: [{ productId: dish.id, qty: 3 }] });
    assert.deepEqual([tooMany.status, tooMany.body.code, tooMany.body.details.left], [400, "RETURN_ITEMS", 2]);
    expectError(await ask(order.id, { reason: "damaged", items: [{ productId: randomUUID(), qty: 1 }] }), 400, "RETURN_ITEMS");
    expectError(await ask(order.id, { reason: "broken", items: [{ productId: dish.id, qty: 1 }] }), 400, "VALIDATION_ERROR");
    expectError(await ask(order.id, { reason: "damaged", items: [{ productId: dish.id, qty: 1 }] }, 5), 400, "TOO_MANY_PHOTOS");
  });

  test("[m7b] the shop rejects it; the customer takes it to Cleany, who accepts; the driver collects it and gives the money back", async () => {
    const asked = data(await ask(order.id, { reason: "damaged", note: "The cap was broken and it leaked", items: [{ productId: dish.id, qty: 1 }] }), 201);
    first = asked;
    assert.match(asked.ref, /^RT-\d{4}-\d{4}$/);
    assert.deepEqual([asked.status, asked.reason, asked.refund, asked.photos.length, asked.items.length, asked.can], [
      "requested",
      "damaged",
      { items: dish.price, deliveryFee: 0, total: dish.price, method: "cash" },
      1,
      1,
      { cancel: true, escalate: false },
    ]);
    assert.equal((await fileAt(API_URL, asked.photos[0].url, token)).type, "image/webp");
    expectError(await ask(order.id, { reason: "expired", items: [{ productId: floor.id, qty: 1 }] }), 400, "RETURN_OPEN");
    let o = data(await shop("GET", `/orders/${order.id}`, { token }));
    assert.deepEqual([o.returns.state, o.returns.open.ref, o.returns.why, o.items.find((i) => i.productId === dish.id).returnable], ["requested", asked.ref, "open_return", 1]);
    assert.equal(o.history.find((e) => e.kind === "return").label, "Return requested");

    // The shop: in New, with the customer's photo; rejected with its reason
    const list = data(await company("GET", "/api/v1/shop/returns?tab=new", { token: sidra }));
    assert.ok(list.returns.some((r) => r.id === asked.id) && list.counts.new >= 1);
    let seen = data(await company("GET", `/api/v1/shop/returns/${asked.id}`, { token: sidra }));
    assert.deepEqual([seen.status, seen.items[0].restock, seen.photos.length, seen.can], ["requested", false, 1, { accept: true, reject: true, assign: false, refund: false }]);
    assert.equal((await fileAt(PARTNER_API_URL, seen.photos[0].url, sidra)).type, "image/webp");
    const notices = data(await company("GET", "/api/v1/notices", { token: sidra }));
    assert.ok((notices.notices ?? notices.items).some((n) => n.kind === "shop_return_new" && n.data.shopReturnId === asked.id));
    expectError(await company("POST", `/api/v1/shop/returns/${asked.id}/reject`, { token: sidra, body: {} }), 400, "VALIDATION_ERROR");
    seen = data(await company("POST", `/api/v1/shop/returns/${asked.id}/reject`, { token: sidra, body: { reason: "The bottle in the photo isn't one of ours" } }));
    assert.deepEqual([seen.status, seen.shopDecision.accepted, seen.shopDecision.reason], ["rejected", false, "The bottle in the photo isn't one of ours"]);
    expectError(await company("POST", `/api/v1/shop/returns/${asked.id}/accept`, { token: sidra, body: {} }), 400, "RETURN_STEP");
    // Another company can't see it
    const cleany = await companyLogin("ops@cleany.qa");
    expectError(await company("GET", `/api/v1/shop/returns/${asked.id}`, { token: cleany }), 200, "RETURN_NOT_FOUND");

    // The customer takes it to Cleany within 3 days
    let mine = data(await shop("GET", `/returns/${asked.id}`, { token }));
    assert.deepEqual([mine.status, mine.can.escalate, mine.shopDecision.reason], ["rejected", true, "The bottle in the photo isn't one of ours"]);
    assert.ok(new Date(mine.escalateUntil).getTime() - Date.now() > 2.9 * 86400_000);
    assert.ok((await kinds()).includes("shop_return_rejected"));
    mine = data(await shop("POST", `/returns/${asked.id}/escalate`, { token, body: { note: "It leaked in the bag, see the photo" } }));
    assert.deepEqual([mine.status, mine.cleany.note, mine.can], ["escalated", "It leaked in the bag, see the photo", { cancel: true, escalate: false }]);
    expectError(await shop("POST", `/returns/${asked.id}/escalate`, { token, body: {} }), 400, "RETURN_STEP");

    // Cleany decides (final)
    const waiting = data(await admin("GET", "/api/v1/shop/returns?tab=escalated", { token: adminToken }));
    assert.ok(waiting.items.some((r) => r.id === asked.id) && waiting.counts.escalated >= 1);
    const one = data(await admin("GET", `/api/v1/shop/returns/${asked.id}`, { token: adminToken }));
    assert.deepEqual([one.can.decide, one.photos.length, one.history.map((h) => h.step)], [true, 1, ["requested", "rejected", "escalated"]]);
    assert.equal((await fileAt(DASHBOARD_API_URL, one.photos[0].url, adminToken)).type, "image/webp");
    expectError(await admin("POST", `/api/v1/shop/returns/${asked.id}/decide`, { token: adminToken, body: { decision: "reject" } }), 400, "VALIDATION_ERROR");
    const decided = data(await admin("POST", `/api/v1/shop/returns/${asked.id}/decide`, { token: adminToken, body: { decision: "accept", note: "The photo shows the leak" } }));
    assert.deepEqual([decided.status, decided.cleany.decision, decided.can.decide], ["accepted", "accepted", false]);
    expectError(await admin("POST", `/api/v1/shop/returns/${asked.id}/decide`, { token: adminToken, body: { decision: "accept" } }), 400, "RETURN_STEP");
    assert.ok((await kinds()).includes("shop_return_decided"));
    const adminOrder = data(await admin("GET", `/api/v1/shop/orders/${order.id}`, { token: adminToken }));
    assert.deepEqual([adminOrder.returns.state, adminOrder.returns.list[0].ref], ["requested", asked.ref]);

    // The shop gives it to Joy, putting the bottle back in stock; Joy collects it and gives the money back
    const candidates = data(await company("GET", `/api/v1/shop/returns/${asked.id}/candidates`, { token: sidra }));
    assert.ok(candidates.members.some((m) => m.id === JOY && m.assignable));
    // Delivery 7: not while Joy's driving licence has expired
    const licence = await licenceOf(JOY);
    await setLicence(JOY, yesterday());
    try {
      assert.equal(data(await company("GET", `/api/v1/shop/returns/${asked.id}/candidates`, { token: sidra })).members.find((m) => m.id === JOY).assignable, false);
      expectError(await company("POST", `/api/v1/shop/returns/${asked.id}/assign`, { token: sidra, body: { staffId: JOY } }), 400, "LICENCE_EXPIRED");
    } finally {
      await setLicence(JOY, licence);
    }
    seen = data(await company("POST", `/api/v1/shop/returns/${asked.id}/assign`, { token: sidra, body: { staffId: JOY, restock: [dish.id] } }));
    assert.deepEqual([seen.driver.id, seen.items[0].restock, seen.can.refund], [JOY, true, true]);
    mine = data(await shop("GET", `/returns/${asked.id}`, { token }));
    assert.deepEqual([mine.driver.name, mine.can.cancel], ["Joy Mendoza", false], "a driver is on the way: the customer can't cancel it now");
    expectError(await shop("POST", `/returns/${asked.id}/cancel`, { token }), 400, "RETURN_STEP");
    joy = await staffSignIn(JOY);
    const pickups = data(await company("GET", "/api/v1/staff/returns", { token: joy }));
    assert.ok(pickups.returns.some((r) => r.id === asked.id) && pickups.counts.active >= 1);
    const pickup = data(await company("GET", `/api/v1/staff/returns/${asked.id}`, { token: joy }));
    assert.deepEqual([pickup.refund.total, pickup.collectItems, pickup.can, pickup.customer.name], [dish.price, true, { done: true, fail: true }, "Returns Customer"]);
    expectError(await company("GET", `/api/v1/staff/returns/${asked.id}`, { token: maria }), 200, "RETURN_NOT_FOUND");
    const stock = await stockOf(dish.id);
    const done = data(await company("POST", `/api/v1/staff/returns/${asked.id}/done`, { token: joy }));
    assert.deepEqual([done.status, done.can], ["refunded", { done: false, fail: false }]);
    assert.equal(data(await company("POST", `/api/v1/staff/returns/${asked.id}/done`, { token: joy })).status, "refunded", "sent twice: as it is");
    assert.equal(await stockOf(dish.id), stock + 1, "back in stock");

    mine = data(await shop("GET", `/returns/${asked.id}`, { token }));
    assert.deepEqual([mine.status, Boolean(mine.refundedAt), mine.history.map((h) => h.step).slice(-2)], ["refunded", true, ["assigned", "refunded"]]);
    assert.ok((await kinds()).includes("shop_return_refunded"));
    o = data(await shop("GET", `/orders/${order.id}`, { token }));
    assert.deepEqual([o.returns.state, o.returns.refunded, o.returns.canAsk, o.items.find((i) => i.productId === dish.id).returnable], ["partial", dish.price, true, 1]);
    // Cleany's fee on the bottle back to Sidra's wallet
    const back = await feeBacks();
    const company_ = data(await company("GET", `/api/v1/shop/orders/${order.id}`, { token: sidra }));
    assert.equal(back.length, 1);
    assert.equal(back[0].amount, r2((company_.orderFee * dish.price) / order.subtotal));
    assert.deepEqual([company_.returns.state, company_.returns.list.length], ["partial", 1]);
  });

  test("[m7c] the rest of it missing: no photo, the shop accepts, the pickup fails, the shop refunds it itself: the delivery fee and the rest of Cleany's fee back", async () => {
    const res = await call("POST", `/api/v1/shop/orders/${order.id}/returns`, { token, body: { reason: "missing", items: [{ productId: dish.id, qty: 1 }, { productId: floor.id, qty: 1 }] } });
    const asked = data(res, 201);
    assert.deepEqual([asked.reason, asked.photos.length, asked.refund.deliveryFee, asked.refund.total], ["missing", 0, order.fee, r2(dish.price + floor.price + order.fee)]);
    let seen = data(await company("POST", `/api/v1/shop/returns/${asked.id}/accept`, { token: sidra, body: { restock: [] } }));
    assert.deepEqual([seen.status, seen.items.every((i) => !i.restock)], ["accepted", true]);
    assert.ok((await kinds()).includes("shop_return_accepted"));
    data(await company("POST", `/api/v1/shop/returns/${asked.id}/assign`, { token: sidra, body: { staffId: JOY } }));
    assert.equal(data(await company("GET", `/api/v1/staff/returns/${asked.id}`, { token: joy })).collectItems, false, "a missing item: just the money");
    expectError(await company("POST", `/api/v1/staff/returns/${asked.id}/failed`, { token: joy, body: { reason: "other" } }), 400, "VALIDATION_ERROR");
    data(await company("POST", `/api/v1/staff/returns/${asked.id}/failed`, { token: joy, body: { reason: "no_answer" } }));
    seen = data(await company("GET", `/api/v1/shop/returns/${asked.id}`, { token: sidra }));
    assert.deepEqual([seen.status, seen.driver, seen.failed.reason, seen.failed.count], ["accepted", null, "no_answer", 1]);
    assert.ok((await kinds()).includes("shop_return_failed"));
    const stock = await stockOf(floor.id);
    seen = data(await company("POST", `/api/v1/shop/returns/${asked.id}/refunded`, { token: sidra, body: {} }));
    assert.deepEqual([seen.status, seen.refunded.byType, seen.refunded.by !== null], ["refunded", "company_user", true]);
    assert.equal(await stockOf(floor.id), stock, "nothing back in stock");
    const o = data(await shop("GET", `/orders/${order.id}`, { token }));
    assert.deepEqual([o.returns.state, o.returns.canAsk, o.returns.why, o.returns.refunded], ["returned", false, "nothing_left", r2(2 * dish.price + floor.price + order.fee)]);
    expectError(await ask(order.id, { reason: "damaged", items: [{ productId: dish.id, qty: 1 }] }), 400, "RETURN_NOTHING_LEFT");
    // All of Cleany's fee is back now
    const total = (await feeBacks()).reduce((s, t) => s + t.amount, 0);
    const placed = data(await company("GET", `/api/v1/shop/orders/${order.id}`, { token: sidra }));
    assert.equal(r2(total), placed.orderFee);
    assert.deepEqual([placed.returns.state, placed.returns.list.length], ["returned", 2]);
    assert.equal(data(await company("POST", `/api/v1/shop/returns/${first.id}/refunded`, { token: sidra, body: {} })).status, "refunded", "sent again: as it is");
    expectError(await company("POST", `/api/v1/shop/returns/${first.id}/assign`, { token: sidra, body: { staffId: JOY } }), 400, "RETURN_STEP");
  });

  test("[m7d] the customer cancels a return; a shop that takes no returns in the app (RETURNS_OFF); the return days in its settings", async () => {
    const cleany = await companyLogin("ops@cleany.qa");
    const product = data(await call("GET", "/api/v1/shop?q=Microfiber")).products[0];
    data(await shop("POST", "/cart", { token, body: { productId: product.id, qty: 1, replace: true } }));
    const addressId = data(await call("GET", "/api/v1/addresses", { token })).items[0].id;
    const placed = data(await shop("POST", "/orders", { token, body: { delivery: { type: "standard" }, addressId, payMethod: "cash" } }), 201);
    data(await admin("POST", `/api/v1/shop/orders/${placed.id}/status`, { token: adminToken, body: { status: "confirmed" } }));
    data(await admin("POST", `/api/v1/shop/orders/${placed.id}/status`, { token: adminToken, body: { status: "packed" } }));
    const driverId = data(await admin("GET", "/api/v1/shop/drivers", { token: adminToken })).find((d) => d.active).id;
    data(await admin("POST", `/api/v1/shop/orders/${placed.id}/status`, { token: adminToken, body: { status: "out_for_delivery", driverId } }));
    data(await admin("POST", `/api/v1/shop/orders/${placed.id}/status`, { token: adminToken, body: { status: "delivered", collected: true } }));
    const asked = data(await ask(placed.id, { reason: "wrong_item", items: [{ productId: product.id, qty: 1 }] }), 201);
    const shopSide = data(await company("GET", `/api/v1/shop/returns/${asked.id}`, { token: cleany }));
    assert.equal(shopSide.items[0].restock, true, "a wrong item goes back in stock by default");
    const cancelled = data(await shop("POST", `/returns/${asked.id}/cancel`, { token }));
    assert.deepEqual([cancelled.status, cancelled.can], ["cancelled", { cancel: false, escalate: false }]);
    const notices = data(await company("GET", "/api/v1/notices", { token: cleany }));
    assert.ok((notices.notices ?? notices.items).some((n) => n.kind === "shop_return_cancelled" && n.data.shopReturnId === asked.id));
    assert.ok(data(await shop("GET", "/returns?tab=done", { token })).items.some((r) => r.id === asked.id));

    // Cleany's shop takes no returns in the app for a moment (its delivery settings)
    const now = data(await admin("GET", "/api/v1/shop/settings?store=cleany", { token: adminToken })).settings;
    assert.equal(now.returnDays, 7);
    try {
      const off = data(await admin("PUT", "/api/v1/shop/settings?store=cleany", { token: adminToken, body: { ...now, returnDays: 0 } }));
      assert.equal(off.settings.returnDays, 0);
      const o = data(await shop("GET", `/orders/${placed.id}`, { token }));
      assert.deepEqual([o.returns.canAsk, o.returns.why, o.returns.until], [false, "no_returns", null]);
      expectError(await ask(placed.id, { reason: "wrong_item", items: [{ productId: product.id, qty: 1 }] }), 400, "RETURNS_OFF");
      // Left out of a save: kept as it is
      const { returnDays, ...rest } = now;
      assert.equal(data(await admin("PUT", "/api/v1/shop/settings?store=cleany", { token: adminToken, body: rest })).settings.returnDays, 0);
    } finally {
      data(await admin("PUT", "/api/v1/shop/settings?store=cleany", { token: adminToken, body: { ...now, returnDays: 7 } }));
    }
  });
});

describe("[m8] Cleany Mart's shop reports: an order with an offer, delivered and paid in cash, counted where the definitions say", { skip: !DASHBOARD_API_URL || !process.env.ADMIN_EMAIL }, () => {
  const MARIA = "5a1d0000-0000-4000-8002-000000000001";
  const shop = (method, path, opts) => call(method, `/api/v1/shop${path}`, opts);
  const today = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
  let sidra, dish, wasBefore;
  /** Sidra Mart's report for today (`q`: more filters) */
  const report = async (q = "") => data(await company("GET", `/api/v1/shop/reports?from=${today()}&to=${today()}${q}`, { token: sidra }));

  after(async () => {
    if (sidra && dish) await company("PATCH", `/api/v1/shop/products/${dish.id}`, { token: sidra, body: { wasPrice: wasBefore } });
    if (sidra) await company("PATCH", "/api/v1/shop/stores/sidra-mart", { token: sidra, body: { opensAt: "07:00", closesAt: "23:00" } });
  });

  test("[m8a] the price before the offer is kept on the order: gross sales, discounts, net sales, delivery fees, cash collected, Cleany's fee, what the shop keeps; the driver, the product; Cleany's team sees the same", async () => {
    sidra = await companyLogin("ops@sidra.qa");
    const adminToken = data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken;
    data(await company("PATCH", "/api/v1/shop/stores/sidra-mart", { token: sidra, body: { opensAt: null, closesAt: null } }));
    dish = data(await shop("GET", "?store=sidra-mart")).products.find((p) => p.name === "Dishwashing Liquid, Lemon");
    const own = data(await company("GET", `/api/v1/shop/products/${dish.id}`, { token: sidra }));
    wasBefore = own.wasPrice;
    const was = r2(own.price + 4);
    data(await company("PATCH", `/api/v1/shop/products/${dish.id}`, { token: sidra, body: { wasPrice: was } }));
    const before = await report();

    // A customer orders three on offer (Sidra Mart's smallest order is QAR 30), paid in cash; Sidra accepts, Maria
    // delivers and collects the cash
    const QTY = 3;
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Report Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
    const token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    const addressId = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", street: "Report St" } }), 201).id;
    const cart = data(await shop("POST", "/cart", { token, body: { productId: dish.id, qty: QTY, store: "sidra-mart", replace: true } }));
    assert.equal(cart.discount, r2((was - own.price) * QTY), "the basket shows the offer");
    const day = data(await shop("GET", "/delivery?store=sidra-mart", { token })).days.find((d) => d.slots.some((s) => s.open));
    const order = data(await shop("POST", "/orders", { token, body: { delivery: { type: "window", day: day.day, slot: day.slots.find((s) => s.open).id }, addressId, payMethod: "cash", store: "sidra-mart" } }), 201);
    data(await company("POST", `/api/v1/shop/orders/${order.id}/accept`, { token: sidra }));
    data(await company("POST", `/api/v1/shop/orders/${order.id}/assign`, { token: sidra, body: { staffId: MARIA } }));
    const on = data(await company("POST", `/api/v1/team/${MARIA}/login`, { token: sidra, body: { password: "sidra123" } }));
    const maria = data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: on.employeeId, password: "sidra123" } })).accessToken;
    data(await company("POST", `/api/v1/staff/deliveries/${order.id}/picked-up`, { token: maria }));
    const form = new FormData();
    form.set("collected", "true");
    form.append("photos", new Blob([png(640, 480)], { type: "image/png" }), "door.png");
    const res = await fetch(`${PARTNER_API_URL}/api/v1/staff/deliveries/${order.id}/delivered`, { method: "POST", headers: { Authorization: `Bearer ${maria}` }, body: form });
    assert.equal(data({ status: res.status, body: await res.json() }).status, "delivered");

    const now = await report();
    const d = (k) => r2(now.cards[k].now - before.cards[k].now);
    assert.equal(d("orders"), 1);
    assert.equal(d("grossSales"), r2(was * QTY), "at the price before the offer");
    assert.equal(d("discounts"), r2((was - own.price) * QTY));
    assert.equal(d("netSales"), order.subtotal);
    assert.equal(d("returns"), 0);
    assert.equal(d("deliveryFees"), order.fee);
    assert.equal(d("collected"), order.total);
    assert.equal(d("owed"), 0);
    assert.equal(now.orders.byStatus.delivered - before.orders.byStatus.delivered, 1);
    // The order in the report's list, with its money
    const listed = data(await company("GET", `/api/v1/shop/reports/orders?from=${today()}&to=${today()}&status=delivered&pageSize=100`, { token: sidra })).orders.find((o) => o.id === order.id);
    assert.deepEqual(
      [listed.group, listed.subtotal, listed.discount, listed.deliveryFee, listed.total, listed.driver.name, listed.payMethod, listed.paymentStatus, listed.refunded],
      ["delivered", order.subtotal, r2((was - own.price) * QTY), order.fee, order.total, "Maria Santos", "cash", "collected", 0],
    );
    assert.ok(listed.cleanyFee > 0, "Sidra pays Cleany's fee on the order");
    assert.equal(d("cleanyFees"), listed.cleanyFee);
    assert.equal(d("keeps"), r2(order.subtotal + order.fee - listed.cleanyFee));
    // Maria delivered it and took the cash; the product sold three more
    const driver = (r) => r.drivers.find((x) => x.id === MARIA) ?? { deliveries: 0, cash: 0 };
    assert.deepEqual([driver(now).deliveries - driver(before).deliveries, r2(driver(now).cash - driver(before).cash)], [1, order.total]);
    const sold = (r) => r.products.top.find((x) => x.id === dish.id) ?? { qty: 0, sales: 0 };
    assert.deepEqual([sold(now).qty - sold(before).qty, r2(sold(now).sales - sold(before).sales)], [QTY, order.subtotal]);
    // Paid in cash: not in the card's numbers
    const card = await report("&method=card_on_delivery");
    assert.equal(card.cards.collected.now, r2(now.byMethod.find((m) => m.key === "card_on_delivery")?.collected ?? 0));

    // Cleany's team: the same numbers for Sidra Mart, and Sidra Mart's row among every shop
    const one = data(await admin("GET", `/api/v1/shop/reports?from=${today()}&to=${today()}&store=sidra-mart`, { token: adminToken }));
    assert.deepEqual(one.cards, now.cards);
    assert.equal(one.shops, null);
    const every = data(await admin("GET", `/api/v1/shop/reports?from=${today()}&to=${today()}`, { token: adminToken }));
    const row = every.shops.find((s) => s.key === "sidra-mart");
    assert.deepEqual([row.placed, row.delivered, row.sales, row.cleanyFees], [now.cards.orders.now, now.orders.delivered, r2(now.cards.grossSales.now - now.cards.discounts.now), now.cards.cleanyFees.now]);
    assert.ok(every.cards.orders.now >= now.cards.orders.now);
    const teamOrders = data(await admin("GET", `/api/v1/shop/reports/orders?from=${today()}&to=${today()}&store=sidra-mart&status=delivered&pageSize=100`, { token: adminToken }));
    assert.deepEqual(teamOrders.orders.find((o) => o.id === order.id), listed);
  });
});

describe("[m9] Cleany Mart's Buy X, get Y free: the badge, the basket's free units, the order, returns of what the units cost, the reports' discounts", () => {
  const MARIA = "5a1d0000-0000-4000-8002-000000000001";
  const shop = (method, path, opts) => call(method, `/api/v1/shop${path}`, opts);
  const today = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
  let sidra, dish, wasBefore;
  const report = async () => data(await company("GET", `/api/v1/shop/reports?from=${today()}&to=${today()}`, { token: sidra }));

  after(async () => {
    if (sidra && dish) await company("PATCH", `/api/v1/shop/products/${dish.id}`, { token: sidra, body: { offer: null, wasPrice: wasBefore ?? null } });
    if (sidra) await company("PATCH", "/api/v1/shop/stores/sidra-mart", { token: sidra, body: { opensAt: "07:00", closesAt: "23:00" } });
  });

  test("[m9a] Buy 1 get 1: one offer at a time, the app's badge, every second one free in the basket, kept on the order and its receipt, the discounts in the reports", async () => {
    sidra = await companyLogin("ops@sidra.qa");
    data(await company("PATCH", "/api/v1/shop/stores/sidra-mart", { token: sidra, body: { opensAt: null, closesAt: null } }));
    dish = data(await shop("GET", "?store=sidra-mart")).products.find((p) => p.name === "Dishwashing Liquid, Lemon");
    const own = data(await company("GET", `/api/v1/shop/products/${dish.id}`, { token: sidra }));
    wasBefore = own.wasPrice;
    const price = own.price;
    // One offer at a time: both at once refused; Buy 1 get 1 ends the price before the offer
    expectError(await company("PATCH", `/api/v1/shop/products/${dish.id}`, { token: sidra, body: { wasPrice: r2(price + 2), offer: { buy: 1, get: 1 } } }), 400, "VALIDATION_ERROR");
    const set = data(await company("PATCH", `/api/v1/shop/products/${dish.id}`, { token: sidra, body: { offer: { buy: 1, get: 1 } } }));
    assert.deepEqual([set.wasPrice, set.offer.buy, set.offer.get, set.offer.on, set.offer.text.en], [null, 1, 1, true, "Buy 1, get 1 free"]);
    // The app's badge
    const card = data(await shop("GET", "?store=sidra-mart")).products.find((p) => p.id === dish.id);
    assert.deepEqual([card.wasPrice, card.offer], [null, { buy: 1, get: 1, until: null, label: "Buy 1, get 1 free" }]);
    assert.equal(data(await shop("GET", "?store=sidra-mart", { lang: "ar" })).products.find((p) => p.id === dish.id).offer.label, "اشترِ 1 واحصل على 1 مجانًا");
    const before = await report();

    // A customer: one in the basket ("Add 1 more, it's free"), then enough for Sidra Mart's smallest order (QAR 30)
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Offer Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
    const token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    const addressId = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", street: "Offer St" } }), 201).id;
    let cart = data(await shop("POST", "/cart", { token, body: { productId: dish.id, qty: 1, store: "sidra-mart", replace: true } }));
    assert.deepEqual([cart.lines[0].free, cart.lines[0].addFree, cart.lines[0].total, cart.discount], [0, 1, price, 0]);
    const QTY = 2 * Math.ceil(30 / price);
    cart = data(await shop("POST", "/cart", { token, body: { productId: dish.id, qty: QTY, store: "sidra-mart", replace: true } }));
    const paid = r2((price * QTY) / 2);
    assert.deepEqual([cart.lines[0].free, cart.lines[0].addFree, cart.lines[0].total], [QTY / 2, 0, paid]);
    assert.deepEqual([cart.subtotal, cart.subtotalBefore, cart.discount, cart.count], [paid, r2(price * QTY), paid, QTY], "the free units are the discount");
    const day = data(await shop("GET", "/delivery?store=sidra-mart", { token })).days.find((d) => d.slots.some((s) => s.open));
    const order = data(await shop("POST", "/orders", { token, body: { delivery: { type: "window", day: day.day, slot: day.slots.find((s) => s.open).id }, addressId, payMethod: "cash", store: "sidra-mart" } }), 201);
    assert.equal(order.subtotal, paid);
    let mine = data(await shop("GET", `/orders/${order.id}`, { token }));
    assert.deepEqual([mine.items[0].qty, mine.items[0].free, mine.items[0].offer, mine.items[0].total], [QTY, QTY / 2, "Buy 1, get 1 free", paid]);
    // The shop sees the free units; Sidra delivers, Maria collects the cash
    const seen = data(await company("GET", `/api/v1/shop/orders/${order.id}`, { token: sidra }));
    assert.deepEqual([seen.items[0].free, seen.items[0].offer.text.en], [QTY / 2, "Buy 1, get 1 free"]);
    data(await company("POST", `/api/v1/shop/orders/${order.id}/accept`, { token: sidra }));
    data(await company("POST", `/api/v1/shop/orders/${order.id}/assign`, { token: sidra, body: { staffId: MARIA } }));
    const on = data(await company("POST", `/api/v1/team/${MARIA}/login`, { token: sidra, body: { password: "sidra123" } }));
    const maria = data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: on.employeeId, password: "sidra123" } })).accessToken;
    data(await company("POST", `/api/v1/staff/deliveries/${order.id}/picked-up`, { token: maria }));
    const form = new FormData();
    form.set("collected", "true");
    form.append("photos", new Blob([png(640, 480)], { type: "image/png" }), "door.png");
    const res = await fetch(`${PARTNER_API_URL}/api/v1/staff/deliveries/${order.id}/delivered`, { method: "POST", headers: { Authorization: `Bearer ${maria}` }, body: form });
    assert.equal(data({ status: res.status, body: await res.json() }).status, "delivered");
    const receipt = data(await shop("GET", `/orders/${order.id}/receipt`, { token }));
    assert.deepEqual([receipt.items[0].free, receipt.items[0].offer.en, receipt.items[0].total], [QTY / 2, "Buy 1, get 1 free", paid]);
    const html = await fetch(receipt.htmlUrl.startsWith("http") ? receipt.htmlUrl : `${API_URL}${receipt.htmlUrl}`).then((r) => r.text());
    assert.match(html, new RegExp(`${QTY / 2} free`));

    // The reports: sales at the price before the offer, the free units' value as discounts
    const now = await report();
    const d = (k) => r2(now.cards[k].now - before.cards[k].now);
    assert.deepEqual([d("grossSales"), d("discounts"), d("netSales")], [r2(price * QTY), paid, paid]);
    const listed = data(await company("GET", `/api/v1/shop/reports/orders?from=${today()}&to=${today()}&status=delivered&pageSize=100`, { token: sidra })).orders.find((o) => o.id === order.id);
    assert.deepEqual([listed.subtotal, listed.discount], [paid, paid]);

    // Returns give back what the units cost: one now (half the price), the rest later (with the delivery fee): never
    // more than was paid
    const first = data(await shop("POST", `/orders/${order.id}/returns`, { token, body: { reason: "missing", items: [{ productId: dish.id, qty: 1 }] } }), 201);
    const share = r2(paid / QTY);
    assert.deepEqual([first.refund.items, first.refund.deliveryFee, first.refund.total], [share, 0, share]);
    data(await company("POST", `/api/v1/shop/returns/${first.id}/accept`, { token: sidra, body: { restock: [] } }));
    assert.equal(data(await company("POST", `/api/v1/shop/returns/${first.id}/refunded`, { token: sidra, body: {} })).status, "refunded");
    const rest = data(await shop("POST", `/orders/${order.id}/returns`, { token, body: { reason: "missing", items: [{ productId: dish.id, qty: QTY - 1 }] } }), 201);
    assert.deepEqual([rest.refund.items, rest.refund.deliveryFee], [r2(paid - share), order.fee], "the rest of what was paid, and the delivery fee: the whole order is back");
    mine = data(await shop("GET", `/orders/${order.id}`, { token }));
    assert.equal(mine.items[0].returnable, 0);
  });
});

describe("[m10] Cleany Mart's card payments: paid on the payment page at checkout, the shop seeing it once paid, refunds to the card, unpaid orders cancelled after 15 minutes", { skip: !DASHBOARD_API_URL || !process.env.ADMIN_EMAIL }, () => {
  const MARIA = "5a1d0000-0000-4000-8002-000000000001";
  const SIDRA = "5a1d0000-0000-4000-8000-000000000001";
  const shop = (method, path, opts) => call(method, `/api/v1/shop${path}`, opts);
  const BACK = "cleany://shop/orders";
  const r2 = (v) => Math.round(v * 100) / 100;
  let on = false;
  let token, sidra, adminToken, dish, qty, addressId, counted, terms;
  /** Cleany's general reports (Dashboard API): Cleany Shop's orders from yesterday to tomorrow (Qatar days) */
  const qday = (n) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Qatar" });
  const shopCounted = async () => {
    const { placed, delivered, cancelled } = data(await admin("GET", `/api/v1/reports?from=${qday(-1)}&to=${qday(1)}`, { token: adminToken })).shop.current;
    return { placed, delivered, cancelled };
  };
  const stockOf = async (id) => data(await company("GET", `/api/v1/shop/products/${id}`, { token: sidra })).stock;
  const kinds = async () => data(await call("GET", "/api/v1/notifications", { token })).items.map((n) => n.kind);
  const mine = async (id) => data(await shop("GET", `/orders/${id}`, { token }));
  const theirs = (id) => company("GET", `/api/v1/shop/orders/${id}`, { token: sidra });
  /** The stand-in's page (PAYMENTS=test): what it shows, and its buttons (Pay · Fail · Let the 15 minutes pass) */
  const page = async (url) => {
    const res = await fetch(url);
    return { status: res.status, html: await res.text() };
  };
  const press = async (url, outcome) => {
    const res = await fetch(url, { method: "POST", body: new URLSearchParams({ outcome }) });
    return { status: res.status, html: await res.text() };
  };
  /** An order of the dish, to pay by card online */
  const place = async () => {
    data(await shop("POST", "/cart", { token, body: { productId: dish.id, qty, store: "sidra-mart", replace: true } }));
    const day = data(await shop("GET", "/delivery?store=sidra-mart", { token })).days.find((d) => d.slots.some((s) => s.open));
    const body = { delivery: { type: "window", day: day.day, slot: day.slots.find((s) => s.open).id }, addressId, payMethod: "online", store: "sidra-mart", returnUrl: BACK };
    return data(await shop("POST", "/orders", { token, body }), 201);
  };
  /** The job that cancels orders not paid in time, run now by Super Admin (once more if its schedule has it) */
  const unpaidJob = async () => {
    const run = () => admin("POST", "/api/v1/jobs/shop-unpaid-orders", { token: adminToken });
    let res = await run();
    if (res.body.code === "JOB_RUNNING") res = await new Promise((r) => setTimeout(r, 1500)).then(run);
    return data(res);
  };

  after(async () => {
    if (sidra) await company("PATCH", "/api/v1/shop/stores/sidra-mart", { token: sidra, body: { opensAt: "07:00", closesAt: "23:00" } });
    // [m10d] changed Sidra's payout days: back as they were
    if (terms) await admin("PUT", `/api/v1/companies/${SIDRA}/terms`, { token: adminToken, body: { ...terms, reason: "Back as before (tests)" } });
  });

  test("[m10a] waiting for its payment: stock held, unseen by the shop and Cleany's team; failed, paid on a new page; the shop's new order; cancelled, refunded to the card", async (t) => {
    on = data(await call("GET", "/api/v1/app/config")).values.shopPaymentMethods.find((m) => m.key === "online").available;
    if (!on) return t.skip("online payment is off on the App API (test servers: PAYMENTS=test)");
    sidra = await companyLogin("ops@sidra.qa");
    adminToken = data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken;
    data(await company("PATCH", "/api/v1/shop/stores/sidra-mart", { token: sidra, body: { opensAt: null, closesAt: null } }));
    dish = data(await shop("GET", "?store=sidra-mart")).products.find((p) => p.name === "Dishwashing Liquid, Lemon");
    // Enough for Sidra Mart's smallest order (QAR 30)
    qty = Math.ceil(30 / dish.price);
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Card Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    addressId = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", street: "Card St" } }), 201).id;

    const stock = await stockOf(dish.id);
    const placedAt = Date.now();
    let order = await place();
    assert.deepEqual([order.status, order.payment.method, order.payment.status, order.can.pay, order.payment.refundedToCard, order.payment.txn], ["placed", "online", "pending", true, 0, null]);
    assert.ok(Math.abs(new Date(order.payment.payBy).getTime() - placedAt - 15 * 60_000) < 60_000, "15 minutes to pay");
    assert.match(order.payment.url, /\/api\/v1\/shop\/payments\/test\/[0-9a-f-]{36}\?back=cleany/);
    assert.ok(data(await shop("GET", "/orders?active=true", { token })).items.some((o) => o.id === order.id && o.can.pay));
    assert.equal(await stockOf(dish.id), stock - qty, "its stock held");
    assert.ok(!(await kinds()).includes("shop_placed"), "Order placed once it's paid");
    // Neither the shop nor Cleany's team sees it until it's paid
    assert.deepEqual(data(await company("GET", `/api/v1/shop/orders?tab=new&q=${order.ref}`, { token: sidra })).orders, []);
    expectError(await theirs(order.id), 200, "SHOP_ORDER_NOT_FOUND");
    expectError(await admin("GET", `/api/v1/shop/orders/${order.id}`, { token: adminToken }), 400, "SHOP_ORDER_NOT_FOUND");
    assert.deepEqual(data(await admin("GET", `/api/v1/shop/orders?tab=all&q=${order.ref}`, { token: adminToken })).items, []);

    // The stand-in's page: a test, the amount; a changed link refused
    const first = order.payment.url;
    const shown = await page(first);
    assert.equal(shown.status, 200);
    assert.match(shown.html, /TEST PAYMENT: no money is taken/);
    assert.ok(shown.html.includes(`QAR ${order.total.toFixed(2)}`));
    assert.equal((await page(first.replace(/sig=[^&]+/, "sig=changed"))).status, 404);
    // Failed: still waiting; paid again from the order, on a new page
    assert.match((await press(first, "failed")).html, /The payment failed/);
    order = await mine(order.id);
    assert.deepEqual([order.payment.status, order.payment.url, order.can.pay], ["pending", null, true]);
    const again = data(await shop("POST", `/orders/${order.id}/pay`, { token, body: { returnUrl: BACK } }));
    assert.deepEqual([again.amount, again.payBy], [order.total, order.payment.payBy]);
    assert.notEqual(again.url, first);
    assert.equal((await mine(order.id)).payment.url, again.url);
    assert.match((await press(again.url, "paid")).html, /<strong>Paid\.<\/strong>/);
    order = await mine(order.id);
    assert.deepEqual([order.status, order.payment.status, order.can.pay, order.payment.url], ["placed", "paid", false, null]);
    assert.ok(order.payment.paidAt && /^test-/.test(order.payment.txn));
    assert.ok((await kinds()).includes("shop_placed"));
    expectError(await shop("POST", `/orders/${order.id}/pay`, { token, body: {} }), 400, "NOT_PENDING");
    // The same result again changes nothing
    await press(again.url, "paid");
    assert.equal((await mine(order.id)).payment.refundedToCard, 0);

    // The shop sees it now, paid by card (the driver collects nothing)
    assert.ok(data(await company("GET", `/api/v1/shop/orders?tab=new&q=${order.ref}`, { token: sidra })).orders.some((o) => o.id === order.id));
    const seen = data(await theirs(order.id));
    assert.deepEqual([seen.payment.method, seen.payment.status, seen.card.provider, seen.card.ref, seen.card.amount, seen.card.refunded, seen.card.refunds], ["online", "paid", "test", order.payment.txn, order.total, 0, []]);
    // The customer cancels it: the whole amount back to the card, the stock back
    const cancelled = data(await shop("POST", `/orders/${order.id}/cancel`, { token, body: {} }));
    assert.deepEqual([cancelled.status, cancelled.payment.status, cancelled.payment.refundedToCard], ["cancelled", "refunded", order.total]);
    assert.equal(await stockOf(dish.id), stock);
    const card = data(await theirs(order.id)).card;
    assert.deepEqual([card.refunded, card.refunds.map((r) => [r.reason, r.status, r.amount, Boolean(r.ref)])], [order.total, [["cancelled", "done", order.total, true]]]);
    // The customer's payments: with the card payment's reference and when it was paid
    const paid = data(await call("GET", "/api/v1/payments", { token })).items.find((p) => p.shopOrderId === order.id);
    assert.deepEqual(
      [paid.method, paid.amount, paid.txn, paid.paidAt, paid.collectedBy, paid.shopOrder.paymentStatus],
      ["online", order.total, order.payment.txn, order.payment.paidAt, null, "refunded"],
    );
  });

  test("[m10b] not paid in 15 minutes: cancelled by the job, the stock back, the customer told why; paid too late: straight back to the card", async (t) => {
    if (!on) return t.skip("online payment is off on the App API");
    counted = await shopCounted();
    const stock = await stockOf(dish.id);
    let order = await place();
    const url = order.payment.url;
    assert.match((await press(url, "expire")).html, /Time's up \(test\)/);
    expectError(await shop("POST", `/orders/${order.id}/pay`, { token, body: {} }), 400, "PAY_EXPIRED");
    assert.equal((await unpaidJob()).status, "succeeded");
    order = await mine(order.id);
    assert.deepEqual([order.status, order.payment.status, order.can.pay, order.payment.url, order.payment.refundedToCard], ["cancelled", "void", false, null, 0]);
    assert.equal(await stockOf(dish.id), stock, "its stock back");
    const told = data(await call("GET", "/api/v1/notifications", { token })).items.find((n) => n.kind === "shop_cancelled" && n.body.includes(order.ref));
    assert.ok(told && told.body.includes("wasn't paid within 15 minutes"), told?.body);
    expectError(await shop("POST", `/orders/${order.id}/pay`, { token, body: {} }), 400, "PAY_EXPIRED");
    // Its page paid anyway (the gateway's page was still open): the money goes straight back
    assert.match((await press(url, "paid")).html, /Paid, too late/);
    order = await mine(order.id);
    assert.deepEqual([order.payment.status, order.payment.refundedToCard, /^test-/.test(order.payment.txn)], ["void", order.total, true]);
    // The shop never saw it, and Cleany's reports don't count it
    expectError(await theirs(order.id), 200, "SHOP_ORDER_NOT_FOUND");
    assert.deepEqual(await shopCounted(), counted);
    assert.ok(!data(await call("GET", "/api/v1/payments", { token })).items.some((p) => p.shopOrderId === order.id));
  });

  test("[m10c] paid twice (an older page too): the second payment back; delivered, a return refunded to the card; another order rejected by the shop, refunded", async (t) => {
    if (!on) return t.skip("online payment is off on the App API");
    let order = await place();
    const older = order.payment.url;
    const newer = data(await shop("POST", `/orders/${order.id}/pay`, { token, body: {} })).url;
    assert.match((await press(newer, "paid")).html, /<strong>Paid\.<\/strong>/);
    assert.match((await press(older, "paid")).html, /This order was paid already/);
    order = await mine(order.id);
    assert.deepEqual([order.payment.status, order.payment.refundedToCard], ["paid", 0], "the order's money stays paid");
    let card = data(await theirs(order.id)).card;
    assert.deepEqual([card.refunded, card.refunds.map((r) => [r.reason, r.status, r.amount])], [0, [["duplicate", "done", order.total]]]);

    // Sidra delivers it: nothing to collect
    data(await company("POST", `/api/v1/shop/orders/${order.id}/accept`, { token: sidra }));
    data(await company("POST", `/api/v1/shop/orders/${order.id}/assign`, { token: sidra, body: { staffId: MARIA } }));
    const login = data(await company("POST", `/api/v1/team/${MARIA}/login`, { token: sidra, body: { password: "sidra123" } }));
    const maria = data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: login.employeeId, password: "sidra123" } })).accessToken;
    data(await company("POST", `/api/v1/staff/deliveries/${order.id}/picked-up`, { token: maria }));
    const wallet = async () => data(await company("GET", "/api/v1/wallets", { token: sidra }));
    const before = await wallet();
    const was = before.cards ?? { due: 0, coming: 0, orders: 0 };
    const form = new FormData();
    form.append("photos", new Blob([png(640, 480)], { type: "image/png" }), "door.png");
    const res = await fetch(`${PARTNER_API_URL}/api/v1/staff/deliveries/${order.id}/delivered`, { method: "POST", headers: { Authorization: `Bearer ${maria}` }, body: form });
    assert.equal(data({ status: res.status, body: await res.json() }).status, "delivered");
    assert.equal((await mine(order.id)).payment.status, "paid");
    // Part 2a: the card money goes into Sidra's main wallet, payable after its payout days from delivery
    const days = data(await admin("GET", `/api/v1/companies/${SIDRA}`, { token: adminToken })).company.settlementDays;
    const after = await wallet();
    assert.equal(r2(after.main.balance - before.main.balance), order.total);
    assert.deepEqual([after.cards.orders, r2(after.cards.due + after.cards.coming)], [was.orders + 1, r2(was.due + was.coming + order.total)]);
    if (days > 0) assert.ok(after.cards.coming >= order.total && after.cards.nextAt, "not payable yet");
    const history = async (kind) => data(await company("GET", `/api/v1/wallets/history?kind=${kind}&pageSize=10`, { token: sidra })).items;
    const sale = (await history("order_payment")).find((r) => r.shopOrder?.id === order.id);
    assert.deepEqual([sale.amount, sale.method, sale.status, sale.wallet], [order.total, "online", "successful", null]);
    const deliveredAt = new Date(data(await theirs(order.id)).times.delivered).getTime();
    assert.ok(Math.abs(new Date(sale.payableAt).getTime() - deliveredAt - days * 86_400_000) < 5_000, "payable after its payout days");
    // A return: refunded to the card once the shop gives the money back
    const ret = data(await shop("POST", `/orders/${order.id}/returns`, { token, body: { reason: "missing", items: [{ productId: dish.id, qty: 1 }] } }), 201);
    assert.deepEqual([ret.refund.method, ret.refund.total], ["card", dish.price]);
    data(await company("POST", `/api/v1/shop/returns/${ret.id}/accept`, { token: sidra, body: { restock: [] } }));
    assert.equal(data(await company("POST", `/api/v1/shop/returns/${ret.id}/refunded`, { token: sidra, body: {} })).status, "refunded");
    assert.equal((await mine(order.id)).payment.refundedToCard, dish.price);
    card = data(await theirs(order.id)).card;
    assert.deepEqual(card.refunds.map((r) => [r.reason, r.status, r.amount, r.returnId]), [["duplicate", "done", order.total, null], ["return", "done", dish.price, ret.id]]);
    // ... and out of Sidra's wallet (a refund of the order's payment); Cleany's team sees the same figures
    const out = (await history("refund")).find((r) => r.shopOrder?.id === order.id && r.amount < 0);
    assert.deepEqual([out.amount, out.refundOf], [-dish.price, sale.ref]);
    const later = await wallet();
    assert.equal(r2(later.cards.due + later.cards.coming), r2(was.due + was.coming + order.total - dish.price));
    assert.deepEqual(data(await admin("GET", `/api/v1/companies/${SIDRA}`, { token: adminToken })).wallets.cards, later.cards);

    // Another one, paid; the shop rejects it: the whole amount back to the card
    const other = await place();
    await press(other.payment.url, "paid");
    const rejected = data(await company("POST", `/api/v1/shop/orders/${other.id}/reject`, { token: sidra, body: { reason: "Out of stock" } }));
    assert.deepEqual([rejected.status, rejected.payment.status], ["cancelled", "refunded"]);
    assert.equal((await mine(other.id)).payment.refundedToCard, other.total);
    // Cleany's reports count both, once paid: one delivered, one cancelled
    assert.deepEqual(await shopCounted(), { placed: counted.placed + 2, delivered: counted.delivered + 1, cancelled: counted.cancelled + 1 });
  });

  test("[m10d] payouts: a card sale payable at once (payout days 0), the shops owed, a payout recorded (its limits), out of the wallet, in its history with a receipt, the company told", async (t) => {
    if (!on) return t.skip("online payment is off on the App API");
    const page = data(await admin("GET", `/api/v1/companies/${SIDRA}`, { token: adminToken }));
    terms = { commissionPct: page.company.commissionPct, settlementDays: page.company.settlementDays };
    data(await admin("PUT", `/api/v1/companies/${SIDRA}/terms`, { token: adminToken, body: { ...terms, settlementDays: 0, reason: "Card money payable at once (tests)" } }));
    // A card order, paid and delivered by Maria
    const order = await place();
    await press(order.payment.url, "paid");
    data(await company("POST", `/api/v1/shop/orders/${order.id}/accept`, { token: sidra }));
    data(await company("POST", `/api/v1/shop/orders/${order.id}/assign`, { token: sidra, body: { staffId: MARIA } }));
    const login = data(await company("POST", `/api/v1/team/${MARIA}/login`, { token: sidra, body: { password: "sidra123" } }));
    const maria = data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: login.employeeId, password: "sidra123" } })).accessToken;
    data(await company("POST", `/api/v1/staff/deliveries/${order.id}/picked-up`, { token: maria }));
    const form = new FormData();
    form.append("photos", new Blob([png(640, 480)], { type: "image/png" }), "door.png");
    const res = await fetch(`${PARTNER_API_URL}/api/v1/staff/deliveries/${order.id}/delivered`, { method: "POST", headers: { Authorization: `Bearer ${maria}` }, body: form });
    assert.equal(data({ status: res.status, body: await res.json() }).status, "delivered");

    // Partners -> Wallets -> Payouts: Sidra owed now
    const list = data(await admin("GET", "/api/v1/payouts", { token: adminToken }));
    const row = list.companies.find((c) => c.company.id === SIDRA);
    assert.ok(row && row.cards.payableNow >= order.total && row.shops.some((x) => x.key === "sidra-mart"), "Sidra is owed its card sale");
    assert.ok(list.totals.owed >= 1 && list.totals.payableNow >= row.cards.payableNow);
    const wallet = async () => data(await company("GET", "/api/v1/wallets", { token: sidra }));
    const before = await wallet();
    assert.deepEqual(before.cards, row.cards);
    // Its limits
    const pay = (body) => admin("POST", "/api/v1/payouts", { token: adminToken, body: { companyId: SIDRA, reference: "E2E-PAYOUT", ...body } });
    expectError(await pay({ amount: r2(row.cards.payableNow + 1) }), 400, "PAYOUT_TOO_MUCH");
    expectError(await pay({ amount: order.total, reference: " " }), 400, "VALIDATION_ERROR");
    expectError(await pay({ amount: order.total, paidOn: qday(2) }), 400, "INVALID_DATE");
    expectError(await pay({ amount: 0 }), 400, "VALIDATION_ERROR");
    expectError(await pay({ amount: 1, companyId: "00000000-0000-4000-8000-000000000000" }), 400, "COMPANY_NOT_FOUND");
    // Recorded: out of the main wallet, payable now down, paid out up
    const reference = `E2E-PAYOUT-${Date.now()}`;
    const done = data(await pay({ amount: order.total, reference, note: "Card sales (tests)" }));
    assert.deepEqual([done.payout.amount, done.payout.reference, done.payout.paidOn, done.payout.company.id, Boolean(done.payout.by)], [order.total, reference, qday(0), SIDRA, true]);
    const after = await wallet();
    assert.equal(r2(before.main.balance - after.main.balance), order.total);
    assert.deepEqual([after.cards.paidOut, after.cards.payableNow], [r2(before.cards.paidOut + order.total), r2(before.cards.payableNow - order.total)]);
    assert.deepEqual(done.cards, after.cards);
    // In Sidra's wallet history, with its receipt; Sidra is told; its timeline has it
    const out = data(await company("GET", "/api/v1/wallets/history?kind=payout&pageSize=10", { token: sidra })).items.find((r) => r.reference === reference);
    assert.deepEqual([out.amount, out.method, out.paidOn, out.status, out.wallet], [-order.total, "bank_transfer", qday(0), "successful", null]);
    const receipt = await fetch(`${PARTNER_API_URL}/api/v1/wallets/history/${out.id}/receipt`, { headers: { Authorization: `Bearer ${sidra}` } });
    const html = await receipt.text();
    assert.ok(receipt.status === 200 && html.includes(reference) && html.includes("Paid on"), "the payout's receipt");
    // A wallet notice: the dashboard's bell (never the Team app's)
    const bell = await fetch(`${PARTNER_API_URL}/api/v1/notices?limit=20`, { headers: { Authorization: `Bearer ${sidra}`, "X-Client": "dashboard" } });
    const notices = data({ status: bell.status, body: await bell.json() }).notices;
    assert.ok(notices.some((n) => n.kind === "payout_sent" && n.body.includes(reference)), "Sidra is told");
    assert.ok(!data(await company("GET", "/api/v1/notices?limit=20", { token: sidra })).notices.some((n) => n.kind === "payout_sent"), "not in the Team app");
    const { events } = data(await admin("GET", `/api/v1/companies/${SIDRA}/timeline`, { token: adminToken }));
    assert.ok(events.some((e) => e.kind === "payout_sent" && e.data.reference === reference));
    assert.ok(data(await admin("GET", "/api/v1/payouts", { token: adminToken })).recent.some((p) => p.reference === reference && p.amount === order.total));
  });
});

// ---------------------------------------------------------------- running late (after delivery 8)

describe("[l1] Cleany Mart's orders running late (10 minutes past the time the customer was given): the customer and the shop told once, the Late tab, the overview", { skip: !DASHBOARD_API_URL || !process.env.ADMIN_EMAIL || !process.env.DATABASE_URL }, () => {
  const shop = (method, path, opts) => call(method, `/api/v1/shop${path}`, opts);
  // Sidra's driver (the sample data: E1001; password cleany123)
  const MARIA = "5a1d0000-0000-4000-8002-000000000001";
  const S = (id, path = "") => `/api/v1/shop/orders/${id}${path}`;
  const D = (id, path = "") => `/api/v1/staff/deliveries/${id}${path}`;
  // About 4 km from Sidra's branch in Al Sadd (25.2849, 51.4925)
  const HOME = { lat: 25.2867, lng: 51.5333 };
  const placed = [];
  let pool, sidra, adminToken, token, addressId, open;
  /** Time passing for the test's own order: placed `minutes` earlier (in the database: the tests' database is disposable) */
  const earlier = (id, minutes) => pool.query(`UPDATE shop_orders SET created_at = created_at - make_interval(mins => $2) WHERE id = $1`, [id, minutes]);
  /** A Sidra Mart order delivered now, paid in cash (QAR 33: its minimum is 30) */
  const newOrder = async () => {
    const dish = data(await shop("GET", "?store=sidra-mart")).products.find((p) => p.name === "Dishwashing Liquid, Lemon");
    data(await shop("POST", "/cart", { token, body: { productId: dish.id, qty: 3, store: "sidra-mart", replace: true, addressId } }));
    const order = data(await shop("POST", "/orders", { token, body: { delivery: { type: "now" }, addressId, payMethod: "cash", store: "sidra-mart" } }), 201);
    placed.push(order.id);
    return order;
  };
  /** The job, as Super Admin runs it now (Dashboard API) */
  const lateJob = async () => {
    const run = () => admin("POST", "/api/v1/jobs/shop-late-orders", { token: adminToken });
    let res = await run();
    if (res.body.code === "JOB_RUNNING") res = await new Promise((r) => setTimeout(r, 1500)).then(run);
    return data(res);
  };
  /** The customer's running-late notices for an order, in a language */
  const toldCustomer = async (id, lang = "en") => data(await call("GET", "/api/v1/notifications", { token, lang })).items.filter((n) => n.kind === "shop_late" && n.data.shopOrderId === id);
  /** Sidra's, as the Team app lists them (the dashboard's bell shows them too) */
  const toldShop = async (id) => data(await company("GET", "/api/v1/notices?limit=50", { token: sidra })).notices.filter((n) => n.kind === "shop_late" && n.data.shopOrderId === id);
  const lateTab = async () => data(await company("GET", "/api/v1/shop/orders?tab=late&pageSize=50", { token: sidra }));

  before(async () => {
    const { default: pg } = await import("pg");
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
    adminToken = data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken;
    sidra = await companyLogin("ops@sidra.qa");
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Mart Late Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    addressId = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", street: "Late St", building: "9", ...HOME } }), 201).id;
    open = data(await shop("GET", "/stores")).find((s) => s.id === "sidra-mart").open;
  });
  after(async () => {
    // Cleany's team cancels what's still open (its stock back)
    for (const id of placed) await admin("POST", S(id, "/cancel"), { token: adminToken, body: { reason: "E2E: running late" } });
    await pool?.end();
  });

  test("[l1a] still at the shop: not late until 10 minutes past its arrival time; then in the Late tab and the overview, the customer and the shop told once", async (t) => {
    if (!open) return t.skip("Sidra's shop is closed now");
    const order = await newOrder();
    const max = order.delivery.eta.max;
    // 9 minutes past the end of the arrival time it was given: not late yet
    await earlier(order.id, max + 9);
    assert.ok(!(await lateTab()).orders.some((o) => o.id === order.id));
    assert.equal(data(await company("GET", S(order.id), { token: sidra })).late, null);
    // 30 minutes past it: running late, with how late, not told yet
    await earlier(order.id, 21);
    const tab = await lateTab();
    const row = tab.orders.find((o) => o.id === order.id);
    assert.ok(row && row.late.minutes >= 30 && row.late.minutes <= 31 && row.late.toldAt === null, JSON.stringify(row?.late));
    assert.equal(tab.counts.late, tab.total);
    assert.equal(data(await company("GET", "/api/v1/shop/overview", { token: sidra })).needs.orders.late, tab.counts.late, "the overview counts the Late tab's");
    const team = data(await admin("GET", `/api/v1/shop/orders?tab=to_accept&q=${order.ref}`, { token: adminToken })).items.find((o) => o.id === order.id);
    assert.ok(team.late.minutes >= 30, "Cleany's team sees it too");
    // The job: the customer (sorry, still at the shop) and Sidra (how late, where it is) are told
    const run = await lateJob();
    assert.ok(run.status === "succeeded" && run.result.told >= 1, JSON.stringify(run));
    const customer = await toldCustomer(order.id);
    assert.deepEqual(
      [customer.length, customer[0].title, customer[0].body, customer[0].data.screen],
      [1, "Your order is running late", `${order.ref}: sorry for the wait. The shop is still getting it ready; we'll tell you when it's on its way.`, "shop_order"],
    );
    assert.equal((await toldCustomer(order.id, "ar"))[0].title, "طلبك متأخر");
    const notice = await toldShop(order.id);
    assert.equal(notice.length, 1);
    assert.equal(notice[0].title, "Order running late");
    assert.match(notice[0].body, new RegExp(`^${order.ref}: 3[01] minutes past the time the customer was given: it's still waiting to be accepted\\.$`));
    assert.ok((await lateTab()).orders.find((o) => o.id === order.id).late.toldAt, "marked as told");
    // Once only
    assert.equal((await lateJob()).status, "succeeded");
    assert.deepEqual([(await toldCustomer(order.id)).length, (await toldShop(order.id)).length], [1, 1], "told once");
  });

  test("[l1b] on its way: the customer gets the driver's name and the new arrival time, the shop where it is; more than a day late (the jobs were off): only marked", async (t) => {
    if (!open) return t.skip("Sidra's shop is closed now");
    const order = await newOrder();
    data(await company("POST", S(order.id, "/accept"), { token: sidra }));
    data(await company("POST", S(order.id, "/assign"), { token: sidra, body: { staffId: MARIA } }));
    const on = data(await company("POST", `/api/v1/team/${MARIA}/login`, { token: sidra, body: { password: "cleany123" } }));
    const maria = data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: on.employeeId, password: "cleany123" } })).accessToken;
    data(await company("POST", D(order.id, "/picked-up"), { token: maria }));
    data(await company("POST", D(order.id, "/on-the-way"), { token: maria }));
    await earlier(order.id, order.delivery.eta.max + 20);
    // Another one a day and more past its time: marked, nobody told
    const old = await newOrder();
    await earlier(old.id, old.delivery.eta.max + 25 * 60);
    assert.equal((await lateJob()).status, "succeeded");
    const [en] = await toldCustomer(order.id);
    assert.match(en.body, new RegExp(`^${order.ref}: sorry for the wait\\. Maria Santos is on the way, now arriving around \\d{1,2}:\\d{2} (AM|PM)\\.$`));
    const [ar] = await toldCustomer(order.id, "ar");
    assert.match(ar.body, /في الطريق، ويصل نحو \d{1,2}:\d{2} [صم]\.$/);
    const [notice] = await toldShop(order.id);
    assert.match(notice.body, new RegExp(`^${order.ref}: 2[01] minutes past the time the customer was given: Maria Santos is on the way with it\\.$`));
    assert.deepEqual([(await toldCustomer(old.id)).length, (await toldShop(old.id)).length], [0, 0], "a day late: not told");
    const theirs = data(await company("GET", S(old.id), { token: sidra })).late;
    assert.ok(theirs.minutes > 24 * 60 && theirs.toldAt, "marked, so it isn't told later");
  });
});

// ---------------------------------------------------------------- a delivery without its photo (after delivery 8)

describe("[n1] Cleany Mart: a delivery without its photo: the driver asks, the shop or Cleany's team approves or refuses, never delivered by itself", { skip: !DASHBOARD_API_URL || !process.env.ADMIN_EMAIL }, () => {
  const shop = (method, path, opts) => call(method, `/api/v1/shop${path}`, opts);
  // Sidra's driver (the sample data: E1001; password cleany123)
  const MARIA = "5a1d0000-0000-4000-8002-000000000001";
  const S = (id, path = "") => `/api/v1/shop/orders/${id}${path}`;
  const D = (id, path = "") => `/api/v1/staff/deliveries/${id}${path}`;
  // About 4 km from Sidra's branch in Al Sadd (25.2849, 51.4925)
  const HOME = { lat: 25.2867, lng: 51.5333 };
  const placed = [];
  let sidra, maria, adminToken, token, addressId, open;
  /** A Sidra Mart order delivered now, paid in cash (QAR 33: its minimum is 30), accepted and given to Maria */
  const newOrder = async () => {
    const dish = data(await shop("GET", "?store=sidra-mart")).products.find((p) => p.name === "Dishwashing Liquid, Lemon");
    data(await shop("POST", "/cart", { token, body: { productId: dish.id, qty: 3, store: "sidra-mart", replace: true, addressId } }));
    const order = data(await shop("POST", "/orders", { token, body: { delivery: { type: "now" }, addressId, payMethod: "cash", store: "sidra-mart" } }), 201);
    placed.push(order.id);
    data(await company("POST", S(order.id, "/accept"), { token: sidra }));
    data(await company("POST", S(order.id, "/assign"), { token: sidra, body: { staffId: MARIA } }));
    return order;
  };
  const ask = (id, body) => company("POST", D(id, "/no-photo"), { token: maria, body });
  const decide = (id, body) => company("POST", S(id, "/no-photo"), { token: sidra, body });
  /** Maria's notices about an order (the Team app) */
  const mariaTold = async (id) => data(await company("GET", "/api/v1/staff/notices?limit=50", { token: maria })).notices.filter((n) => n.data?.shopOrderId === id).map((n) => n.kind);
  const steps = async (id) => data(await company("GET", S(id), { token: sidra })).events.filter((e) => e.kind === "no_photo").map((e) => [e.status, e.note]);
  /** Maria's delivery photo (multipart) -> the delivery */
  const photo = async (id) => {
    const form = new FormData();
    form.append("photos", new Blob([png(640, 480)], { type: "image/png" }), "door.png");
    const res = await fetch(`${PARTNER_API_URL}${D(id, "/photo")}`, { method: "POST", headers: { Authorization: `Bearer ${maria}` }, body: form });
    return data({ status: res.status, body: await res.json() });
  };

  before(async () => {
    adminToken = data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken;
    sidra = await companyLogin("ops@sidra.qa");
    const on = data(await company("POST", `/api/v1/team/${MARIA}/login`, { token: sidra, body: { password: "cleany123" } }));
    maria = data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: on.employeeId, password: "cleany123" } })).accessToken;
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Mart No Photo Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    addressId = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", street: "Photo St", building: "7", ...HOME } }), 201).id;
    open = data(await shop("GET", "/stores")).find((s) => s.id === "sidra-mart").open;
  });
  after(async () => {
    // Cleany's team cancels what's still open (its stock back)
    for (const id of placed) await admin("POST", S(id, "/cancel"), { token: adminToken, body: { reason: "E2E: no photo" } });
  });

  test("[n1a] asked once, refused with why, asked again, approved by Cleany's team: delivered without the photo", async (t) => {
    if (!open) return t.skip("Sidra's shop is closed now");
    const order = await newOrder();
    expectError(await ask(order.id, { reason: "camera" }), 400, "WRONG_STEP");
    data(await company("POST", D(order.id, "/picked-up"), { token: maria }));
    data(await company("POST", D(order.id, "/on-the-way"), { token: maria }));
    expectError(await company("POST", D(order.id, "/delivered"), { token: maria }), 400, "PHOTO_REQUIRED");
    let d = data(await company("GET", D(order.id), { token: maria }));
    assert.deepEqual([d.can.askNoPhoto, d.can.needsPhoto, d.photoException], [true, true, null]);
    assert.deepEqual(d.noPhotoReasons.map((r) => [r.key, r.noteRequired]), [["camera", false], ["upload", false], ["customer", false], ["other", true]]);
    expectError(await ask(order.id, { reason: "other" }), 400, "VALIDATION_ERROR");
    d = data(await ask(order.id, { reason: "camera", note: "Screen cracked" }));
    assert.deepEqual(
      [d.photoException.status, d.photoException.reasonText.en, d.photoException.note, d.can.askNoPhoto, d.can.needsPhoto],
      ["pending", "The phone's camera isn't working", "Screen cracked", false, true],
    );
    assert.equal(data(await ask(order.id, { reason: "upload" })).photoException.reason, "camera", "sent again while it waits: as it is");
    expectError(await company("POST", D(order.id, "/delivered"), { token: maria }), 400, "PHOTO_REQUIRED");
    // The shop: told (its bell and the Team app), the order's request, its row, the overview
    const bell = data(await company("GET", "/api/v1/notices?limit=50", { token: sidra })).notices.find((n) => n.kind === "shop_no_photo" && n.data.shopOrderId === order.id);
    assert.equal(bell?.body, `${order.ref}: Maria Santos can't take the delivery photo (the phone's camera isn't working: Screen cracked). Approve delivering it without the photo, or refuse.`);
    let o = data(await company("GET", S(order.id), { token: sidra }));
    assert.deepEqual([o.photoException.status, o.photoException.driver.name, o.can.decideNoPhoto], ["pending", "Maria Santos", true]);
    assert.equal(data(await company("GET", "/api/v1/shop/orders?tab=out&pageSize=50", { token: sidra })).orders.find((r) => r.id === order.id)?.noPhoto, "pending");
    assert.ok(data(await company("GET", "/api/v1/shop/overview", { token: sidra })).needs.orders.noPhoto >= 1);
    // Refused, with why (Maria is told); the same sent twice is as it is; nothing else waits
    expectError(await decide(order.id, { decision: "refuse" }), 400, "VALIDATION_ERROR");
    o = data(await decide(order.id, { decision: "refuse", note: "Use the shop's phone" }));
    assert.deepEqual([o.photoException.status, o.photoException.decisionNote, o.photoException.decidedBy.type, o.can.decideNoPhoto], ["refused", "Use the shop's phone", "shop", false]);
    assert.equal(data(await decide(order.id, { decision: "refuse", note: "Again" })).photoException.decisionNote, "Use the shop's phone", "sent twice: as it is");
    expectError(await decide(order.id, { decision: "approve" }), 400, "NO_PHOTO_NOT_ASKED");
    assert.ok((await mariaTold(order.id)).includes("delivery_no_photo_refused"));
    // Asked again: Cleany's team approves it; Maria is told and delivers it without the photo
    assert.equal(data(await ask(order.id, { reason: "customer" })).photoException.status, "pending");
    const team = data(await admin("POST", S(order.id, "/no-photo"), { token: adminToken, body: { decision: "approve" } }));
    assert.deepEqual([team.photoException.status, team.photoException.decidedBy.type, team.canDecideNoPhoto, team.noPhoto], ["approved", "cleany", false, "approved"]);
    assert.ok((await mariaTold(order.id)).includes("delivery_no_photo_approved"));
    d = data(await company("GET", D(order.id), { token: maria }));
    assert.deepEqual([d.can.needsPhoto, d.can.askNoPhoto], [false, false]);
    d = data(await company("POST", D(order.id, "/delivered"), { token: maria }));
    assert.deepEqual([d.status, d.deliveryPhotos.length], ["delivered", 0]);
    assert.equal(data(await company("GET", S(order.id), { token: sidra })).photoException.status, "approved");
    assert.deepEqual(await steps(order.id), [["asked", "camera: Screen cracked"], ["refused", "Use the shop's phone"], ["asked", "customer"], ["approved", null]]);
  });

  test("[n1b] an approval and a photo count for their delivery attempt only; a photo taken ends a request still waiting", async (t) => {
    if (!open) return t.skip("Sidra's shop is closed now");
    const order = await newOrder();
    data(await company("POST", D(order.id, "/picked-up"), { token: maria }));
    data(await ask(order.id, { reason: "upload" }));
    assert.equal(data(await decide(order.id, { decision: "approve", note: "OK this time" })).photoException.status, "approved");
    // A photo taken too, then the delivery fails: back at the shop, the approval and the photo end with that attempt
    assert.equal((await photo(order.id)).can.needsPhoto, false);
    data(await company("POST", D(order.id, "/failed"), { token: maria, body: { reason: "no_answer" } }));
    const o = data(await company("GET", S(order.id), { token: sidra }));
    assert.deepEqual([o.stage, o.photoException, o.noPhoto], ["failed", null, null]);
    data(await company("POST", S(order.id, "/assign"), { token: sidra, body: { staffId: MARIA } }));
    let d = data(await company("POST", D(order.id, "/picked-up"), { token: maria }));
    assert.deepEqual([d.deliveryPhotos.length, d.can.needsPhoto, d.can.askNoPhoto], [1, true, true], "the earlier attempt's photo is kept, but doesn't count");
    expectError(await company("POST", D(order.id, "/delivered"), { token: maria }), 400, "PHOTO_REQUIRED");
    // Asked again, then the photo after all: the request ends, nothing to decide, delivered with it
    data(await ask(order.id, { reason: "camera" }));
    d = await photo(order.id);
    assert.deepEqual([d.photoException.status, d.can.needsPhoto, d.can.askNoPhoto], ["withdrawn", false, false]);
    expectError(await decide(order.id, { decision: "approve" }), 400, "NO_PHOTO_NOT_ASKED");
    assert.equal(data(await company("POST", D(order.id, "/delivered"), { token: maria })).status, "delivered");
    assert.deepEqual(await steps(order.id), [["asked", "upload"], ["approved", "OK this time"], ["asked", "camera"], ["withdrawn", "photo"]]);
  });
});

// ---------------------------------------------------------------- complaints about a shop order (after delivery 8)

describe("[c1] Cleany Mart: a complaint about a shop order (Help & Support): Cleany's team answers it; its shop is told and reads it on the order", { skip: !DASHBOARD_API_URL || !process.env.ADMIN_EMAIL }, () => {
  const DESCRIPTION = "The bottle arrived broken and leaked on the floor.";
  let token, cleany, adminToken, order;
  const theirs = async () => data(await company("GET", `/api/v1/shop/orders/${order.id}`, { token: cleany }));

  before(async () => {
    adminToken = data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken;
    cleany = await companyLogin("ops@cleany.qa");
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Shop Complaint", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    // A Cleany Shop order (Cleany's own company runs Cleany's shop)
    const product = data(await call("GET", "/api/v1/shop?q=Microfiber")).products[0];
    data(await call("POST", "/api/v1/shop/cart", { token, body: { productId: product.id, qty: 1 } }));
    const address = data(await call("POST", "/api/v1/addresses", { token, body: { area: "al_sadd", street: "Complaint St" } }), 201);
    order = data(await call("POST", "/api/v1/shop/orders", { token, body: { delivery: { type: "standard" }, addressId: address.id, payMethod: "cash" } }), 201);
  });
  after(async () => {
    if (order) await call("POST", `/api/v1/shop/orders/${order.id}/cancel`, { token, body: {} });
  });

  test("[c1a] the customer picks the order; its shop is told and reads it with its photo; Cleany's replies and statuses show, never the internal notes", async () => {
    assert.deepEqual(
      data(await call("GET", "/api/v1/support")).requestTypes.find((x) => x.key === "shop_order"),
      { key: "shop_order", name: "A shop order", icon: "bag", aboutBooking: false, aboutShopOrder: true },
    );
    const ask = (body) => call("POST", "/api/v1/support-requests", { token, body });
    expectError(await ask({ type: "shop_order", description: DESCRIPTION }), 400, "VALIDATION_ERROR");
    expectError(await ask({ type: "shop_order", description: DESCRIPTION, shopOrderId: "00000000-0000-4000-8000-000000000000" }), 400, "SHOP_ORDER_NOT_FOUND");
    const form = new FormData();
    for (const [k, v] of Object.entries({ type: "shop_order", description: DESCRIPTION, shopOrderId: order.id })) form.set(k, v);
    form.append("photos", new Blob([png(400, 300)], { type: "image/png" }), "broken.png");
    const res = await fetch(`${API_URL}/api/v1/support-requests`, { method: "POST", headers: { ...DEVICE, Authorization: `Bearer ${token}` }, body: form });
    const sr = data({ status: res.status, body: await res.json() }, 201);
    assert.deepEqual([sr.type, sr.shopOrder.id, sr.shopOrder.ref, sr.shopOrder.store.id, sr.booking, sr.photos.length], ["shop_order", order.id, order.ref, "cleany", null, 1]);
    // Its shop's company: told (its bell and the Team app), the complaint on the order with its photo, the row's state
    const bell = data(await company("GET", "/api/v1/notices?limit=50", { token: cleany })).notices.find((n) => n.kind === "shop_complaint" && n.data.shopOrderId === order.id);
    assert.equal(bell?.body, `${order.ref}: the customer wrote to Cleany (A shop order: “${DESCRIPTION}”). Cleany's team answers it; read it on the order.`);
    let c = (await theirs()).complaints[0];
    assert.deepEqual([c.ref, c.type.key, c.type.name.en, c.status, c.description, c.photos.length, c.messages], [sr.ref, "shop_order", "A shop order", "open", DESCRIPTION, 1, []]);
    const photo = await fetch(`${PARTNER_API_URL}${c.photos[0].url}`, { headers: { Authorization: `Bearer ${cleany}` } });
    assert.deepEqual([photo.status, photo.headers.get("content-type")], [200, "image/webp"]);
    const other = await fetch(`${PARTNER_API_URL}${c.photos[0].url}`, { headers: { Authorization: `Bearer ${await companyLogin("ops@sidra.qa")}` } });
    assert.equal((await other.json()).code, "SHOP_ORDER_NOT_FOUND", "another company's login");
    const row = async () => data(await company("GET", `/api/v1/shop/orders?tab=new&q=${order.ref}`, { token: cleany })).orders.find((x) => x.id === order.id);
    assert.equal((await row()).complaint, "open");
    // Cleany's team: the request with its order; an internal note, a reply (in review), the customer's answer, resolved
    const found = data(await admin("GET", `/api/v1/support-requests?status=all&q=${order.ref}`, { token: adminToken })).items;
    assert.deepEqual(found.map((x) => [x.ref, x.shopOrder?.ref, x.shopOrder?.store.key]), [[sr.ref, order.ref, "cleany"]]);
    const act = (body) => admin("POST", `/api/v1/support-requests/${sr.id}/messages`, { token: adminToken, body });
    data(await act({ body: "Internal: check the warehouse first", internal: true }));
    data(await act({ body: "Sorry! A new one goes out tomorrow.", status: "in_review" }));
    data(await call("POST", `/api/v1/support-requests/${sr.id}/messages`, { token, body: { body: "Thank you" } }));
    data(await act({ status: "resolved", resolution: "explained" }));
    c = (await theirs()).complaints[0];
    assert.deepEqual([c.status, c.resolution?.key, c.resolution?.name.en], ["resolved", "explained", "Answered"]);
    assert.deepEqual(
      c.messages.map((m) => [m.kind, m.from, m.body ?? m.status]),
      [["message", "cleany", "Sorry! A new one goes out tomorrow."], ["status", "cleany", "in_review"], ["message", "customer", "Thank you"], ["status", "cleany", "resolved"]],
    );
    assert.ok(!JSON.stringify(c).includes("Internal: check the warehouse"), "never the team's internal notes");
    assert.equal((await row()).complaint, "resolved");
  });
});

// ---------------------------------------------------------------- the shop's notices by email (after delivery 8)

describe("[e1] Cleany Mart: a shop's notices by email, to the logins whose role covers them (by branch), each login's choice", { skip: !DASHBOARD_API_URL || !process.env.ADMIN_EMAIL || !process.env.DATABASE_URL }, () => {
  // The Dashboard API's emails come here (run it with MAIL_CATCHER_URL=http://127.0.0.1:<TEST_MAIL_PORT>/mail)
  const MAIL_PORT = Number(process.env.TEST_MAIL_PORT) || 4299;
  const inbox = [];
  const shop = (method, path, opts) => call(method, `/api/v1/shop${path}`, opts);
  const placed = [];
  const made = [];
  const stamp = Date.now();
  const L = {};
  let catcher, pool, adminToken, token, addressId, sidra, desk, BRANCH;
  /** A Sidra login made for the test (its password: Sidra owner's, cleany123) */
  const login = async (name, role, { branches = [], lang = "en" } = {}) => {
    const { rows } = await pool.query(
      `INSERT INTO company_users (company_id, email, name, role, status, lang, branch_ids, password_hash)
       SELECT company_id, $1, $2, $3, 'active', $4, $5::uuid[], password_hash FROM company_users WHERE email = 'ops@sidra.qa' RETURNING id, email`,
      [`e2e-e1-${name}-${stamp}@example.qa`, `E1 ${name}`, role, lang, branches],
    );
    made.push(rows[0].id);
    return rows[0];
  };
  /** The job, as Super Admin runs it now (Dashboard API) */
  const emailJob = async () => {
    const run = () => admin("POST", "/api/v1/jobs/shop-emails", { token: adminToken });
    let res = await run();
    if (res.body.code === "JOB_RUNNING") res = await new Promise((r) => setTimeout(r, 1500)).then(run);
    const done = data(res);
    assert.equal(done.status, "succeeded", JSON.stringify(done));
    return done;
  };
  const to = (mails) => mails.map((m) => m.to);
  /** The emails about an order that open it on a tab (each login's in its own language: the link tells them apart) */
  const opening = (order, tab) => inbox.filter((m) => m.subject.endsWith(`· ${order.ref}`) && m.text.includes(`/company/shop-orders?tab=${tab}&order=${order.id}`));
  const newOrder = async () => {
    const dish = data(await shop("GET", "?store=sidra-mart")).products.find((p) => p.name === "Dishwashing Liquid, Lemon");
    data(await shop("POST", "/cart", { token, body: { productId: dish.id, qty: 3, store: "sidra-mart", replace: true } }));
    const order = data(await shop("POST", "/orders", { token, body: { delivery: { type: "standard" }, addressId, payMethod: "cash", store: "sidra-mart" } }), 201);
    placed.push(order.id);
    return order;
  };
  const emails = (tok, lang) => company("GET", "/api/v1/me/emails", { token: tok, lang });
  const setEmail = (tok, key, enabled, lang) => company("PATCH", "/api/v1/me/emails", { token: tok, body: { key, enabled }, lang });

  before(async () => {
    catcher = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        inbox.push(JSON.parse(raw));
        res.writeHead(200, { "Content-Type": "application/json" }).end("{}");
      });
    });
    await new Promise((resolve) => catcher.listen(MAIL_PORT, "127.0.0.1", resolve));
    const { default: pg } = await import("pg");
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
    adminToken = data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken;
    [sidra, desk] = [await companyLogin("ops@sidra.qa"), await companyLogin("desk@sidra.qa")];
    BRANCH = (await pool.query(`SELECT id FROM shop_branches WHERE store_key = 'sidra-mart' AND is_main AND deleted_at IS NULL`)).rows[0].id;
    // Every branch's orders; its branch (in Arabic); another branch; products and stock; the wallet and reports
    L.orders = await login("orders", "orders");
    L.mine = await login("branch", "branch_manager", { branches: [BRANCH], lang: "ar" });
    L.other = await login("other-branch", "branch_manager", { branches: [randomUUID()] });
    L.products = await login("products", "products");
    L.accounts = await login("accounts", "accounts");
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Mart Email Customer", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    addressId = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", street: "Email St", building: "4" } }), 201).id;
    // The notices other tests left waiting aren't this test's to email
    await pool.query(`UPDATE company_notices SET email_status = 'skipped' WHERE email_status IS NULL`);
  });
  after(async () => {
    for (const id of placed) await admin("POST", `/api/v1/shop/orders/${id}/cancel`, { token: adminToken, body: { reason: "E2E: emails" } });
    await pool?.query(`UPDATE company_users SET status = 'removed' WHERE id = ANY($1::uuid[])`, [made]);
    await pool?.query(`UPDATE company_users SET email_off = '{}' WHERE email = 'desk@sidra.qa'`);
    await pool?.end();
    catcher?.close();
  });

  test("[e1a] a new order: the shop orders' logins (every branch, or its branch), each in its language, once; not products, accounts or another branch's", async () => {
    const order = await newOrder();
    await emailJob();
    const got = inbox.filter((m) => m.subject.endsWith(`· ${order.ref}`));
    for (const e of ["ops@sidra.qa", "desk@sidra.qa", L.orders.email, L.mine.email]) assert.ok(to(got).includes(e), e);
    for (const e of [L.products.email, L.accounts.email, L.other.email]) assert.ok(!to(got).includes(e), e);
    assert.equal(new Set(to(got)).size, got.length, "one email each");
    const en = got.find((m) => m.to === "ops@sidra.qa");
    assert.equal(en.subject, `New shop order · ${order.ref}`);
    assert.ok(en.text.startsWith(`New shop order\n\n${order.ref}: accept it and choose who delivers it.\n\nOpen the order: `), en.text);
    assert.ok(en.text.includes(`/en/company/shop-orders?tab=new&order=${order.id}`) && en.text.includes("Email notices"), en.text);
    const ar = got.find((m) => m.to === L.mine.email);
    assert.equal(ar.subject, `طلب جديد من المتجر · ${order.ref}`);
    assert.ok(ar.text.includes(`افتح الطلب: `) && ar.text.includes(`/ar/company/shop-orders?tab=new&order=${order.id}`) && !ar.text.includes("Open the order"), ar.text);
    // Once: the next run sends nothing more for it
    await emailJob();
    assert.equal(inbox.filter((m) => m.subject.endsWith(`· ${order.ref}`)).length, got.length);
  });

  test("[e1b] Email notices: the role's kinds, each login's choice; a manager who turned new orders off still gets cancellations", async () => {
    const keys = (r) => data(r).items.map((i) => [i.key, i.area, i.enabled]);
    assert.deepEqual(keys(await emails(sidra)), [
      ["shop_new", "shopOrders", true],
      ["shop_cancelled", "shopOrders", true],
      ["shop_late", "shopOrders", true],
      ["shop_complaint", "shopOrders", true],
      ["shop_return_new", "shopOrders", true],
      ["shop_low_stock", "stock", true],
    ]);
    assert.equal(data(await emails(sidra)).email, "ops@sidra.qa");
    assert.deepEqual(keys(await emails(await companyLogin(L.products.email))), [["shop_low_stock", "stock", true]]);
    const accounts = await companyLogin(L.accounts.email);
    assert.deepEqual(data(await emails(accounts)).items, [], "the accounts role gets none");
    expectError(await setEmail(accounts, "shop_new", false), 400, "NOT_ALLOWED");
    expectError(await setEmail(desk, "shop_moved", false), 400, "VALIDATION_ERROR");
    // Cleany's own company: its orders' kinds, not low stock (its shop's stock is kept in Cleany's dashboard)
    assert.ok(!data(await emails(await companyLogin("ops@cleany.qa"))).items.some((i) => i.key === "shop_low_stock"));
    // The manager turns new orders off (in Arabic: the words in Arabic)
    const off = data(await setEmail(desk, "shop_new", false, "ar"));
    assert.deepEqual(off.items[0], { key: "shop_new", area: "shopOrders", title: "الطلبات الجديدة", description: "قدّم عميل طلبًا: اقبله واختر من يوصله.", enabled: false });
    const order = await newOrder();
    await emailJob();
    const got = to(opening(order, "new"));
    assert.ok(got.includes("ops@sidra.qa") && !got.includes("desk@sidra.qa"), "turned off: not emailed");
    // The customer cancels it: the cancellation goes to both, opening the order in Done
    data(await shop("POST", `/orders/${order.id}/cancel`, { token, body: {} }));
    await emailJob();
    const cancelled = opening(order, "past");
    for (const e of ["ops@sidra.qa", "desk@sidra.qa", L.orders.email, L.mine.email]) assert.ok(to(cancelled).includes(e), `${e}: ${JSON.stringify(to(cancelled))}`);
    assert.equal(cancelled.find((m) => m.to === "ops@sidra.qa").subject, `Shop order cancelled · ${order.ref}`);
    assert.equal(data(await setEmail(desk, "shop_new", true)).items[0].enabled, true);
  });

  test("[e1c] low stock: the products and stock logins (a branch manager of the branch whose stock changed), never the orders or accounts logins", async () => {
    const { rows } = await pool.query(
      `SELECT p.id, p.name_en, p.stock, p.low_stock FROM shop_products p JOIN shop_branch_stock bs ON bs.product_id = p.id AND bs.branch_id = $1
        WHERE p.store_key = 'sidra-mart' AND p.deleted_at IS NULL AND p.is_active AND p.low_stock > 0 AND p.stock > p.low_stock
          AND bs.stock >= p.stock - p.low_stock AND p.name_en <> 'Dishwashing Liquid, Lemon'
        ORDER BY p.stock DESC LIMIT 1`,
      [BRANCH],
    );
    const p = rows[0];
    assert.ok(p, "a Sidra Mart product with stock to take out");
    const qty = p.stock - p.low_stock;
    const move = (reason) => company("POST", `/api/v1/shop/products/${p.id}/stock`, { token: sidra, body: { reason, qty, note: "E2E: emails", branch: BRANCH } });
    data(await move("damaged"));
    try {
      const notice = data(await company("GET", "/api/v1/notices?limit=30", { token: sidra })).notices.find((n) => n.kind === "shop_low_stock" && n.data.productId === p.id);
      assert.equal(notice?.data.branchId, BRANCH, "the branch whose stock change made it low");
      const from = inbox.length;
      await emailJob();
      const got = inbox.slice(from).filter((m) => m.text.includes("/company/shop?stock=low"));
      assert.equal(got.find((m) => m.to === "ops@sidra.qa")?.subject, `Running low · ${p.name_en}: ${p.low_stock} left.`);
      assert.ok(got.find((m) => m.to === L.mine.email)?.subject.startsWith("المخزون منخفض · "), "in Arabic for an Arabic login");
      for (const e of ["ops@sidra.qa", "desk@sidra.qa", L.products.email, L.mine.email]) assert.ok(to(got).includes(e), e);
      for (const e of [L.orders.email, L.accounts.email, L.other.email]) assert.ok(!to(got).includes(e), e);
      assert.ok(got.find((m) => m.to === L.products.email).text.includes("Open Products & stock: ") && got[0].text.includes("/company/shop?stock=low"), got[0].text);
    } finally {
      data(await move("received"));
    }
  });
});

// ---------------------------------------------------------------- large orders' extra preparation time (after delivery 8)

describe("[x1] Cleany Mart: a branch's extra preparation time for large orders: a delivery now's arrival time adds it and the customer is told why", { skip: !process.env.DATABASE_URL }, () => {
  const shop = (method, path, opts) => call(method, `/api/v1/shop${path}`, opts);
  // About 4 km from Sidra's branch in Al Sadd (25.2849, 51.4925)
  const HOME = { lat: 25.2867, lng: 51.5333 };
  const placed = [];
  let pool, sidra, token, addressId, BRANCH, dish;
  const rule = (largeOrder) => company("PATCH", `/api/v1/shop/branches/${BRANCH}`, { token: sidra, body: { largeOrder } });
  const basket = async (qty, lang) => data(await shop("POST", "/cart", { token, lang, body: { productId: dish.id, qty, store: "sidra-mart", replace: true, addressId } }));

  before(async () => {
    const { default: pg } = await import("pg");
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
    sidra = await companyLogin("ops@sidra.qa");
    BRANCH = (await pool.query(`SELECT id FROM shop_branches WHERE store_key = 'sidra-mart' AND is_main AND deleted_at IS NULL`)).rows[0].id;
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Mart Large Order", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    addressId = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", street: "Large St", building: "7", ...HOME } }), 201).id;
    dish = data(await shop("GET", "?store=sidra-mart")).products.find((p) => p.name === "Dishwashing Liquid, Lemon");
  });
  after(async () => {
    if (BRANCH) await rule(null);
    for (const id of placed) await call("POST", `/api/v1/shop/orders/${id}/cancel`, { token, body: {} });
    await pool?.end();
  });

  test("[x1a] from 4 items, 20 more minutes: the cart, delivery now and the order keep it; 3 items and the shops list don't; the change log records it", async () => {
    // The branch's rule (the company dashboard's branch form; Cleany's team the same in its dashboard)
    expectError(await rule({ fromItems: 1, extraMinutes: 20 }), 400, "VALIDATION_ERROR");
    expectError(await rule({ fromItems: 4, extraMinutes: 300 }), 400, "VALIDATION_ERROR");
    assert.deepEqual(data(await rule({ fromItems: 4, extraMinutes: 20 })).largeOrder, { fromItems: 4, extraMinutes: 20 });
    const branches = data(await company("GET", "/api/v1/shop/branches?store=sidra-mart", { token: sidra }));
    assert.deepEqual(branches.find((b) => b.id === BRANCH).largeOrder, { fromItems: 4, extraMinutes: 20 });
    // 3 items: not a large order
    const small = await basket(3);
    assert.ok(small.eta && small.eta.max === small.eta.min + 15, JSON.stringify(small.eta));
    assert.equal(small.largeOrder, null);
    // 4 items: 20 more minutes, with why
    const large = await basket(4);
    assert.deepEqual(large.eta, { min: small.eta.min + 20, max: small.eta.max + 20 });
    assert.deepEqual(large.largeOrder, { fromItems: 4, extraMinutes: 20, text: "A large order (4 items or more): 20 more minutes to get it ready." });
    const ar = data(await shop("GET", `/cart?addressId=${addressId}`, { token, lang: "ar" }));
    assert.equal(ar.largeOrder.text, "طلب كبير (4 قطع أو أكثر): 20 دقيقة إضافية لتجهيزه.");
    // Checkout's delivery now: the caller's basket
    const now = data(await shop("GET", `/delivery?store=sidra-mart&addressId=${addressId}`, { token })).now;
    assert.deepEqual([now.eta, now.largeOrder?.extraMinutes], [large.eta, 20]);
    assert.equal(data(await shop("GET", `/delivery?store=sidra-mart&lat=${HOME.lat}&lng=${HOME.lng}`)).now.largeOrder, null, "a guest without a basket: not a large order");
    // The shops list keeps the branch's own time
    assert.deepEqual(data(await shop("GET", `/stores?addressId=${addressId}`, { token })).find((s) => s.id === "sidra-mart").eta, small.eta);
    // The order delivered now keeps the longer time (the shop must be open)
    if (now.available) {
      const order = data(await shop("POST", "/orders", { token, body: { delivery: { type: "now" }, addressId, payMethod: "cash", store: "sidra-mart" } }), 201);
      placed.push(order.id);
      assert.deepEqual(order.delivery.eta, large.eta);
    }
    // The change log: the company's change, each field before and after
    const log = data(await company("GET", "/api/v1/change-log?area=branches&pageSize=5", { token: sidra })).items.find((i) => i.changes.some((c) => c.field === "largeFromItems"));
    assert.deepEqual(
      log.changes.filter((c) => c.field.startsWith("large")).map((c) => [c.field, c.before, c.after]),
      [
        ["largeFromItems", null, 4],
        ["largeExtraMinutes", null, 20],
      ],
    );
  });
});

// ---------------------------------------------------------------- a driver's photo (after delivery 8)

describe("[p1] Cleany Mart: a driver's photo: the company sets it; its orders and driver lists show it, the customer while the delivery is under way, the driver in the Team app", { skip: !DASHBOARD_API_URL || !process.env.ADMIN_EMAIL }, () => {
  const shop = (method, path, opts) => call(method, `/api/v1/shop${path}`, opts);
  // Sidra's driver (the sample data: E1001; password cleany123)
  const MARIA = "5a1d0000-0000-4000-8002-000000000001";
  const S = (id, path = "") => `/api/v1/shop/orders/${id}${path}`;
  const D = (id, path = "") => `/api/v1/staff/deliveries/${id}${path}`;
  // About 4 km from Sidra's branch in Al Sadd (25.2849, 51.4925)
  const HOME = { lat: 25.2867, lng: 51.5333 };
  const placed = [];
  let sidra, maria, adminToken, token, addressId, open;
  /** The company sets a member's photo (multipart `photo`; none: no file) */
  const setPhoto = async (id, file, name = "maria.png", type = "image/png") => {
    const form = new FormData();
    if (file) form.append("photo", new Blob([file], { type }), name);
    const res = await fetch(`${PARTNER_API_URL}/api/v1/team/${id}/driver/photo`, { method: "POST", headers: { Authorization: `Bearer ${sidra}` }, body: form });
    return { status: res.status, body: await res.json() };
  };
  /** A file from an API: its status, type and bytes (a refusal: its JSON) */
  const image = async (base, path, auth) => {
    const res = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${auth}`, ...DEVICE } });
    const type = res.headers.get("content-type") ?? "";
    const body = Buffer.from(await res.arrayBuffer());
    return { status: res.status, type, body, json: type.includes("json") ? JSON.parse(body.toString()) : null };
  };
  /** Sidra's change log: Maria's entries, newest first */
  const mariaLog = async () => data(await company("GET", "/api/v1/change-log?area=team&pageSize=20", { token: sidra })).items.filter((i) => i.entity?.id === MARIA);

  before(async () => {
    adminToken = data(await admin("POST", "/api/v1/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).accessToken;
    sidra = await companyLogin("ops@sidra.qa");
    const on = data(await company("POST", `/api/v1/team/${MARIA}/login`, { token: sidra, body: { password: "cleany123" } }));
    maria = data(await company("POST", "/api/v1/staff/auth/login", { body: { employeeId: on.employeeId, password: "cleany123" } })).accessToken;
    const phone = uniquePhone();
    const legal = { terms: data(await call("GET", "/api/v1/legal/terms")).version, privacy: data(await call("GET", "/api/v1/legal/privacy")).version };
    data(await call("POST", "/api/v1/auth/register", { body: { name: "Mart Driver Photo", phone, password: PASSWORD, acceptedLegal: legal } }));
    token = data(await call("POST", "/api/v1/auth/register/verify", { body: { phone, code: await codeSentTo(phone) } }), 201).accessToken;
    addressId = data(await call("POST", "/api/v1/addresses", { token, body: { label: "Home", area: "al_sadd", street: "Photo St", building: "9", ...HOME } }), 201).id;
    open = data(await shop("GET", "/stores")).find((s) => s.id === "sidra-mart").open;
  });
  after(async () => {
    for (const id of placed) await admin("POST", S(id, "/cancel"), { token: adminToken, body: { reason: "E2E: driver photo" } });
    // Maria back without a photo, as the sample data has her
    if (sidra) await company("DELETE", `/api/v1/team/${MARIA}/driver/photo`, { token: sidra });
  });

  test("[p1a] set by the company (a driver's, a picture), a square WebP read back by the company and by the driver in the Team app; a new one replaces it; the change log records it", async () => {
    const team = data(await company("GET", "/api/v1/team", { token: sidra })).members;
    const other = team.find((m) => !m.driver?.isDriver && m.status === "active");
    if (other) expectError(await setPhoto(other.id, png(300, 300)), 400, "NOT_A_DRIVER");
    expectError(await setPhoto(MARIA, null), 400, "FILE_REQUIRED");
    expectError(await setPhoto(MARIA, Buffer.from("not a picture"), "note.png"), 400, "FILE_NOT_IMAGE");
    const first = data(await setPhoto(MARIA, png(800, 600)));
    assert.match(first.driver.photo.url, new RegExp(`^/api/v1/team/${MARIA}/driver/photo\\?v=[0-9a-f-]{36}$`));
    const got = await image(PARTNER_API_URL, first.driver.photo.url, sidra);
    assert.deepEqual([got.status, got.type], [200, "image/webp"]);
    const sharp = (await import("sharp")).default;
    const meta = await sharp(got.body).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ["webp", 512, 512]);
    // A new one replaces it: a new address, in the team list too
    const second = data(await setPhoto(MARIA, png(400, 400)));
    assert.notEqual(second.driver.photo.url, first.driver.photo.url);
    assert.equal(data(await company("GET", "/api/v1/team", { token: sidra })).members.find((m) => m.id === MARIA).driver.photo.url, second.driver.photo.url);
    // The driver in the Team app
    const me = data(await company("GET", "/api/v1/staff/me", { token: maria }));
    assert.match(me.driver.photo.url, /^\/api\/v1\/staff\/me\/photo\?v=[0-9a-f-]{36}$/);
    const own = await image(PARTNER_API_URL, me.driver.photo.url, maria);
    assert.deepEqual([own.status, own.type], [200, "image/webp"]);
    // The change log: twice, by the login
    const log = (await mariaLog()).filter((i) => i.action === "staff.photo");
    assert.ok(log.length >= 2, JSON.stringify(log));
    assert.deepEqual([log[0].actionText.en, log[0].actionText.ar], ["Changed a team member's photo", "غيّر صورة عضو في الفريق"]);
  });

  test("[p1b] the shop's driver choice and order show it; the customer gets it only while the delivery is under way", async (t) => {
    if (!open) return t.skip("Sidra's shop is closed now");
    const url = data(await setPhoto(MARIA, png(500, 500))).driver.photo.url;
    const dish = data(await shop("GET", "?store=sidra-mart")).products.find((p) => p.name === "Dishwashing Liquid, Lemon");
    data(await shop("POST", "/cart", { token, body: { productId: dish.id, qty: 3, store: "sidra-mart", replace: true, addressId } }));
    const order = data(await shop("POST", "/orders", { token, body: { delivery: { type: "now" }, addressId, payMethod: "cash", store: "sidra-mart" } }), 201);
    placed.push(order.id);
    data(await company("POST", S(order.id, "/accept"), { token: sidra }));
    // The shop: choosing the driver, then its order and the list
    const cands = data(await company("GET", S(order.id, "/candidates"), { token: sidra })).members;
    assert.equal(cands.find((m) => m.id === MARIA).driver.photo.url, url);
    data(await company("POST", S(order.id, "/assign"), { token: sidra, body: { staffId: MARIA } }));
    assert.equal(data(await company("GET", S(order.id), { token: sidra })).driver.photo.url, url);
    assert.equal(data(await company("GET", "/api/v1/shop/orders?tab=preparing&pageSize=50", { token: sidra })).orders.find((r) => r.id === order.id)?.driver.photo.url, url);
    // The customer: the driver's name, no photo before it's picked up (C174: nor what they drive, or its plate)
    let mine = data(await shop("GET", `/orders/${order.id}`, { token }));
    assert.deepEqual([mine.driver.name, mine.driver.photo, mine.driver.vehicle, mine.driver.plate], ["Maria Santos", null, null, null]);
    // C173: the arrival it was given at checkout, as times (delivered now: from when it was placed)
    const promised = (min) => new Date(Date.parse(order.times.placed) + min * 60_000).toISOString();
    assert.deepEqual(mine.etaOriginal, { min: promised(order.delivery.eta.min), max: promised(order.delivery.eta.max) });
    assert.equal((await image(API_URL, S(order.id, "/driver-photo"), token)).json?.code, "FILE_NOT_FOUND");
    // Picked up: its photo, from the App API (the order and its tracking)
    data(await company("POST", D(order.id, "/picked-up"), { token: maria }));
    mine = data(await shop("GET", `/orders/${order.id}`, { token }));
    assert.match(mine.driver.photo.url, new RegExp(`^/api/v1/shop/orders/${order.id}/driver-photo\\?v=[0-9a-f-]{36}$`));
    const track = data(await shop("GET", `/orders/${order.id}/track`, { token }));
    assert.equal(track.driver.photo.url, mine.driver.photo.url);
    // C174: what Maria drives and its plate, as Sidra set them (Team → Driver); C172: the delivery point and the branch
    // it comes from, with their pins; C173 on /track too
    const set = data(await company("GET", "/api/v1/team", { token: sidra })).members.find((m) => m.id === MARIA).driver;
    const vehicleName = { car: "Car", van: "Van", motorbike: "Motorbike", bicycle: "Bicycle" };
    assert.deepEqual([track.driver.plate, track.driver.vehicle], [set.plate || null, set.vehicle ? { key: set.vehicle, name: vehicleName[set.vehicle] } : null]);
    assert.deepEqual([mine.driver.plate, mine.driver.vehicle], [track.driver.plate, track.driver.vehicle]);
    assert.deepEqual(track.destination, HOME);
    const branchId = data(await company("GET", S(order.id), { token: sidra })).branch?.id;
    const branch = data(await company("GET", "/api/v1/shop/branches?store=sidra-mart", { token: sidra })).find((x) => x.id === branchId || x.nameEn === track.branch?.name);
    assert.ok(branch?.location, "the order's branch, with its pin");
    assert.deepEqual(track.branch, { name: branch.nameEn, lat: branch.location.lat, lng: branch.location.lng });
    assert.deepEqual(track.etaOriginal, mine.etaOriginal);
    const pic = await image(API_URL, mine.driver.photo.url, token);
    assert.deepEqual([pic.status, pic.type], [200, "image/webp"]);
    // Delivered: no photo any more
    const form = new FormData();
    form.append("photos", new Blob([png(640, 480)], { type: "image/png" }), "door.png");
    const sent = await fetch(`${PARTNER_API_URL}${D(order.id, "/photo")}`, { method: "POST", headers: { Authorization: `Bearer ${maria}` }, body: form });
    data({ status: sent.status, body: await sent.json() });
    data(await company("POST", D(order.id, "/delivered"), { token: maria }));
    mine = data(await shop("GET", `/orders/${order.id}`, { token }));
    assert.deepEqual([mine.status, mine.driver.photo, mine.driver.vehicle, mine.driver.plate], ["delivered", null, null, null]);
    assert.equal((await image(API_URL, S(order.id, "/driver-photo"), token)).json?.code, "FILE_NOT_FOUND");
  });

  test("[p1c] removed: none for the company or the driver; the change log records it", async () => {
    assert.equal(data(await company("DELETE", `/api/v1/team/${MARIA}/driver/photo`, { token: sidra })).driver.photo, null);
    expectError(await company("DELETE", `/api/v1/team/${MARIA}/driver/photo`, { token: sidra }), 400, "PICTURE_NOT_FOUND");
    assert.equal((await image(PARTNER_API_URL, `/api/v1/team/${MARIA}/driver/photo`, sidra)).json?.code, "FILE_NOT_FOUND");
    assert.equal(data(await company("GET", "/api/v1/staff/me", { token: maria })).driver.photo, null);
    assert.equal((await mariaLog())[0].action, "staff.photo_remove");
  });
});
