// Database commands for the SQL files in ../database.
//
//   node scripts/db.mjs migrate          apply pending migrations (each in its own transaction)
//   node scripts/db.mjs rollback         undo the most recent migration
//   node scripts/db.mjs status           list applied / pending migrations
//   node scripts/db.mjs seed [--demo]    baseline seeds + the first super admin; --demo adds sample data
//   node scripts/db.mjs seed --demo-if-loaded
//                                        the same, plus the sample data again when the database has it already
//                                        (run-local.ps1): sample data added since appears, nothing there changes
//   node scripts/db.mjs seed-mart        Cleany Mart's test data (seeds/mart-test), after the sample data; again: starts it over
//   node scripts/db.mjs reset            roll back everything, migrate, seed (dev only)
//
// Sample and test data never go on the live site: they're refused with NODE_ENV=production, except on the test server's
// database (cleany_staging, deploy/hostinger: Staging).
//
// Reads DATABASE_URL (and SEED_*) from the environment, or from the first settings files found:
// database/, dashboard-api/, mobile-api/ (.env.production when NODE_ENV=production, .env.local otherwise),
// so it works whichever apps the project has.
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import pg from "pg";

const databaseDir = dirname(dirname(fileURLToPath(import.meta.url)));
const projectDir = join(databaseDir, "..");
const migrationsDir = join(databaseDir, "migrations");
const seedsDir = join(databaseDir, "seeds");

const envFile = process.env.NODE_ENV === "production" ? ".env.production" : ".env.local";
// Values already set win; each file only fills what's still missing
for (const dir of ["database", "dashboard-api", "mobile-api"]) {
  const path = join(projectDir, dir, envFile);
  if (existsSync(path)) process.loadEnvFile(path);
}

if (!process.env.DATABASE_URL) {
  console.error(`DATABASE_URL is not set: put it in database/${envFile} (or the Dashboard API's or Mobile API's ${envFile}).`);
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined,
});

// Any constant works; it only has to be the same for every run of this script.
const LOCK_ID = 7_202_609;

const listMigrations = () =>
  readdirSync(migrationsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^\d+_/.test(d.name))
    .map((d) => d.name)
    .sort();

const sqlFiles = (dir) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(".sql"))
        .sort()
        .map((f) => join(dir, f))
    : [];

async function ensureTable() {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name        TEXT PRIMARY KEY,
      applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
}

async function applied() {
  const { rows } = await client.query("SELECT name FROM schema_migrations ORDER BY name");
  return rows.map((r) => r.name);
}

async function inTransaction(fn) {
  await client.query("BEGIN");
  try {
    await fn();
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

async function migrate() {
  const done = new Set(await applied());
  const pending = listMigrations().filter((name) => !done.has(name));
  if (pending.length === 0) return console.log("Database is up to date.");
  for (const name of pending) {
    const sql = readFileSync(join(migrationsDir, name, "up.sql"), "utf8");
    await inTransaction(async () => {
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
    });
    console.log(`  applied  ${name}`);
  }
}

async function rollback({ all = false } = {}) {
  const names = (await applied()).reverse();
  if (names.length === 0) return console.log("Nothing to roll back.");
  for (const name of all ? names : names.slice(0, 1)) {
    const downPath = join(migrationsDir, name, "down.sql");
    if (!existsSync(downPath)) throw new Error(`${name} has no down.sql`);
    await inTransaction(async () => {
      await client.query(readFileSync(downPath, "utf8"));
      await client.query("DELETE FROM schema_migrations WHERE name = $1", [name]);
    });
    console.log(`  rolled back  ${name}`);
  }
}

async function status() {
  const done = new Set(await applied());
  for (const name of listMigrations()) console.log(`  ${done.has(name) ? "applied" : "pending"}  ${name}`);
}

async function upsertAdmin({ name, email, password, roleKey }) {
  const { rows } = await client.query("SELECT id FROM users WHERE lower(email) = lower($1)", [email]);
  if (rows.length > 0) return false;
  const hash = await bcrypt.hash(password, 12);
  await client.query(
    `INSERT INTO users (name, email, password_hash, status, role_id)
     VALUES ($1, lower($2), $3, 'active', (SELECT id FROM roles WHERE key = $4))`,
    [name, email, hash, roleKey],
  );
  return true;
}

// The first sample company (Sidra, in seeds/demo): the sign that the database has the sample data
const DEMO_COMPANY_ID = "5a1d0000-0000-4000-8000-000000000001";

async function hasDemo() {
  const { rows } = await client.query("SELECT 1 FROM companies WHERE id = $1", [DEMO_COMPANY_ID]);
  return rows.length > 0;
}

// The test server's database: the live site's settings with NODE_ENV=production, but its own database (the name
// deploy-staging.sh checks), where sample and test data belong
const STAGING_DATABASE = "cleany_staging";

function isStagingDb() {
  try {
    return decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)) === STAGING_DATABASE;
  } catch {
    return false;
  }
}

