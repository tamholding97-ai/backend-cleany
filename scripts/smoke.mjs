// A quick look at a running Cleany (the live server by default): every site answers, the public endpoints of the
// three APIs work, the media is served, and the test accounts sign in. It only reads (sign-ins add a session, as any
// sign-in does); it never books, pays or changes anything, so it is safe on the live server. The full end-to-end
// tests (npm run test:api / test:mobile / test:partner) create and change data: run those on a test database (CI).
//
//   node scripts/smoke.mjs                        the live server
//   SITE=http://localhost:3031 ADMIN=http://localhost:3030 API=http://localhost:4030 \
//   APP_API=http://localhost:4130 PARTNER_API=http://localhost:4230 node scripts/smoke.mjs
//
// The test accounts (docs/qa/README.md): CUSTOMER (email), CUSTOMER_PASSWORD, STAFF (comma-separated employee IDs),
// STAFF_PASSWORD; COMPANY_LOGINS="email:password,…" to check company sign-ins too (passwords aren't kept here).

const env = (k, d) => (process.env[k] || d).replace(/\/$/, "");
const SITE = env("SITE", "https://cleany.qa");
const ADMIN = env("ADMIN", "https://admin.cleany.qa");
const API = env("API", "https://api.cleany.qa");
const APP_API = env("APP_API", "https://app-api.cleany.qa");
const PARTNER_API = env("PARTNER_API", "https://partner-api.cleany.qa");
const CUSTOMER = process.env.CUSTOMER ?? "demo@cleany.qa";
const CUSTOMER_PASSWORD = process.env.CUSTOMER_PASSWORD ?? "cleany123";
const STAFF = (process.env.STAFF ?? "E1001,E1002,E1003,E1004").split(",").filter(Boolean);
const STAFF_PASSWORD = process.env.STAFF_PASSWORD ?? "cleany123";
const COMPANY_LOGINS = (process.env.COMPANY_LOGINS ?? "").split(",").filter(Boolean).map((x) => {
  const i = x.indexOf(":");
  return { email: x.slice(0, i), password: x.slice(i + 1) };
});

const results = [];
const APP_HEADERS = { "X-Platform": "android", "X-Device-Id": "smoke-check", "X-App-Version": "99.0.0", "Accept-Language": "en" };

async function check(area, name, fn) {
  const t0 = performance.now();
  try {
    const note = await fn();
    results.push({ area, name, ok: true, ms: Math.round(performance.now() - t0), note: note ?? "" });
  } catch (error) {
    results.push({ area, name, ok: false, ms: Math.round(performance.now() - t0), note: String(error?.message ?? error).slice(0, 160) });
  }
}

async function page(url, mustContain) {
  const r = await fetch(url, { redirect: "follow" });
  if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
  const text = await r.text();
  if (mustContain && !text.includes(mustContain)) throw new Error(`"${mustContain}" not on the page`);
  return `${Math.round(text.length / 1024)} KB`;
}

/** A call answering the { success, data } envelope; `data` back */
async function json(url, { method = "GET", body, headers = {}, token } = {}) {
  const r = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${r.status}, not JSON`);
  }
  if (!parsed.success) throw new Error(`${parsed.code ?? r.status}: ${parsed.message ?? ""}`);
  return parsed.data;
}
const must = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

// ---------------------------------------------------------------- the sites
for (const [path, text] of [
  ["/en", "Cleany"],
  ["/ar", "كليني"],
  ["/en/book", null],
  ["/en/book/track", null],
  ["/en/contact", null],
  ["/en/partner", null],
  ["/en/privacy", null],
  ["/en/terms", null],
  ["/sitemap.xml", "<urlset"],
  ["/robots.txt", "Sitemap"],
])
  await check("Website", path, () => page(SITE + path, text));
for (const path of ["/en/login", "/ar/login", "/en/company/forgot-password"]) await check("Dashboard", path, () => page(ADMIN + path));

// ---------------------------------------------------------------- the APIs' health and docs
await check("Dashboard API", "health", () => json(`${API}/api/v1/health`).then(() => "up"));
await check("Companies API", "health", () => json(`${PARTNER_API}/api/v1/health`).then(() => "up"));
await check("Dashboard API", "sign-in refuses a wrong password", async () => {
  const r = await fetch(`${API}/api/v1/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "nobody@example.com", password: "Wrong-123!" }) });
  must(r.status === 401 || r.status === 400, `HTTP ${r.status}`);
  return `HTTP ${r.status}`;
});

