# Dashboard API

The API behind the admin dashboard (Next.js route handlers, TypeScript, PostgreSQL). Every endpoint
is listed with its permission at **http://localhost:4030/api/docs** (Swagger, outside production).

```powershell
npm run dev:api          # from the repo root: http://localhost:4030
npm run typecheck:api
npm run test:api         # against a running API: see tests/api.e2e.test.mjs
```

Settings: [.env.example](.env.example) (copy to `.env.local`).

## Layout

```
src/
  app/api/v1/…/route.ts   one file per URL: exports GET / POST / … from a module
  modules/<feature>/      the feature: one <feature>.ts, or split into .controller / .service /
                          .repository / .validation / .types past ~200 lines (users/, members/)
  middleware/route.ts     route() / publicRoute(): sign-in, permission, errors, timing
  lib/                    db, audit, csv, mailer, fcm (push), storage + images, totp, rate-limit…
                          (db, errors, mailer, password, totp, rate-limit… wrap packages/server)
  config/                 env.ts (every setting, checked at start), constants.ts, brand.ts
  docs/openapi.ts         the Swagger spec: one line per endpoint in ROUTES
  instrumentation.ts      starts the background jobs
```

## Writing an endpoint

```ts
// modules/things/things.ts
const body = z.object({ nameEn: z.string().trim().min(1).max(100), nameAr: z.string().trim().min(1).max(100) });

// POST /api/v1/things { nameEn, nameAr } -> the thing
export const createRoute = route(
  async ({ req, user }) => {
    const b = await parseBody(req, body);
    const row = await queryOne(`INSERT INTO things (name_en, name_ar) VALUES ($1, $2) RETURNING *`, [b.nameEn, b.nameAr]);
    await audit(req, user.id, { action: "thing.create", entityType: "thing", entityId: row.id, summary: b.nameEn });
    return created(row);
  },
  { permission: "things.manage" },
);
```

- **Answers:** `ok(data)` / `created(data)`; errors are `throw new AppError("CODE", "English message")`
  (HTTP 400; 401 for sign-in problems). The dashboard shows its own text for each `code`
  (`dashboard/messages/*.json` → `errors`).
- **Database:** `queryOne` / `queryRows` / `withTransaction` from `lib/db.ts`, always with parameters
  (`$1`), never SQL built from strings.
- **Permissions:** `route(fn, { permission })`; for rules per field call `requirePermission(user, key)`.
  Super admin only: check `user.role_key === SUPER_ADMIN_ROLE`.
- **Audit:** `audit(req, userId, { action, entityType, entityId, summary, changes: diff(before, after, ["name", …]) })`
  for every change an admin makes (System → Audit log).
- **CSV:** lists take `?format=csv` and answer with `csvResponse(...)` from `lib/csv.ts`.
- **Background jobs:** add an entry to `JOBS` in `modules/jobs/jobs.ts` (name, every N minutes, run).
  Only one server runs a job at a time (a database lock) and every run is recorded.
- **Slow requests** (over `SLOW_REQUEST_MS`) and unexpected errors land in Error logs by themselves.
- **Docs:** add a line to `ROUTES` in `docs/openapi.ts`.
