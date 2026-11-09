# @cleany/server

Server code both APIs share, so a fix lands in one place. The APIs import it through their own
`src/lib/` files (`@/lib/db`, `@/lib/errors`…), which pass in their settings; the rest of their code
never imports this package directly.

| File | What | Settings it takes |
| --- | --- | --- |
| `db.ts` | PostgreSQL pool, `queryRows`, `queryOne`, `withTransaction` | `createDb(() => ({ url, ssl, max }))` |
| `errors.ts` | `AppError` and the errors every API has | — |
| `response.ts` | The response envelope: `ok`, `okWith`, `created`, `fail` | — |
| `locale.ts` | `getLocale`, `localized`, `clientIp` | — |
| `mailer.ts` | SMTP sending that never throws | `createMailer(() => ({ host, port, … }))` |
| `password.ts` | bcrypt hashing, timing-safe checks, temporary passwords | — |
| `totp.ts` | Two-step verification: codes, backup codes, the secret encrypted at rest | `createSecretBox(() => ({ key, devSeed }))` |
| `rate-limit.ts` | In-memory fixed-window rate limits | — |

Not here on purpose: `jwt.ts` (each API has its own issuer, audience, secret and claims) and
`error-log.ts` (each API logs different things). Keep this package free of `@/` imports and of
anything only one API needs.