const testDataAllowed = () => process.env.NODE_ENV !== "production" || isStagingDb();

async function migrated() {
  const done = new Set(await applied());
  if (listMigrations().some((name) => !done.has(name))) throw new Error("Run migrations first (npm run db:migrate).");
}

async function seed({ demo = false, demoIfLoaded = false } = {}) {
  await migrated();

  for (const file of sqlFiles(seedsDir)) {
    await inTransaction(() => client.query(readFileSync(file, "utf8")));
    console.log(`  seeded  ${file.slice(databaseDir.length + 1)}`);
  }
  copySeedMedia();

  // Starting accounts: the super admin (SEED_SUPER_ADMIN_*) and optionally an admin (SEED_ADMIN_*).
  // Without SEED_ADMIN_PASSWORD a strong password is made up and shown once, here.
  const accounts = [
    { roleKey: "super_admin", email: process.env.SEED_SUPER_ADMIN_EMAIL, name: process.env.SEED_SUPER_ADMIN_NAME || "Super Admin" },
    { roleKey: "admin", email: process.env.SEED_ADMIN_EMAIL, name: process.env.SEED_ADMIN_NAME || "Admin" },
  ].filter((a) => a.email);
  if (accounts.length === 0) console.log("  SEED_SUPER_ADMIN_EMAIL not set: no accounts created.");
  const given = process.env.SEED_ADMIN_PASSWORD;
  if (given && given.length < 8) throw new Error("SEED_ADMIN_PASSWORD must be at least 8 characters.");
  for (const account of accounts) {
    const password = given || randomBytes(12).toString("base64url");
    const created = await upsertAdmin({ ...account, password });
    if (!created) console.log(`  ${account.email} already exists (unchanged)`);
    else console.log(`  created ${account.roleKey}  ${account.email}${given ? "" : `  password: ${password}  (shown once: sign in and change it)`}`);
  }

  // Cleany's own company dashboard (/company: its team, working hours, schedule and orders): its first login, the
  // owner (SEED_CLEANY_OWNER_EMAIL), who invites the others from Users. The password: SEED_ADMIN_PASSWORD, or one
  // made up and shown once.
  const cleanyOwner = process.env.SEED_CLEANY_OWNER_EMAIL;
  if (cleanyOwner) {
    const { rows } = await client.query("SELECT 1 FROM company_users WHERE lower(email) = lower($1) AND status <> 'removed'", [cleanyOwner]);
    if (rows.length) console.log(`  ${cleanyOwner} already exists (unchanged)`);
    else {
      const password = given || randomBytes(12).toString("base64url");
      await client.query(
        `INSERT INTO company_users (company_id, email, name, role, status, password_hash, email_verified_at)
         SELECT id, lower($1), $2, 'owner', 'active', $3, now() FROM companies WHERE kind = 'cleany'`,
        [cleanyOwner, process.env.SEED_CLEANY_OWNER_NAME || "Cleany Operations", await bcrypt.hash(password, 12)],
      );
      console.log(`  created Cleany's company owner  ${cleanyOwner}${given ? "" : `  password: ${password}  (shown once: sign in and change it)`}`);
    }
  }

  // The demo files only add what's missing, so loading them again into a database that has the sample data
  // brings in what was added to them since, and leaves the rest as it is
  if (!demo && demoIfLoaded && testDataAllowed() && (await hasDemo())) {
    console.log("  the sample companies are here: adding any new sample data");
    demo = true;
  }
  if (!demo) return;
  if (!testDataAllowed()) throw new Error(`Refusing to load demo data with NODE_ENV=production (only the test server's database, ${STAGING_DATABASE}, takes it).`);
  for (const file of sqlFiles(join(seedsDir, "demo"))) {
    await inTransaction(() => client.query(readFileSync(file, "utf8")));
    console.log(`  seeded  ${file.slice(databaseDir.length + 1)}`);
  }
  // The sample companies' documents (private: read only through the APIs)
  copyFiles(join(databaseDir, "seed-media-private"), process.env.PRIVATE_UPLOADS_DIR || join(projectDir, "uploads-private"), "private files");
}

