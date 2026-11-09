# Companies' dashboard

The dashboard for Cleany's partner companies, at **partner.cleany.qa**: Next.js (App Router), React,
TanStack Query, Tailwind CSS and next-intl (English and Arabic, right-to-left), in the same Cleany look
as the main dashboard. It talks only to the Companies API (`NEXT_PUBLIC_API_URL`, `partner-api/`), which
the Team app uses too, so a company's logins work in both.

```powershell
npm run dev:partner-dashboard    # from the repo root: http://localhost:3032
npm run lint:partner-dashboard
```

With the sample data (`npm run db:seed:demo`), sign in with password `cleany123` as:

| Login | Company | What it shows |
| --- | --- | --- |
| `ops@sidra.qa` | Sidra Cleaning Services (active) | the owner: everything |
| `desk@sidra.qa` | Sidra Cleaning Services | a manager: no Users page, no wallet money actions |
| `hello@marjan.qa` | Marjan Cleaning Services (agreement sent) | Getting started: the steps before activation |

Or create a company account: in development without a mail server, the code shows on the screen.

## How it differs from the main dashboard

- **Its own address** (partner.cleany.qa) and its own sign-in cookie name (`cleany_partner_token`): on
  your computer both dashboards run on localhost, where cookies are shared between ports, so signing in
  here never touches the main dashboard's sign-in.
- **Sign-in:** a 15-minute access token and a 30-day refresh token (`lib/token.js`). The API client
  (`lib/api-client.js`) refreshes once when the access token has expired and retries the call; a refresh
  token used twice ends that sign-in everywhere (the API's reuse detection).
- **Sign-up:** email and password, then a 6-digit code by email (`features/auth/components/`). A company
  that applied on the website signs up with the same email and finds its application.
- **Two roles instead of permissions:** Owner and Manager. Menu items and pages marked `ownerOnly`
  (`components/layout/nav-items.js`, `RequirePermission ownerOnly`) are for the owner.
- **Getting started** (`features/company/`) shows the five activation steps from
  `@cleany/rules/statuses` (`activationChecklist`) until Cleany activates the company; then it leaves the
  menu and logins land on the Overview.

## Layout

```
src/
  app/[locale]/(dashboard)/<page>/page.js   pages behind sign-in
  app/[locale]/(auth)/                      sign-in, sign-up (with the code step), forgot / reset password
  features/auth/                            the auth provider (account, company, checklist), forms, guards
  features/company/                         Overview, Getting started, the checklist, Password & sign-in
  services/<feature>.service.js             the API calls (apiFetch)
  components/layout/                        sidebar, top bar, nav-items.js (the menu), coming-soon.js
  components/ui/                            the same kit as the main dashboard
  styles/globals.css, fonts/                the Cleany look (shared with the main dashboard for now)
messages/en.json, messages/ar.json          every text, in both languages
```

Screens shared with the main dashboard (an order's page, the wallet's history) move into a shared
package when the Bookings section is built (see `BUILD-PLAN.md`); until then the two copies of
`components/ui` stay identical.

## Adding a page

1. `services/things.service.js`: the API calls (the Companies API answers only for the signed-in company).
2. `features/things/hooks/use-things.js` and `features/things/components/things-view.js`.
3. `app/[locale]/(dashboard)/things/page.js` (wrapped in `RequirePermission ownerOnly` if only the owner
   may open it), the menu item in `components/layout/nav-items.js`.
4. The texts in `messages/en.json` and `messages/ar.json` (the same keys in both), and the API's new error
   codes under `errors`.
