# Deploying Cleany on a Hostinger VPS

Everything (the website, the dashboard, the three APIs and PostgreSQL) runs on one Hostinger **VPS**. nginx sits in front with free HTTPS certificates from Let's Encrypt.

```
cleany.qa               ─┐                 ┌─ website               127.0.0.1:3001
admin.cleany.qa          ├─ nginx (HTTPS) ─┼─ dashboard             127.0.0.1:3000
api.cleany.qa            │                 ├─ Dashboard API         127.0.0.1:4000 ─┐
app-api.cleany.qa        │                 ├─ App API               127.0.0.1:4100 ─┼─ PostgreSQL 127.0.0.1:5432
partner-api.cleany.qa   ─┘                 └─ Companies API         127.0.0.1:4200 ─┘
```

These ports are only inside the server; on your computer the same apps use 3031 / 3030 / 4030 / 4130 / 4230. The three APIs share the one database. Cleany's team and the partner companies both use admin.cleany.qa: the team through the Dashboard API, companies through the Companies API.

## Which Hostinger plan

- **Use a VPS, not shared "Web hosting".** The Business and Cloud web-hosting plans can run a Node.js app, but not this one: it needs several Node.js apps, PostgreSQL (those plans only connect to external databases), background jobs inside the Dashboard API, and root access.
- **KVM 2** (2 vCPU, 8 GB RAM, 100 GB NVMe) is the right start: it builds and runs all five apps and PostgreSQL comfortably. KVM 1 (4 GB) works for testing but is tight while building. Move to KVM 4 later if needed; Hostinger upgrades in place.
- Pick the data-centre closest to Qatar, choose the **Ubuntu 24.04** template, and turn on Hostinger's **weekly backups** (the deploy script also takes a database backup before every migration).
- Promotional prices are for the first term; renewals cost more.

## 1. DNS

In your domain's DNS (Hostinger hPanel → Domains → DNS, or wherever the domain is), add **A records** pointing at the VPS IP: `@` and `www` (the website), `admin` (the dashboard), `api`, `app-api` and `partner-api`. Add `app` only if the customer app gets a web version.

## 2. Server setup (once, as root)

```bash
ssh root@<vps-ip>
git clone https://github.com/your-account/cleany.git /tmp/cleany   # or scp setup-server.sh and tune-postgres.sh into one folder
bash /tmp/cleany/deploy/hostinger/setup-server.sh
```

It installs Node.js 22, PostgreSQL, nginx, certbot and PM2, turns on the firewall (SSH + web only), sizes PostgreSQL for the server (`tune-postgres.sh`, see **Database load**), creates the `cleany` user and database, and **prints `DATABASE_URL` once**: save it.

The repository is private: give the server read access with a **deploy key** (`ssh-keygen` as the `cleany` user, add the public key in GitHub → repo → Settings → Deploy keys, read-only), then clone with the `git@github.com:` address.

## 3. Code and settings (as the `cleany` user)

```bash
su - cleany
git clone git@github.com:your-account/cleany.git ~/cleany
cd ~/cleany
cp website/.env.example website/.env.production
cp dashboard/.env.example dashboard/.env.production
cp dashboard-api/.env.example dashboard-api/.env.production
cp mobile-api/.env.example mobile-api/.env.production
cp partner-api/.env.example partner-api/.env.production
cp realtime/.env.example realtime/.env.production
chmod 600 */.env.production
```

The server uses `.env.production` only (`.env.local` stays for development). Next.js lets `.env.local` override `.env.production`, so `deploy.sh` refuses to run while a `.env.local` exists on the server.

Fill them in (`nano dashboard-api/.env.production`, etc.):

