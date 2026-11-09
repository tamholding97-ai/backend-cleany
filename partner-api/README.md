# Companies API

The API of the dashboard's company pages (`dashboard/`, admin.cleany.qa/company) and the Team app: partner
companies' logins and, as the sections are built, their orders, team, services, profile and wallet (Next.js
route handlers, TypeScript, PostgreSQL). It was made from the Mobile API's skeleton; every endpoint is listed
at **http://localhost:4230/api/docs** (Swagger, outside production).

```powershell
npm run dev:partner        # from the repo root: http://localhost:4230
npm run typecheck:partner
npm run test:partner       # against a running API: see tests/api.e2e.test.mjs
```

Settings: [.env.example](.env.example) (copy to `.env.local`; `JWT_SECRET` must differ from the other APIs').

## What's here (the setup)

- **Sign-up** (`/auth/register` → the 6-digit code by email → `/auth/verify`): the login is made when the code
  is right, with a draft company (its application fills it in), or joined to the company that applied on the
  website with the same email. The answers never say whether an email already has a login; only the device
  that started a sign-up can finish it (its `signup` handle); 15 minutes, 5 tries, 3 codes a day.
- **Sign-in** (`/auth/login`), **refresh** (rotation: an old refresh token used again ends the sign-in),
  **sign-out** (this sign-in or everywhere, effective at once), **forgot / reset password** (a link to the
  dashboard's company pages, 3 days, once).
- **The account** (`/me`): the login (owner or manager), its company, the activation checklist (applied ·
  documents · agreement · funded · activated, from `@cleany/rules/statuses`) and whether customers can see it.
- **Devices** (the Team app's push tokens) and **notices** (the company's inbox).

In development without a mail server, the sign-up code (`devCode`) and the reset link (`devLink`) also come
back in the answer and go to the log, so everything can be tried locally.

## Layout

The same as the Mobile API's: `src/app/api/v1/…/route.ts` one file per URL; `src/modules/<feature>/`;
`src/middleware/route.ts` (`publicRoute` / `route`, with `ownerOnly`); `src/i18n/messages.ts` (every text in
English and Arabic, by error code); `src/docs/openapi.ts` (one line per endpoint in `ROUTES`).

**Every query is scoped to the signed-in company** (`ctx.user.companyId`): a company only ever reaches its own
data. Money actions and the logins are for the owner (`route(fn, { ownerOnly: true })`).
