# Database

The PostgreSQL schema and seed data shared by the Dashboard API and the Mobile API, and the runner that
applies them (`scripts/db.mjs`). The runner reads `DATABASE_URL` (and `SEED_*`) from the environment, or
from the first `.env.local` / `.env.production` it finds in `database/`, `dashboard-api/` or `mobile-api/`.

```powershell
npm run db:migrate    # applies new migrations, each in a transaction (recorded in schema_migrations)
npm run db:status     # applied / pending
npm run db:rollback   # runs the latest down.sql (development)
npm run db:seed       # roles, permissions, settings, notification types, first legal pages, first admin
```

## Layout

```
migrations/001_base/        up.sql + down.sql: everything the base needs
migrations/002_<feature>/   each change after that, in order
seeds/001_roles_permissions.sql
seeds/002_settings.sql
seeds/demo/                 optional sample data (npm run db:seed:demo, never in production)
```

## Rules

- A change is always a **new** numbered migration; never edit one that has run anywhere.
- `down.sql` undoes its `up.sql`.
- Primary and foreign keys on every table; indexes for the columns used in `WHERE`, `JOIN` and `ORDER BY`.
- Kinds and types are text with a `CHECK` (not Postgres enums), so adding one is a small migration.
- Seeds can run again safely (`ON CONFLICT … DO NOTHING / DO UPDATE`).
- A new permission: add it to `seeds/001_roles_permissions.sql` and run `npm run db:seed`.
