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