// ---------------------------------------------------------------- the App API (public)
let catalog;
await check("App API", "app/version", () => json(`${APP_API}/api/v1/app/version`, { headers: APP_HEADERS }).then((d) => JSON.stringify(d).slice(0, 60)));
await check("App API", "app/config", () => json(`${APP_API}/api/v1/app/config`, { headers: APP_HEADERS }).then((d) => `${d.categories?.filter((c) => c.visible).length ?? "?"} categories on Home`));
await check("App API", "catalog", async () => {
  catalog = await json(`${APP_API}/api/v1/catalog`, { headers: APP_HEADERS });
  must(catalog.categories?.length > 0, "no categories");
  return `${catalog.categories.length} categories, ${catalog.areas?.length ?? 0} areas`;
});
await check("App API", "a category with its companies", async () => {
  const key = catalog?.categories?.[0]?.key ?? "residential_cleaning";
  const d = await json(`${APP_API}/api/v1/catalog/${key}?record=false`, { headers: APP_HEADERS });
  return `${key}: ${d.types?.length ?? 0} services, ${d.providers?.length ?? 0} companies`;
});
await check("App API", "a category photo is served", async () => {
  const url = catalog?.categories?.find((c) => c.photo)?.photo;
  const src = typeof url === "string" ? url : (url?.medium ?? url?.small ?? url?.large);
  must(src, "no photo in the catalogue");
  const r = await fetch(src);
  must(r.status === 200, `HTTP ${r.status}`);
  return r.headers.get("content-type");
});
await check("App API", "companies", () => json(`${APP_API}/api/v1/companies`, { headers: APP_HEADERS }).then((d) => `${d.items?.length ?? 0} companies`));
await check("App API", "search", () => json(`${APP_API}/api/v1/search?q=clean`, { headers: APP_HEADERS }).then((d) => `${Object.keys(d).join(", ")}`.slice(0, 80)));
await check("App API", "shop catalogue", () => json(`${APP_API}/api/v1/shop`, { headers: APP_HEADERS }).then((d) => `${d.categories?.length ?? 0} categories`));
await check("App API", "Offers & news", () => json(`${APP_API}/api/v1/updates`, { headers: APP_HEADERS }).then((d) => `${d.items?.length ?? 0} items`));
await check("App API", "Terms of use", () => json(`${APP_API}/api/v1/legal/terms`, { headers: APP_HEADERS }).then((d) => `version ${d.version}`));
await check("App API", "website content", () => json(`${APP_API}/api/v1/website/content`).then((d) => (d.publishedAt ? `published ${d.publishedAt.slice(0, 10)}` : "the design's")));
await check("App API", "CORS for the website", async () => {
  const r = await fetch(`${APP_API}/api/v1/catalog`, { headers: { Origin: SITE } });
  must(r.headers.get("access-control-allow-origin") === SITE, `allow-origin: ${r.headers.get("access-control-allow-origin")}`);
  return "allowed";
});

// ---------------------------------------------------------------- the test accounts
await check("Customer app", `sign in ${CUSTOMER}`, async () => {
  const d = await json(`${APP_API}/api/v1/auth/login`, { method: "POST", headers: APP_HEADERS, body: { email: CUSTOMER, password: CUSTOMER_PASSWORD } });
  const token = d.accessToken;
  const [profile, bookings, inbox] = await Promise.all([
    json(`${APP_API}/api/v1/profile`, { headers: APP_HEADERS, token }),
    json(`${APP_API}/api/v1/bookings`, { headers: APP_HEADERS, token }),
    json(`${APP_API}/api/v1/notifications`, { headers: APP_HEADERS, token }),
  ]);
  return `${profile.name ?? profile.member?.name ?? "signed in"}; ${bookings.items?.length ?? bookings.total ?? 0} bookings; ${inbox.items?.length ?? 0} notifications`;
});
for (const id of STAFF)
  await check("Team app", `employee ${id}`, async () => {
    const d = await json(`${PARTNER_API}/api/v1/staff/auth/login`, { method: "POST", body: { employeeId: id, password: STAFF_PASSWORD } });
    const s = await json(`${PARTNER_API}/api/v1/staff/schedule`, { token: d.accessToken });
    return `${d.staff?.name} (${d.staff?.company?.nameEn}); ${s.days?.reduce((n, x) => n + (x.items?.length ?? 0), 0) ?? 0} jobs this week`;
  });
for (const { email, password } of COMPANY_LOGINS)
  await check("Company", `sign in ${email}`, async () => {
    const d = await json(`${PARTNER_API}/api/v1/auth/login`, { method: "POST", body: { email, password } });
    const me = await json(`${PARTNER_API}/api/v1/me`, { token: d.accessToken });
    return `${me.company?.nameEn ?? me.account?.company?.nameEn ?? "signed in"}`;
  });

// ---------------------------------------------------------------- the result
const width = Math.max(...results.map((r) => r.name.length));
let area = "";
for (const r of results) {
  if (r.area !== area) console.log(`\n${(area = r.area)}`);
  console.log(`  ${r.ok ? "✔" : "✖"} ${r.name.padEnd(width)}  ${String(r.ms).padStart(5)} ms  ${r.note}`);
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