// Cleany Mart's test data (seeds/mart-test, docs/mart/README.md "Test data"): shops, branches, logins, drivers, products
// and orders, returns, card money and notices at every step. It builds on the sample companies, so they come first; run
// again, it starts its own orders over with fresh dates. Not part of the sample data: the CI tests never see it.
async function seedMart() {
  await migrated();
  if (!testDataAllowed()) throw new Error(`Refusing to load test data with NODE_ENV=production (only the test server's database, ${STAGING_DATABASE}, takes it).`);
  if (!(await hasDemo())) throw new Error("Load the sample data first (npm run db:seed:demo): the Cleany Mart test data builds on its companies.");
  for (const file of sqlFiles(join(seedsDir, "mart-test"))) {
    await inTransaction(() => client.query(readFileSync(file, "utf8")));
    console.log(`  seeded  ${file.slice(databaseDir.length + 1)}`);
  }
  // Its photos and documents (private: read only through the APIs)
  copyFiles(join(databaseDir, "seed-media-private"), process.env.PRIVATE_UPLOADS_DIR || join(projectDir, "uploads-private"), "private files");
}

// The pictures the seeds point at (database/seed-media: the catalogue's category photos) go into the
// uploads folder the Dashboard API serves (UPLOADS_DIR, or uploads/ at the repo root). Files already there
// are left alone.
function copySeedMedia() {
  copyFiles(join(databaseDir, "seed-media"), process.env.UPLOADS_DIR || join(projectDir, "uploads"), "pictures");
}

function copyFiles(from, to, what) {
  if (!existsSync(from)) return;
  let copied = 0;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const source = join(dir, entry.name);
      if (entry.isDirectory()) walk(source);
      else {
        const target = join(to, source.slice(from.length + 1));
        if (existsSync(target)) continue;
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(source, target);
        copied += 1;
      }
    }
  };
  walk(from);
  if (copied) console.log(`  copied  ${copied} ${what} into ${to}`);
}

const [command, ...flags] = process.argv.slice(2);

try {
  await client.connect();
  await client.query("SELECT pg_advisory_lock($1)", [LOCK_ID]);
  await ensureTable();
  switch (command) {
    case "migrate":
      await migrate();
      break;
    case "rollback":
      await rollback();
      break;
    case "status":
      await status();
      break;
    case "seed":
      await seed({ demo: flags.includes("--demo"), demoIfLoaded: flags.includes("--demo-if-loaded") });
      break;
    case "seed-mart":
      await seedMart();
      break;
    case "reset":
      if (process.env.NODE_ENV === "production") throw new Error("Refusing to reset with NODE_ENV=production.");
      await rollback({ all: true });
      await migrate();
      await seed({ demo: flags.includes("--demo") });
      break;
    default:
      console.error("Usage: node scripts/db.mjs <migrate|rollback|status|seed [--demo|--demo-if-loaded]|seed-mart|reset [--demo]>");
      process.exitCode = 1;
  }
} catch (error) {
  console.error(`\n${error.message}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
