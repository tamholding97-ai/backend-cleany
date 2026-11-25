# Cleany: build plan

Cleany's platform in Qatar: the website, Cleany's main dashboard, the companies' own dashboard and the APIs
behind the customer app and the Team app (partner companies), in English and Arabic.

The spec for every screen is in `prototype/`:
- `prototype/app/index.html`: the Cleany app prototype v1.8 (open it on a computer). The customer app, the
  Team app for partner companies, and on the right the "dashboard controls" that show what the main dashboard
  sets. Its written spec, with every endpoint, status, rule and setting, is `docs/cleany-app-v1.8.md`.
- `prototype/website/index.html`: the website design (one page, English and Arabic).
- `docs/cleany-website-dashboard-v4.md`: what the earlier PHP dashboard on cleany.qa does (booking requests,
  partner program, wallets), useful wording and flows.

The prototypes are the spec for layout, fields, statuses, wording and look. Their code is not shipped: every
screen is rebuilt here, backed by the APIs and PostgreSQL.

## How it fits together

```
cleany.qa ............ website ───────────────┐
customer app ......... iOS · Android · web ───┴──> App API ────────┐
admin.cleany.qa ...... Cleany's team ──────────> Dashboard API ──┼──> PostgreSQL (one database)
admin.cleany.qa ...... partner companies ─────┬──> Companies API ──┘
Team app ............. companies' phones ─────┘
```

| Folder | What | Local |
| --- | --- | --- |
| `website/` | cleany.qa (Next.js) | :3031 |
| `dashboard/` | the dashboard (admin.cleany.qa): Cleany's team, and the partner companies under `/company` | :3030 |
| `dashboard-api/` | Dashboard API: Cleany's team (api.cleany.qa) | :4030 |
| `mobile-api/` | App API: the customer app, and the website's booking form and partner application (app-api.cleany.qa) | :4130 |
| `partner-api/` | Companies API: the dashboard's company pages and the Team app (partner-api.cleany.qa) | :4230 |
| `packages/server/` | the base's shared server code (database, errors, mail, passwords…) | |
| `realtime/` | the live service: Socket.IO next to the APIs (Cleany Mart: orders' changes, drivers' positions) | :4330 |
| `packages/rules/` (`@cleany/rules`) | Cleany's rules, used by all three APIs: the booking kit, the partner kit, statuses, money | |
| `database/` | PostgreSQL migrations and seeds (one database, `cleany`) | :5432 |

Each audience has its own API and its own tokens, so a company can only reach its own orders, team and wallet,
and a customer only their own bookings.

## Decisions (9 November 2026)

