# Cleany

Cleany's platform in Qatar, in English and Arabic. Customers book cleaning, maintenance and repair
services from Cleany or a checked partner company, in the app or on cleany.qa; Cleany's team runs
everything from the main dashboard; partner companies run their orders, team, services and wallet from
their own dashboard and the Team app.

Made from the project base with [project.yaml](project.yaml); **[BUILD-PLAN.md](BUILD-PLAN.md)** has the
decisions, every menu and page, and the order the sections are built in. The designs it follows are in
[prototype/](prototype/README.md) (the app prototype v1.8 and the website) and [docs/](docs/).

```
                     on your computer        on the server
website/             :3031                   cleany.qa                  the public website
dashboard/           :3030/admin             cleany.qa/admin            the main dashboard (Cleany's team)
partner-dashboard/   :3032/partner           cleany.qa/partner          the companies' dashboard
dashboard-api/       :4030                   api.cleany.qa              Dashboard API (the main dashboard)
mobile-api/          :4130                   app-api.cleany.qa          App API (the customer app, the website's forms)
partner-api/         :4230                   partner-api.cleany.qa      Companies API (companies' dashboard, Team app)
packages/server/     shared server code: database, errors, responses, mail, passwords, rate limits
packages/rules/      Cleany's rules (@cleany/rules): the booking kit, the partner kit, statuses, money
database/            PostgreSQL migrations, seeds and the runner (one database, `cleany`)
deploy/              Hostinger VPS: setup, nginx, PM2, deploy script and guide
```

The three APIs share one PostgreSQL database; each has its own sign-in and tokens, so a company only
reaches its own data and a customer only their own. Each dashboard talks only to its own API.

## Where it stands

**Set up (phase 0):**
- The database for all of Cleany: services and areas, companies and their logins, staff and services,
  bookings (statuses, quotations, site visits, assignments, payments, cancellations), reviews and the
  wallet ledger, with Cleany's services, areas and settings filled in from the prototype's kits.
- Roles (Super admin, Admin, Operations, Sales, Partnerships, Finance, Editor) and Cleany's permissions.
- The main dashboard in the Cleany look, English / Arabic, light / dark, with the whole menu: the base's
  pages work (Overview, Members, Notifications, Admins, Roles, Settings, Audit and Error logs…) and every
  Cleany page shows what it will do until its section is built.
- The companies' dashboard: sign-up with an email code, sign-in, forgot / reset password, Overview,
  Getting started (the activation steps), Password & sign-in, and the rest of the menu.
- The Companies API behind it (sign-up, sessions with refresh tokens, the account, devices, notices).

**Next, one section at a time:** Services & pricing → Partners → Team & schedule → Bookings → Wallets →
Customers & reviews → Customer app → Cleany Shop → Website → Reports → Go live (BUILD-PLAN.md).

## Run it locally (PowerShell)

Needs Node.js 20.9+ and PostgreSQL 14+ (or Docker Desktop for `npm run db:up`).

**1. The database** (once). With Docker: `npm run db:up` (user, password and database are all `cleany`).
Without Docker, in `psql` as the `postgres` user:

```sql
CREATE USER cleany WITH PASSWORD 'cleany';
CREATE DATABASE cleany OWNER cleany;
```

**2. Settings.** Each app reads its own `.env.local`. A fresh clone has none: copy the examples and give the
three APIs three different `JWT_SECRET`s (`node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"`).

```powershell
foreach ($app in "website","dashboard","partner-dashboard","dashboard-api","mobile-api","partner-api") {
  if (-not (Test-Path "$app\.env.local")) { Copy-Item "$app\.env.example" "$app\.env.local" }
}
```

The super admin is made from `SEED_SUPER_ADMIN_NAME` / `SEED_SUPER_ADMIN_EMAIL` in
`dashboard-api\.env.local`. They're placeholders (Ayoub B., admin@cleany.qa): change them before seeding
if you like. Leave `SEED_ADMIN_PASSWORD` empty and the seed makes a strong password and prints it once.

**3. Install, create the tables, fill them in:**

```powershell
npm install
npm run db:migrate
npm run db:seed        # roles, permissions, Cleany's services and settings, the super admin (password printed once)
npm run db:seed:demo   # sample companies to try the companies' dashboard (development only)
```

**4. Start what you need**, each in its own terminal:

```powershell
npm run dev:api                # Dashboard API          http://localhost:4030  (Swagger: /api/docs)
npm run dev:dashboard          # main dashboard         http://localhost:3030/admin
npm run dev:partner            # Companies API          http://localhost:4230  (Swagger: /api/docs)
npm run dev:partner-dashboard  # companies' dashboard   http://localhost:3032/partner
npm run dev:mobile             # App API                http://localhost:4130
npm run dev:website            # website                http://localhost:3031
```

- **Main dashboard:** sign in with the super admin's email and the printed password.
- **Companies' dashboard:** with the sample data, password `cleany123`: `ops@sidra.qa` (owner of an active
  company), `desk@sidra.qa` (a manager), `hello@marjan.qa` (a company still being activated). Or create a
  company account: without a mail server, the email code shows on the screen.

## Commands

| Command | |
| --- | --- |
| `npm run check` | The rules' type check, the website's and both dashboards' lint, the three APIs' type checks (`npm run check -- --build` also builds) |
| `npm run test:api` / `test:mobile` / `test:partner` | End-to-end tests against a running API (how: the top of each `tests/api.e2e.test.mjs`) |
| `npm run db:migrate` / `db:rollback` / `db:status` | Database migrations |
| `npm run db:seed` / `db:seed:demo` / `db:reset` | Seeds (safe to run again) / sample companies / start the database over (development) |
| `npm run build:<app>` | Production builds: `website`, `dashboard`, `partner-dashboard`, `api`, `mobile`, `partner` |

GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs the checks, builds the website
and both dashboards, and runs the three APIs' tests on every push.

## Adding a feature

1. **Database:** a new numbered migration folder in `database/migrations/` (`up.sql` and `down.sql`). A
   new status or kind goes in `packages/rules/src/statuses.ts` too (the lists and the `CHECK`s must agree).
2. **API:** a module in `<api>/src/modules/<feature>/` (zod validation, the SQL, handlers wrapped in
   `route(...)`, with their `permission` in the Dashboard API or `ownerOnly` in the Companies API) and its
   `route.ts` under `src/app/api/v1/`. Record admins' changes with `audit(...)`. Add the endpoint to the
   API's `src/docs/openapi.ts`. Rules more than one API needs go in `packages/rules/`; server code in
   `packages/server/` (see their READMEs), never copied into each.
3. **Permissions:** add the key in `database/seeds/004_cleany_permissions.sql` (and the role defaults).
4. **Dashboard:** a service in `src/services/`, hooks and components in `src/features/<feature>/`, the page
   in `src/app/[locale]/(dashboard)/` (replacing its Coming soon), the menu item in
   `src/components/layout/nav-items.js`, texts in `messages/en.json` and `messages/ar.json`.
5. **Tests:** a few cases in the API's `tests/api.e2e.test.mjs`.

Details per app: [dashboard](dashboard/README.md), [partner-dashboard](partner-dashboard/README.md),
[dashboard-api](dashboard-api/README.md), [mobile-api](mobile-api/README.md),
[partner-api](partner-api/README.md), [database](database/README.md), [packages/rules](packages/rules/README.md).

## Deploying

[deploy/hostinger/README.md](deploy/hostinger/README.md): one VPS with nginx, HTTPS, PM2 and PostgreSQL;
`deploy.sh` backs up the database, migrates, builds and restarts all six apps.