| File | Setting | Value |
| --- | --- | --- |
| `dashboard-api`, `mobile-api` and `partner-api` | `DATABASE_URL` | from step 2 (the same database) |
| `website/.env.production` | `SITE_URL` | `https://cleany.qa` (the sitemap and sharing previews use it) |
| | `NEXT_PUBLIC_TIKTOK_PIXEL` | optional: `off` never loads the TikTok Pixel (it loads only after a visitor accepts cookies) |
| | `NEXT_PUBLIC_GA_ID` | optional: Google Analytics (baked in at build time) |
| `dashboard/.env.production` | `NEXT_PUBLIC_API_URL` | `https://api.cleany.qa` (baked in at build time) |
| | `NEXT_PUBLIC_COMPANY_API_URL` | `https://partner-api.cleany.qa` (the partner companies sign in through it; baked in at build time) |
| `dashboard-api/.env.production` | `JWT_SECRET` | `openssl rand -base64 48` |
| | `CORS_ORIGINS` | `https://admin.cleany.qa` |
| | `DASHBOARD_URL` | `https://admin.cleany.qa` (links in "forgot password" and invitation emails) |
| | `SMTP_*`, `MAIL_FROM` | your mail provider (Hostinger email works: `smtp.hostinger.com`, port 465, `SMTP_SECURE=true`) |
| | `FIREBASE_SERVICE_ACCOUNT_FILE` | `/home/cleany/secrets/firebase-service-account.json` (upload with `scp`, then `chmod 600`) |
| | `FCM_ANDROID_CHANNEL_ID` | Optional: the Android notification channel id the app creates (e.g. `cleany_notifications`) |
| | `TWO_FACTOR_ENCRYPTION_KEY` | `openssl rand -hex 32`: encrypts admins' two-step verification secrets (keep it: changing it turns off everyone's two-step verification) |
| | `SEED_*` | first admin accounts: **`SEED_SUPER_ADMIN_EMAIL` and `SEED_SUPER_ADMIN_NAME` are placeholders (admin@cleany.qa, Ayoub B.): put the real super admin's**, and a strong `SEED_ADMIN_PASSWORD`, changed after first sign-in |
| | `STORAGE_DRIVER`, `UPLOADS_DIR`, `MEDIA_BASE_URL` | `local`, `/var/www/cleany-media`, `https://api.cleany.qa/media` (see **Images** below) |
| `mobile-api/.env.production` (the App API) | `JWT_SECRET` | a **different** `openssl rand -base64 48` |
| | `GOOGLE_CLIENT_IDS`, `APPLE_CLIENT_IDS` | the app's Google / Apple sign-in client ids (empty: that sign-in is off) |
| | `SMTP_*`, `MAIL_FROM` | as in development. **Required for email sign-up**: the codes are emailed |
| | `TWO_FACTOR_ENCRYPTION_KEY` | a **different** `openssl rand -hex 32` (members' two-step verification) |
| | `CORS_ORIGINS` | `https://cleany.qa,https://www.cleany.qa` (the website's booking form at /book and following a booking call the App API from the browser) |
| | `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID` (or `TWILIO_FROM`) | SMS codes through Twilio (or the Qatar provider chosen in the Customer app section); until set, SMS codes aren't sent: the app gets "code sent" and the code is in `pm2 logs cleany-mobile-api` (temporary) |
| | `SMS_FIXED_CODE=123456` | **Temporary, until an SMS gateway is connected** (only while `SMS_PROVIDER` is empty): every code by phone is this one and no SMS is sent. Anyone who knows it can sign in with any number: remove it at go-live |
| | `DASHBOARD_URL` | `https://admin.cleany.qa` (the company's email about each new order links to its order page) |
| | `PUBLIC_API_URL` | `https://app-api.cleany.qa` (the "Confirm my email" button in the email sent after signing up; empty: the address the request came to) |
| | `MIN_APP_VERSION_*`, `LATEST_APP_VERSION_*`, `STORE_URL_*` | optional: the dashboard's Super Admin → App versions replaces them once saved |
| | `API_DOCS` | `off` unless you want Swagger public |
| | `MEDIA_BASE_URL` | the same `https://api.cleany.qa/media` |
| | `PRIVATE_UPLOADS_DIR` | `/home/cleany/uploads-private`, the same as the Dashboard API's (customers' support request photos, never served publicly) |
| `partner-api/.env.production` (the Companies API) | `JWT_SECRET` | a **third, different** `openssl rand -base64 48` |
| | `SMTP_*`, `MAIL_FROM` | **required**: companies' sign-up codes and password links are emailed |
| | `DASHBOARD_URL` | `https://admin.cleany.qa` (links in the emails open its company pages) |
| | `CORS_ORIGINS` | `https://admin.cleany.qa,https://cleany.qa,https://www.cleany.qa` (the dashboard, and the website's partner application) |
| | `MAIL_CATCHER_URL` | empty (only for the tests) |
| | `API_DOCS` | `off` unless you want Swagger public |
| | `MEDIA_BASE_URL` | the same `https://api.cleany.qa/media` |
| `dashboard-api`, `mobile-api` and `partner-api` | `LIVE_SECRET` | the live service's secret: one `openssl rand -base64 48`, **the same** in the three APIs and `realtime/.env.production` |
| `dashboard-api/.env.production` | `LIVE_URL` | `https://api.cleany.qa` (the dashboard connects to the live service there) |
| `mobile-api/.env.production` | `LIVE_URL` | `https://app-api.cleany.qa` |
| `partner-api/.env.production` | `LIVE_URL` | `https://partner-api.cleany.qa` |
| `realtime/.env.production` (the live service) | `DATABASE_URL`, `LIVE_SECRET` | the same database, and the same `LIVE_SECRET` as the APIs |
| `dashboard-api` and `partner-api` | `PDF_BROWSER` | empty: the Chromium installed by `setup-server.sh` prints the signed agreements as PDF and is found by itself (set its path only if it lives elsewhere; check with `which chromium chromium-browser`) |
| `dashboard-api`, `mobile-api` and `partner-api` | `PAYMENTS` | `off` on the live server until the card gateway is connected (Cleany Mart offers cash only). A test server: `test` and `PAYMENTS_TEST_SERVER=yes` in the three APIs (a stand-in payment page, no money taken) |

Never commit these files or the Firebase key.

## 4. First deploy

```bash
cd ~/cleany
bash deploy/hostinger/deploy.sh main     # install, back up + migrate the DB, build, start
NODE_ENV=production npm run db:seed      # first time only: the SEED_* admin accounts, roles and permissions, Cleany's services and settings
pm2 startup systemd -u cleany --hp /home/cleany   # prints one command: run it as root
pm2 save
```

## 5. nginx and HTTPS (as root)

```bash
cp /home/cleany/cleany/deploy/hostinger/nginx.conf /etc/nginx/sites-available/cleany
ln -s /etc/nginx/sites-available/cleany /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx
certbot --nginx -d cleany.qa -d www.cleany.qa -d admin.cleany.qa -d api.cleany.qa -d app-api.cleany.qa -d partner-api.cleany.qa
```

Certbot adds HTTPS and renews the certificates automatically. Until the customer app has a web version, take the `app.cleany.qa` block out of the file (or leave it: without its DNS record nothing reaches it, just don't pass it to certbot).

The config also limits requests per client address before they reach the apps: 20 a second (bursts of 60) in general and 2 a second (bursts of 10) on `/api/v1/auth/`. A flooding address gets HTTP 429 with `{ "success": false, "code": "TOO_MANY_REQUESTS" }`. The apps add their own limits per account, email and number. If real users ever hit 429 (many phones share one mobile-network address), raise `rate` / `burst` in the file and run `nginx -t && systemctl reload nginx`.

## 6. Check

- `https://cleany.qa` → the website.
- `https://admin.cleany.qa` → **Cleany team**: sign in with the seeded super admin. **Company**: create a company account with a real email; the code arrives by email.
- `https://api.cleany.qa/api/v1/health`, `https://app-api.cleany.qa/api/v1/app/version` and `https://partner-api.cleany.qa/api/v1/health` answer JSON.
- `pm2 status` shows every app `online`; `pm2 logs` shows errors; `api_error_logs` in the database has the details (its `source` says which API).
- `https://api.cleany.qa/api/docs`, `https://app-api.cleany.qa/api/docs` and `https://partner-api.cleany.qa/api/docs` only answer with `API_DOCS=on`.
- The customer app's base URL is `https://app-api.cleany.qa`; the Team app's is `https://partner-api.cleany.qa`.

## Updating

```bash
su - cleany && cd ~/cleany && bash deploy/hostinger/deploy.sh main
```

**After the update of 14 November (the apps' requests),** once:

- nginx: certbot changed the live file, so add the App API's upload location by hand. In
  `/etc/nginx/sites-available/cleany`, in the `server_name app-api.cleany.qa` block that listens on 443, set
  `client_max_body_size 12m;` and add the `location ~ ^/api/v1/bookings/[^/]+/files$ { … }` block from
  `deploy/hostinger/nginx.conf` above `location /api/v1/auth/`; then `nginx -t && systemctl reload nginx` (as root).
- `mobile-api/.env.production`: `PUBLIC_API_URL=https://app-api.cleany.qa` (the "Confirm my email" button), then
  `pm2 reload cleany-mobile-api --update-env`.
- **Test accounts for the apps' developers (a test server with the sample companies only, never with real
  customers):** `psql "$(grep '^DATABASE_URL=' mobile-api/.env.production | cut -d= -f2-)" -v ON_ERROR_STOP=1 -1 -f database/seeds/demo/006_app_testing_demo.sql`.
  Run it again any time to make the sample bookings and unread notices again with fresh dates; it also gives the test
  accounts their password back (`docs/mobile/README.md` lists the accounts).

**Google Maps (25 November 2026),** once: `GOOGLE_MAPS_API_KEY=` in `mobile-api`, `partner-api` and `dashboard-api`'s
`.env.production` (the shops' arrival times with traffic, Routes API) and `NEXT_PUBLIC_GOOGLE_MAPS_KEY=` in
`dashboard/.env.production` (the shop orders' map; read at build time, so deploy after setting it). Without them, arrival
times are the distance's estimate and there's no map. On Google's side: the server key limited to the server's IP
address and the Routes API, the browser key to `https://admin.cleany.qa/*` and the Maps JavaScript API.

**After the update of 23 November (Cleany Mart, delivery 4: the order steps and live tracking),** once:

- The live service: `cp realtime/.env.example realtime/.env.production && chmod 600 realtime/.env.production`, then set
  `DATABASE_URL` and `LIVE_SECRET` (`openssl rand -base64 48`). Put the same `LIVE_SECRET`, and each API's `LIVE_URL`
  (the table above), in the three APIs' `.env.production`. Then `pm2 startOrReload deploy/hostinger/ecosystem.config.cjs --update-env && pm2 save`
  (`pm2 status` shows `cleany-realtime`).
- nginx (as root; certbot changed the live file): in `/etc/nginx/sites-available/cleany`, in the 443 blocks of
  `api.cleany.qa`, `app-api.cleany.qa` and `partner-api.cleany.qa`, add the `location /socket.io/ { … }` block from
  `deploy/hostinger/nginx.conf` above `location /api/v1/auth/`; then `nginx -t && systemctl reload nginx`.
- Check: `https://app-api.cleany.qa/socket.io/health` answers `{"success":true,…}`. Without the live service the apps
  still work: `GET /shop/live` answers `LIVE_OFF` and they ask for the order every few seconds.

**After Cleany Mart's delivery 5 (roles, the Team app's invitation, drivers):** nothing to set. The deploy runs the
migration (`039_mart_roles_drivers`); the invitation links use the Companies API's `DASHBOARD_URL`, already set
(`https://admin.cleany.qa`).

**After Cleany Mart's delivery 6 (shops added with a new company, the Cleany Mart annex):** nothing to set. The deploy
runs the migration (`040_mart_shop_companies`), which gives the super admin the new permission "Add shops with a new
company" (`shop.add`); give it to another role on the Permissions page if needed. The annex's wording is a draft:
once Cleany approves it, set `mart_annex.draft` to false in `packages/rules/src/partner-kit.json` and deploy.

**After Cleany Mart's delivery 7, part 1 (returns and refunds):** nothing to set. The deploy runs the migration
(`041_mart_returns`); every shop takes returns for 7 days after delivery until it changes it (Delivery: "Days to ask
for a return"; 0: none in the app). The customer's photos of a return are kept private like the delivery photos
(`PRIVATE_UPLOADS_DIR`, folder `shop-returns`).

**After Cleany Mart's delivery 7, part 2 (documents that expire):** nothing to set. The deploy runs the migration
(`042_document_expiry`); the documents already uploaded show "Date missing" until the company or your team adds their
last valid day (Partners → Documents). The background job `expiry-reminders` (hourly, with `JOBS=on`) sends the
reminders for the CR certificates, trade licences and drivers' licences, in the bell and by email.

**After Cleany Mart's delivery 7, part 3 (the shop's reports):** nothing to set. The deploy runs the migration
(`043_shop_reports`): orders keep each item's price before an offer from then on, so the reports' discounts start
that day. The PDF downloads are printed by the same browser as the agreements' PDFs (Chromium, or `PDF_BROWSER`);
without one, the Excel still downloads and the PDF button says it can't be made right now.

**After Cleany Mart's delivery 7, part 4 (the change log):** nothing to set. The deploy runs the migration
(`044_change_log`): the audit log says who made each change (your team, a company's login, a team member) and the
company and shop it's about; the entries already there get their company where they name one. The companies' changes
are recorded from then on. The log is kept for good: on a busy shop it grows by a few thousand rows a month, which
PostgreSQL handles easily (the backups grow with it).

**After Cleany Mart's delivery 7, part 5 (Buy X, get Y free):** nothing to set. The deploy runs the migration
(`045_mart_offers`); no product has the offer until a shop (or your team) sets it on the product form.

**After Cleany Mart's delivery 8, part 1 (card payments, ready for the gateway):** nothing to set on the live server.
The deploy runs the migration (`046_mart_card_payments`); `PAYMENTS` stays `off` (the default), so the app offers cash
only, as before. On a test server, to try paying by card with the stand-in page (no money taken): in the three APIs'
`.env.production` set `PAYMENTS=test` and `PAYMENTS_TEST_SERVER=yes`, then
`pm2 startOrReload deploy/hostinger/ecosystem.config.cjs --update-env`; the
Dashboard API's `JOBS=on` runs the job `shop-unpaid-orders` (every minute: it cancels the orders not paid within 15
minutes and sends again the refunds the gateway refused; Super Admin → Background jobs shows its runs).

**After Cleany Mart's delivery 8, part 2, step 2a (the shops' card money in their wallets):** nothing to set. The
deploy runs the migration (`047_mart_card_settlement`); with online payment off on the live server, no card money
arrives yet.

**After Cleany Mart's delivery 8, part 2, step 2b (payouts):** nothing to set. The deploy runs the migration
(`048_mart_payouts`). Partners → Wallets → Payouts needs the wallets permissions your team already has (wallets.view to
see it, wallets.manage to record a payout).

**After Cleany Mart's delivery 8, delay alerts:** nothing to set. The deploy runs the migration (`049_mart_late_orders`),
which marks the orders already running late so nobody is told about them; then the Dashboard API's `JOBS=on` runs the
job `shop-late-orders` every 5 minutes (Super Admin → Background jobs shows its runs).

**After Cleany Mart's delivery 8, a delivery without its photo:** nothing to set. The deploy runs the migration
(`050_mart_no_photo`).

**After Cleany Mart's delivery 8, a driver's photo:** nothing to set and no database change. The photos are kept
private like the delivery photos (`PRIVATE_UPLOADS_DIR`, folder `staff`).

**After Cleany Mart's delivery 8, the trade licence's number:** nothing to set (the companies and your team add the
numbers). The deploy runs the migration (`054_trade_licence_number`).

**After Cleany Mart's delivery 8, extra preparation time for large orders:** nothing to set (each shop sets it on its
branches). The deploy runs the migration (`053_mart_large_orders`).

**After Cleany Mart's delivery 8, the shop's notices by email:** nothing to set: the Dashboard API's job `shop-emails`
(with `JOBS=on`, like the other jobs) sends them with the mail settings it already has (`SMTP_*`). The deploy runs the
migration (`052_mart_emails`).

**After Cleany Mart's delivery 8, complaints about a shop order:** nothing to set. The deploy runs the migration
(`051_mart_complaints`).

**After Cleany Mart's delivery 8 (the staging server):** nothing changes on the live site; `deploy.sh` only refuses to
run in a checkout whose settings name the staging database. To have a test server, follow **Staging** below.

**After the Cleany Mart test data (25 November):** nothing changes on the live site (sample and test data stay refused
there). On a staging server set up before: `cd ~/cleany-staging && bash deploy/hostinger/deploy-staging.sh`, then
`NODE_ENV=production npm run db:seed:demo` (it now loads on the staging database) and
`NODE_ENV=production npm run db:seed:mart` (Staging, step 4).

Each deploy backs up the database to `~/backups` (kept 14 days) before migrating. To restore one: `pg_restore --clean -d "$DATABASE_URL" ~/backups/<file>.dump`. Copy backups off the server now and then (Hostinger's VPS backups cover the whole disk weekly).

## Staging (the test server)

A second copy of Cleany on the same VPS, for trying a new version before the live site: the `dev` branch, its own
database (test data), its own pictures and addresses, and Cleany Mart's card payments on the stand-in page (no money
taken). The live copy is never touched: another folder (`~/cleany-staging`), database (`cleany_staging`), ports (the
live ones + 10000) and PM2 names (`cleany-staging-*`). `deploy.sh` refuses to run in a checkout whose settings name the
staging database, and `deploy-staging.sh` refuses any other database.

```
staging.cleany.qa              ─┐                 ┌─ website         127.0.0.1:13001
staging-admin.cleany.qa         ├─ nginx (HTTPS) ─┼─ dashboard       127.0.0.1:13000
staging-api.cleany.qa           │                 ├─ Dashboard API   127.0.0.1:14000 ─┐
staging-app-api.cleany.qa       │                 ├─ App API         127.0.0.1:14100 ─┼─ PostgreSQL: cleany_staging
staging-partner-api.cleany.qa  ─┘                 └─ Companies API   127.0.0.1:14200 ─┘  (live service 127.0.0.1:14300)
```

It needs about 2 GB more memory (fine on KVM 2), and a staging deploy keeps the processor busy for a few minutes while
it builds: deploy it when the live site is quiet. (It can also go on a small VPS of its own with the same files: run
`setup-server.sh` there first.)

1. **DNS:** A records `staging`, `staging-admin`, `staging-api`, `staging-app-api` and `staging-partner-api` pointing
   at the VPS IP.
2. **The database and the pictures' folder** (once, as root):

   ```bash
   sudo -u postgres createdb -O cleany cleany_staging
   mkdir -p /var/www/cleany-staging-media
   chown cleany:cleany /var/www/cleany-staging-media
   chmod 755 /var/www/cleany-staging-media
   ```

3. **The code and its settings** (as the `cleany` user):

   ```bash
   git clone git@github.com:your-account/cleany.git ~/cleany-staging
   cd ~/cleany-staging
   for app in website dashboard dashboard-api mobile-api partner-api realtime; do cp $app/.env.example $app/.env.production; done
   chmod 600 */.env.production
   mkdir -p ~/staging-uploads-private
   ```

   Fill them in as for the live site (section 3), with these values instead:

   | File | Setting | Staging value |
   | --- | --- | --- |
   | `dashboard-api`, `mobile-api`, `partner-api`, `realtime` | `DATABASE_URL` | the live one with the database `cleany_staging` (the same user and password) |
   | `website` | `SITE_URL` | `https://staging.cleany.qa`; `NEXT_PUBLIC_TIKTOK_PIXEL=off`, no `NEXT_PUBLIC_GA_ID` |
   | `website` | `NEXT_PUBLIC_APP_API_URL`, `NEXT_PUBLIC_COMPANY_API_URL`, `NEXT_PUBLIC_DASHBOARD_URL` | `https://staging-app-api.cleany.qa`, `https://staging-partner-api.cleany.qa`, `https://staging-admin.cleany.qa` (**needed**: empty means the live ones) |
   | `dashboard` | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_COMPANY_API_URL`, `NEXT_PUBLIC_WEBSITE_URL` | `https://staging-api.cleany.qa`, `https://staging-partner-api.cleany.qa`, `https://staging.cleany.qa` |
   | the three APIs and `realtime` | `JWT_SECRET`, `TWO_FACTOR_ENCRYPTION_KEY`, `LIVE_SECRET` | **new ones, never the live ones** (a live sign-in must not work here); `LIVE_SECRET` the same in the four files |
   | `dashboard-api` | `CORS_ORIGINS`, `DASHBOARD_URL` | `https://staging-admin.cleany.qa` |
   | `mobile-api` | `CORS_ORIGINS`, `DASHBOARD_URL`, `PUBLIC_API_URL` | `https://staging.cleany.qa`, `https://staging-admin.cleany.qa`, `https://staging-app-api.cleany.qa` |
   | `partner-api` | `CORS_ORIGINS`, `DASHBOARD_URL` | `https://staging-admin.cleany.qa,https://staging.cleany.qa`, `https://staging-admin.cleany.qa` |
   | the three APIs | `LIVE_URL` | `https://staging-api.cleany.qa`, `https://staging-app-api.cleany.qa`, `https://staging-partner-api.cleany.qa` |
   | the three APIs | `MEDIA_BASE_URL` | `https://staging-api.cleany.qa/media`; in `dashboard-api` also `STORAGE_DRIVER=local`, `UPLOADS_DIR=/var/www/cleany-staging-media` |
   | `dashboard-api`, `mobile-api` | `PRIVATE_UPLOADS_DIR` | `/home/cleany/staging-uploads-private` |
   | the three APIs | `PAYMENTS`, `PAYMENTS_TEST_SERVER` | `test`, `yes`: Cleany Mart's card payments on the stand-in page (Pay, Fail, let the 15 minutes pass) |
   | the three APIs | `SMTP_*` | empty: emails are written to `pm2 logs` instead of sent, so the test server never emails real people (or a test mailbox) |
   | `mobile-api` | `SMS_PROVIDER`, `SMS_FIXED_CODE` | empty, `123456`: every phone code is 123456, no SMS sent |
   | `dashboard-api` | `FIREBASE_SERVICE_ACCOUNT_FILE` | empty: no pushes from the test server |
   | the three APIs | `API_DOCS` | `on`: Swagger at `/api/docs` on the staging APIs |
   | `dashboard-api` | `SEED_*` | the test server's own admin accounts and password |
   | `realtime` | `PORT` | `14300` (PM2 sets it too) |

   `deploy-staging.sh` checks the settings before it does anything: every `DATABASE_URL` must be `cleany_staging`, no
   file may name a live address (`https://cleany.qa`, `admin.`, `api.`, `app-api.`, `partner-api.`), and the website's
   three API addresses must be set.

4. **First deploy** (as `cleany`):

   ```bash
   cd ~/cleany-staging
   bash deploy/hostinger/deploy-staging.sh dev
   NODE_ENV=production npm run db:seed        # the SEED_* admins, roles and permissions, Cleany's services and settings
   NODE_ENV=production npm run db:seed:demo   # optional: demo companies, Sidra Mart, products, customers and orders to try things with
   NODE_ENV=production npm run db:seed:mart   # optional, after the demo data: Cleany Mart's test data (below)
   pm2 save
   ```

   The demo data's accounts use the demo passwords in the repository: fine for test data, never on the live site.
   Sample and test data only load into the staging database (`cleany_staging`): with `NODE_ENV=production`, any other
   database refuses them, so the live site never gets them.

   **Cleany Mart's test data** (`database/seeds/mart-test`, after the demo data; `docs/mart/README.md`, "Test data"):
   every step of a shop order and a return to try, on two shops. All passwords `cleany123`:

   | Who | Sign in with | Where |
   | --- | --- | --- |
   | Sidra's shop roles | `ops@sidra.qa` (owner), `desk@sidra.qa` (manager), `branch@sidra.qa` (branch manager, Al Wakrah), `products@sidra.qa`, `orders@sidra.qa`, `accounts@sidra.qa` | `https://staging-admin.cleany.qa`, Company |
   | Najma Store's owner | `ops@najma.qa` | the same |
   | Drivers | `E1001` Maria, `E1002` Joy (Sidra), `E1101` Yusuf (Sidra, Al Wakrah), `E1102` Ibrahim (Najma) | the Team app |
   | Customers | `demo@cleany.qa` (Mariam), `demo2@cleany.qa` (Noor, Al Wakrah), `demo3@cleany.qa` (Ahmed, Al Waab) | the customer app |

   **Starting it over:** `cd ~/cleany-staging && NODE_ENV=production npm run db:seed:mart`. The test orders, returns,
   card money, complaint and notices come back with fresh dates and their same order numbers, whatever was done with
   them; the accounts' passwords go back to `cleany123`. Orders and accounts the testers made themselves stay.

5. **nginx and HTTPS** (as root):

   ```bash
   cp /home/cleany/cleany-staging/deploy/hostinger/nginx.staging.conf /etc/nginx/sites-available/cleany-staging
   ln -s /etc/nginx/sites-available/cleany-staging /etc/nginx/sites-enabled/
   nginx -t && systemctl reload nginx
   certbot --nginx -d staging.cleany.qa -d staging-admin.cleany.qa -d staging-api.cleany.qa -d staging-app-api.cleany.qa -d staging-partner-api.cleany.qa
   ```

   Every staging answer carries `X-Robots-Tag: noindex`, so search engines leave it out.

6. **Check:** `https://staging-api.cleany.qa/api/v1/health`, `https://staging-app-api.cleany.qa/api/v1/app/version`
   and `https://staging-partner-api.cleany.qa/api/v1/health` answer JSON; `pm2 status` shows the `cleany-staging-*`
   apps online next to the live ones. The app testers' builds use `https://staging-app-api.cleany.qa` (the customer
   app) and `https://staging-partner-api.cleany.qa` (the Team app).

**Updating staging:** `cd ~/cleany-staging && bash deploy/hostinger/deploy-staging.sh` (the `dev` branch; or name
another branch); the Mart test data stays as the testers left it until you start it over (above). **Starting its data
again:** `pm2 stop /cleany-staging-/`, then as root
`sudo -u postgres dropdb cleany_staging && sudo -u postgres createdb -O cleany cleany_staging`, then the first deploy's
commands again. **Taking it down:** `pm2 delete /cleany-staging-/ && pm2 save`, and remove the nginx file's link.

## Database load

`tune-postgres.sh` sizes PostgreSQL from the server's memory (out of the box it uses 128 MB whatever the
server has), turns on `pg_stat_statements` and logs queries slower than half a second. `setup-server.sh`
runs it; on a server set up before it existed, and after moving to a bigger plan, run it once as root:

```bash
bash /home/cleany/cleany/deploy/hostinger/tune-postgres.sh
```

It restarts PostgreSQL (a few seconds in which requests fail), so pick a quiet time.

**Which queries cost the most**, in total time since the last reset (as root):

```bash
sudo -u postgres psql -d postgres -c "
  SELECT round(total_exec_time) AS total_ms, calls, round(mean_exec_time::numeric, 1) AS mean_ms, rows,
         left(regexp_replace(query, '\s+', ' ', 'g'), 120) AS query
  FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 15"
```

Start a fresh measurement (e.g. after a deploy) with `sudo -u postgres psql -d postgres -c "SELECT pg_stat_statements_reset()"`.
Slow queries are in `/var/log/postgresql/` (without their values, which can hold members' details).

The App API and the Companies API keep what is the same for everyone (legal pages, help, settings, the
services list) in memory for `CACHE_SECONDS` (default 30): a change in the dashboard shows in the apps
within that time.

## Images (pictures uploaded in the dashboard)

Pictures uploaded in the dashboard are checked, resized to WebP (400 / 900 / 1600 px wide) and saved
on this server's disk, one row per file in the `attachments` table. nginx serves them at
`https://api.cleany.qa/media/...` (the `location /media/` block). One-time setup, as root:

```bash
mkdir -p /var/www/cleany-media
chown cleany:cleany /var/www/cleany-media
chmod 755 /var/www/cleany-media
```

Then in all three APIs' `.env.production` (`dashboard-api`, `mobile-api`, `partner-api`):
`MEDIA_BASE_URL=https://api.cleany.qa/media`, and in `dashboard-api/.env.production` also
`STORAGE_DRIVER=local` and `UPLOADS_DIR=/var/www/cleany-media`. The folder is outside the code, so
deploys never touch it.

**Backups:** the database backups don't include the pictures. Hostinger's weekly VPS backup covers the
disk; also copy the folder off the server now and then, e.g. from your computer:
`rsync -az cleany@<server>:/var/www/cleany-media/ ./cleany-media-backup/`.

**Moving to cloud storage later** (Cloudflare R2 / AWS S3, when there are many pictures or the app has
many users): all file access goes through `dashboard-api/src/lib/storage.ts` and every row records
its `storage`, so it's a new driver plus copying the folder to the bucket and pointing
`MEDIA_BASE_URL` at the bucket's address.