- **Three APIs, one database**, as above. Business rules live once, in `packages/rules` (`@cleany/rules`).
- **One dashboard for everyone: admin.cleany.qa.** One sign-in page with a switch, **Company | Cleany team**
  (the browser remembers the last one). Cleany's team sees the main menu, limited by role; a partner company
  sees its own menu under `/company/…` (owner: all of it; manager: all but the logins and the wallet's money).
  Behind it the two kinds of accounts stay apart: the team signs in through the Dashboard API, companies
  through the Companies API (also the Team app's). cleany.qa is the website only, so its partner page can be
  cleany.qa/partner.
- **Tenants:** each partner company is a tenant in one shared database: everything that is a company's
  (logins, team, services, orders and everything on them, reviews, wallet) carries its `company_id`, and the
  Companies API answers only for the signed-in company. Shared: categories, areas, rules and fees, customers,
  app and website content. **Row-level security** in PostgreSQL is added with Orders and Wallet, so the
  database itself refuses another company's rows.
- **Applying, and logins (decided with Partners):** there is no sign-up on admin.cleany.qa. A company applies on the
  website's partner page (cleany.qa/partner) or in the Team app, without a login: its email, confirmed with a
  code, opens its application (saved as it goes, from any device), its answers to Cleany's questions, and a new
  application after a decline; an unsent application gets one reminder email after a day. The CR number, the
  contact person's residence permit (QID) and every document are optional. Its first login comes with Cleany's
  approval: the owner, from the contact person, gets a "Welcome to Cleany" email with a link to set the password
  (7 days; the partner page sends a new one). A declined company's logins stop.
- **Company accounts** are shared by the dashboard's company pages and the Team app. The first account of a company
  is its **Owner** (made by the approval); the owner invites colleagues as **Owner** or **Manager** (a manager does
  everything except the wallet's money actions and the logins). The same logins sign in to the Team app.
- **Field staff** (cleaners, technicians) are the company's team members; the office assigns them. **Decided 12
  November: they sign in to the Team app** with an employee ID (E1001…, unique across companies) and a password the
  owner or manager sets on the member's page (Team app sign-in: turn on, new password, turn off). They see only their
  own schedule and jobs and run the job steps (on the way, arrived, start, checklist, finish, payment collected; a
  site visit's inspection) and report issues to the office. Their tokens work on the Companies API's `/staff`
  endpoints only (`partner-api/src/modules/staff`), with their own sessions (`staff_sessions`).
- **Cleany is company no. 1** (`companies.kind = 'cleany'`): its own team, no wallet, no order fees. **Decided 11 November:
  Cleany's own operations run in its own company dashboard** (admin.cleany.qa/company, its own logins, like a
  partner's): its team, working hours, schedule and, with Bookings, its orders. The main dashboard runs the platform
  (partners, catalogue and prices, Cleany's services, customers, the app and the website, reports, settings) and
  oversees every company (the Schedule, and later Bookings, across companies). Cleany's company pages hide what is a
  partner's only (Getting started, Services & prices, Company profile, Wallet, Documents & agreement). Its first login
  is SEED_CLEANY_OWNER_EMAIL (database/scripts/db.mjs); the sample one is ops@cleany.qa.
- **Order fees (v1.8, no packages):** each order a customer books with a partner takes the commission in the
  company's agreement (15 % by default) from its wallet when the order arrives; a request priced by quotation is
  charged when the customer accepts the final quotation. A cancelled or unfulfilled order gives the fee back. An
  order may take the balance below zero. (Since 10 November the fee comes from the order's category wallet and
  a company shows where its category wallets hold money: see Services & pricing below.)
- **Partner orders paid online** go through Cleany's payment gateway: the amount is credited to the company's
  wallet (`order_payment`) and paid out on the agreement's settlement days (14 by default) as `payout` rows,
  with a Payouts list for Finance. Cash and card-to-the-team payments stay with the company.
- **Every value v1.8 left "to confirm"** (the fee, the free 45-minute site visit, the 3-day final quotation,
  delivery fees, rates, times of day) is a dashboard setting (`platform_settings`), defaulting to the
  prototype's value, so none of them blocks the build.
- **Website:** built from the design, with the six-step booking form (shared with the app) instead of the
  WhatsApp request form, and the partner program page with its application (cleany.qa/partner). The
  WhatsApp button stays.
- **Hosting:** a Hostinger VPS (KVM 2) at go-live (`deploy/hostinger/README.md`). Real records in the current
  PHP dashboard, if any, are imported then.
- **Look:** the champagne Cleany wordmark (the logo as a mask filled with the champagne gradient, never blue),
  the app's champagne sparkle as the icon, Bricolage Grotesque and Instrument Sans (English), Alexandria and IBM
  Plex Sans Arabic (Arabic). Light mode in the website's paper and sand, dark mode in the app's night; the side
  menu is night in both. English and Arabic are complete versions (`/en`, `/ar`).
- **The super admin** seeded locally is `admin@cleany.qa` (a placeholder): set `SEED_SUPER_ADMIN_EMAIL` to the
  real address in `dashboard-api/.env.production` before seeding the server.

## Decisions: Services & pricing (10 November 2026)

- **One catalogue, each company's own prices.** Cleany's team keeps the catalogue: the 11 categories and their
  services, with how long each job takes (the time model: base + per room + per bathroom, or m² per
  worker-hour; a minimum). No prices in it. Each company, **Cleany included (company no. 1)**, offers catalogue
  services at its own prices: per worker-hour, fixed for the visit, "from" a starting price, or by quotation,
  with its own minimum hours and its own price for cleaning materials. Only cleaning services with a time model
  can be hourly or fixed; the others always go to a quotation. One price calculator for everyone
  (`packages/rules/src/pricing.ts`): the app, the website and the dashboard's preview give the same price.
- **Cleany's team reviews what customers read.** A partner's new service, or a new name or description on a live
  one, waits on Services to review (Partners) until approved; customers keep seeing the live text meanwhile.
  Prices and switching a service on or off go live at once. Turned down, the company sees why and can change
  and send it again. Cleany's own services need no review. Partners' service photos come with Partners
  (section 2), reviewed the same way.
- **A wallet per category.** Each company has a main wallet, where money arrives (bank transfers Cleany
  confirms), and a wallet for each category it works in. The owner moves money from the main wallet to a
  category (or back, or between categories). A category is **open** while its wallet holds money: only then
  do its services show in the app, and only then can the company change them (closed, the company's Services &
  prices page shows it read-only with "Move money to open it"). Each order's fee comes from its category's
  wallet. A company shows in the app while it is an active partner with an active account and at least one of
  its services shows. Cleany needs no wallet: its categories are always open.
- **The booking form's wording stays in the kit** (`packages/rules`); its numbers live in the dashboard: services
  per visit, hours per service, the longest visit, rounding, VAT, team sizes, hours, times of day, how early and
  how far ahead, **closed days** (public holidays) and the discounts (first booking, quiet mornings; one per
  visit, the largest, never on materials).

## Decisions: the apps' requests (14 November 2026)

The mobile team's list "What the Cleany apps need from the backend" (14 November; items C…, P…, B…), answered
item by item in `docs/mobile/REQUESTS.md`; the guide for the apps' developers is `docs/mobile/README.md`.

- **Team app sign-in stays as built (12 November).** The company's owner and managers sign in with their email
  and password (the dashboard's company logins); **team members sign in with their employee ID** (E1001…) and the
  password the company sets on the member's page, not an email. They reset it through the company (a new
  password on the member's page); they change it themselves in the app. The Companies API's "no login" line was
  out of date.
- **Quotations without the first estimate or the customer's visit approval**, for every company, Cleany
  included (step 2). A request priced by quotation: the company books the site visit straight from *received*
  (day, time, technician; the customer is told) → the technician (or the office) records the inspection and
  sends the final quotation → the customer accepts or declines → accepted, it is booked like any other order
  (accept at a time, assign, start, finish, payment). The initial quotation and the visit approval go;
  `visit_approval` / `visit_approved` stay only for requests already in them.
- **Cleany Shop deliveries in the Team app** (step 3), run by Cleany's own company: its drivers become Cleany
  team members with Team app sign-ins; a new shop order waits to be accepted, is assigned to a driver, picked
  up, on the way, delivered (photos, cash or card).
- **Customer sign-up with a mobile number and an email.** The mobile number is confirmed by the SMS code at
  sign-up; the email is kept and confirmed afterwards by one email holding a **Confirm my email** button and the
  same as a 6-digit code (24 hours; "Send email again" in Profile). Nothing waits for the email: booking works
  before it is confirmed. App bookings need no extra code (the account's mobile number is confirmed). A code
  for the website's guest bookings is proposed (to decide with the SMS gateway).
- **Cash that differs from the total is allowed** (step 2): the team records what it collected, both amounts
  are kept and the order shows "collected X of Y"; what is still owed shows on the customer's booking (`due`).
- Also decided: **Start works straight from Assigned** (On the way and Arrived are optional; Start records the
  arrival); the booking keeps every answer of the form, the map pin, the building name, the floor, the accepted
  Terms version and the customer's photos and videos (kept private); repeat bookings (how often) are kept on the
  booking but not created yet; both APIs' Swagger shows real schemas; test accounts and sample bookings in
  `database/seeds/demo/006_app_testing_demo.sql` (run again any time: fresh dates). On the server, nginx's live
  copy is edited by hand (certbot changed it): the App API's location for `/api/v1/bookings/{id}/files` needs
  `client_max_body_size 110m` (see `deploy/hostinger/nginx.conf`).

## Main dashboard (admin.cleany.qa)

| Group | Page (address · permission) |
| --- | --- |
| | Overview (`/dashboard`) |
| Operations | Bookings (`/bookings` · `bookings.view`) · Schedule (`/schedule` · `schedule.view`: every company's, to oversee) · Cancellation requests (`/cancellations` · `bookings.view`) · Support requests (`/support-requests` · `supportRequests.manage`) |
| Customers | Customers (`/members` · `members.view`) · Reviews (`/reviews` · `reviews.manage`) · Feedback (`/feedback` · `feedback.manage`) |
| Partners | Applications (`/applications` · `applications.view`) · Companies (`/companies` · `companies.view`) · Services to review (`/service-reviews` · `companies.view`, deciding `companies.manage`) · Documents (`/documents` · `companies.view`, reviewing and dates `applications.manage`, `companies.manage` or `shop.add`) · Wallets (`/wallets` · `wallets.view`) |
| Services & pricing | Categories & services (`/services` · `catalogue.view`) · Cleany's services (`/cleany-services` · `catalogue.view`) · Booking form & rates (`/booking-form` · `catalogue.view`) · Offers & discounts (`/offers` · `offers.manage`) · Areas & hours (`/areas` · `catalogue.view`); changes need `catalogue.manage` |
| Cleany Shop | Products & stock (`/shop/products` · `shop.view`) · Shop orders (`/shop/orders` · `shopOrders.manage`) · Delivery & drivers (`/shop/delivery` · `shop.view`) · Shop reports (`/shop/reports` · `reports.view`) |
| Customer app | Home & pop-up (`/app-home` · `appContent.manage`) · Offers & news (`/app-news` · `appContent.manage`) · Notifications (`/notifications` · `notifications.send`) · Help & support (`/support` · `support.manage`) · Legal pages (`/legal` · `support.manage`) |
| Website | Website content (`/website` · `website.manage`) · Inquiries & leads (`/inquiries` · `inquiries.manage`) · Visitors (`/visitors` · `visitors.view`) |
| Reports | Reports (`/reports` · `reports.view`) |
| Admin | Admins · Roles · Permissions (the base's) |
| Super admin | App versions · Maintenance · Background jobs (the base's) |
| System | Settings · Audit log (Cleany's team's changes and the companies' change logs: by who, company, action, dates) · Error logs (the base's) |

Roles: **Super Admin** (everything), **Admin** (everything but the Super admin section), **Operations**
(bookings, schedule, Cleany team, support requests, reviews, shop orders), **Sales** (bookings, customers,
inquiries, visitors, reports), **Partnerships** (applications, companies, wallets to view), **Finance**
(wallets, refunds, reports), **Editor** (website, customer-app content, help and legal). Permissions are
ticked on the Permissions page; the defaults are in `database/seeds/004_cleany_permissions.sql`.

## Company pages (admin.cleany.qa/company)

| Page | Who |
| --- | --- |
| Getting started (until the company is activated): the application and documents, the agreement signed online, funding the wallet with the activation amount, and the checklist Documents approved · Agreement verified · Wallet funded · Activated by Cleany | Owner, Manager |
| Overview: new orders to accept, today's jobs, quotations to send, balance, "visible on Cleany", rating | Owner, Manager |
| Orders: Upcoming · Active · Past; accept, assign the team, on the way → finish, payment collected; quoted requests step by step; cancellation requests | Owner, Manager |
| Schedule: jobs and site visits by team member | Owner, Manager |
| Team: cleaners and technicians, what they're trained for, shifts and days off | Owner, Manager |
| Services & prices: per category it works in, the wallet and whether it's open, the catalogue's services with the company's own name, description, price, minimum hours and on/off; new services and new text sent to Cleany; the materials price; moving money between the wallets (owner) | Owner, Manager |
| Company profile: English and Arabic, photos, areas, hours; send for review, publish changes | Owner, Manager |
| Wallet: balance, add funds by bank transfer with the slip, order fees, order payments and payouts, refunds, history by month, receipts | Owner (money actions), Manager (view) |
| Reviews · Reports | Owner, Manager |
| Account: users and invitations (owner only), documents and agreement, language, password | Owner, Manager |
| Change log (`/company/change-log`): who changed what (products, prices, stock, categories, branches, the shop's profile and delivery, logins, the team), each field before → after, Cleany's changes to the shops as "Cleany"; also on the company's page for Cleany's team | Owner, Manager |
| Email notices (`/company/email-notices`, after delivery 8): the shop notices the login also gets by email (new orders, cancellations, orders running late, complaints, new returns; low stock), each on or off | Every login of a company that runs a shop, its role's kinds |

The same pages, in the Team app's own layout, use the same Companies API endpoints.

## The data

`database/migrations/002_cleany_core` (setup) holds what everything else builds on:
- **Catalogue:** `service_categories` (the booking kit's 11, with their colour and photo position; the photo is
  an attachment), `service_types` (their services and the time model; no prices), `service_areas`,
  `service_closed_days`.
- **Companies:** `companies` (Cleany first; partner and account status, commission, settlement days, profile),
  `company_users` (Owner / Manager) with `company_user_sessions`, `company_user_codes` (sign-up codes),
  `company_user_tokens` (password resets and invitations), `company_user_devices` (Team app push),
  `company_notices` (the companies' inbox), `company_staff` (team members, no login), `company_services` (each
  company's catalogue services at its own prices, with Cleany's review: `review_status`, `pending_changes`).
- **Customers:** the base's `members` (shown as Customers) and `customer_addresses`.
- **Bookings:** `bookings` (one visit: company, customer or the website's contact details, one category,
  property, address, time of day and exact arrival, team size, hours, the kit's answers, prices, payment,
  status), `booking_lines` (the service types in the visit), `booking_events` (the timeline: every status and
  action, by whom), `booking_quotes` (initial and final quotations, kept apart), `booking_site_visits` (the
  visit and the inspection), `booking_assignments` (team members on the job), `booking_payments`,
  `cancellation_requests`, `reviews`.
- **Wallets:** `wallet_tx`, the ledger: deposits, moves between a company's wallets, order fees, order
  payments, payouts, refunds, adjustments; each row in the main wallet or a category's (`category_key`). The
  balances are the sums of the rows that count (successful or refunded), kept by a trigger in
  `company_wallets` (one row per wallet) and `companies.wallet_balance` (the total).
- **Settings:** `platform_settings` (key → JSON): booking rules, wallet, fees, app home and pop-up, shop.

Each later section adds its own migration: partner applications and agreements, support requests, offers and
news, the shop, website content, inquiries and visitors.

## How to work through it

One section at a time, as in the base's README "Adding a feature": migration → the rules in
`packages/rules` → the API module(s) (Dashboard API for Cleany's team; Companies API when companies use it;
App API when the app or the website does), each with its permission, `audit(...)` and OpenAPI line →
permission keys in `database/seeds/004_cleany_permissions.sql` → the dashboard page(s) (service, hooks,
components, page, menu item, texts in both languages) and the company pages (`/company/…`) → API tests.
Then `npm run check`, the tests, a look in English and Arabic, light and dark, at phone width, and a commit to
`dev`. Pages not built yet show "Coming soon".

Screens both sides use (the order page, the quotation steps) are written once and shared by Cleany's pages and
the company pages.

## Phase 0: the setup (9 November 2026)

- Made from project-base with `specs/cleany/cleany.yaml`: website, main dashboard, Dashboard API, App API,
  database, deploy files.
- Added: the Companies API (sign-up with the email code, sign-in, refresh, forgot / reset password, the
  account with the activation checklist, devices, notices) and the dashboard's company pages (the shared
  sign-in page, sign-up with the code, Getting started, the full menu).
- `packages/rules` (`@cleany/rules`): the booking kit and the partner kit taken from the prototype, statuses, money helpers.
- The core database above, the Cleany catalogue seed (Cleany as company no. 1, the 11 categories and their
  types, areas, settings), the roles and their permissions, and demo data (`npm run db:seed:demo`: Sidra,
  active, and Marjan, waiting for activation).
- Both dashboards in the Cleany look with their full menus.

## Section 1: Services & pricing (10 November 2026)

- Migration `003_services_pricing` (the decisions above), the categories' photos from the design
  (`006_category_photos.sql` and `database/seed-media`), Cleany's services at the kit's rates, demo services
  and category wallets for Sidra and Najma.
- `packages/rules`: the price calculator (`pricing.ts`), who shows where and the price checks (`catalog.ts`), the
  booking and discount settings (`settings.ts`), with tests.
- Dashboard API: the catalogue (categories, services, order, photos), areas, closed days, hours, the booking
  form's rules, discounts, the price preview, Cleany's services, Services to review (each decision goes to the
  company's inbox).
- Companies API: Services & prices (offer, change, remove; the review rules), the materials price, the wallets
  and moving money (owner); "visible to customers" now counts the services that show.
- App API: the catalog (categories with photos, who offers what, the lowest prices, the booking form's
  hours, closed days and discounts), a category's services and companies (Cleany first), and the estimate.
- Dashboard: Categories & services, Cleany's services, Booking form & rates (with the preview), Offers &
  discounts, Areas & hours, Services to review (with its badge); the company's Services & prices.
- Tests: the calculator and the rules (19), and end to end in all three APIs, the review going from a company to the team
  and back.

## Sections, in this order

1. **Services & pricing:** done (above).
2. **Partners:** the application (the website's partner page, the company pages, the Team app), review,
   request information, approve or decline, the agreement (terms, signed online, verified), companies
   (profile and services reviewed and published, the categories they work in, activate, suspend, reinstate,
   commission), partners' service photos (reviewed like their text). Company pages: Getting started, Company
   profile, Account (users and invitations).
   Added (11 November): the signed agreement as a PDF for both sides (emailed when signed and when verified);
   changing a company's contact email, confirmed by the new address; **Add company** for Super admin and Admin
   only (`companies.add`): invite it to apply, or add it approved. Still open: agreements signed on paper (to
   decide later).
3. **Team & schedule:** Cleany's team and each company's team; shifts, days off, skills; the schedules.
4. **Bookings:** the order engine, from the website's form and the app: estimate or quotation, initial
   quotation → site visit → inspection → final quotation, the exact arrival time, assigning a trained team,
   the job steps and checklist, payments (cash, card to the team, payment link, online), reschedule,
   cancellation requests, unable to fulfil, notifications. On both sides of the dashboard, and the App API.
5. **Wallets:** bank-transfer deposits with the slip, confirm or reject, order fees and their refunds (from and
   to the category's wallet), order payments and payouts, adjustments, receipts, monthly reports, wallet
   settings, low-balance notices (per category), the ledger on the company's Wallet page.
6. **Customers & reviews:** customers, addresses, their bookings and payments; reviews and moderation;
   support requests; feedback.
7. **Customer app:** Home & pop-up (categories, next free times), Offers & news, Notifications, Help & legal,
   App versions; the rest of the App API.
8. **Cleany Shop:** products and stock, the cart and checkout endpoints, orders, delivery windows, fees, free
   delivery, drivers, tracking.
   Done (12 November): migration `012_shop`, `packages/rules/src/shop.ts` (fees, delivery times, tracking, the
   customer's notices) with tests; the App API's `/api/v1/shop/…` (catalogue, a guest's cart joining the
   customer's, delivery times, checkout with `Idempotency-Key`, orders, tracking, cancel, buy again); the
   Dashboard API's products & stock (every change kept), delivery settings and drivers, shop orders step by step;
   the job `shop-visit-orders` (a cancelled visit's order moves to the next day). Still waiting: online payment
   (the card gateway) and the driver's live position on a map (Google Maps); the arrival is estimated until then.
9. **Website:** the design in English and Arabic, the booking form at /book, the partner application, the
   content editor (draft → Publish), inquiries and company profile downloads, visitors without cookies.
   Part 1 done (14 November): the approved design (prototype/website: its stylesheet, pictures and texts in
   `packages/rules/src/website-content.json`, the water background, sliders, reveals) on every page; every "Book"
   opens `/book` on its catalogue service; `/book` (six steps on the App API: catalogue, estimate, free times,
   booking request) and `/book/track` (the private link: status, quotations, decisions); Privacy and Terms show
   the texts published in the dashboard (Legal pages). The App API's catalogue now lists the areas.
   Part 2 done (14 November): Website -> Website content in the dashboard: every text in English and Arabic (by
   section, with search), the services' titles and descriptions, the contact details, the social links and the
   partner logos (uploaded), as a draft; Publish puts it on cleany.qa within a minute (App API
   GET /website/content); earlier versions can be brought back. Part 3 done (14 November): /contact (a message to the team,
   and the company profile PDF to download after leaving a name and contact) -> Website -> Inquiries & leads (status,
   notes, CSV, the campaign each came from; email alerts; the profile PDFs; the office's connections); Website ->
   Visitors (page views counted without cookies: by day, pages, sources, campaigns, devices, languages); a cookie
   banner, and the TikTok Pixel only after Accept (events: a booking sent, a partner application, a message, a
   profile download). The Terms of use and the Privacy policy (covering the pixel and the visit counting) and Help & Support's contact and FAQs: published 15 November (migration 027, docs/legal).
10. **Reports:** bookings, revenue, payments, order fees, payouts, companies.
    Done (14 November): Reports in the dashboard (reports.view) and each company's own Reports: a period (this
    month, last month, 30 or 90 days, this year, chosen dates) against the one before; bookings, completion, revenue
    (Cleany's own and the partners'), payments by method and what's owed, order fees net of refunds, deposits and
    payouts; by day or month; by category, status, source and area; cancellations; each company; Cleany Shop; CSV.
    QA handover (15 November): docs/qa/README.md (where, the accounts, what is not connected yet, what to test,
    how to report a bug) and scripts/smoke.mjs (npm run smoke: a read-only check of the live server).
11. **Go live:** the VPS, domains and HTTPS, email, an SMS gateway, a card gateway, Firebase, Google Maps, the
    import of real records, and the apps connected to the App API and the Companies API.

## The apps' requests, in this order (14 November 2026)

1. **Booking requests and test data:** done (14 November). Migration `014_app_requests`; sign-up with a mobile
   number and an email (the email confirmed later); every answer of the booking form, the address's pin,
   building name and floor, the Terms version; photos and videos with a request (shown to the company, its team
   member and Cleany's team, also in the dashboard's order page); the booking's detail and list with the
   company, team, times, money, cancellation, what is owed and the tabs' counts; saved addresses with home /
   work / other, the property type and the floor; availability says `no_team` when nobody trained works then;
   the Team app's Start from Assigned; the photos on the employee's job; Swagger with real schemas in both
   APIs; the test accounts; the mobile developers' guide (`docs/mobile`).
2. **The Team app:** the new quotation flow (above) with the technician sending it, photos when finishing and
   with the inspection, "my jobs" (active and past), the cash collected against the total, the reason when
   unable, the customer's time of day and free times when accepting, totals for Home, the notices' kinds.
   Part 1 done (14 November): the quotation flow (migration `015_quote_flow`): the site visit booked from
   *received*, no initial quotation; the technician records the inspection with up to 4 photos and sends the final
   quotation from the Team app (`POST /staff/jobs/{id}/final-quote`); `quoteRules` (VAT, validity) for its
   preview; the inspection's photos shown to the company, its team, the customer and Cleany's team; the dashboard's
   order page books the visit first (and Start from Assigned there too).
   Part 2 done (14 November): the end of a job: up to 4 photos when finishing (`finishPhotos`); any cash amount kept
   as taken, less than the total leaving the payment `outstanding` with the rest collected later ("collected X of
   Y": `money.collected` and `money.balance`; the customer's `due`); the reason when unable optional and shown to the
   customer.
   Part 3 done (14 November): My jobs (`GET /staff/jobs`, Active and Past, with `startOpensAt`: an hour before the
   arrival time, shown by the app, not enforced); the employees' own notices (migration `016_staff_notices`: a job
   given or taken off, moved or cancelled, a site visit, the customer's answer to their quotation) with
   `GET /staff/notices` and push registration (`POST /staff/devices/register`; push itself with Firebase); every
   notice kind and its `data` documented for both roles.
   Part 4 done (14 November), and with it step 2: the customer's time of day with its hours (`window`) on orders;
   the times to offer when accepting (`GET /orders/{id}/slots`) and for the site visit (`/visit-slots`, with the
   free technicians); Home's totals (`counts.total`, `completed`, `waiting`); each member's `jobsToday`.
3. **Cleany Shop in the Team app:** shop orders for Cleany's company: accept or reject, assign a driver,
   picked up, on the way, delivered with photos and the payment.
   Part 1 done (14 November): a new order is `placed` and waits to be accepted (migration `017_shop_team`: the
   status, `accepted_at`, the delivery's team member `staff_id`; who cancelled or did a step can be the company or
   a team member). The Companies API, for Cleany's company only (`CLEANY_ONLY`): `GET /shop/orders?tab=new|current|
   past` with counts, `GET /shop/orders/{id}`, accept, reject with a reason (the stock back, anything paid refunded,
   the customer told why), the delivery's candidates with hints (on shift, jobs, deliveries, Team app sign-in) and
   assign (the member told in the Team app; the one before too). Cleany's company's bell: `shop_new`,
   `shop_cancelled`, `shop_moved`. The dashboard's Shop orders: a To accept tab first, Accept as the first step, the
   Team app's driver shown (sent out without choosing a driver). The customer: `shop_accepted`, the reason with a
   rejection, cancelling while placed or accepted. The dashboard's own drivers (`shop_drivers`) stay for now; once
   Cleany's drivers are team members they can go (to decide).
   Part 2 done (14 November), and with it step 3: the deliveries (migration `018_shop_delivery`: `picked_up_at`, the
   timeline's `picked_up`, the delivery photos as private attachments of the order): the team member's deliveries in
   My jobs, `GET /staff/deliveries/{id}`, picked up (packed then), on the way, delivered with up to 4 photos and the
   payment (not collected: still owed, and Cleany's company told with `shop_unpaid`; another way to pay recorded);
   "with my next visit" orders on the visit's job (`shopOrders`), handed over by its team. The customer: the team
   member's name while it's on its way (no phone), the timeline (`steps`), the delivery time's hours, the photos,
   the receipt (and its printable page), the order history (`tab=past`, `counts`). The admin and the dashboard see
   the photos and who picked it up.
4. **The customer app's other requests (P2, then P3):** done (14 November), in seven groups, each with its tests
   (`[g1]`–`[g6]` in `mobile-api/tests`) and Swagger; `docs/mobile/REQUESTS.md` answers each one.
   1. *Account and app start* (migration `019_app_account`): signed-in devices (`GET /sessions`, sign one or all
      others out: `SESSION_ENDED` at once), the profile photo, maintenance on `/app/version`, `/app/config`'s
      defaults, options and every list of values, the areas with their zones and map outlines (`GET /areas`,
      `/areas/lookup`; pasted in the dashboard → Areas & hours).
   2. *Notifications and Offers & news* (`020_notices`): the bell's groups (bookings, offers, support, shop), unread
      per group, `data.screen`; the settings with every type, `locked` and the channels (push, email); Bookings, Cleany
      Shop orders and Support always on; a "Book now" offer with its button and company. Sending a message from the
      dashboard works again (a leftover column in its query).
   3. *Help & Support and the legal pages* (`021_support`): Contact Support's phone, WhatsApp, address and hours;
      the FAQ's categories; support requests' types (late arrival, quality), resolution, reply photos and signed photo
      links; the legal pages' web address and "what changed".
   4. *Home, the catalogue and companies* (`022_catalogue_more`): `include=types,providers`, Home's featured
      services, each service's summary, what's included, team, audience and starting hours (and photo), the
      estimate's numbers and the booking policy; the companies' rating, jobs, response time, badges, languages,
      listing level and promotion line (the dashboard's "In the app" panel), Cleany's own company page, search
      words.
   5. *Booking* (`023_booking_more`): `GET /booking/form` from the booking kit; availability from the form's
      answers and the customer's area, the morning promo; the policy's numbers and refund; decline reasons; a
      service skipped on the checklist with why.
   6. *Payments, receipts and the shop* (`024_shop_more`): the payments list with the shop's and each row's
      details; signed receipt links; the shop categories' tiles, stock counts, "Used by our team", the orders'
      summary, payment details, history and map link.
   Left for the connections below: card payments (C6, C92) and push (B1).
5. **The mobile team's list of 15 November** (after testing both apps end to end): done (15 November), in four
   deliveries, each with its tests (`[d2]`–`[d4]`) and Swagger; `docs/mobile/REQUESTS.md` answers each item.
   1. *Fresh test data* (P34): both companies' new orders, quotation requests and site visits, a job each employee
      can start now, unread notices, the test accounts' password back on every run (`006_app_testing_demo.sql`).
   2. *What the server did wrong*: Qatar mobiles only at sign-up, cash only, "auto" never picks a bigger team than the
      company has, the morning offer for scheduled visits only, the quotation's money and limit, the order's flags,
      quoted work's slots on the customer's day, the employee's password rule, no wallet notices in the Team app.
   3. *The customer app's fields*: the booking form (team size before the schedule, photos only, limits,
      suggestions, `{company}`), several repair places, this visit's address notes, the company's note on a
      cancellation, review tags as keys, the shop's cut-off, Home's brand line and welcome texts (dashboard).
   4. *The Companies API's fields* (`026_arabic_titles`): every request body's limits in Swagger, refused fields named
      by their path and in Arabic, whole durations, Arabic job titles and admin names, My jobs' money, service icons.
   Left for Cleany's team (content, no code): the list's section 4 (legal texts, contact details, photos, summaries,
   area outlines, badges, app versions; C131: train a team member for the three plumbing services or switch them off).

## Cleany Mart (22 November 2026)

The requirements "Cleany Mart" (21 November): the shop becomes a marketplace of cleaning shops, Cleany's first. The
design, decisions and API: `docs/mart/README.md`; a picture version: "Cleany Mart - Workflow (EN-AR).pdf". In order:

1. **Done (22 November):** a shop's status (setup → active once ready → suspended or closed, its company told), its
   branches and delivery areas (an order goes to the branch covering the address; `NOT_DELIVERED_HERE` otherwise),
   its own categories from Cleany's list with subcategories (each shop's own from delivery 3), the Mart page (`GET /shop/mart`), Cleany's list of
   categories (add, remove), the dashboards' Shops (Status, Branches, Categories) and company Shop pages.
2. **Done (22 November):** products' sizes and packs (one product in the app, a choice of sizes), up to 5 more photos,
   SKU (one per shop), barcode, brand, unit, warnings and the safety data sheet, a limit per order, Cleany's review
   (a shop's "review new products" switch; approve, turn down, hide, with a note its company sees), each branch's
   stock (an order goes out from a branch that has it all, its stock taken there and put back if cancelled),
   low-stock notices, the Excel/CSV import with a preview; the dashboards' Products & stock (Import, Review, the new
   tabs and fields) and the shop's review switch.
3. **Done (22 November):** each shop's own categories and subcategories (its company makes them; Cleany's team can
   hide one with a note), the shops near the customer (every shop, nearest first with a location; a branch's delivery
   radius; the branch that delivers, is open and nearest; its stock in the catalogue, search and the cart), the fee by
   distance and the arrival time, delivered now ("arriving in 20–40 min", for shops that turn it on), the cart's
   discount and struck-through fee, re-checking the cart when the address changes, search grouped by shop, big brands;
   the dashboards' Categories for each shop, a branch's radius, the big brand switch, the fee by distance and
   delivering now.
4. **Done (23 November):** the order's steps by who does them (the shop accepts or rejects, marks it ready for pickup
   and gives it to a driver; the driver picks it up, is on the way, arrives and delivers it after the required photo,
   whose place is kept against the address), each order's `stage` and timeline, failed deliveries (back at the shop,
   ready, with no driver; the customer and the shop told), the customer told when it's accepted, on its way and
   delivered, pushes sent at once, the companies' web Shop orders page, the driver's phone while it's under way; the
   live service (`realtime/`: Socket.IO, tickets from each API, Postgres NOTIFY) with the drivers' positions (every 5
   seconds while a delivery is under way, kept 30 days) and the arrival time worked out again as they move (the maps
   provider for traffic later).
5. **Done (23 November):** who does what in a shop's company (six roles: owner, manager, branch manager, products,
   orders, accounts; branch managers and orders logins kept to their branches' orders, live updates, stock and
   drivers; checked by the Companies API on every call, the dashboard's menu by role), the Team app's invitation (a
   link or code the company sends by WhatsApp or SMS; the member chooses their own password; the join page), drivers
   (vehicle, plate, licence and expiry, branches, available now, first in the driver choice), companies changing
   their shop's profile, logo, cover and delivery settings, live at once.
6. **Done (23 November):** shops added by Cleany instead of a sign-up form: Shops → Add shop for a partner company or
   with a new company that only runs a shop (approved at once, its owner's welcome email; only the super admin by
   default: `shop.add`), its first branch and optional documents (the CR certificate and the new trade licence); a
   shop-only company's onboarding without services or profile (the agreement, the wallet, Cleany's activation); the
   Cleany Mart annex in the agreement of every company that runs a shop (a draft until Cleany approves the wording),
   an updated agreement for a company whose agreement is in force (the one in force stays until the new one is
   verified), and a shop can't be made active before its company's annex is in force.
7. One part at a time. **Part 1 done (23 November):** returns and refunds: within the shop's return days after
   delivery (7 by default, each shop sets its own) the customer asks to return items for a problem (damaged, wrong,
   missing, expired) with photos; the shop accepts (choosing what goes back in stock) or rejects with a reason; a
   rejection can be taken to Cleany within 3 days and Cleany's team decides; the shop's driver collects the items and
   gives the money back in cash (or the shop marks it refunded), the delivery fee too when the whole order comes back;
   Cleany's fee on the returned items back to the wallet; Shop orders → Returns on both dashboards, the Team app's
   pickups, the customer app's return. **Part 2 done (23 November):** documents that expire: the CR certificate and
   the trade licence carry their last valid day (asked whenever one is added; the website's application form keeps it
   optional), the company is reminded 30 and 7 days before and on the day (its bell and email), an expired one shows
   Expired and Cleany's team decides (nothing changes by itself); the company sends the renewed one with its date and
   Cleany's team approves it (it becomes the one in force) or rejects it with why (Partners → Documents: Renewals to
   review, Expiring, Expired, Date missing; the company's page); drivers whose licence has expired can't be given
   deliveries or return pickups, and the company is reminded of each licence the same way. **Part 3 done (23
   November):** the shop's reports: Shop reports for a shop's company (owner, managers, accounts) and Cleany Shop →
   Shop reports for Cleany's team (every shop or one, a row per shop); a period against the one before, filtered by
   shop, branch, payment method and driver; orders by status, gross sales, discounts (orders keep the price before an
   offer from now on), returns, net sales, delivery fees, collected and owed, Cleany's fees, what the shop keeps, each
   one saying how it's counted (a sale on the day it's delivered, a refund on the day it's paid); by day or month,
   payments, products, categories, branches, drivers, low stock, every order; Excel (everything) and PDF (the summary)
   in English or Arabic. **Part 4 done (23 November):** the change log: every change a shop company's logins make
   (products, prices and offers, stock with its reason, categories, branches, the shop's profile and delivery
   settings, logins and roles, team members, Team app sign-ins and invitations, drivers), who, when, which shop, each
   field before → after, never passwords or codes, kept for good; Cleany's team's changes to a shop in the same log, as
   "Cleany" for the company; Change log for the owner and managers, the company page's Change log and System → Audit
   log's Who and Company filters for Cleany's team. **Part 5 done (23 November):** Buy X, get Y free: a shop sets it
   on a product (X and Y from 1 to 10, from and to a day or until it's taken off); every X + Y units in a basket, Y
   are free (the cart says how many and "Add 1 more, it's free"); one offer at a time (not with a price before the
   offer); the order keeps it, returns give back what the units cost, the reports count the free units as discounts;
   the product form, a badge in the lists and "2 free" on order lines in both dashboards. The database's row-level
   security is set aside (it needs the deploy's backup command changed, or a separate database login); the website's
   application form keeps no expiry date (the company or Cleany's team adds it).
8. Card payments (Cleany collects and settles with each company), balances owed to shops, payouts; a staging server.
   **Part 1 done (23 November):** paying by card at checkout, ready for the gateway: "Pay online" makes the order with
   its stock held and opens the payment page; paid, it goes to the shop; failed or left, "Pay now" again; not paid
   within 15 minutes, it's cancelled with its stock back and the shop never sees it. Refunds go back to the card by
   themselves (a cancelled order's whole amount, a return's refund, a late or second payment), each with its
   reference. Until the gateway is chosen, test servers use a stand-in payment page (`PAYMENTS=test`); the live server
   keeps online payment off. Next: part 2, each shop's balance and payouts for card orders; then the real gateway.
   **Part 2, step 2a done (24 November):** a partner shop's card order, once delivered, goes into its company's main
   wallet (it can pay Cleany's fees), payable after the company's payout days from delivery; a return refunded to the
   card comes off it; the shop's Wallet page and the team's company Wallet tab show what's payable now and what's
   coming. Cleany pays the card gateway's fee.
   **Part 2, step 2b done (24 November):** payouts. Partners → Wallets → Payouts lists what each shop's company is owed
   now and what's coming, with its bank account; once the team has paid by bank transfer, Record payout (amount up to
   what's owed, the bank's reference, the day) takes it out of the company's wallet, tells the company (bell and email)
   and puts it in the wallet's history with a receipt and in the audit log.
   **The staging server done (24 November):** a test copy on the same VPS (the `dev` branch; its own database
   `cleany_staging`, folder, ports and PM2 names, staging-* addresses; card payments on the stand-in page, emails and
   SMS to the logs, noindex): `deploy-staging.sh`, `ecosystem.staging.config.cjs` and `nginx.staging.conf`, with the
   steps in `deploy/hostinger/README.md` (Staging); `deploy.sh` refuses to run against the staging database. Next:
   the real card gateway once it's chosen.
9. After delivery 8, what the requirements (21 November) still ask, one at a time (the database's row-level security
   stays set aside, 24 November). **Part 1 done (24 November):** the shop's overview on the company's home: what needs
   the shop now (new orders, ready ones with no driver, failed deliveries back, returns to decide or collect), today
   and this month against the period before (counted as in Shop reports) with the last 30 days, the card money Cleany
   owes it, its stock (low, out, waiting for Cleany's review), and what to look at (a shop out of the app, documents
   and drivers' licences running out); each part by role, each line opening the page and tab where it's dealt with
   (`GET /shop/overview`; Shop orders open on `?tab=`, Products & stock on `?stock=`). **Part 2 done (24 November):**
   the reports' additions: Shop reports filter by product, category and employee (a product's or category's lines; the
   numbers counted only per order show "—"; an employee's orders, the ones it accepted or rejected), each employee's work
   (accepted with the minutes to accept, rejected, ready, drivers given, cash recorded, returns decided and refunded,
   stock changes), card payments (paid, failed, not finished, orders cancelled before their payment, refunds to the card
   done and waiting; brands with the gateway) and card money (for the whole company: card sales, returns refunded to the
   card, payouts, payable now and later), on both dashboards and in the Excel and PDF. **Part 3 done (24 November):**
   delay alerts: an order 10 minutes past the latest time its customer was given (a delivery now's arrival time, or
   its window's end) and not delivered yet is running late; a job every 5 minutes tells its customer (the new arrival
   time with the driver's name once it's on its way) and its shop (bell and Team app: how late, and where it is), once
   per order (migration 049); a Running late tab in Shop orders, "25 min late" on the rows (both dashboards) and a line
   on the Overview. **Part 4 done (24 November):** a delivery without its photo: when the driver can't take it (the
   camera, the upload, the customer doesn't want one, something else) they ask from the Team app; the shop's company or
   Cleany's team approves or refuses with why (bell and Team app; the order's dialog in both dashboards; a line on the
   Overview), each step on the order's timeline (migration 050); approved, that driver may mark it delivered without
   the photo, for that attempt only; never delivered by itself. A delivery photo counts for its own attempt too (after
   a failed delivery the next attempt needs a new one). **Part 5 done (24 November):** complaints about a shop order:
   Help & Support's "A shop order" (the customer chooses the order); Cleany's team answers it in Support requests; the
   shop's company is told (bell and Team app) and reads it on the order, read-only, with the photos and Cleany's
   replies, never the internal notes (migration 051). **Part 6 done (24 November):** the shop's notices by email: new
   orders, cancellations, orders running late, complaints, new returns and low stock go by email to the company's
   logins whose role covers them (a login kept to some branches: its branches'), in the login's language with a button
   to the page, within a minute (the Dashboard API's job shop-emails); each login turns each one off in Email notices
   (migration 052). **Part 7 done (24 November):** extra preparation time for large orders: each branch can set it
   next to its preparation time (from so many items, so many more minutes); a delivery now's arrival time adds it when
   the basket reaches it (cart, checkout, the order keeps it) and tells the customer why; windows don't change
   (migration 053). **Part 8 done (24 November):** the trade licence's number, kept with the licence like its date and
   optional: the company gives it with the renewed licence (or adds it once to the one in force), Cleany's team adds
   or corrects it (the company page, Partners → Documents, Add shop with a new company); it shows wherever the licence
   shows, Partners → Documents finds a company by it, and each change is on the company's timeline and in the audit
   log (migration 054). **Part 9 done (25 November):** a driver's photo: the company adds, changes or removes it on
   the driver's page (cropped square, kept private); the shop sees it on its orders and when choosing a driver, the
   customer only while the delivery is on its way (like the driver's phone), the driver in the Team app; the change
   log records it (no migration: a team member's photo is an attachment, as planned). More photos on a shop's profile
   is set aside (25 November). **The handover, the shop's guide done (25 November):** "Cleany Mart: the shop's guide"
   for a shop's company and its logins, in English (https://claude.ai/artifact/3f34cJUAEEPKjpyZJCCimX) and Arabic
   (https://claude.ai/artifact/WqWFtk8ijMSiknWCL93jmY): docs that can be edited, shared by link and downloaded as PDF
   or Word, with the dashboard's screenshots of the sample shop Sidra Mart and the order flow (who does each step):
   signing in and the roles, going live, the shop's profile and delivery, branches, categories and products, stock
   and the Excel import, the team and drivers, shop orders, when something goes wrong, returns and refunds, documents,
   money, and staying on top (the Team app's screens are the app team's: the guide says what the driver does there).
   **Cleany's team's guide done (25 November):** "Cleany Mart: the team's guide" for Cleany's team in the main
   dashboard, in English (https://claude.ai/artifact/PvhPiSbjCziQM61g92ThPG) and Arabic
   (https://claude.ai/artifact/Te4aMmw779h9ZQPWcJ7BAb), the same kind of docs with the main dashboard's screenshots:
   signing in and the roles, adding a shop, from setup to live, what Cleany keeps for a shop, products and Cleany's
   review, shop orders, returns taken to Cleany, complaints about a shop order, documents and renewals, money (bank
   transfers and payouts), shop reports, the change log and the audit log, and the Mart in the customer app.
   **Mart test data for staging done (25 November):** `npm run db:seed:mart` (after the sample data; on the test server
   with `NODE_ENV=production`) loads every step to try: a second live shop (Najma Store, run by Najma) and a second
   Sidra Mart branch (Al Wakrah), logins for Sidra's six roles and Najma, two more drivers (one licence expiring) and
   two more customers, products in sizes, on offer, running low, out of stock, waiting for review, turned down and
   hidden by Cleany, 22 orders at every step (on the way with live positions, late, failed, a request to deliver
   without the photo, card sales paid out and owed, cash not collected), four returns (new, to collect, with Cleany,
   refunded), a complaint, expiring documents with a renewal to review, and unread notices; run again, it starts its
   own data over with fresh dates and the same order numbers (`docs/mart/README.md`, "Test data"). The CI tests never
   load it. Fixed with it: `db:seed:demo` refused the test server (`NODE_ENV=production`) though its steps asked for
   it; sample and test data now load there (the `cleany_staging` database only) and stay refused on the live site.
   **The mobile team's list of 25 November done (25 November):** the customer's tracking has the delivery point, the
   branch it comes from (with their pins) and the arrival given at checkout (`etaOriginal`), and the driver's vehicle
   and plate while it's on its way (C172, C173, C174); Cleany's test employees E1003 and E1004 are drivers in the
   sample data (P57); the rest answered in `docs/mobile/REQUESTS.md` (the live service is a server step, the content is
   Cleany's team's; a subtitle and photo for the service families wait for Cleany's decision). Next: the test report
   against the 17 release tests; then a daily database backup and the workflow PDF.

## Connections to choose (each has a stand-in until then)

| | Until it's chosen |
| --- | --- |
| Card payments: a gateway licensed in Qatar (hosted page, webhooks, refunds by API) | Online payment off; wallets funded by bank transfer. Cleany Mart's card payments are ready for it: test servers use a stand-in page (`PAYMENTS=test`) |
| SMS: a Qatar gateway with a registered sender name | Codes written to the App API's log |
| Email: Hostinger mail (`noreply@cleany.qa`) | Emails written to the log |
| Push: Firebase (customer app and Team app) | Inbox only |
| Maps: Google Maps (address pin, delivery tracking) | Address fields and a Google Maps link |
