# Dashboard

Cleany's dashboard at **admin.cleany.qa**, for Cleany's team and its partner companies: Next.js (App
Router), React, TanStack Query, Tailwind CSS and next-intl (English and Arabic, right-to-left), in the
Cleany look (champagne on ink, light and dark).

```powershell
npm run dev:dashboard    # from the repo root: http://localhost:3030
npm run lint:dashboard
```

## Two sides, one sign-in page

The sign-in page (`/login`) has a switch, **Company | Cleany team** (`features/auth/components/sign-in-switch.js`).
The browser remembers the last side; `?as=company` or `?as=team` picks one. Behind it the two sides stay
apart:

| | Cleany's team | A partner company |
| --- | --- | --- |
| Pages | `app/[locale]/(dashboard)/…` (`/dashboard`, `/bookings`…) | `app/[locale]/(company)/company/…` (`/company`, `/company/orders`…) |
| API | Dashboard API (`NEXT_PUBLIC_API_URL`) | Companies API (`NEXT_PUBLIC_COMPANY_API_URL`) |
| Sign-in | `features/auth/`, `lib/token.js`, `lib/api-client.js` | `features/company-auth/`, `lib/company-token.js`, `lib/company-api-client.js` |
| Who sees what | roles and permissions (`RequirePermission`) | Owner or Manager (`RequireOwner` for the logins and the wallet's money) |
| Menu and frame | `components/layout/` | `components/company-layout/` |
| Texts | `messages/*.json` | `messages/*.json` under `company.` |

- One browser holds one sign-in: signing in on one side signs the other out. `/` sends each person to
  their own side (`app/[locale]/page.js`); a company login that opens a team page lands on its own pages.
- A company's sign-in is a 15-minute access token and a 30-day refresh token: the company API client
  refreshes when the access token has expired and retries the call; a refresh token used twice ends that
  sign-in everywhere (the API's reuse detection). The team's sign-in is the base's (8 hours, two-step
  verification).
- A company signs up on the Company side (`/company/signup`) with its email and a 6-digit code; one that
  applied on the website uses the same email and finds its application. Until Cleany activates it, it lands
  on **Getting started** (the five steps from `@cleany/rules/statuses`); then on its Overview.
- Pages of sections not built yet show **Coming soon** (`components/layout/coming-soon.js`, `area="company"`
  for a company's page) with what the section will do.

With the sample data (`npm run db:seed:demo`), on the Company side, password `cleany123`:

| Login | Company | What it shows |
| --- | --- | --- |
| `ops@sidra.qa` | Sidra Cleaning Services (active) | the owner: everything |
| `desk@sidra.qa` | Sidra Cleaning Services | a manager: no Users page, no wallet money actions |
| `hello@marjan.qa` | Marjan Cleaning Services (agreement sent) | Getting started: the steps before activation |

Or create a company account: in development without a mail server, the code shows on the screen.

## Layout

```
src/
  app/[locale]/(auth)/                      the sign-in page (both sides); the team's forgot / reset password, invite
  app/[locale]/(dashboard)/<page>/page.js   Cleany's team (RequirePermission inside)
  app/[locale]/(company-auth)/company/      a company's sign-up, forgot / reset password
  app/[locale]/(company)/company/<page>/    a company's pages (/company is its Overview)
  features/<feature>/                       components/ and hooks/ (TanStack Query) per feature
  features/auth/, features/company-auth/    the two sign-ins
  features/company/                         a company's Overview, Getting started, checklist, password
  services/<feature>.service.js             the API calls (apiFetch, or companyFetch for the Companies API)
  components/layout/                        the team's sidebar, top bar and menu (nav-items.js); shared
                                            pieces (brand, theme, language, Coming soon, page header)
  components/company-layout/                a company's sidebar, top bar and menu (company-nav-items.js)
  components/ui/                            buttons, dialogs, tables, filters, searchable selects…
  lib/features.js                           which parts this project has (set by the generator)
  lib/brand.js                              the logo and photo files (public/brand/)
  styles/globals.css                        Cleany's colours (light and dark) as design tokens, the
                                            champagne (.btn-champ, .text-champ, .cleany-wordmark)
  fonts/                                    Instrument Sans, Bricolage Grotesque, Alexandria, IBM Plex
                                            Sans Arabic (self-hosted, Open Font License)
messages/en.json, messages/ar.json          every text, in both languages
```

## Adding a page

1. `services/things.service.js`: the API calls (`apiFetch` for the team, `companyFetch` for a company).
2. `features/things/hooks/use-things.js`: queries and mutations (refresh the list after a change).
3. `features/things/components/things-view.js`: the screen, built from `components/ui`.
4. The page: `app/[locale]/(dashboard)/things/page.js` wrapped in `RequirePermission`, or
   `app/[locale]/(company)/company/things/page.js` (in `RequireOwner` if only the owner may open it).
5. The menu item: `components/layout/nav-items.js` (`permission`, and `feature` / `superAdmin` if needed)
   or `components/company-layout/company-nav-items.js` (`ownerOnly` if needed).
6. `messages/en.json` and `messages/ar.json`: the texts (the same keys in both; a company's under
   `company.`), and the API's new error codes under `errors` (or `company.errors`).

Colours come from tokens (`bg-surface`, `text-ink`, `text-muted`, `border-line`, `bg-brand`…), so pages
work in dark mode with no extra work. The champagne gradient is `.btn-champ` (not `bg-…`: tailwind-merge
would drop it next to another `bg-` class). Error texts come from `useErrorMessage()` (the team) or
`useCompanyErrorMessage()` (a company), by the API's `code`.
