# Mobile API

The API for the mobile app and its web version (Next.js route handlers, TypeScript, PostgreSQL). Every
endpoint, error code and flow is documented at **http://localhost:4130/api/docs** (Swagger, outside
production): give the app developer that page, or `/api/openapi.json`.

```powershell
npm run dev:mobile       # from the repo root: http://localhost:4130
npm run typecheck:mobile
npm run test:mobile      # against a running API: see tests/api.e2e.test.mjs (it catches the SMS codes)
```

Settings: [.env.example](.env.example) (copy to `.env.local`).

## Layout

```
src/
  app/api/v1/…/route.ts   one file per URL
  modules/<feature>/      auth, profile, devices, notifications, feedback, support, legal, app, two-factor
  middleware/route.ts     route() / publicRoute(): sign-in, app version, maintenance, errors, timing
  i18n/messages.ts        every text the API sends, in English and Arabic (errors, labels)
  lib/                    db, cache, otp-delivery (email / SMS), google, apple, totp, rate-limit…
                          (db, errors, mailer, password, totp, rate-limit… wrap packages/server)
  config/                 env.ts, constants.ts, brand.ts
  docs/openapi.ts         the Swagger spec
```

## Conventions the app relies on

- **Envelope:** `{ success, data }` or `{ success: false, message, code }`. POST / PATCH failures are
  HTTP 400, GET failures HTTP 200 with empty `data` (screens show their empty state), 401 only for
  sign-in problems. The app branches on `code`; `message` is already in the app's language.
- **A new error code:** throw `new AppError("CODE", "English fallback")`, add its English and Arabic
  text to `ERRORS` in `i18n/messages.ts`, and list it on the endpoint in `docs/openapi.ts`.
- **Every request** checks the app version (`APP_UPDATE_REQUIRED`) and maintenance mode (`MAINTENANCE`).
  Routes that must work anyway pass `{ skipVersionCheck: true, skipMaintenance: true }`.
- **Data that is the same for everyone** (legal pages, help, settings) is cached for `CACHE_SECONDS`
  with `cached(key, ttl(), load)` from `lib/cache.ts`.
- **What members do** in the app (screens, events) comes in through `POST /app/activity` and shows on
  the member's page in the dashboard; a project's own events are just new `name`s.
