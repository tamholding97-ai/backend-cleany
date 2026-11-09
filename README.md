# Cleany

Cleany's platform in Qatar, in English and Arabic. Customers book cleaning, maintenance and repair services from Cleany or a checked partner company in the app or on cleany.qa; Cleany's team runs everything from the main dashboard; partner companies run their orders, team, services and wallet from their own dashboard and the Team app.

Made from the project base with [project.yaml](project.yaml).

```
website/         Next.js public website (pages, contact form, WhatsApp, map)    :3031
dashboard/       Next.js admin website (English / Arabic, light / dark)          :3030
dashboard-api/   API for the dashboard: admins, roles, settings, app users      :4030
mobile-api/      API for the mobile app: sign-up, sign-in, profile, push        :4130
database/        PostgreSQL migrations, seeds and the migration runner
packages/        Shared server code for both APIs: database, errors, mail, two-step verification
deploy/          Hostinger VPS: setup, nginx, PM2, deploy script and guide
```

Both APIs share one PostgreSQL database; the website needs none. The dashboard talks only to the
Dashboard API; the app only to the Mobile API.

## What's included

**Website**
- Home, About, Services, FAQ, Contact, Privacy policy, Terms of use (each can be switched off), in English
  and Arabic (right-to-left), built ahead of time so pages load fast
- Contact form emailed to you (bots filtered, rate limited), WhatsApp button, Google map with directions,
  social links, optional Google Analytics
- SEO: titles, sharing previews, both languages linked, sitemap.xml, robots.txt, FAQ structured data

**Dashboard**
- Sign-in, forgot / reset password, invites, change password, two-step verification (authenticator app,
  backup codes; can be required for every admin)
- Overview: members, activity, feedback, errors, sign-ups chart, recent changes
- Members (app users): search, filters, groups, CSV export, edit, suspend / deactivate, a member page with
  sign-ins, devices, sessions, activity, notifications, feedback and accepted terms
- Feedback from the app, Notifications (push + inbox + email copy, to everyone / one member / a group),
  Help & Support content, Legal pages (Terms / Privacy, versioned, "accept again")
- Admins, Roles, Permissions (matrix), Settings
- Super admin: App versions (force / suggest updates), Maintenance mode, Background jobs
- System: Audit log (who changed what, before / after), Error logs (API and app errors, slow requests)
- English and Arabic (right-to-left), light / dark mode, searchable dropdowns, CSV exports

**Mobile API**
- Sign-up and sign-in with email or mobile number + password, codes by email or SMS, Google, Apple
- Refresh tokens (rotation, reuse detection), two-step verification, forgot password, delete account
- Profile, devices and push tokens, notification inbox and switches, feedback, help, legal acceptance
- App version check, maintenance mode, app error reports, usage and activity events
- Answers in English or Arabic (`Accept-Language`)

**Both APIs**: one response envelope, rate limits, an error log with slow requests, Swagger at
`/api/docs` (outside production), the audit trail, security headers and end-to-end tests.

## Run it locally (PowerShell)

Needs Node.js 20.9+ and PostgreSQL 14+ (or Docker for `npm run db:up`).

```powershell
npm install
Copy-Item website\.env.example website\.env.local
Copy-Item dashboard\.env.example dashboard\.env.local
Copy-Item dashboard-api\.env.example dashboard-api\.env.local
Copy-Item mobile-api\.env.example mobile-api\.env.local
# set JWT_SECRET in both API files (two different values) and check DATABASE_URL

npm run db:up          # PostgreSQL in Docker (skip if you have one)
npm run db:migrate
npm run db:seed        # prints the super admin's password once

npm run dev:website    # http://localhost:3031
npm run dev:api        # http://localhost:4030  (Swagger: /api/docs)
npm run dev:mobile     # http://localhost:4130  (Swagger: /api/docs)
npm run dev:dashboard  # http://localhost:3030
```

Sign in at http://localhost:3030 with `SEED_SUPER_ADMIN_EMAIL` and the printed password.

## Commands

| Command | |
| --- | --- |
| `npm run check` | Website and dashboard lint, both APIs' type checks (`npm run check -- --build` also builds) |
| `npm run test:api` / `npm run test:mobile` | End-to-end tests against a running API (how: the top of each test file) |
| `npm run db:migrate` / `db:rollback` / `db:status` | Database migrations |
| `npm run db:seed` | Roles, permissions, settings and the first admin (safe to run again) |
| `npm run build:website` / `build:dashboard` / `build:api` / `build:mobile` | Production builds |

GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs the checks and both test
suites on every push.

## Adding a feature

1. **Database:** a new numbered migration folder in `database/migrations/` (`up.sql` and `down.sql`).
2. **API:** a module in `<api>/src/modules/<feature>/` (zod validation, the SQL, handlers wrapped in
   `route(...)` with their `permission`) and its `route.ts` under `src/app/api/v1/`. Record admins'
   changes with `audit(...)`. Add the endpoint to the API's `src/docs/openapi.ts`.
   A module starts as one file, `<feature>.ts`. Once it passes about 200 lines, split it the way
   `users/` is: `<feature>.controller.ts` (the routes), `.service.ts` (the rules), `.repository.ts`
   (the SQL), `.validation.ts` (zod) and `.types.ts` (row types).
   Code both APIs need goes in `packages/server/` (see its README), not copied into each.
3. **Permissions:** add the key in `database/seeds/001_roles_permissions.sql`.
4. **Dashboard:** a service in `src/services/`, hooks and components in `src/features/<feature>/`, a page
   in `src/app/[locale]/(dashboard)/`, the menu item in `src/components/layout/nav-items.js`, texts in
   `messages/en.json` and `messages/ar.json`.
5. **Tests:** a few cases in the API's `tests/api.e2e.test.mjs`.

Details per app: [dashboard](dashboard/README.md), [dashboard-api](dashboard-api/README.md),
[mobile-api](mobile-api/README.md), [database](database/README.md).

## Deploying

[deploy/hostinger/README.md](deploy/hostinger/README.md): one VPS with nginx, HTTPS, PM2 and PostgreSQL;
`deploy.sh` backs up the database, migrates, builds and restarts.
