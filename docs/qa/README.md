# Cleany: QA guide

This is what to test, where, and with which accounts. Everything runs on the live server, filled with **sample
data only**: three sample companies, a test customer, test employees and sample bookings. No real customer uses it
yet, so test freely. Please don't delete the sample companies.

## 1. Where

| What | Address | Who uses it |
| --- | --- | --- |
| Website (English, Arabic) | https://cleany.qa/en · https://cleany.qa/ar | Visitors: services, booking at `/book`, following a booking, contact, becoming a partner |
| Dashboard: Cleany's team | https://admin.cleany.qa | Cleany's staff: every company, bookings, catalogue, customers, app and website content, reports |
| Dashboard: a company | https://admin.cleany.qa (the same sign-in page) | A partner company's owner and managers, and Cleany's own company |
| Customer app | The mobile team's build (Android / iOS) | Customers |
| Team app | The mobile team's build | Company owners and managers (email), and employees (employee ID) |
| App API docs | https://app-api.cleany.qa/api/docs | The customer app's endpoints |
| Companies API docs | https://partner-api.cleany.qa/api/docs | The Team app's and the company pages' endpoints |
| Dashboard API docs | https://api.cleany.qa/api/docs | The dashboard's endpoints |

## 2. Accounts

| Who | Sign in with | Password |
| --- | --- | --- |
| Customer (customer app) | `demo@cleany.qa` or `+974 5512 3456` | `cleany123` |
| Employees, Sidra (Team app) | `E1001` Maria Santos, `E1002` Joy Mendoza | `cleany123` |
| Employees, Cleany's team (Team app) | `E1003` Ana Reyes, `E1004` Rahul Nair (AC technician) | `cleany123` |
| Sidra Cleaning, a partner (dashboard and Team app) | `ops@sidra.qa` (owner), `desk@sidra.qa` (manager) | Given separately by the Cleany team |
| Cleany's own company (dashboard and Team app) | `ops@cleany.qa` | Given separately by the Cleany team |
| Cleany's team (dashboard) | Each tester's own login, added by Cleany's Super Admin with a role (Admin, Operations, Sales, Finance, Partnerships, Editor) | Set when added |

New customers can sign up with any mobile number: there is no SMS gateway yet, so **the code is always `123456`**.
Emails (sign-up confirmation, password links, alerts) are real and come from `noreply@cleany.qa`, so use real
inboxes for email tests.

**Sample bookings:** the test customer has one booking in each state: new, accepted, assigned for today, under way,
done and not rated, done and rated, cancelled, an AC repair with its final quotation waiting, an AC service with a
site visit booked for Rahul, and a leak repair waiting for a company. Ask the Cleany team to load them again when you
need fresh ones; they come back with today's dates. Only those ten are replaced.

## 3. Not connected yet (expected, not bugs)

| | What happens now |
| --- | --- |
| SMS | No SMS is sent; every code is `123456` |
| Card payments online | Off: customers pay cash or by card on site; companies fund wallets by bank transfer |
| Maps | Addresses are typed (area, street, building); no map pin or live delivery map |
| Push notifications | Firebase is connected; test on real phones with the apps built for it |
| Legal texts | The Terms of use and Privacy policy are placeholder texts until Cleany writes them |

## 4. What to test

Test each in **English and Arabic** (right to left), on phone and desktop widths.

**Website**
- Home: every section, the service sliders, each **Book this service** button opening `/book` on that service.
- `/book`: the six steps for cleaning (a price straight away, only free times offered) and for a maintenance service
  (a quotation request); the reference and private tracking link at the end; `/book/track` from that link.
- `/contact`: send a message; download the company profile (once one is uploaded); the message shows in the
  dashboard under Website, Inquiries & leads.
- `/partner`: a company applies (email code), and the application shows in the dashboard under Partner applications.
- The cookie banner: Accept and No thanks; **Cookie settings** in the footer opens it again.
- A link with `?utm_source=test&utm_campaign=qa`: a message sent afterwards shows that campaign; the visit shows
  under Website, Visitors (visits from the office connections aren't counted).

**Customer app** (with the mobile team's build)
- Sign up with mobile and email, confirm the email; sign in by password and by code; forgot password; signed-in
  devices; delete the account.
- Home, the pop-up, categories, a company's page, search, Offers & news, the bell and notification settings.
- Booking: an estimate booking, a quotation request with photos, accepting and declining a quotation, rescheduling,
  cancelling (free, then late), rating, the receipt, saved addresses.
- Cleany Shop: cart as a guest then signed in, checkout, tracking, cancelling, buying again.
- Help & Support: requests with photos, replies.

**Team app**
- Owner and manager: new orders (accept with an arrival time, decline), assign the team, the schedule, quotations
  and site visits, cancellation requests, the wallet, reviews, reports.
- Employee: My jobs, start, steps, finish with photos, cash collected, unable, report an issue; shop deliveries
  (Cleany's employees).

**Dashboard: a company** (`ops@sidra.qa`, `ops@cleany.qa`)
- Overview, Orders, Schedule, Team and shifts, Working hours, Services & prices, Company profile, Wallet (deposit by
  bank transfer with a slip), Reviews, **Reports**, Users, Documents & agreement.

**Dashboard: Cleany's team**
- Bookings and Cancellation requests across companies; Schedule.
- Customers, Reviews, Feedback, Support requests.
- Partner applications through to activation; Companies; Services to review; Wallets (confirm a transfer, adjust).
- Categories & services, Cleany's services, Booking form & rates, Offers & discounts, Areas.
- Cleany Shop: Products & stock, Orders, Delivery.
- Customer app: Home & pop-up, Offers & news, Search, Notifications, Help & Support, Legal pages.
- Website: Website content (edit, Save draft, Publish, Earlier versions), Inquiries & leads, Visitors.
- Reports: each period, a company, a category, the CSV downloads.
- Admin: roles and permissions (a role without a permission doesn't see the page), the admin team, audit log.

## 5. Reporting a bug

One bug per report, with:
1. Where: the website, the dashboard (which page), the customer app or the Team app, and the version or build.
2. The account and the language (English or Arabic).
3. The steps, what you expected, and what happened.
4. A screenshot or screen recording, and the booking or order reference (CLN-…, CS-…) when there is one.
5. The time it happened (Qatar time), so the server logs can be matched.

## 6. Quick server check

Before a test session, anyone can check that everything is up (it only reads; nothing is booked or changed):

```bash
npm run smoke
```

It opens the website and dashboard pages, calls the public endpoints of the three APIs, checks a picture is served,
and signs in the test customer and the four employees. To check the company logins too:
`COMPANY_LOGINS="ops@sidra.qa:<password>,ops@cleany.qa:<password>" node scripts/smoke.mjs`.
