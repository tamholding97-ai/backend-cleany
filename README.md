# Cleany

Cleany's platform in Qatar, in English and Arabic. Customers book cleaning, maintenance and repair
services from Cleany or a checked partner company, in the app or on cleany.qa. Cleany's team and the
partner companies share one dashboard, admin.cleany.qa, each with its own sign-in and menu: the team runs
everything; a company runs its own orders, team, services and wallet there and in the Team app.

Made from the project base with [project.yaml](project.yaml); **[BUILD-PLAN.md](BUILD-PLAN.md)** has the
decisions, every menu and page, and the order the sections are built in. The designs it follows are in
[prototype/](prototype/README.md) (the app prototype v1.8 and the website) and [docs/](docs/).

```
                     on your computer        on the server
website/             :3031                   cleany.qa                  the public website
dashboard/           :3030                   admin.cleany.qa            the dashboard: Cleany's team, and partner companies under /company
dashboard-api/       :4030                   api.cleany.qa              Dashboard API (Cleany's team)
mobile-api/          :4130                   app-api.cleany.qa          App API (the customer app, the website's forms)
partner-api/         :4230                   partner-api.cleany.qa      Companies API (the company pages, the Team app)
packages/server/     shared server code: database, errors, responses, mail, passwords, rate limits
packages/rules/      Cleany's rules (@cleany/rules): the booking kit, the partner kit, statuses, money, the price calculator
database/            PostgreSQL migrations, seeds and the runner (one database, `cleany`)
deploy/              Hostinger VPS: setup, nginx, PM2, deploy script and guide
scripts/             npm run check, and run-local.ps1 (what run-local.cmd runs)
```

The three APIs share one PostgreSQL database; each has its own sign-in and tokens, so a company only
reaches its own data and a customer only their own. In the dashboard, Cleany's team talks to the Dashboard
API and a signed-in company to the Companies API; one browser holds one sign-in at a time.

## Where it stands

**Set up (phase 0):**
- The database for all of Cleany: services and areas, companies and their logins, staff and services,
  bookings (statuses, quotations, site visits, assignments, payments, cancellations), reviews and the
  wallet ledger, with Cleany's services, areas and settings filled in from the prototype's kits.
- Roles (Super admin, Admin, Operations, Sales, Partnerships, Finance, Editor) and Cleany's permissions.
- The dashboard in the Cleany look, English / Arabic, light / dark, with one sign-in page and a switch:
  **Company | Cleany team**.
  - Cleany's team: the whole menu; the base's pages work (Overview, Members, Notifications, Admins, Roles,
    Settings, Audit and Error logs…) and every Cleany page shows what it will do until its section is built.
  - A partner company (`/company`): sign-in, forgot / reset password, Overview, Getting started (the activation
    steps), Password & sign-in, and the rest of its menu. There's no sign-up here: companies apply on the
    website's partner page (`/partner`), and their login comes with Cleany's approval.
- The Companies API behind the company pages and the partner page (applying with an email code, sessions with
  refresh tokens, the account, devices, notices).

**Section 1, Services & pricing (built):**
- One catalogue kept by Cleany's team (categories with photos, their services with how long each job takes,
  areas, service hours, times of day, closed days), the booking form's rules and the discounts.
- Each company's own prices, Cleany's included; partners' new services and new text reviewed by the team
  (Services to review); a wallet per category: a category's services show while its wallet holds money.
- One price calculator for the app, the website and the dashboard's preview.
- The App API's catalog and estimate; the company's Services & prices page with moving money between its
  wallets.

**Section 2, Partners (built, being reviewed menu by menu):**
- Companies apply on the website's partner page without a login (email and code); Cleany's team reviews, asks for
  information, approves or declines. The approval makes the owner's login.
