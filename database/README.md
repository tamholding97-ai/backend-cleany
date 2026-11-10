# Database

The PostgreSQL schema and seed data shared by Cleany's three APIs (the Dashboard API, the App API in
`mobile-api/` and the Companies API in `partner-api/`), and the runner that applies them
(`scripts/db.mjs`). The runner reads `DATABASE_URL` (and `SEED_*`) from the environment, or from the
first `.env.local` / `.env.production` it finds in `database/`, `dashboard-api/` or `mobile-api/`.

```powershell
npm run db:migrate    # applies new migrations, each in a transaction (recorded in schema_migrations)
npm run db:status     # applied / pending
npm run db:rollback   # runs the latest down.sql (development)
npm run db:seed       # roles, permissions, settings, notification types, first legal pages, first admin,
                      # Cleany's roles and permissions, services, areas, settings and the Cleany company row
npm run db:seed:demo  # also the sample companies (Sidra, Marjan, Najma): development only
npm run db:reset      # development: drops everything, migrates and seeds again
```

## Layout

```
migrations/001_base/          up.sql + down.sql: everything the base needs (admins, roles, members, legal…)
migrations/002_cleany_core/   Cleany: settings, services, areas, companies and their logins, staff and
                              services, customer addresses, bookings and everything on them, reviews,
                              the wallet ledger (wallet_tx: its trigger keeps companies.wallet_balance)
migrations/003_services_pricing/  Services & pricing: no prices in the catalogue (each company's own), the
                              time model and icons, the categories' colour and photo position, closed days,
                              companies' materials price, Cleany's review of companies' services, a wallet
                              per category (wallet_tx.category_key, moves, company_wallets kept by the trigger)
migrations/004_<feature>/     each change after that, in order (one per section, when it needs one)
seeds/001_roles_permissions.sql
seeds/002_settings.sql
seeds/003_project_roles.sql        Operations, Sales, Partnerships, Finance, Editor
seeds/004_cleany_permissions.sql   Cleany's permission keys and each role's defaults
seeds/005_cleany_catalogue.sql     made from the booking kit: npm run catalogue-seed -w packages/rules
                                   (the catalogue, and Cleany's services at the kit's rates)
seeds/006_category_photos.sql      the categories' photos (attachments rows for the files in seed-media/)
seeds/demo/001_cleany_demo.sql     sample companies, logins (password cleany123), their services (one new,
                                   one renamed, both waiting for review) and wallets (main and per category)
seed-media/catalogue/seed/         the categories' photos from the design, as WebP in three sizes: copied into
                                   the uploads folder (UPLOADS_DIR, default uploads/) by db:seed, if missing
```

The photos come from the app prototype's own pictures (`prototype/app/index.html`):
`node database/scripts/make-category-photos.mjs` makes them again, and `006_category_photos.sql` with them.

## Rules

- A change is always a **new** numbered migration; never edit one that has run anywhere.
- `down.sql` undoes its `up.sql`.
- Primary and foreign keys on every table; indexes for the columns used in `WHERE`, `JOIN` and `ORDER BY`.
- Kinds and types are text with a `CHECK` (not Postgres enums), so adding one is a small migration.
- Seeds can run again safely (`ON CONFLICT … DO NOTHING / DO UPDATE`).
- A new permission: add it to `seeds/004_cleany_permissions.sql` and run `npm run db:seed` (new keys go to
  the super admin and admin; a role's defaults are only filled in while it has no permissions yet).
- Services, areas and the booking settings come from `packages/rules` (the prototype's kits): change the
  kit, then `npm run catalogue-seed -w packages/rules` writes `005_cleany_catalogue.sql` again. It only
  adds what's missing; once the dashboard edits them, the dashboard is where they change.
- A company's wallet balances are never written directly: insert a `wallet_tx` row and the trigger keeps
  `company_wallets` (each wallet) and `companies.wallet_balance` (the total). Lock the company's row
  (`SELECT … FROM companies WHERE id = $1 FOR UPDATE`) before reading a balance you are about to spend.