- The agreement, signed online and verified by the team; its PDF (English and Arabic, the signature and the signing
  record, Cleany's countersignature once verified) is emailed when signed and when verified, and downloadable on
  both sides. Printed by Chromium on the server (`PDF_BROWSER`).
- Company profiles published by the team, wallet top-ups by bank transfer, activation, suspension.
- Cleany's side: Add company (Super admin and Admin: invite it to apply, or add it approved), and changing a
  company's contact email (the new address confirms it from an emailed link).

**Section 3, Team & schedule (built):** Cleany's team and each company's (shifts, days off, what each is trained for), the
weekly schedule on both sides, and the free times of day for the booking form and the Next free times pop-up
(App API `GET /api/v1/availability`; the rules in `packages/rules/src/team.ts`).

**Section 4, Bookings (stages 1–2 of 4 built):** booking requests from the App API (POST /api/v1/bookings, priced on the
server and checked against free times; a partner's order fee from the category wallet), and each company's Orders
(its company dashboard, Cleany's own included): accept at an exact arrival time, assign a trained free team, on the way
→ arrived → start → checklist → finish → payment collected, or unable (the fee goes back). Quoted requests: the initial
quotation, the free site visit with a trained technician, the inspection, the final quotation (accepted by the customer in
the app or by the private link), then the work from the day after the visit. Next: reschedule and cancellation requests,
the main dashboard's oversight.

**Next, one section at a time:** Bookings (the rest) → Wallets → Customers & reviews →
Customer app → Cleany Shop → Website → Reports → Go live (BUILD-PLAN.md).

## The quickest way (Windows)

With Node.js 20.9+ and PostgreSQL (or Docker Desktop) installed, double-click **`run-local.cmd`**. The first
time it installs the packages, creates the `cleany` database (PostgreSQL asks for its `postgres` password
once), fills it in with Cleany's services and the sample companies (the super admin's password is printed
once), then starts the Dashboard API, the Companies API and the dashboard, each in its own window, and opens
http://localhost:3030. Later runs only update the database and start them again (close a window to stop that
app). The steps it takes are below.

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
foreach ($app in "website","dashboard","dashboard-api","mobile-api","partner-api") {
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
npm run db:seed:demo   # sample companies to try the company pages (development only)
```

**4. Start what you need**, each in its own terminal:

```powershell
npm run dev:api          # Dashboard API   http://localhost:4030  (Swagger: /api/docs)
npm run dev:partner      # Companies API   http://localhost:4230  (Swagger: /api/docs)
npm run dev:dashboard    # the dashboard   http://localhost:3030
npm run dev:mobile       # App API         http://localhost:4130
npm run dev:website      # website         http://localhost:3031
```

At http://localhost:3030:

- **Cleany team:** sign in with the super admin's email and the printed password.
- **Company:** with the sample data, password `cleany123`: `ops@sidra.qa` (owner of an active company),
  `desk@sidra.qa` (a manager), `hello@marjan.qa` (a company still being activated).
- **Applying as a new company:** on the website, http://localhost:3031/en/partner (run-local starts it). Without
  a mail server the email code shows on the page; once the team approves the application, open it there again
  and press **Send the link again**: the link to set the password shows on the page. Rawda and Areej (sample
  applications) have no login: open them on the partner page with `hello@rawda.qa` / `hello@areej.qa`.

## Commands

| Command | |
| --- | --- |
| `npm run check` | The rules' type check, the website's and the dashboard's lint, the three APIs' type checks (`npm run check -- --build` also builds) |
| `npm run test:api` / `test:mobile` / `test:partner` | End-to-end tests against a running API (how: the top of each `tests/api.e2e.test.mjs`) |
| `npm run db:migrate` / `db:rollback` / `db:status` | Database migrations |
| `npm run db:seed` / `db:seed:demo` / `db:reset` | Seeds (safe to run again) / sample companies / start the database over (development) |
| `npm run build:<app>` | Production builds: `website`, `dashboard`, `api`, `mobile`, `partner` |

GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs the checks, builds the website
and the dashboard, and runs the three APIs' tests on every push.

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
   in `src/app/[locale]/(dashboard)/` for Cleany's team or `src/app/[locale]/(company)/company/` for a
   company (replacing its Coming soon), the menu item in `src/components/layout/nav-items.js` or
   `src/components/company-layout/company-nav-items.js`, texts in `messages/en.json` and `messages/ar.json`
   (a company's under `company.`).
5. **Tests:** a few cases in the API's `tests/api.e2e.test.mjs`.

Details per app: [dashboard](dashboard/README.md), [dashboard-api](dashboard-api/README.md), [mobile-api](mobile-api/README.md),
[partner-api](partner-api/README.md), [database](database/README.md), [packages/rules](packages/rules/README.md).

## Deploying

[deploy/hostinger/README.md](deploy/hostinger/README.md): one VPS with nginx, HTTPS, PM2 and PostgreSQL;
`deploy.sh` backs up the database, migrates, builds and restarts all five apps.
