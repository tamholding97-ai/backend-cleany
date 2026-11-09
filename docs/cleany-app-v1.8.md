# Cleany app · v1.8 — handoff

- **Prototype:** https://claude.ai/artifact/NfSoWDZ43PkY2KXPsp8yLZ (private until shared from its Share menu)
- **Package:** `cleany-app-v1.8.zip` (web app for cleany.qa/app, source code, this README)
- **Built:** 8 Nov 2026. v1.0 (27 Oct) from *Cleany — MVP Product Specification v1.0* and the cleany.qa website/dashboard; v1.1–v1.8 add the requests below.
- **Website + dashboard v4** (4 Nov): company wallets and packages, the Team app API (`api/company.php`) and the Cleany app settings live in the cleany.qa dashboard. See `claude/cleany-dashboard-setup.md`. The Cleany Shop has no live backend or dashboard section yet (the README's *Cleany Shop API* describes it). **Not yet in the live site/dashboard (v1.8):** order fees instead of packages (the live wallet still sells packages), the quotation & site visit workflow (the live Booking requests have one quotation), free delivery and live tracking; README section 5 lists what to build.
- **Partner program and booking form:** see `claude/cleany-dashboard-setup.md`.

### Decisions recorded for v1.8 (8 Nov)

Taken from the user's list of 8 Nov; where the list left a detail open, the choice below was made without asking and should be confirmed.
- **Team app:** bottom bar Home · Orders · Wallet · Profile (the Wallet stays a tab).
- **Packages removed. Wallet workflow:** every order a client books with a partner company takes the commission in the company's agreement (15 % by default, `partner-kit.json › terms_default.commission_pct`) from its wallet, when the order arrives; a request priced by quotation is charged when the client accepts the final quotation. A cancelled or unfulfilled order gives the fee back. *Assumed:* the fee is a percentage (not a flat amount per order) and an order may take the balance below zero; a company shows in the customer app while published, active and with a balance above zero.
- **Transactions are shown differently:** grouped by month, each with what it was (order, funds added, fee returned), the amount in green or red, the status and the balance after it; filters All · Funds added · Order fees · Refunds · Pending or failed.
- **Quotation & site visit workflow** (the user's spec, with its 11 statuses): initial quotation → client approves the site visit (or declines and the request closes) → provider schedules the visit (client notified) → inspection findings → final quotation (issue, required work, materials/parts, service charges and labour, total, estimated completion time) → accept (Service confirmed, provider schedules the work) or decline (closed) → in progress → completed. The initial and final quotations are shown separately in the booking details; the final one only after the inspection. *Assumed:* the site visit is free and takes about 45 minutes; the work is booked from the day after the visit; the final quotation is valid 3 days. Cleany's operations team or the partner company (in the Team app) does the provider's steps.
- **Cleany Shop:** *assumed* "an option for free delivery" = **Free delivery in 2–3 days** at checkout (the first delivery window two days on) plus a dashboard switch for free delivery on every order; the paid window (QAR 10, free from QAR 150) stays. **Track the order on a map** (warehouse, the driver's route and stops, the address, ETA, driver name/van/phone): an illustrative Doha map and demo drivers in the prototype; production needs Google Maps and the driver's live location. Shop orders on their way show in **Bookings → Upcoming**. Best sellers is a ranked 2 × 2 grid.
- **Customer app:** categories are photo tiles instead of icons; the Cleany services slideshow moves every 3 s; Good to know is a centred pop-up before every booking (no longer inline on service pages); the loading screen no longer flashes blank or jumps (logo from the first frame, 1–2.4 s).

### Decisions recorded for v1.7 (5 Nov)

- **Cleany Shop** is a fifth tab (Home · Bookings · Shop · Search · Profile), from the user's Cleany Shop concept and the approved mockups: a "Meet Cleany Shop" banner on Home, six categories (Cleaning Solutions, Laundry Care, Kitchen Care, Cleaning Tools, Home Fragrance, Bathroom Care), product pages, cart, checkout, order tracking, and a "Keep it fresh between visits" suggestion after a booking.
- Products are Cleany's own range (*The Cleany Collection*), drawn after the real Cleany packaging; names, prices, ratings and stock are placeholders.
- Delivery: QAR 10, free from QAR 150 of products; a day in the next 7 days and a time window (10 AM–2 PM, 2–6 PM, 6–9 PM; Fridays from 2 PM), or free **with the next visit by Cleany's own team** (confirmed, at least 3 hours away, within 7 days; a cancelled visit moves the order to the next day's first window).
- Payment: online (verified on the server), card on delivery or cash on delivery. Orders can be cancelled until packed (online payments refunded); delivered orders offer Buy again.
- Shop on/off and the Home banner are app settings the dashboard will control (`shop: {enabled, home_banner}` in the app config).

### Decisions recorded for v1.6 (4 Nov)

- The **Team app is the partner companies' app**: Home · Orders · Wallet · Profile. Services are managed from Home and Profile. The old employee sign-in is gone; a company runs its own orders (accept, assign its team, on the way, start, finish).
- **One sign-up process** (Team app or website) that keeps the online agreement. Activation needs approved documents, a verified agreement, the activation amount in the wallet and Cleany's approval; funding alone never activates.
- **Sign-up confirms the email first** (security review): email + password, then a 6-digit code sent to that address (15 minutes, 5 tries, 3 a day), checked together with a private sign-up handle held by the device that started it; then the company application. Same answers whether or not an email is registered. Website applicants get their login by email when their agreement is verified.
- **Wallet:** bank transfer now (confirmed by Cleany staff in the dashboard); card and online payment need a payment gateway, which is not connected yet (the prototype simulates it).
- **Packages** Basic QAR 250 / Premium 600 / Enterprise 1,200 for 30 days are placeholders, set in the dashboard. A company shows in the customer app only while its account is active and a package is running; Enterprise is featured, then Premium, then Basic; the package limits how many services are listed.
- **Customer app:** the Home categories and the Next available pop-up are controlled from the dashboard; Top 10 and the Morning saver card are removed (the morning offer stays on the schedule step); Updates moved behind the bell and the Search tab took its place; the booking form no longer asks for a service duration.

### Decisions recorded for v1.5 (3 Nov)

- The six-step booking form runs in **both the app and the website**, with the same questions, checks and estimate. Website requests land in the dashboard as **booking requests** instead of WhatsApp.
- Customers pick a **time of day** (morning 8 AM–12 PM, afternoon 12–4 PM, evening 4–8 PM; Fridays from 1 PM) and see an **estimate** from rooms, size and hours. **Cleany confirms the exact arrival time.**
- Cleaning gets an estimate the customer can accept or turn into a quotation request; maintenance, repairs, pest control, facility management and other services are priced by **quotation**, accepted or declined from the booking.
- The app's offers (first booking, Sunday–Wednesday mornings, a company's own offer; only the largest) apply **on top of** the shared estimate as one discount line. When the app is wired to the live API, the server must add them too (it stores the kit estimate).
- A visit holds up to four types of **one** service; this replaces v1.4's several-services-per-visit across categories.
- Pest control, facade and upholstery cleaning are Cleany services; landscaping stays partners only.
- Rates are placeholders until Cleany confirms them; they live in `api/booking-kit.json`, and the booking page, dashboard and app are rebuilt from it.

### Decisions recorded for v1.4 (3 Nov)

- **Top 10** is a tab in the bottom bar (it replaces Wallet). It ranks partner companies by rating, number of reviews and completed jobs; it is not a paid placement.
- **Cleany Services are always booked with Cleany** (no company choice). Partner companies are booked from their own pages.
- **Several services = one visit, one total:** one team, one start time, up to 10 hours.
- Customers can't cancel; they can reschedule. **Cancellation requests go to partner companies only**, never for Cleany's own cleaning and maintenance services. If a company accepts within 24 hours of the start, a 50 % fee applies.
- Payment: **Pay now** (card) · **Pay later** (card to the team, or a payment link) · **Cash on delivery**. The Cleany Wallet and the support chat are removed, and so are the "Live" labels.
- **Guest mode:** guests can browse the whole app. Booking or sending a request takes them to sign in or create an account, then the app carries on where they were.
- "Contracts completed online only" means partner agreements are signed online only, through the partner page and the dashboard, not in the app.

### Decisions recorded for v1.3 (28 Oct)

- Team version: staff sign in from the **same sign-in screen** as customers, using a **Customer / Team** switch (not one login per crew).
- Pay later = **pay after the service** (no installments).
- WhatsApp **removed everywhere**; contact happens through call, email and requests.

---

# Cleany app · v1.8

The customer app and the Team app for partner companies, from *Cleany — MVP Product Specification v1.0 (October 2026)* and the updates since, built as one web app in English and Arabic (right-to-left).

## New in v1.8 (8 November 2026)

**Customer app:**
- **Loading screen, fixed.** The page shows the Cleany logo in the loading screen's own place from its very first frame, so there is no blank page and no jump while the app starts. The loading screen stays at least 1 second and at most 2.4 seconds (shorter when the phone asks for reduced motion), then opens into Home.
- **Categories are photos, not icons:** each of the 11 categories on Home is a tile with its own photo, its name and *Cleany + N companies*.
- **The Cleany services slideshow moves every 3 seconds.** It still pauses while touched, off screen or with reduced motion, and waits 6 seconds after a swipe.
- **Good to know is a pop-up** in the middle of the screen. It opens every time a customer books a service, before the booking form: the tip for its category, how it is priced, the time of day, who does it and the change rules, with **Continue to booking** and **Not now**. It no longer sits on the service pages.
- **Quotations with a site visit** (*Cleany – Quotation & Site Visit Workflow*). Every request priced by quotation (maintenance, repairs, facility management, other services, and the cleaning types that need one) goes through eleven steps, shown as a timeline on the booking: **1 Request submitted → 2 Initial quotation received → 3 Awaiting site visit approval → 4 Site visit scheduled → 5 Site inspection completed → 6 Final quotation received → 7 Awaiting your approval → 8 Quotation accepted / declined → 9 Service confirmed → 10 Service in progress → 11 Service completed.**
  - The **initial quotation** and the **final quotation** are separate cards on the booking. The initial one is an estimate from the details and photos, with the usual range and a free site visit of about 45 minutes; the customer approves the visit, or declines it and the request closes.
  - The provider schedules the visit and the customer is told the day, the time and the technician. After the visit the booking shows the inspection report.
  - The **final quotation** only ever comes after the inspection: the issue found, the required work, materials and parts (quantity × price), service charges and labour, the total and the estimated completion time, valid 3 days, with **Accept** and **Decline**. Accepted: *Service confirmed*, and the provider sets the time of the work (from the day after the visit). Declined: the request closes. A notification for each step.
- **Cleany Shop:**
  - **Best sellers** is a 2 × 2 grid of the four best sellers, numbered 1 to 4.
  - **Free delivery:** checkout offers **Free delivery in 2–3 days** (the order comes in the first delivery time two days on, no fee) next to choosing a day and time (QAR 10 under QAR 150 of products, as before) and *With your next Cleany visit*. The dashboard can also make **delivery free on every order**; the Shop tab, the product, the cart and checkout then say so.
  - **Track the order on the map:** once the order is out for delivery, its page shows a live map of Doha with the Cleany warehouse, the driver's route, the deliveries before yours and your address, the minutes left and the arrival time, and the driver's name, van plate and number (to copy). The van moves as the driver goes; a delivered order shows at the door.
  - **Shop orders in Bookings → Upcoming:** orders on their way are listed at the top of Upcoming (*Cleany Shop orders*, then *Visits*) with a small map, the arrival time and **Track**; the Shop tab's order card shows the same.

**Team app (partner companies):**
- **Home · Orders · Wallet · Profile**, with the Wallet as its own tab (as since v1.6).
- **Packages are removed. Each order a client books with the company takes the commission in its agreement (15 % by default) from the wallet**, when the order arrives; for a request priced by quotation, when the client accepts the final quotation. An order that is cancelled, or that the company cannot fulfil, gives its fee back. A company is shown in the customer app while it is published, its account is active and its balance is above zero; an order may take the balance below zero, and the company is then hidden until it adds funds. Activation, deposits, bank transfers and the low-balance notice are unchanged.
- **The wallet, redrawn:** the balance card (*Each order takes 15% of its value*, orders and fees this month, **Add funds**), **How your wallet works** with an example, and **transactions grouped by month**: each row with its icon, what it was (*Order CLN-40232 · the service*, funds added, fee returned), the amount (green in, red out), its status and the balance after it, with the filters **All · Funds added · Order fees · Refunds · Pending or failed**. An order fee's page shows the order, its value, the fee and the balance after.
- **Quoted orders, step by step.** The order shows the company's next step: **Send initial quotation** (an estimated price and a note) → **Schedule the site visit** (a day, a time and the technician who is free then; it can be moved) → **Record the inspection** (what was found, notes, photos) → **Send final quotation** (the issue, the required work line by line, materials and parts with quantity and price, service charges and labour, the time it takes in hours or days; the total adds up as you type) → the usual job once the client accepts. A notice for each step, and the quotation's history on the order.
- **Demo:** the dashboard controls show each company's order fee and latest fees, with **Send a test order (QAR 300)**; Sidra's wallet has two months of order fees between its deposits.

**Demo:** a quoted request runs through every step by itself (the initial quotation a few seconds after the request, the site visit in the customer's time of day, then the findings and the final quotation when the visit ends); the site-visit card has **Demo: skip to the end of the visit**, and the demo customer has an AC repair request waiting at its final quotation. The presenter's *Cleany Shop* controls add **Free delivery on all orders** and **Driver +15 min** (to watch the van move). Decisions taken for this version, to confirm: the order fee is the agreement's commission (15 %) of the order's value, taken when the order arrives and given back if it is cancelled; the site visit is free and takes about 45 minutes; free delivery takes 2–3 days.

## New in v1.7 (5 November 2026)

**Cleany Shop** in the customer app, built from the approved mock-ups (Home banner, Shop tab, booking-confirmation suggestion, the journey Home → Shop → product → checkout → tracking):
- **Bottom bar: Home · Bookings · Shop · Search · Profile.** The Shop tab (a storefront) has a small dot until the Shop is first opened on the device.
- **Home: "Meet Cleany Shop"**, a banner under the hero (*New on Cleany · Meet Cleany Shop · Everything your home needs to stay fresh · Shop now*) with the product shelf photo; it opens the Shop tab. The hero's search now says *Search for a service or product*.
- **The Shop tab:** *Cleany Shop* with the cart and its count, *Search products*, the order on its way (when there is one), **The Cleany Collection** (free delivery over QAR 150), **Shop by category** (Cleaning Solutions, Laundry Care, Kitchen Care, Cleaning Tools, Home Fragrance, Bathroom Care), **Best sellers**, **Your orders** (when there are any) and **All products**. The product pictures are drawn after Cleany's own packaging (white bottles, the navy label with the italic Cleany and the yellow band).
- **A category** (its still life, the description, a two-column grid with **+** to add) and **a product**: category, name, size, rating, price, stock (**In stock · delivered today/tomorrow**, **Only 3 left**, **Out of stock**), description, **How to use**, quantity, **Add to cart · QAR 36.00** and *You may also like*.
- **Cart:** quantity steppers, remove, *Add QAR 49.00 more for free delivery*, products, delivery (QAR 10, free from QAR 150 of products) and total. **Checkout:** a delivery day (the next 7 days) and time (**10 AM–2 PM · 2–6 PM · 6–9 PM**, Fridays from 2 PM; each closes two hours before it starts) to a saved or new address, or **With your next Cleany visit** (free, the team brings it; shown when the customer has a confirmed visit by Cleany's team in the next 7 days, at least 3 hours away); payment **Online payment** (the app's payment sheet; Cleany verifies the payment on the server before placing the order), **Card on delivery** or **Cash on delivery**; **Place order · QAR 136.00**. Guests fill a cart and are asked to sign in at checkout; they come back to checkout with the cart kept (the cart lives on the server, and a guest's cart joins the account's cart).
- **Order placed** (CS-2026-0141 and on, the delivery time, **Track order** · **Keep shopping**), **My orders** (Profile and the Shop tab) and **tracking**: the ETA card with the Cleany Shop bag, **Order confirmed → Packed → Out for delivery → Delivered** with times, the items, the payment and a receipt. **Cancel order** until it is packed (an online payment is refunded to the card); **Buy again** on delivered orders. Push banners and in-app notifications (a **Shop** filter in the bell) for packed, on its way, delivered, cancelled and moved.
- **A cancelled visit moves its order:** an order coming with a visit that is cancelled goes out in the next day's first delivery time, still free, and the customer is told. A rescheduled visit takes the order with it.
- **After a booking request:** the request received screen shows **Keep it fresh between visits** with three products the team uses and **Shop essentials**.
- **Search** finds products and shop categories too, in English and Arabic (*detergent*, *oud*, *منظف الزجاج*, *معطر*).
- **Demo:** the demo customer has one delivered order (CS-2026-0140) for *Buy again*; the demo warehouse packs an order 40 seconds after it is placed and the driver goes out when the delivery time starts. The presenter's **Dashboard controls (demo)** have a **Cleany Shop** block: Shop on/off, Home banner on/off, delivery fee and free-delivery amount, the latest order to **Packed / Out / Delivered** (and *Jump to the delivery time*), and a product **out of stock** or back. Product names, prices, ratings and stock are placeholders.

## New in v1.6 (4 November 2026)

**Team app: now the app for partner companies** (the live backend is `cleany-site/api/company.php` and `api/_wallet.php`; the prototype mirrors their rules and field names, see *Team app API* in section 5):
- **Home · Orders · Wallet · Profile.** The Team app belongs to the company, not to one cleaner: the old employee-ID sign-in is gone and the company runs its own orders. Cleany's own visits, and companies that don't use the Team app, run by themselves in the demo (the team arrives, starts and finishes at the booked times).
- **Sign-up checks the email first.** *Create a company account*: email, password (8–200 characters with a letter and a number) and the language for emails. The answer is always "We sent a 6-digit code to …", whether or not the email already has an account (the owner of an existing account gets an email instead), plus a sign-up handle the app keeps in memory. The code works for 15 minutes and 5 tries, *Resend code* sends a new one (3 a day); the demo shows the code in a small hint. A correct code signs the company in. Signing in before entering the code opens the code screen again (with a new handle). *Forgot password* emails a link to choose a new one (`partner/index.html#/password/TOKEN`, three days, once).
- **Then the company application**, signed in: company name, CR number, business address and city, contact person and mobile, services (the partner kit's 12 categories, "Which other service?" for Other), documents (the **CR certificate is required**; company profile, licences and other documents optional; PDF, JPG, PNG or WEBP up to 10 MB, 12 files) and the confirmation. The contact email is the account's email, read-only. A company that already applied on the website just creates its account with the same email: after the code, its application is linked (no new form). A declined application offers **Apply again** on Home.
- **Pending activation**, on Home: **Documents approved · Agreement signed and verified · Wallet funded with the activation amount (QAR 500) · Activated by Cleany**, with the application status from the partner kit. The agreement is still signed online, on the website: **Open the agreement** opens it (the demo shows that page in the app: the agreement from the kit, the signatory, company address, IBAN and a typed signature). Funding alone never activates a company.
- **Wallet:** the balance (QAR 0.00 at first), **Add funds** (100, 250, 500, 1,000 or any amount, at least QAR 100) by **Card**, **Online payment** or **Bank transfer** (Cleany's bank details with copy buttons, the bank's reference and a photo or PDF of the slip; it stays **Pending** until Cleany confirms it). Live, only bank transfers exist until Cleany connects a payment gateway (`methods`); in the prototype card and online payments go through a pretend gateway, which the presenter can switch off.
- **Packages: Basic** "Entry" QAR 250 (up to 5 services listed) · **Premium** "Popular" QAR 600 (up to 15, priority placement) · **Enterprise** "Advanced" QAR 1,200 (all services, featured company placement), 30 days each, with the seeded benefits. Browse → details → **Buy** → confirmed from the wallet → active, with a receipt. Not enough in the wallet: **Add funds** opens with the shortfall filled in. The same package again extends it (it starts when the current one ends); a different one starts now and the unused days go back to the wallet. Packages unlock once the account is active.
- **Transactions** with filters (all, funds added, packages, refunds, pending, failed), statuses **Successful · Pending · Failed · Refunded**, and a printable **receipt** for each successful one. **Notices** (the bell on Home) for every wallet event, in the live wording: transfer received for checking, funds added, transfer not confirmed, account activated / suspended / reinstated, package bought, ending in 7 days, ended (services hidden), low balance, refund, adjustment; plus new orders, teams to assign and cancellation requests.
- **Home** (once active): the package with days left and **Renew**, **Visible on Cleany** or why not (no package, waiting for activation, suspended, profile waiting for review), a low-balance warning, today's orders and quick actions (Add funds, Buy a package, Manage services).
- **Orders:** the company's customer bookings in **Upcoming · Active · Past** with the job flow: **Accept** (which confirms the arrival time inside the customer's time of day), **Assign team members** (trained, on shift and free), **Team on the way**, **Team arrived**, **Start**, the checklist, **Finish** (with the cash or card payment taken on site), report an issue, and accept or decline a cancellation request. A company that uses the Team app answers its orders itself: they wait for it instead of being confirmed by the simulation.
- **Profile:** the company profile (name, tagline and about in English and Arabic, logo, cover, contact), its **services** (name EN/AR, category, description, photo, price per hour / fixed / from / quotation, minimum hours, available on or off, add and delete), operating days and hours, emergency call-outs, service areas, **How customers see you**, then **Send for review** (what's still missing is listed): Cleany approves and publishes it; a live company's changes wait for *Publish changes*. It shows how many services the package lists. Documents and agreement status, language, sign out.
- **The customer app follows the packages:** only companies with an active account and a running package are shown (Home, Companies, category pages, Search), Enterprise first and marked *Featured*, then Premium, then Basic, and a package limits how many services a company lists.
- **Demo:** two company sign-ins (Sidra, active with Premium, orders and transactions; Marjan, new, waiting for activation with an empty wallet) and Najma (applied on the website, no login yet). **Company accounts (dashboard)** in the presenter, and on a phone in the Team app's Profile → Demo tools: approve the documents, send and verify the agreement, publish a profile, confirm or reject a transfer, activate, suspend, reinstate or decline, refund a package, make a package end, and the wallet settings (activation amount, smallest deposit, payment gateway, package prices and validity).

**Customer app** (the update list of the same day):
- **Home, rebuilt.** The hero's *Book a cleaning* button is now a **search bar** that opens Search. Cleany's cleaning and maintenance services are **one slideshow** (swipe it, or it moves on every few seconds; it pauses while touched, off screen or when the phone asks for reduced motion; dots underneath) with **See all** for every Cleany service. Below it, **Categories**: the booking form's 11 categories as tiles (*Cleany + 5 companies*). Which categories show, and in what order, is set from the dashboard. A category opens its own page: the price rule, **From Cleany** (its services in that category, each opening the booking) and **From partner companies** (every company that offers it, with its services, rating and from-price). Then Featured companies (*See all* → all partner companies), the rating prompt, the first-booking offer for new customers and Book again. The separate Cleaning and Maintenance sections, the Next available rail, the Top 10 and the Morning saver card are gone; the morning offer itself stays (on the schedule step and as a discount line).
- **Good to know before booking.** Every service opens a sheet first: one tip for its category (for example "For a leak, close the water valve until the plumber arrives"), then how it is priced (estimate from QAR … per worker-hour, or a free inspection and a quotation, or a site survey), the time of day, who does it (Cleany's team or the partner company's) and the change rules, with **Continue to booking** and **Not now**.
- **Next free times pop-up** instead of the Next available section. It offers up to four free times of day for one service (the one the customer looked at, else their last booking, else regular home cleaning); **Book this time** opens the booking with the date and time of day filled in (after Good to know). The dashboard sets when it shows (`when`: on opening the app, or after looking at a service and coming back without booking), to whom (`who`: everyone, or only customers without an upcoming booking, the default), how often (`every_days`: 1, 3 or 7 days) and how far ahead it looks (`ahead_days`: 3, 7 or 14 days), with the live dashboard's defaults and choices.
- **Search** replaces Updates in the bottom bar: **Home · Bookings · Search · Profile**. It searches service types, categories and partner companies in English and Arabic whatever the app's language (with or without the Arabic article, everyday words such as *sofa* or *aircon*), shows recent searches (with *Clear*), popular searches and the categories. Cleany's services open Good to know and the booking; a service only partners offer opens its category page.
- **Top 10 removed** everywhere: the tab, Home's top three, the company page's rank and the Top 10 news item. Featured companies are now ordered by their package (Enterprise first, see the Team app above).
- **Offers, news and tips** moved behind the bell on Home, next to the notifications (**Notifications · Offers and news**); guests see offers and news, and a sign-in prompt for notifications. The bell's badge counts both.
- **Bookings: Upcoming · Active · Past**, with counts and an empty state for each. Upcoming: requests (received, being reviewed, quotation sent or accepted) and confirmed visits not started. Active: visits under way (a team assigned for today, arrived, or at work). Past: completed, cancelled, declined and unable.
- **No service duration in the form** (kit version 2, the website's change): the cleaning hours stepper and the duration question for maintenance, repairs and other services are gone. Cleaning keeps its estimated hours; a technical visit is planned for 2 hours, and the quotation or the team sets the real time.
- **Demo:** the desktop presenter has **Dashboard controls (demo)**: show, hide and reorder the Home categories, switch the pop-up on or off and change its rules, show it again, back to the defaults. Profile → Demo tools → **Jump to my next visit** moves the demo clock to your next confirmed visit (to see the Active tab).

**v1.5** (the booking form of 3 November 2026):
- **One six-step booking form, shared with the website.** Every booking now goes through the same form as **https://cleany.qa/book/**: 01 Customer details (individual or business, company name) · 02 Select service (the 11 service categories, then up to four types of that service) · 03 Property details and location (property type, size, rooms, bathrooms, frequency, a saved address or a new one with area, zone, street, building, unit, a Google Maps link or the current location, access instructions) · 04 Schedule · 05 Additional requirements (special instructions, equipment, cleaning materials, number of workers, up to 6 photos or videos) · 06 Review & confirm (every answer with *Edit*, price, payment method, VAT number for companies, consent, **Confirm booking request**). The questions, labels (English and Arabic), options, rates and rules come from the website's `api/booking-kit.json`, copied into the app with `npm run sync-kit`, so the app and the website ask the same questions, check them the same way and show the same estimate.
- **The questions change with the service.** Cleaning asks for the property type, size, rooms, bathrooms and frequency. Maintenance (AC, electrical, plumbing, pest control) asks what the problem is, when it started, how urgent it is and how many units are affected. Repairs ask for the damage and where it is. Facility management asks for the facility type, total area, floors, units, the services needed and the contract (one-time, monthly or yearly). Other services ask for a description.
- **Estimate or quotation.** Cleaning shows an **estimated price** as you go, in the bottom bar: worker-hours from the size, rooms and bathrooms, the team size from the total, QAR per worker-hour, and cleaning materials at QAR 10 per worker-hour when Cleany brings them. It is the website's estimate: same kit, same formula (`test/booking-fixtures.json` checks the app against the website's own cases). The app's offers then apply on top as **one discount line**: first booking 15 %, the morning time of day Sunday to Wednesday 10 %, or a partner company's own offer, and only the largest. The customer accepts the estimate or asks for a quotation. Maintenance, repairs, pest control, facility management, other services, and cleaning too large or partly priced by quotation get a **quotation**: Cleany reviews the request (and the photos), then the quotation arrives on the booking with **Accept** (or **Accept and pay** for online payment) and **Decline**. Nothing is done before the customer accepts.
- **A time of day, then Cleany confirms the arrival time.** Customers choose **Immediate** (the earliest free time of day) or **Scheduled**: a date, then **morning (8 AM–12 PM), afternoon (12–4 PM) or evening (4–8 PM)**, with an optional alternative date. Fridays start at 1 PM. The cards show which times of day the team can still take. Cleany then confirms the **exact arrival time** inside that time of day (or on the alternative date) and the customer is notified; bookings show "Preferred: Morning, 8 AM–12 PM" until then. Rescheduling also picks a new date and time of day, keeps the price, and Cleany confirms the arrival time again.
- **Booking requests have their own statuses:** Request received → (Being reviewed → Quotation sent → Quotation accepted / declined) → Arrival time confirmed → Team assigned → In progress → Completed, on the booking's timeline, in notifications and in the bookings list. The booking page also shows the quotation, every answer (*Your answers*) and the photos and videos.
- **Payment in the form:** **Cash** (to the team when the job is done), **Card** (to the team on a card machine, or a payment link after the job, chosen on the Pay later page) or **Online payment** (by card now; for a quotation, when you accept it).
- **The team app** shows what the customer filled in: property, rooms and bathrooms, access instructions, equipment and materials, the problem description and urgency, the customer's company, and the photos and videos.
- **Services:** Cleany's own services now follow the form's 11 categories (pest control, facade and upholstery cleaning are Cleany services too); landscaping and gardens stays partners only. A visit holds up to four types of **one** service (for example a kitchen and a bathroom deep clean), with one team and one total.
- **Kept from v1.4:** the Top 10 tab, guest mode (a guest who starts a booking signs in and comes back to the form with the answers kept), no wallet, no support chat, no "Live" labels, cancellation by request for partner companies only, Cash on delivery, and Cleany Services always booked with Cleany.

**Earlier versions:** the second draft added companies with their own pages, categories, Updates and notifications; v1.2 added company cover photos and the loading screen; v1.3 added photos and a call-back number on requests, the Pay later page, team sign-in on the shared sign-in screen and detailed team schedule cards; v1.4 added the Top 10 tab, guest mode, Cleany Services always booked with Cleany, several services per visit, cancellation requests for partner companies, Cash on delivery, and removed the wallet, the support chat and the "Live" labels.

The same build runs three ways:

1. **Interactive prototype**: the shared link, for reviewing every screen on a phone or a computer.
2. **Web app at `https://cleany.qa/app/`**: customers can add it to their home screen (PWA, works offline for the app shell).
3. **iOS and Android apps**: the same web app inside a native shell (Capacitor) for the App Store and Google Play.

> **Status:** the app currently runs on a built-in demo backend that keeps sample data in each visitor's browser. Nothing is charged and no SMS, push or email is sent. Connect the real backend (section 5) before announcing the app or linking it from the website.

---

## 1. What's in this zip

```
app/        Ready to upload: the web app for https://cleany.qa/app/ (includes a hidden .htaccess)
source/     Source code, build script, tests and Capacitor config
README.md   This file
```

## 2. Try it

| | |
|---|---|
| Customer demo account | Mobile **5512 3456**, password **cleany123** (or tap **Fill in** on the sign-in screen) |
| Guest | **Continue as guest** on the welcome screen. Start a booking and the app asks you to sign in or create an account, then opens the booking form with your answers kept. Profile → **Back to the welcome screen** leaves guest mode. |
| New account | Any Qatar mobile starting with 3, 5, 6 or 7; verification code **2580** |
| Card payment | Tap **Approved card** (4242 4242 4242 4242) or **Declined card** (ends 0002) in the payment sheet |
| Home | After signing in, the **next free times** pop-up opens (once a day by default): pick a time of day and **Book this time**, or **Not now**. Swipe the services slideshow or let it move on; tap a **category** tile for its page (Cleany's services and the partner companies). The search bar opens **Search** (try *ac*, *sofa*, *مكيف* or a company name). The bell has **Notifications** and **Offers and news**. |
| Cleany Shop | Tap **Shop now** on Home's banner or the **Shop** tab. Open a category and a product, add it (the cart count updates), try **Search products** (*oud*), the cart's free-delivery bar, then **Checkout**: as a guest you sign in first and come back with your cart. Choose **Free delivery in 2–3 days**, a day and time, or **With your next Cleany visit** (free), and a payment; **Online payment** opens the card sheet (**Approved card**). **Track order** → **Cancel order** (refunded), or wait 40 seconds: *Your order is packed* arrives as a banner. Once the driver sets off (on a computer: **Out** in the Shop controls), the order page and Bookings → Upcoming show the van on the map. Profile → **My orders**; the delivered order CS-2026-0140 has **Buy again**. *Disinfectant Spray* has only 3 left and the *Scented Candle* is out of stock. |
| Shop dashboard controls | On a computer, the presenter's right-hand column → **Cleany Shop**: switch the Shop or the Home banner off, change the delivery fee and the free-delivery amount, switch **Free delivery on all orders**, move the latest order to **Packed**, **Out** or **Delivered** (or **Jump to the delivery time**), **Driver +15 min** to move the van on the map, mark a product out of stock. |
| Dashboard controls | On a computer, the presenter's right-hand column: hide or reorder Home's categories and change the pop-up's rules (for example *After browsing*, *Every time*), then open a service in the app and come back to Home to see it. |
| Booking form | Any service (the slideshow, a category page, Search or a company page) → **Good to know** → **Continue to booking** → the six steps. Cleaning shows the estimate in the bottom bar from step 2; tick up to four types of the service for one visit. On step 4 pick a date and a time of day; about 5 seconds after sending, Cleany confirms the exact arrival time, and about 6 seconds later a team is assigned. |
| Quotation and site visit | The demo account has an **AC repair request at its final quotation** (CLN-40230): Bookings → open it → the final quotation (the issue, the work, parts, labour, the total and the time) → **Accept the final quotation** or **Decline**; the initial quotation and the site visit stay below it. Or book any maintenance or repair service (Home → a category such as *Plumbing* → **Book with Cleany**): the initial quotation arrives after about 8 seconds → **Approve the site visit** → Cleany schedules it about 5 seconds later (the day, the time and the technician) → **Demo: skip to the end of the visit** → the inspection report, then the final quotation about 6 seconds later. |
| Bookings | **Upcoming · Active · Past**; Cleany Shop orders on their way show at the top of Upcoming. To see a visit under way: Profile → Demo tools → **Jump to my next visit**, then Bookings → **Active**. |
| Companies | Cleany's own team plus **eleven sample partner companies** with made-up names, rates, ratings, reviews and teams: Lumen Home Care, Sahab Facility Cleaning, Najma Home Services, Breeze Technical Services, Wadi Pools & Facilities, Sidra Cleaning Services, Haris Pest Control, Bareeq Facade & Windows, Majlis Upholstery Care, Rawdah Landscaping and Al Saqr Facility Management. Replace them with real companies before launch. |
| Cancellation request | The demo account has an upcoming **Lumen** booking (CLN-40229): Bookings → open it → **Request cancellation**. Lumen accepts about 10 seconds later and the card payment is refunded. The upcoming **Cleany** booking (CLN-40226) offers **Reschedule** only: a new date and time of day, then Cleany confirms the arrival time again. |
| Payment | On step 6 choose **Cash**, **Card** (card to the team, or a **payment link** after the job) or **Online payment** (the payment sheet opens when you send). With a payment link, finish the job in the team app; the customer gets the link and pays by card from the booking page. |
| Team app | **Sign in → Team → Open the Team app** (or Profile → Demo tools → **Open team app**, or the presenter's **Team** switch). |
| Team app: active company | **Sidra Cleaning Services**, `ops@sidra.qa`, password **cleany123** (tap it in *Demo company accounts*): QAR 897.90 in the wallet (15 % of each order is taken from it), a transfer of QAR 200 waiting to be checked, fifteen transactions over two months, a published profile with six services, a new order waiting to be accepted (CLN-40232) and the other customers' visits. Orders → the new order → **Accept the order** → **Assign team members** (two people) → **Demo: jump to the appointment time** → **Team on the way** → **Team arrived** → **Start** → tick the checklist → **Finish job** → **Cash collected**. Book Sidra from the customer app (a category page → Sidra) and the request waits for Sidra to accept it here. |
| Team app: new company | **Marjan Cleaning Services**, `hello@marjan.qa`, password **cleany123**: waiting for activation, documents approved, the agreement ready to sign, an empty wallet. Home → **Open the agreement** → *Fill in* → **Sign and submit**; **Add QAR 500.00**; then act as Cleany (below): **Verify the agreement**, **Confirm** the transfer, **Activate**; then **Send a test order** and see its fee in the Wallet. |
| Team app: sign-up | **Create a company account** → any email and a password such as `shine2026` → the 6-digit code is in the **demo hint** (tap **Fill it in**) → the application (**Fill with sample details** adds a sample company and CR certificate) → **Submit application** → Pending activation. |
| Applied on the website | **Najma Home Services** applied on the website and has no Team app login: create an account with `hello@najma.qa`; after the code, its application (active, with funds in its wallet) is linked. |
| Company accounts (dashboard) | What Cleany does in its dashboard: on a computer, the presenter's right-hand column (first when the Team app is on screen); on a phone, the Team app's Profile → Demo tools → **Cleany dashboard (demo)**. Pick a company, then approve the documents, send or verify the agreement, publish the profile or its changes, **Confirm** or **Reject** a transfer, **Activate**, **Suspend** or **Reinstate**, see the order fee and the latest fees, **Send a test order (QAR 300)**, and change the activation amount and the smallest deposit, or switch the **payment gateway** off (bank transfer only, as live today). |
| Demo tools | In the Team app's order screen: **jump to the appointment time**. Profile → Demo tools: **Jump to my next visit**, **Back to real time**, **Reset demo**. |

On a computer the prototype shows the phone, a guided tour and a **Backend activity** log. Each entry is a check or event the real backend has to perform (pricing, availability, payment verification, assignment checks, cancellation requests, notifications).

The full journey: the six steps (customer, service and types, property and address, a date and time of day, extras, review) → Cleany confirms the exact arrival time inside your time of day (≈5 s) and assigns a team trained for every service in the visit (≈6 s more); a quotation request gets its initial quotation (≈8 s), you approve the free site visit, Cleany schedules it (≈5 s) and sends the final quotation after the visit, and it goes on once you accept → the visit: Cleany's team arrives and finishes by itself at the booked times (the tour's **Jump to the appointment** and **Jump to the end of the visit**), or, if you booked Sidra, Sidra accepts, assigns and runs it in the Team app → back in the customer app, rate the visit and open the receipt. The presenter's **Team app tour** walks through a company: sign in or sign up, get activated, see an order fee, publish the profile, run an order.

## 3. Put the web app online (Hostinger)

1. hPanel → **Files → File Manager** for cleany.qa → open `public_html`.
2. Create a folder named `app` and upload everything inside this zip's `app` folder into it, including the hidden `.htaccess`. (Uploading the zip and choosing **Extract** is easiest; then move the contents.)
   You should end up with `public_html/app/index.html`, `public_html/app/img/…`, `public_html/app/sw.js`.
3. Open `https://cleany.qa/app/` on a phone. iPhone: Safari → Share → **Add to Home Screen**. Android: Chrome → **Install app**.
4. To update, upload the new `app` folder over the old one. Phones pick up the new version on their next visit.

The website, the dashboard and their data are not touched.

## 4. iOS and Android apps (Capacitor)

You need a Mac with Xcode (iOS), Android Studio, and developer accounts in the company's name: Apple Developer Program and Google Play Console.

```bash
cd source
npm install
npm run build                          # writes dist/app
npm install @capacitor/core @capacitor/app @capacitor/status-bar @capacitor/splash-screen @capacitor/push-notifications
npm install -D @capacitor/cli
npx cap add ios
npx cap add android
npx cap sync                           # run again after every npm run build
npx cap open ios                       # Archive and upload from Xcode
npx cap open android                   # Build › Generate Signed App Bundle
```

`capacitor.config.json` is already in `source/`. Confirm the app ID (`qa.cleany.app`) before the first store upload; it can't be changed afterwards.

**Already handled in the app code:** notch and home-indicator safe areas, Arabic right-to-left layout, the Android back button (closes an open sheet, then goes back one screen, then leaves the app), and status-bar text colour per screen (`src/lib/native.js`).

**Still to do natively:**
- Push notifications: Firebase Cloud Messaging for Android, and an APNs key added to Firebase for iOS. Register the device token after sign-in and send it to the backend (`POST /api/app/devices`).
- App icon and splash screen from `source/public/icons/icon-1024.png` (for example with `@capacitor/assets`).
- Store listings in English and Arabic, privacy details, and a demo account for App Review, which will sign in and book.

**Store notes:** account deletion is available in the app (Profile → Delete account), which Apple requires. Guests can look around without an account. Cleaning is a real-world service, so card payments go through Cleany's payment provider, not Apple or Google in-app purchase. Sign in with Apple is only required for apps that offer third-party sign-in (Google, Facebook…); Cleany uses its own phone-number accounts.

## 5. Connect the real backend

**Recommendation:** build the app's API inside the existing cleany.qa backend (PHP + SQLite on the same Hostinger hosting, same `api/_lib.php` helpers and database as the dashboard), and add **Companies, Bookings, Schedule, Team, Payments, Cancellation requests and Requests** sections to the dashboard. Partner companies use the **Team app** with their own login (`api/company.php`, below): their account, wallet (order fees since v1.8), profile and, once built, their orders. Cleany's operations team sees everything in the dashboard. Customers have no wallet.

Everything the customer app reads or writes goes through one file: `source/src/server/api.js`; the Team app's account, wallet and profile go through `source/src/server/company.js` (the same functions as `api/company.php`). Each function maps to one endpoint below. Replace each function body with a `fetch` call that returns the same shape and throws the same error codes; the screens don't change. The business rules are pure functions in `source/src/server/engine.js` (availability, multi-service pricing, cancellation requests, reschedule, combined checklist, the Bookings tabs, the companies' ranking for Featured); port them 1:1. `source/test/server.test.mjs` shows the expected behaviour.

Times: store UTC, show Qatar time (Asia/Qatar, UTC+3, no daylight saving). Money: QAR with 2 decimals.

**Guests:** the endpoints marked *public* work without a session (the app config, browsing services, categories and companies, reviews, next free times, offers and news). Every other customer endpoint needs a session token and answers 401 `signed_out`; the app asks guests to sign in before calling them.

A **visit** is one booking with one or more service lines, sent as `lines: [{service, hours}]`, plus one team size (`cleaners`) and one `start`. The booking's `hours` is the visit's total.

### Customer endpoints

| Endpoint | Body / query | Returns | Replaces in api.js |
|---|---|---|---|
| `POST /api/app/auth/signup` | name, phone, email, password | userId, phone · sends SMS code | `auth.signUp` |
| `POST /api/app/auth/verify` | userId, code | session token, user | `auth.verify` |
| `POST /api/app/auth/resend` | userId | ok | `auth.resend` |
| `POST /api/app/auth/signin` | phone, password | session token, user · 403 `not_verified` | `auth.signIn` |
| `POST /api/app/auth/code` | phone | userId · sends one-time sign-in code | `auth.requestLoginCode` |
| `POST /api/app/auth/reset` | phone | same answer whether or not the account exists | `auth.requestReset` |
| `POST /api/app/auth/reset/confirm` | userId, code, password | session token | `auth.resetPassword` |
| `POST /api/app/auth/signout` | | ok | `auth.signOut` |
| (no endpoint) | | guest mode is kept on the device | `auth.continueAsGuest` · `leaveGuest` · `account.isGuest` |
| `GET /api/app/me` · `PATCH /api/app/me` | name, email | user | `account.me` · `account.update` |
| `PATCH /api/app/me/prefs` | reminders, offers, push, sms, email, lang | prefs | `account.setPrefs` · `account.setLang` |
| `POST /api/app/me/password` | current, next | ok · signs out other devices | `account.changePassword` |
| `POST /api/app/me/sessions/revoke` | | ok | `account.signOutOthers` |
| `POST` · `DELETE /api/app/me/deletion` | | ok | `account.requestDeletion` · `cancelDeletion` |
| `POST /api/app/devices` | pushToken, platform | ok | new (push) |
| `GET` · `POST /api/app/addresses` | address | list · id | `addresses.list` · `save` |
| `PUT` · `DELETE /api/app/addresses/{id}` | address | id · ok | `addresses.save` · `remove` |
| `POST /api/app/addresses/{id}/default` | | ok | `addresses.setDefault` |
| `GET /api/app/config` *(public)* | | Cleany's cleaning and maintenance services, the two Cleany Services groups, partner-only services, areas, hours, platform offers, policies, support contacts, FAQ | `data/catalog.js` |
| `GET /api/app/companies` · `/{id}` *(public)* | category? | partner companies with rates per service, quote services, badges, rating, reviews, completed jobs, offer, cover photo URL | `data/catalog.js` (`PROVIDERS`) · `companies.stats` |
| `GET /api/app/companies/top` *(public)* | n (default 10) | the best partner companies, ranked: rank, rating, reviews, completed jobs, score | `companies.top` |
| `GET /api/app/companies/{id}/reviews` *(public)* | | published reviews, newest first | `companies.reviews` |
| `GET /api/app/slots` | company, lines, day, cleaners | `[{start, end, ok, reason: past·own·full, promo}]` for the whole visit, from that company's team | `catalog.slots` |
| `GET /api/app/slots/next` *(public)* | company, service, hours, cleaners | first available start | `catalog.nextAvailable` |
| `GET /api/app/slots/next-all` *(public)* | | the next free start of each of Cleany's cleaning services at its usual length and team size (Home › Next available) | `catalog.nextAvailableAll` |
| `GET /api/app/quote` | company, lines, cleaners, supplies, start | price breakdown: one line per service (rate × hours × cleaners), supplies, the one best offer, total | `catalog.quote` |
| `POST /api/app/checkout` | company, lines, start, cleaners, addressId, notes, contactPhone, supplies, payMethod — Pay now: `online`; Pay later: `card_on_site` · `pay_link`; Cash on delivery: `cash` | checkoutId, server price · holds the slot 10 min · refuses `not_offered`, `bad_duration`, `too_long`, `slot_taken`, unknown pay methods (including `wallet`) | `checkout.create` |
| `POST /api/app/checkout/{id}/pay` | | hosted payment page URL / session | `checkout.payOnline` |
| `POST /api/payments/webhook` | provider event (signature checked) | marks the payment verified | `checkout.verify` |
| `POST /api/app/checkout/{id}/confirm` | header `Idempotency-Key` | bookingId | `checkout.confirm` |
| `DELETE /api/app/checkout/{id}` | | releases the hold | `checkout.abandon` |
| `GET /api/app/bookings` · `/{id}` | | bookings with service lines, status history, team, payment and any cancellation request | `bookings.list` · `get` · `payment` |
| `GET /api/app/bookings/{id}/policy` | | reschedule deadline; whether a cancellation request can be sent, with its fee and refund (never for Cleany services) | `bookings.cancelQuote` · `rescheduleRule` |
| `POST /api/app/bookings/{id}/cancel-request` | reason: `plans` · `mistake` · `time` · `price` · `other`, note | request id · refuses `cleany_no_cancel` (Cleany services), `already_requested`, `cannot_cancel` (started or finished) | `bookings.requestCancel` |
| `POST /api/app/bookings/{id}/reschedule` | start | price difference (every service line re-priced) · refuses `cancel_pending` while a cancellation request is open | `bookings.reschedule` |
| `POST /api/app/bookings/{id}/review` | rating 1–5, tags, comment | ok | `bookings.submitReview` |
| `POST /api/app/bookings/{id}/pay` | card (hosted page) | pays what is due, by card: a payment link after the job, a late-cancellation fee, or anything the team couldn't collect | `payments.dueFor` · `payments.payDue` |
| `GET /api/app/payments` | | payments and receipts | `payments.list` |
| `GET /api/app/updates` *(public)* | | offers, news and tips · unseen count | `feed.list` · `feed.unseen` · `feed.markSeen` |
| `GET` · `POST /api/app/requests` | bookingId?, type, description, photos[] (up to 4, resized by the app), contactPhone (defaults to the account's), quotes[]? (one or more services for one free inspection), company? (the inspection goes to that company if it offers all of them, otherwise to Cleany), preferredDay? | list · id · `not_offered` | `support.list` · `create` |
| `GET /api/app/notifications` | | list, newest first | `inbox.list` |
| `POST /api/app/notifications/{id}/read` · `/read-all` | | ok | `inbox.read` · `readAll` |

There is no direct cancel endpoint. The prototype keeps `bookings.cancel` only to show that it always refuses (`cleany_no_cancel` for Cleany services, `request_required` for partner bookings). The wallet and support-chat endpoints of v1.3 are gone.

### App config and the Home pop-up (v1.6)

The dashboard serves the app's settings at **`GET https://cleany.qa/api/app.php?a=config`** (public), in this shape (the prototype keeps the same object in its demo data, `appConfig` in `src/server/api.js`, and the presenter's *Dashboard controls* edit it):

```json
{
  "categories": [{ "k": "residential_cleaning", "visible": true }, { "k": "commercial_cleaning", "visible": true }, "… the 11 kit categories, in display order"],
  "next_available": { "enabled": true, "when": "open", "who": "no_upcoming", "every_days": 1, "ahead_days": 3 },
  "shop": { "enabled": true, "home_banner": true },
  "wallet": { "activation_amount": 500, "min_deposit": 100, "methods": ["bank_transfer"], "order_fee_pct": 15 }
}
```

- `categories`: Home's Categories section and Search's *Browse categories* show the visible ones in this order. Unknown keys are ignored and missing ones are added at the end, visible (`normalizeConfig`).
- `next_available.when`: `open` (when the app or Home opens, at most once per app session) or `browse` (when the customer comes back to Home after looking at a service, a category page or Good to know, without sending a booking request since). `who`: `all` or `no_upcoming` (skip customers with an upcoming booking; the default). `every_days`: at most once every 1, 3 or 7 days per customer. `ahead_days`: look for free times of day from today to 3, 7 or 14 days ahead. Anything else falls back to the default, and the dashboard refuses to save with no category visible (`no_category`), as `app_settings()` in `api/_wallet.php` does.
- The free times come from the same availability rules as the booking form (`form.nextWindows`: up to 4 open times of day for a typical request of that service). The last service looked at, when the pop-up was last shown, the last booking request and the recent searches are kept per customer (on the device for guests): `activity` in `src/server/api.js`. Nothing else is needed from the server; a live app can keep them on the device too.
- **Search** runs in the app over the kit's categories and types and the partner companies' published services (`src/data/search.js`); it needs no endpoint. The popular searches are a list in the same file (they could come from the config later). Since v1.7 it also searches the shop's products and categories (from the catalogue below) while the shop is on.
- `shop` (v1.7): `enabled` shows the **Shop** tab, the products in Search and the *Keep it fresh* card after a booking request; `home_banner` shows *Meet Cleany Shop* on Home. Missing values count as on.

### Cleany Shop API (v1.7)

To build: **`https://cleany.qa/api/shop.php?a=…`**, next to `booking.php` and `company.php`. In the prototype the same functions are `shop.*` in `source/src/server/shop.js` (same names, rules and error codes) and the catalogue is `source/src/data/shopCatalog.js`; replace each body with a `fetch` and the screens don't change. The catalogue, a product and the delivery windows are *public*; the cart works with the customer's token or, for a guest, a device token (a guest's cart joins the customer's cart at sign-in); everything else needs the customer's session (401 `signed_out`).

| Endpoint | Body / query | Returns | Replaces in shop.js |
|---|---|---|---|
| `GET …?a=catalog` *(public)* | | `{categories: [{k, name, desc}], products: [{id, cat, name, size, price, left, state: in · low · out, rating, reviews, desc, how, best}], settings: {fee, free_over, free_all}, open}` | `shop.catalog` |
| `GET …?a=product&id=` *(public)* | | one product with its stock | `shop.product` |
| `GET …?a=cart` | | `{lines: [{id, qty, price, total, left}], count, subtotal, fee, total, free_over, free_all, to_free}` | `shop.cart` |
| `POST …?a=cart` | `{product_id, qty}` (0 takes it out) | the cart's totals · `out_of_stock {left}`, `max_qty`, `not_found`, `shop_closed` | `shop.setQty` · `shop.add` |
| `GET …?a=windows` *(public; the visit when signed in)* | | `{days: [{day, slots: [{id: w10 · w14 · w18, from, to, open, why: friday · closed}]}], standard: {day, from, to} (v1.8: the window that free delivery in 2–3 days would take), visit: {booking_id, ref, from, to, address} or null}` | `shop.delivery` |
| `POST …?a=quote` | `{delivery: window · standard · visit}` | the cart's totals with that delivery's fee | `shop.quote` |
| `POST …?a=place` | header **`Idempotency-Key`**; `{delivery: {type: "window", day, slot} or {type: "standard"} (v1.8: free, the server picks the window two days on) or {type: "visit", booking_id}, address_id (window and standard), pay_method: online · card_on_delivery · cash, expect_total, payment (online: the gateway's token, never the card number)}` | `{order}` · `validation`, `cart_empty`, `out_of_stock {items: [{id, left}]}`, `window_closed`, `visit_unavailable`, `no_address`, `outside_area`, `price_changed {total}`, `card_declined`, `shop_closed` | `shop.place` |
| `GET …?a=orders` | | the customer's orders, newest first | `shop.orders` |
| `GET …?a=order&id=` | | one order: items (name, size, price, qty at the time), subtotal, fee, total, delivery, address, payment, status, history | `shop.order` |
| `GET …?a=track&id=` *(v1.8)* | | `{phase: waiting · driving · delivered · visit · cancelled, progress (0–1), stopsLeft, eta, etaMin, leaves (waiting), at (delivered), driver {name, phone, plate}}`; the app asks again every few seconds while the order is out for delivery | `shop.track` |
| `POST …?a=cancel` | `{id}` | the order · `too_late` (packed or later) | `shop.cancel` |
| `POST …?a=buy_again` | `{id}` | `{added, skipped}`: the order's products back in the cart (what is in stock) | `shop.buyAgain` |

Rules the server must enforce:
- **Prices and stock are the server's.** The app sends products and quantities only. The server prices the cart from its catalogue and checks the stock when a product is added, when quoting and again when placing (at most 10 of one product per order). Placing reserves the stock; cancelling returns it.
- **Delivery fee:** `fee` (QAR 10) when the products come to less than `free_over` (QAR 150), free from it, and always free with a Cleany visit or with **free delivery in 2–3 days** (`standard`, v1.8: the first open window from two days on, chosen by the server). The dashboard's `free_all` switch makes every delivery free. All are dashboard settings.
- **Live tracking (v1.8):** while an order is out for delivery, `track` gives the driver's progress, the deliveries before the customer's, the arrival time and the driver (name, van plate, phone). In production the position comes from the driver's phone or the delivery partner's API, and only the customer of that order sees it, only while it is on its way; the prototype draws an illustrative map of Doha and moves a demo driver (leaves at the start of the window, two deliveries on the way, arrives 80 minutes in). Use Google Maps for the real map.
- **Delivery windows:** today and the next 6 days, 10 AM–2 PM · 2–6 PM · 6–9 PM Qatar time, Fridays from 2 PM; a window closes 2 hours before it starts. **With your next Cleany visit:** only the customer's next visit by Cleany's own team (confirmed or team assigned, exact time set, at least 3 hours away, within 7 days); the order goes to the visit's address. If that visit is cancelled, the order moves to the next day's first open window at no charge and the customer is told; if it is rescheduled, the order goes with it.
- **Placing is idempotent:** the same `Idempotency-Key` for the same customer returns the first order and never charges twice. The app sends the total it showed (`expect_total`); if the server's total is different (a price, the fee or the free-delivery amount changed), it answers `price_changed` with the new total and the app shows it before the customer places the order again.
- **Online payment is verified on the server** with the payment provider (webhook or status call) before the order is placed; a declined card places nothing and the cart stays. Card or cash on delivery: `due`, then `collected` when delivered.
- **Cancelling** only while the order is `confirmed` (before it is packed); an online payment is refunded in full to the card.
- **Order numbers:** `CS-YYYY-NNNN`.

Order statuses: `confirmed` → `packed` → `out_for_delivery` (an order with a visit: with the team) → `delivered`; or `cancelled`. Payment: `paid` (online) → `refunded`; `due` (on delivery) → `collected`; `void` when cancelled. Notifications (push + in-app, texts in `src/strings/shop.js`): order placed, packed, on its way (with a visit: your team has it), delivered, cancelled (with the refund), delivery moved.

**What the cleany.qa dashboard will need for the shop:** **products** (name EN/AR, category, size, price, picture, description, how to use, best seller, active), **stock** per product with a low-stock line, **prices**, the **delivery fee** and **free-delivery amount**, the **free delivery on every order** switch (v1.8), **drivers** with their van and phone and the live position for tracking (v1.8), **delivery windows** with their capacity (Fridays, holidays, a full window), the **Shop** and **Home banner** switches (`app.php?a=config › shop`), and the **orders**: by delivery day and window, mark packed, out for delivery (driver), delivered (cash or card collected), cancel with refund, and orders coming with a visit shown with that visit so the team picks them up; plus the activity log.

### Booking form endpoints (v1.5)

The app sends the **same payload as the website's booking page**: `BK.clean(p)` from `source/src/data/bookingForm.js`, a JSON object with `customer`, `service`, `property`, `location`, `schedule`, `extras` and `review`, plus `lang` and `source: "app"`. The keys, options and rules are those of `api/booking-kit.json`.

| Endpoint | Body / query | Returns | Replaces in api.js |
|---|---|---|---|
| `GET /api/booking-kit.json` *(public)* | | the kit (bundled in the app as `src/data/bookingKit.js`; refresh with `npm run sync-kit` when the website's kit changes) | `data/bookingKit.js` |
| `POST /api/app/booking/price` | payload, company, date?, window? | `{pricing: estimate · quote, reason, price}`: the kit estimate with the company's rates, plus the one app offer as a discount line | `form.price` |
| `GET /api/app/booking/windows` | payload, company, day (or 30 days) | `[{k: morning · afternoon · evening, span, ok, reason: past · closed · full, start, promo}]`, and the earliest free time of day for *Immediate* | `form.windows` · `form.days` · `form.earliest` |
| `POST /api/app/booking/checkout` | payload, company (Online payment at the estimate) | checkoutId, server price; then the card is paid on the hosted page as in checkout | `form.checkout` |
| `POST /api/app/booking` | payload, company, addressId?, `att[]` (photos and videos, multipart), checkoutId?, payLater (`card_on_site` · `pay_link` for Card), header `Idempotency-Key` | bookingId · refuses `validation` (with the field errors), `not_offered`, `slot_taken`, `no_times`, `outside_area`, `payment_required`, `price_changed` | `form.submit` |
| `POST /api/app/bookings/{id}/site_visit` *(v1.8)* | `answer: approve · decline`, reason? | ok · `no_quote` (not waiting for the visit approval). Declining closes the request | `quotes.approveVisit` · `quotes.declineVisit` |
| `POST /api/app/bookings/{id}/quote` | `answer: accept · decline`, reason?, card (Online payment); since v1.8 this answers the **final** quotation | ok · `no_quote`, `quote_expired`, `card_declined` | `quotes.accept` · `quotes.decline` |
| `GET /api/app/bookings/{id}/windows` | day | times of day the visit can move to | `bookings.windows` · `bookings.days` |
| `POST /api/app/bookings/{id}/reschedule` | date, window | ok · the price stays; the arrival time is confirmed again · `slot_taken`, `cancel_pending` | `bookings.rescheduleWindow` |

**How app requests reach the dashboard's Booking requests.** The website already has the endpoint: `POST https://cleany.qa/api/booking.php?a=submit`, multipart with a `payload` field (the JSON above, with `source: "app"`) and the files as `att[]`. It validates with the same kit, stores the request in `booking_requests` marked **App**, emails the customer and alerts the team, and answers `{ref, token, pricing, estimate}`. The request then appears in the dashboard under **Booking requests**, where the team confirms the date and exact arrival time or sends a quotation. The app keeps `ref` and `token` with the booking and follows it with `POST …?a=status` (`{ref, token}`); the customer answers a quotation with `POST …?a=quote` (`{ref, token, sent_at, answer: accept · decline, reason, payment}`), where `sent_at` is the quotation's own `sent_at` from the status response: the server answers 409 `quote_changed` if a newer quotation was sent in the meantime, so the app should then reload the booking and show the new quotation. For signed-in app customers, add the account and saved-address link on the server side (`/api/app/booking` above) or send the account id with the payload.

**Quotations with a site visit (v1.8).** A booking priced by quotation carries the two quotations separately, and the app shows them as two cards:
- `quotes.initial` `{amount, min, max, lines, note, visitMin (45), visitFee (0), sentAt, status: sent · approved · declined, decidedAt}`: the estimate sent from the request's details and photos, with the free site visit.
- `visit` `{start, end, staffId}`: the site visit the provider schedules after the customer approves it (`staffId` names the technician; the app shows their name and photo).
- `inspection` `{at, staffId, issue {en, ar}, notes, photos[]}`: the findings, recorded at or after the visit.
- `quote` (the final quotation, only after the inspection) `{kind: final, issue {en, ar}, work [{en, ar}], materials [{name {en, ar}, qty, price, amount}], parts, labour, amount, duration {value, unit: hours · days}, sentAt, validUntil (3 days), status: sent · accepted · declined}`.

The statuses in order: `received` (or `reviewing`) → `visit_approval` (initial quotation sent; history `quote_initial`) → `visit_approved` → `visit_scheduled` → `inspected` → `quote_sent` (history `quote_final`) → `quote_accepted` or `quote_declined` → `confirmed` → `assigned` → `in_progress` → `completed`; declining the site visit is `quote_declined` with the note `initial`. The provider's steps are dashboard (or Team app) actions: send the initial quotation, schedule or move the site visit, record the inspection, send the final quotation (the server adds up materials × quantity and labour; the work and the time are required). **The website's `api/booking.php` and the dashboard's Booking requests have one quotation today:** they need these steps and fields before the app goes live.

> **Note for the developers:** `api/booking.php` stores the **kit estimate without the app's offers** (first booking, Sun–Wed mornings, a company's offer). When the app is wired to the live API, either apply the same offer rule on the server (`formPrice` in `source/src/server/engine.js`: one discount, the largest) and store it with the request, or show the offer to the team as a separate note on the request. Otherwise the customer sees a lower total in the app than the team sees in the dashboard.

### Team app API (partner companies)

The Team app talks to **`https://cleany.qa/api/company.php?a=…`** (live; `cleany-site/api/company.php`, rules in `api/_wallet.php` and `api/_partners.php`). In the prototype the same functions are `company.*` in `source/src/server/company.js`, with the same names, rules, error codes and fields; replace each body with a `fetch` and the screens don't change. Times are in milliseconds in the prototype and Unix seconds in the live API. Signed-in calls send `Authorization: Bearer <token>` (or `X-Cleany-Token`); a missing or old token answers 401 `auth`. Until the company has applied, every signed-in call except `me`, `apply` and `logout` answers 409 `no_application`.

| Endpoint | Body / query | Returns · errors | Prototype |
|---|---|---|---|
| `GET config` *(public)* | | `{packages: [] (none since v1.8), wallet: {activation_amount, min_deposit, methods, order_fee_pct}, partner_kit}` | `company.config` |
| `POST register` *(public)* | `{email, password, lang}` | `{ok: true, verify: true, email, signup}`, the same answer whether or not the email already has an account (no "account exists" error; the owner gets an email instead) · 400 `invalid` `{fields: {email: 'invalid' · password: 'weak'}}` · password 8–200 characters with a letter and a digit. A new register for the same email replaces the earlier sign-up (its handle and code stop working) | `company.register` |
| `POST verify` *(public)* | `{email, code, signup}` | `{token, account}` (signed in; a website application with the same email is linked) · 400 `bad_code` `{tries_left}` · 400 `bad_code` without `tries_left` when the handle doesn't match · 410 `code_expired` (15 minutes) · 429 `slow_down` (after 5 wrong tries) | `company.verify` |
| `POST resend` *(public)* | `{email, signup}` | `{ok: true}` · sends a new code (3 a day); without the matching handle it does nothing | `company.resend` |
| `POST login` *(public)* | `{email, password}` | `{token, account}` · 400 `bad_login` · 403 `email_unverified` `{signup}` (go to the code screen with that handle, offer Resend) · 429 `slow_down` | `company.login` |
| `POST forgot` *(public)* | `{email}` | `{ok: true}` either way · emails a link `partner/index.html#/password/TOKEN` (valid 3 days, once) | `company.forgot` |
| `POST reset` *(public)* | `{token, password}` | `{token, account}` (signs out every other device) · 404 `bad_link` · 400 `invalid` | `company.reset` |
| `GET me` | | `{account}`: `company_id, ref, company, contact, email, lang, partner_status, account (pending · active · suspended), has_login, activated_at, suspended_at, suspend_reason, balance, checklist {documents, agreement, funded, activated, suspended, ready, balance, activation_amount, needed}, package (always null since v1.8), fee_pct (the agreement's commission), month {orders, fees} (this month's order fees), visible (published, active and a balance above zero), pending_deposits, last_tx_at, application {status, status_label, link, agreement_link} (null until applied), unread` | `company.me` |
| `POST apply` | multipart: `payload` (JSON: `company {legal_name, cr_number, address, city}`, `contact {name, phone}`, `services[]`, `services_other`, `consent`, `lang`) + `doc_cr` (required), `doc_profile`, `doc_license[]`, `doc_other[]` | `{account}` · 400 `invalid` `{fields}` (e.g. `company.cr_number: 'cr'`, `doc_cr: 'required'`) · 409 `duplicate` (same CR number or email) · 409 `already_applied` | `company.apply` |
| `GET wallet` | `before`, `limit` | `{balance, activation_amount, min_deposit, low_balance, methods, bank {bank, name, iban, swift}, refund_policy, transactions[], more, pending, fee_pct}`; a transaction is `{id, ref (TX-2026-00041), kind (deposit · order · adjustment · refund; package in older history), method (bank_transfer · card · online · wallet · admin), amount, status (successful · pending · failed · refunded), order {booking_id, ref, total, pct, svc} (an order fee or its refund, v1.8), balance_after (v1.8), package, refund_of, reference, note, reason, has_proof, created_at, decided_at, receipt, receipt_url}` | `company.wallet` |
| `POST deposit` | multipart: `payload` `{amount, method: 'bank_transfer', reference}` + `proof` (photo or PDF of the slip) | `{transaction (pending), balance}` · 400 `invalid` `{fields: {reference: 'required'}}` (no reference and no slip) · 400 `below_minimum` `{min}` · 409 `suspended` · 409 `method_unavailable` · 409 `too_many_pending` (3 waiting) | `company.deposit` |
| *(gateway)* | | card and online payments, once a gateway is connected (`methods` then lists `card` and `online`); credited straight away | `company.payOnline` (prototype only) |
| `GET packages` *(retired in v1.8)* | | `{packages: [], current: null, balance, account, fee_pct, retired: true, history: []}` | `company.packages` |
| `POST purchase` *(retired in v1.8)* | `{package_id}` | 410 `package_unavailable`: packages are no longer sold; each order takes its fee from the wallet instead | `company.purchase` |
| `GET profile` | | `{profile, images, gaps, editable, status, published_at, changes_sent_at, max_services, services_shown, options}`; `profile` is `{name, tagline, about (EN/AR), logo, cover, color, categories, services [{name, category, price_type (hourly · fixed · from · quote), price, min_hours, description, image, active}], areas, hours {days, from, to}, emergency, contact, booking, trust, since}` | `company.profile` |
| `POST profile_save` | `{profile}` | the profile view · 409 `not_allowed` before the agreement is verified (`contract_verified`, `profile_creation`, `profile_review`, `active`) | `company.profileSave` |
| `POST profile_submit` | | the profile view · 400 `incomplete` `{gaps}` (`name, about, logo, categories, services, prices, areas, contact`). A new profile goes to review; a live company's changes wait for *Publish changes* | `company.profileSubmit` |
| `POST upload` | multipart `file` (JPG, PNG or WEBP) | `{file: {id, url}}` | `company.upload` |
| `GET notices` · `POST notices_read` | | `{notices [{id, kind, title, body, data, read, created_at}], unread}` · `{ok, unread: 0}` | `company.notices` · `noticesRead` |
| `POST logout` | | `{ok}` (signs out every device) | `company.logout` |
| `GET receipt` · `GET file` | `id`, `k` (a signed key valid one day, instead of the header) | the printable receipt (HTML) · an image | `company.receiptHtml` |

**The agreement** is signed on the website (`partner/index.html#/contract/…`, `api/partner.php`), from `account.application.agreement_link`; the prototype shows that page inside the app (`partnerSite.sign`). **Orders** have no live endpoint yet: the prototype's `orders.*` in `source/src/server/api.js` (`list`, `get`, `team`, `candidates`, `proposal`, `accept`, `assign`, `onTheWay`, `arrive`, `start`, `setItem`, `complete`, `reportIssue`, `decideCancellation`, and since v1.8 for quoted requests `sendInitial` `{amount, note}`, `visitTeam` (who is free at a time), `scheduleVisit` `{start, staffId}`, `inspect` `{issue, notes, photos}`, `sendFinal` `{issue, work[], materials[{name, qty, price}], labour, duration {value, unit}}`; a wrong step answers `bad_state`) follow the booking rules above and are the shape to build (for example `GET company.php?a=orders`, `POST …?a=order_accept`).

**What the dashboard does** (`cadmin.*` in `company.js`, the presenter's *Company accounts*): move an application along (`approved`, `contract_sent`, `contract_verified`, `declined`), publish a profile (`profile_review` → `active`, or *Publish changes*), confirm or reject a transfer (`deposit_decide`), activate (refused with `not_ready` and the checklist unless documents, agreement and funds are in place), suspend (with a reason) and reinstate (back to active, or to pending if it was never activated), refund a deposit (to the bank, taken out of the wallet), see each company's order fee and latest fees, send a test order (demo), and the wallet settings. Buying or refunding packages is gone (v1.8).

**The customer app's companies** come from **`GET app.php?a=companies`** (public): only partners that are published (*Active partner*), with an active account and a wallet balance above zero (v1.8; before, a running package), sorted by how long they have been partners, with every active service listed (`package: null`, `featured: false`, `max_services: 0`). **`GET app.php?a=config`** adds the wallet settings to the app config above. In the prototype: `market` in `company.js`, used by Home, Companies, the category pages and Search.

**Order fees (v1.8, instead of packages).** Each order a client books with a partner company in the app takes the commission in the company's agreement (`contract.terms.commission_pct`, 15 % by default) from its wallet as a `wallet_tx` row: `kind: order`, `method: wallet`, a negative amount, with `booking_id`, `booking_ref`, `order_total` and `pct`. It is taken once per booking, when the order arrives (checkout or the booking form), or, for a request priced by quotation, when the client accepts the final quotation (the final amount). When the order is cancelled (an accepted cancellation request) or the company cannot fulfil it, the row is marked `refunded` and a `refund` row gives the fee back. The company gets a notice each time (`order_charged`, `order_refunded`). **To build in `api/_wallet.php` and the booking flow:** the `order` kind, these two hooks, the order fields on the row, `balance_after` in the list, and the customer app's list of companies using the balance instead of a package.

### Operations (dashboard)

The prototype simulates each company's operations (`runJob` and `tickSim` in api.js). In production these are dashboard actions and scheduled jobs, done by the company that owns the booking: confirm a booking; assign or reassign its own team (checks: shift, no overlap, 30-min travel buffer, trained for every service in the visit); mark "unable to fulfil" (full refund); **answer cancellation requests** (`POST /api/company/bookings/{id}/cancel-request` with `decision: accepted · declined` and an optional note; `partnerDesk.decideCancellation` in the prototype, where the demo company always accepts after about 10 seconds); issue refunds; reconcile cash and card payments collected by the team; move requests to *in review* and *resolved*; moderate reviews; send reminders 24 h before (customer) and 60 min before (team); edit rates, hours, promotions and policies.

### Rules the server must enforce

- **Price is always calculated on the server.** Booking-form requests: the kit estimate (`BK.estimate` with the company's rates; `engine.formPrice`) for each service type: worker-hours = the larger of base + per room + per bathroom and size ÷ m² per worker-hour, rounded up to half hours per worker, each type at least 1 hour, the visit's minimum (the largest minimum of its types) added to the type that sets it; the team size from the total worker-hours; materials 10 QAR per worker-hour when Cleany brings them; VAT from the kit (0 %). Then one discount applies to the visit: first booking 15 %, the morning time of day Sun–Wed 10 %, or a company's own offer on the types it names; only the largest. Requests the kit can't estimate (other families, quoted types, more than 10 hours, or the customer's choice) are priced by quotation. The app's total is for display only.
- **Booking-form answers are validated on the server with the kit's rules** (`BK.validateAll`: required fields per service family, Qatar mobile, email, a Google Maps link or coordinates, dates within 30 days, a time of day that is still open, an alternative date different from the preferred one, up to 4 types of one category, up to 6 files, consent) and cleaned (`BK.clean`) before storing.
- **Time of day:** morning 8–12, afternoon 12–4, evening 4–8; Fridays from 1 PM; a time of day is offered while at least one hour of it remains after the 2-hour lead time and the company has a team free for the whole visit inside it. The company confirms the exact arrival time inside it; if it is full by then, the same time of day on the alternative date (or any free time that day); otherwise the request is *unable to fulfil* and any payment is refunded.
- **Quotations** come in two (v1.8): an **initial quotation** (an estimate, with a free site visit the customer approves or declines) and, only after the site inspection, the **final quotation** with the issue, the work, materials and parts, labour, the total and the time it takes, valid 3 days. Accepting the final quotation fixes the price (online payment is taken then) and the company confirms the time of the work; declining either one closes the request. A request is never worked on before the final quotation is accepted, and the two quotations are stored and shown separately.
- **A visit** is one or more different services from one company, each at least its minimum hours and at most 8 hours, up to 10 hours in all, with one team size and one start time; the whole visit must fit inside that day's service hours. Every cleaner on it must be trained for every service in it, and the same team does the whole visit. The team gets one checklist: each service's tasks in order, without repeating a task two services share.
- **Cleany Services are always booked with Cleany** (the app sends `company: cleany` for them); partner companies are booked from their own pages. A company can only be booked for services it offers.
- **Availability is per company** and rechecked at confirmation (that company's staff shifts, existing jobs + travel buffer, its unassigned bookings and 10-minute holds, lead time, booking window, the customer's own overlapping bookings), for the full length of the visit.
- **Customers can't cancel a booking themselves.** Cleany's own services (cleaning and maintenance) are never cancelled, only rescheduled until 24 h before. A partner company's booking is cancelled only when the company accepts a cancellation request. The fee is fixed when the request is sent: free until 24 h before the start, 50 % of the total after that. Accepted: the booking is cancelled, a card payment is refunded minus the fee, and on a pay-after booking the fee (if any) becomes payable by card in the app. Declined: the booking stays as it is and the customer can send a new request. While a request is pending the booking can't be rescheduled; a request still pending when the visit starts lapses as declined.
- **No stored balance for customers.** Customers have no wallet: payments are by card (online, in the app later, or to the team) or in cash, and refunds go back to the card.
- **Partner companies' wallets are a ledger** (`wallet_tx`): every deposit, order fee (v1.8), adjustment and refund is one row (package purchases in older history), and the balance is the sum of the rows that count (successful or refunded). A bank transfer is *pending* until someone at Cleany confirms it against the bank account; a rejected one is *failed* with the reason. At most 3 transfers wait at a time; the smallest deposit is QAR 100. Card and online payments only exist once a gateway is connected. A refund marks the original row *refunded* and is its own row.
- **Activation needs four things:** documents approved, the agreement verified, the activation amount in the wallet, and a person at Cleany pressing *Activate*. A company is shown in the customer app only while it is published, its account is active and its wallet balance is above zero (v1.8; packages are no longer sold). Each order takes the agreement's commission from the wallet and a cancelled or unfulfilled order gives it back (see *Order fees* above); an order may take the balance below zero, which hides the company until it adds funds. The low-balance notice goes once each time the balance drops under QAR 100 while active.
- **Sign-up proves the email** before an application exists (6-digit code, 15 minutes, 5 tries, 3 a day, tied to the sign-up handle) and never says whether an email already has an account.
- **Pay later and Cash on delivery charge nothing at booking.** Cash and card-to-the-team payments are recorded by the team when they finish (the job can't be completed without it). A payment link is sent only when the job is completed and is payable for 24 hours; a late-cancellation fee or an amount the team couldn't collect is payable from the booking in the app. Anything paid in the app is paid by card.
- **Online payments are confirmed with the provider on the server** (webhook with signature check, or the provider's status API), never by the app's success screen. Card details go to the provider's hosted page and never reach Cleany.
- **The companies' ranking (Featured order; the Top 10 tab of v1.4 is gone) is calculated on the server** from published reviews and completed jobs only (`engine.rankScore`): score = 70 × adjusted rating ÷ 5 + 15 × min(1, log10(reviews + 1) ÷ 3) + 15 × min(1, log10(completed jobs + 1) ÷ 4), where adjusted rating = (reviews × rating + 50 × 4.5) ÷ (reviews + 50), so a rating from a few reviews counts for less. Ties go to the higher rating, then more reviews, then more jobs. Only partner companies are ranked (Cleany's own team isn't), and there is no paid placement or manual boost.
- **Idempotent booking:** the app sends one `Idempotency-Key` per checkout; a retry or double tap returns the same booking.
- **Booking status, payment status and cancellation requests are separate** (below), with every change written to an audit log with the actor.
- **Sign-in and code attempts are rate-limited** (the demo locks for 30 s after 5 failures; production should limit per phone and per IP). Passwords are hashed (`password_hash`); the demo stores them in plain text.
- **A company only sees its own orders**, its own team and its own wallet; customer details only on its own orders.
- **Reviews with links are held for moderation.** Account deletion completes within 30 days; payment records are kept as the law requires.

### Statuses

| | Values |
|---|---|
| Quoted request (v1.8) | `received` (or `reviewing`) → `visit_approval` (initial quotation) → `visit_approved` → `visit_scheduled` → `inspected` → `quote_sent` (final quotation) → `quote_accepted` (or `quote_declined`, also when the site visit is declined) → `confirmed` → `assigned` → `in_progress` → `completed`. The app shows them as the eleven steps: 1 Request submitted (`received`) · 2 Initial quotation received · 3 Awaiting site visit approval (`visit_approval`) · 4 Site visit scheduled (`visit_approved`, `visit_scheduled`) · 5 Site inspection completed (`inspected`) · 6 Final quotation received · 7 Awaiting client approval (`quote_sent`) · 8 Quotation accepted / declined · 9 Service confirmed (`confirmed`, `assigned`) · 10 Service in progress (`in_progress`) · 11 Service completed |
| Booking request (v1.5) | `received` → for a quotation `reviewing` → `quote_sent` → `quote_accepted` (or `quote_declined`) → `confirmed` (exact arrival time set; `timeSet`) → `assigned` → `in_progress` → `completed`; or `cancelled` (only after an accepted cancellation request); or `unable` (no team in the time of day or on the alternative date, full refund). The same statuses as the website's Booking requests |
| Booking (before v1.5) | `pending` (received) → `confirmed` → `assigned` → `in_progress` → `completed`; or `cancelled`; or `unable` |
| Bookings tabs (v1.6) | Upcoming: `received`, `reviewing`, the site-visit steps (`visit_approval`, `visit_approved`, `visit_scheduled`, `inspected`, v1.8), `quote_sent`, `quote_accepted`, `pending`, `confirmed`, and `assigned` on a later day, plus Cleany Shop orders on their way (v1.8) · Active: `assigned` today (also after the team checks in) and `in_progress` · Past: `completed`, `cancelled`, `quote_declined`, `unable`, and anything whose time has passed (`engine.bookingTab`) |
| Cancellation request | `pending` → `accepted` (booking `cancelled`) · `declined` (booking unchanged; the customer can send another) |
| Payment, Pay now | `paid` → `refund_pending` → `refunded` · `partially_refunded` |
| Payment, Pay later and Cash on delivery | `due` → `collected` (cash or card to the team) · `outstanding` (couldn't collect) · `paid` (payment link or fee paid by card in the app); `void` if cancelled free of charge |
| Order (Team app) | new (to accept) → team to assign → team assigned → on the way → arrived → in progress → done; or cancel request, cancelled, not possible. Can't start before arrival; every checklist item must be done or skipped with a reason; cash-on-delivery and card-to-the-team orders record collected / not paid |
| Partner application (partner kit) | `submitted` → `under_review` (or `info_required`) → `approved` → `contract_sent` → `contract_submitted` → `contract_review` (or `corrections_required`) → `contract_verified` → `profile_creation` → `profile_review` → `active`; or `declined` |
| Company account | `pending` → `active` · `suspended` (reinstated to `active`, or to `pending` if never activated) |
| Wallet transaction | kind `deposit` · `order` (v1.8) · `adjustment` · `refund` (`package` in older history); status `pending` → `successful` · `failed`; `successful` → `refunded` |
| Company package | retired in v1.8 (older rows: `active` · `expired` · `replaced` · `refunded`) |
| Shop order (v1.7) | `confirmed` → `packed` → `out_for_delivery` → `delivered`; or `cancelled` (until packed). Delivery type `window` · `standard` (free in 2–3 days, v1.8) · `visit`; tracking phase `waiting` · `driving` · `delivered` (v1.8) |
| Shop payment (v1.7) | online `paid` → `refunded` · on delivery `due` → `collected` · `void` when cancelled |
| Request | `open` → `in_review` → `resolved` |
| Review | `published` · `pending_moderation` |

### Notifications

Sent as push + in-app list (SMS as a fallback when the customer has SMS on). Text for each, in both languages, is in `src/strings/notify.js` (payment link: `src/strings/pay.js`; booking requests and quotations: `src/strings/form.js`). A visit with several services is named in full ("Deep Cleaning + Office Cleaning").

| To | Events |
|---|---|
| Customer | booking request received, arrival time confirmed, quotation ready / accepted / declined, initial quotation ready, site visit scheduled, site inspection completed, final quotation ready (v1.8, texts in `src/strings/sitevisit.js`), booking received, confirmed (names the company), team assigned, reminder (24 h), cleaning started, completed (asks for rating), rescheduled, cancellation request sent / accepted / declined, unable to fulfil, refund started, refund completed, request received / in review / resolved, payment link ready, welcome, deletion requested, offers (only if opted in); Cleany Shop: order placed, packed, on its way (or with your team), delivered, cancelled with the refund, delivery moved (texts in `src/strings/shop.js`) |
| Company (Team app) | the wallet notices of `api/_wallet.php` (`W_TEXT`, in the account's language, also emailed): transfer received for checking, funds added, transfer not confirmed, activated, suspended, reinstated, order fee taken, order fee returned (v1.8, instead of package bought / ending / ended), low balance, refund, adjustment; new order, team to assign, cancellation request, and for quoted requests send an initial quotation, schedule a site visit, record the inspection, send the final quotation (v1.8) (prototype; texts in `src/strings/team.js`). The customer is told when the team is on the way |

### Integrations to choose

- **Card payments:** the gateway from Cleany's bank or another provider licensed in Qatar, with a hosted payment page, webhooks and refunds by API.
- **SMS codes and payment links:** a Qatar SMS gateway with a registered sender name.
- **Card to the team:** card machines (or tap-to-pay on the team's phones) from the card provider, so card payments taken on site reconcile with the booking.
- **Push:** Firebase Cloud Messaging (Android, and iOS through APNs).
- **Map pin:** Google Maps in production. The prototype draws an illustrative map of Doha; the pin is optional and the blue-plate numbers (zone, street, building) are the main address.

## 6. Settings to confirm

All current values are placeholders taken from the spec or chosen for the demo. The booking form's services, questions, rates, time of day and limits come from the website's `api/booking-kit.json` (in the app: `source/src/data/bookingKit.js`, refreshed with `npm run sync-kit`; change them in the website's kit, not in the app). The rest live in `source/src/data/catalog.js` (`CONFIG`, `SERVICES`, `MAINTENANCE`, `EXTRA_SERVICES`, `PARTNER_SERVICES`, `PROVIDERS`, `CATEGORIES`, `FEED`, `AREAS`, `EMPLOYEES`) and, for the ranking weights, `source/src/server/engine.js` (`RANK`); in production they should come from the dashboard through `GET /api/app/config` and `GET /api/app/companies`.

| Setting | Current value |
|---|---|
| Companies | Cleany plus eleven sample partner companies (names, logos, rates, ratings, reviews, teams and offers are all made up) |
| Estimate rates, Cleany (QAR per worker-hour, minimum hours), from the kit | Regular home 40 (2 h) · Move-in/out 55 (4 h) · After-finishing 60 (4 h) · Shops 45 (2 h) · Restaurants 50 (3 h) · Buildings 45 (3 h) · Full home deep 55 (3 h) · Kitchen deep 55 (3 h) · Bathroom deep 55 (2 h) · Regular office 45 (2 h) · Deep office 55 (3 h). Facade, hospital, upholstery and every non-cleaning service: quotation |
| Time of day | Morning 8 AM–12 PM · Afternoon 12–4 PM · Evening 4–8 PM; Fridays from 1 PM; a time of day closes when less than an hour of it is left after the 2-hour lead time |
| Quotations | Initial quotation: an estimate with the range 85 %–125 % of it shown as *usually*; final quotation valid 3 days. The prototype sends sample amounts and findings (`demoQuote`, `demoFindings` in `engine.js`); in production the provider writes them |
| Site visit (v1.8) | Free, about 45 minutes, in the customer's preferred time of day when a technician is free (else the earliest free time); the work itself from the day after the visit |
| Photos and videos on a request | Up to 6 files; photos up to 10 MB (resized in the app), videos up to 40 MB, 100 MB per request on the website. The prototype keeps a video's name, size and first frame only |
| Sample company rates | Lumen: Regular 38, Deep 52, Move 54 · Sahab: Office 42, Post-finishing 58, Deep 56 · Najma: Regular 35, Deep 50 · Sidra: Regular 37, Deep 51, Move 53, Office 43 · Al Saqr: Office 44, Post-finishing 59, Deep 57 · Breeze, Wadi, Haris, Bareeq, Majlis and Rawdah: free inspection and quote only |
| Partner-only services | Landscaping and gardens (Rawdah), requested from the company's page. Pest control, facade and upholstery cleaning are now Cleany services too (and still offered by Haris, Bareeq, Majlis, Sidra and Al Saqr on their pages) |
| Company offers | Lumen 12 % off Deep Cleaning · Najma 10 % off Regular Home Cleaning |
| Company cover photos | Placeholders cropped from Cleany's own photos (`public/img/co-*.webp`, made by `tools/make_covers.py`) for the first five sample companies, with no people or Cleany branding; the six new ones show their colours and mark. Each real company should upload its own cover (landscape, at least 1440 × 840 px) |
| Cleany Services | The form's 11 categories. Cleaning: Residential, Commercial, Deep, Office (estimate). Maintenance and more (quotation): Facility management, AC maintenance, Electrical maintenance, Plumbing, General repairs, Pest control, Other services |
| Several types per visit | Up to 4 types of one service; each type 1–8 h (the customer can change the estimated hours); up to 10 h per visit; one team for the whole visit |
| Team size | From the estimate's worker-hours: up to 4 → 1, up to 10 → 2, up to 18 → 3, up to 28 → 4, more → 5; the customer can choose 1–5+ |
| Cleaning materials | +10 QAR per worker-hour when Cleany brings them |
| Discounts | First booking 15 %; the morning time of day Sun–Wed 10 %; a company's own offer on the types it names. The largest one applies, never two, as one discount line under the estimate |
| Service hours | Sat–Thu 08:00–20:00, Fri 13:00–20:00; customers choose a time of day and the company confirms the arrival time; earliest 2 h from now; up to 30 days ahead |
| Travel buffer between jobs | 30 min |
| Changes and cancellations | Reschedule (a new date and time of day, same price) until 24 h before; a request whose arrival time isn't confirmed yet can always be moved. Cleany services: no cancellation. Partner companies: cancellation by request only; free until 24 h before (and while the arrival time isn't confirmed), 50 % fee after that if the company accepts. The demo company answers after 10 s (`cancelReplySec`, demo only) |
| Home categories (dashboard) | All 11 shown, in the kit's order |
| Next free times pop-up (dashboard) | On, when the app opens, for customers without an upcoming booking, at most once a day, 3 days ahead, up to 4 times of day (the live dashboard's defaults) |
| Popular searches | Deep cleaning, AC not cooling, Move-out cleaning, Water leak, Sofa cleaning, Pest control, Office cleaning, Painting (`src/data/search.js`) |
| Featured companies order | Published partners with an active account and a balance above zero, by how long they have been partners (`app.php?a=companies`); no packages since v1.8 and no Top 10 |
| Payment methods | Cash (to the team) · Card (card to the team, or a payment link due within 24 h of completion) · Online payment (card now; for a quotation, when it is accepted) |
| Team check-in | Opens 60 min before the start time |
| VAT | 0 % (configurable) |
| Service areas | Lusail, The Pearl, West Bay, Al Waab, Al Sadd, Msheireb, Al Wakrah, Al Rayyan, Al Gharrafa, Education City, Old Airport, Al Khor |
| Support | +974 3133 3973 (call), info@cleany.qa, requests in the app, daily 10:00–18:30, Marina Twins Tower A, Floor 23, No. 234, Lusail |
| Support request photos | Up to 4 per request, resized in the app to 1,000 px |
| Team | Six sample Cleany employees and three per sample cleaning company (Lumen, Sahab, Najma, Sidra, Al Saqr), with sample shifts; replace with real staff |
| Company wallet (dashboard, `wallet_settings`) | Activation amount QAR 500 · smallest deposit QAR 100 · low-balance notice under QAR 100 · bank details (the demo shows sample details) · refund policy text · payment gateway: none live (bank transfer only); the demo has a pretend one |
| Order fee (v1.8) | The commission in each company's agreement, 15 % by default (`partner-kit.json › terms_default.commission_pct`), of the order's value; taken when the order arrives (a quoted request: when the final quotation is accepted); given back when the order is cancelled or cannot go ahead. Packages are no longer sold |
| Sample companies' wallets | All eleven are active with funds, so the customer app shows them; Sidra has deposits, a pending and a failed transfer and two months of order fees |
| Updates feed | Nine sample offers, news items and tips |
| Cleany Shop catalogue (v1.7) | 18 placeholder products in 6 categories (`src/data/shopCatalog.js`): names from the mock-ups, prices (All-Purpose Degreaser 750 ml QAR 18, Reed Diffuser 200 ml QAR 65, Laundry Detergent 3 L QAR 45, Microfiber Cloths ×5 QAR 25 …), stock, ratings, descriptions and how-to-use texts are all made up |
| Cleany Shop delivery (v1.7, v1.8) | Free delivery in 2–3 days (v1.8: the first window two days on); a chosen window QAR 10, free from QAR 150 of products; free delivery on every order: off (dashboard switch, v1.8); demo drivers Rashid, Imran and Joseph with sample vans and numbers, arriving 80 minutes into the window after two other deliveries; windows 10 AM–2 PM, 2–6 PM, 6–9 PM for the next 7 days, Fridays from 2 PM, closing 2 hours before; with a Cleany visit: free, Cleany's own team only, the visit at least 3 hours away and within 7 days; at most 10 of one product; "Only N left" from 5 down; cancel until packed |
| Loading screen and slideshow (v1.8) | The loading screen shows at least 1 s and at most 2.4 s; the Cleany services slideshow moves every 3 s (6 s after a swipe) |
| Terms of Service and Privacy Policy | Short placeholder summaries in the app (`src/strings/onboarding.js`); needs the legal text |
| Maintenance services | Booked through the form and priced by quotation; nothing is done before the customer accepts |

## 7. Source code

```
src/main.jsx            Entry: phone frame with tour on desktop, full screen on phones
src/screens/bookform.jsx  The six-step booking form, the review step and the request received screen
src/screens/            Customer screens 01–09, companies, Cleany Services and categories (companies.jsx),
                        a booking category's page (companies.jsx › KitCategory), Search (search.jsx),
                        notifications with offers and news behind the bell (updates.jsx),
                        contact pop-up and requests (support.jsx), the Pay later page (booking.jsx),
                        guest sign-in page (onboarding.jsx)
src/screens/shop.jsx    Cleany Shop (v1.7): the Shop tab, categories, products, search, cart, checkout, order placed,
                        My orders and tracking; the Home banner and the card after a booking request
src/screens/team/       The Team app for partner companies: sign-in and sign-up (auth.jsx), Home and notices
                        (home.jsx), Orders (orders.jsx), Wallet and order fees (wallet.jsx), Profile and services
                        (profile.jsx), the demo dashboard controls (dash.jsx) and the tabs (app.jsx)
src/ui/                 Navigation stack, sheets and pop-ups, banners, components, icons, the map of Doha and the live
                        delivery map (map.jsx), payment labels (pay.js), visit names, price lines for several services
                        and site visits (visit.jsx),
                        and the first screen's entrance after the loading screen (reveal.js)
src/strings/            Every text, English and Arabic side by side (sitevisit.js: quotations with a site visit, v1.8)
src/server/             Demo backend: api.js (endpoints), engine.js (rules), seed.js, db.js, log.js (activity log and
                        notifications), company.js (the Team app: company.php, _wallet.php and the dashboard's wallet
                        actions, mirrored) and shop.js (Cleany Shop: the planned shop.php)
src/lib/                Language and number formats, Qatar time, Capacitor hooks
src/data/catalog.js     Services, companies, areas, settings, FAQ
src/data/bookingKit.js  The website's api/booking-kit.json (generated: npm run sync-kit)
src/data/partnerKit.js  The website's api/partner-kit.json without the emails (generated: npm run sync-kit)
src/data/bookingForm.js The form's rules, a line-for-line port of the website's booking-shared.js (BK)
src/data/kitMap.js      Kit categories and types ↔ the app's services, teams, company rates and photos
src/data/search.js      Search over services, categories, companies and the shop's products (English and Arabic)
src/data/shopCatalog.js The shop's categories, products, search words and delivery rules (placeholders)
src/ui/productArt.js    The product pictures (SVG, after Cleany's packaging) and the categories' still lifes
src/screens/search.jsx  The Search tab
tools/sync_booking_kit.mjs  Copies the kit and the website's estimate fixtures into the app
tools/sync_partner_kit.mjs  Copies the partner application kit (categories, lists, statuses, agreement)
public/                 Photos, fonts (subset WOFF2), icons
build.mjs               Builds dist/app (web app) and dist/artifact (prototype page)
test/                   Rule tests, string checks, Playwright screen flows
```

```bash
npm install
npm run build     # dist/app and dist/artifact
npm test          # business rules, the booking form (incl. the website's estimate fixtures), Home and Search (app config,
                  # the pop-up's activity, next free times, the Bookings tabs, Search), the Team app (sign-up with the code,
                  # the application, activation, the wallet ledger, refunds, notices, profile review,
                  # the customer app's companies, orders, order fees and quoted orders step by step), Cleany Shop (catalogue, stock, the cart and sign-in, delivery
                  # windows, the fee, placing once per key, online payment, cancel and refund, the order moving on, a
                  # cancelled visit, free delivery, tracking, the dashboard's switches, Search), quotations with a site visit
                  # and string coverage
npm run sync-kit  # copy ../cleany-site/api/booking-kit.json and api/partner-kit.json into src/data/
npm run serve     # http://localhost:8080
```

Screen flows (Playwright): after `npm run build`, run `node test/wrap.mjs` (writes `dist/artifact/_test.html`, for testing only; delete it before uploading), serve `dist/artifact` on port 8765 (`cd dist/artifact && python3 -m http.server 8765`), then `node test/shot.cjs clean 390 844 1 test/f15-en-clean.json`. Screenshots go to `test/shots/` (or `$SHOTS`, ending with a slash). With `OVERFLOW=1` the runner also reports anything on the visible screen or an open sheet that sticks out sideways (content inside horizontal scrollers is ignored); a tap that a push banner covers waits for the banner to go. In v1.8 the flows were brought up to date: `f15-en-maint.json` now follows a maintenance request through the site visit (initial quotation, approving the visit, the visit scheduled, the inspection, the final quotation with its details and timeline, accepting it, service confirmed, the initial quotation kept below), `f17-shop-en.json` and `f17-shop-desk.json` cover Best sellers, free delivery and the driver on the map, `f16-team-*.json` the new wallet (How your wallet works, the history by month, an order fee) and the test order, and every booking flow taps **Continue to booking** in the Good to know pop-up. The v1.7 Cleany Shop flows are `test/f17-shop-en.json` and `f17-shop-ar.json` (the Home banner, the Shop tab, a category, a product, the shop's search, out of stock, the cart, checkout as a guest → sign in → back with the cart, a delivery day and time, online payment, the order placed, tracking, cancelling with a refund, the receipt, Your orders, Buy again, with the next Cleany visit and cash, the order packed by the demo warehouse with its push banner, Search, My orders, the shop notifications, and a booking request with *Keep it fresh between visits*) and `f17-shop-desk.json` (the presenter's Cleany Shop controls: the banner and the Shop off and on, fee, free-delivery amount, out of stock, and an order moved on to delivered). The v1.6 Team app flows are `test/f16-team-en.json` and `f16-team-ar.json` (sign-up with the code, the application, the pending checklist, a bank transfer, card and online payments, the dashboard controls, the agreement, activation, the wallet and its transactions (v1.8: no packages), services and company details, sending for review and publishing, then Sidra's order from accept to finish) and `f16-team-desk.json` (the presenter's company controls). The customer v1.6 flows are `test/f16-*.json` (Home with the pop-up, slideshow, categories, a category page, Good to know, Search, the Bookings tabs and the bell, in English and Arabic; a guest from the search bar to the sign-in page; and `f16-desk-dash.json`, the presenter's Dashboard controls with the pop-up after browsing). The v1.5 booking-form flows are `test/f15-*.json`: English and Arabic at 390 × 844 (cleaning with an estimate, a business customer, a new address and an alternative date; maintenance with photos and a quotation; accepting and declining a quotation; rescheduling by time of day; repairs). The older `flowN.json` flows cover bookings and partner cancellation requests (English and Arabic), addresses and the contact pop-up; the v1.4 flows of the old Home, Top 10 and booking screens were removed, and so were the flows of the old crew sign-in (`flow21.json`, `f15-desk-team.json`), which the company Team app replaced in v1.6.

Requires Node 20 or newer. React 19, no other runtime libraries besides the Phosphor icon set.

---

## ملخص بالعربية

- **المجلد `app`**: تطبيق الويب جاهز للرفع على الرابط `https://cleany.qa/app/`.
  من hPanel افتح مدير الملفات، وأنشئ مجلدًا باسم `app` داخل `public_html`، وارفع إليه محتويات المجلد `app` كاملة بما فيها الملف المخفي `.htaccess`.
- **مهم:** يعمل التطبيق حاليًا ببيانات تجريبية محفوظة في متصفح كل زائر، فلا تُخصم أي مبالغ ولا تُرسل رسائل. يجب ربطه بالنظام الفعلي (القسم 5) قبل الإعلان عنه.
- **الحساب التجريبي:** الجوال 5512 3456، كلمة المرور cleany123. رمز التحقق للحسابات الجديدة 2580. ويمكن أيضًا «المتابعة كضيف» من شاشة الترحيب.
- **تطبيق الفريق (الشركات الشريكة):** شركة سدرة المفعّلة `ops@sidra.qa` وشركة مرجان الجديدة `hello@marjan.qa`، وكلمة المرور لكليهما cleany123. ولإنشاء حساب جديد يظهر الرمز ذو الأرقام الستة في تلميح تجريبي. وشركة نجمة قدّمت عبر الموقع: أنشئ حسابًا بالبريد `hello@najma.qa` ليُربط طلبها بعد الرمز.
- **تطبيقا iOS وأندرويد:** يُبنيان من المجلد `source` باستخدام Capacitor (القسم 4).
- **الشركات** في هذه النسخة: كليني وإحدى عشرة شركة شريكة تجريبية بأسماء وأسعار وتقييمات غير حقيقية، تُستبدل بالشركات الفعلية قبل الإطلاق.
- **الإصدار 1.8 · تحديثات 8 نوفمبر 2026:**
  - **شاشة التحميل:** يظهر شعار كليني في مكانه من أول لحظة دون صفحة فارغة أو قفزة، وتبقى شاشة التحميل ثانية واحدة على الأقل و2.4 ثانية على الأكثر ثم تُفتح الرئيسية.
  - **الفئات بالصور** بدل الأيقونات، و**عرض خدمات كليني** ينتقل كل 3 ثوانٍ.
  - **«معلومات مفيدة» نافذة منبثقة** في وسط الشاشة تظهر قبل كل حجز لخدمة، مع «متابعة الحجز» و«ليس الآن».
  - **عرض السعر وزيارة الموقع:** تمر الطلبات المسعّرة بعرض سعر بإحدى عشرة مرحلة: إرسال الطلب ← استلام عرض السعر المبدئي ← بانتظار الموافقة على زيارة الموقع ← جدولة زيارة الموقع ← اكتمال المعاينة ← استلام عرض السعر النهائي ← بانتظار موافقة العميل ← قبول العرض أو رفضه ← تأكيد الخدمة ← الخدمة قيد التنفيذ ← اكتمال الخدمة. ويظهر العرض المبدئي والعرض النهائي منفصلين في تفاصيل الحجز، ولا يُرسل العرض النهائي إلا بعد المعاينة، ويتضمن وصف المشكلة والأعمال المطلوبة والمواد والقطع ورسوم الخدمة والعمالة والإجمالي والوقت المتوقع للإنجاز. والزيارة مجانية (نحو 45 دقيقة)، ورفض الزيارة أو العرض النهائي يغلق الطلب.
  - **متجر كليني:** الأكثر مبيعًا في شبكة 2 × 2 مرقّمة، و**توصيل مجاني خلال 2–3 أيام** عند إتمام الطلب، ومفتاح في لوحة التحكم لجعل التوصيل مجانيًا لكل الطلبات، و**تتبّع الطلب على الخريطة** (المستودع ومسار السائق والتوصيلات قبل طلبك وعنوانك ووقت الوصول واسم السائق ورقم الفان ورقمه)، وتظهر طلبات المتجر الجارية في **حجوزاتي ← القادمة**.
  - **تطبيق الفريق:** الشريط السفلي **الرئيسية · الطلبات · المحفظة · الملف**. **أُلغيت الباقات:** يُخصم عن كل طلب يحجزه عميل مع الشركة العمولة المذكورة في اتفاقيتها (15% افتراضيًا) من المحفظة عند وصول الطلب (وللطلبات المسعّرة عند قبول العرض النهائي)، وتعود الرسوم إذا أُلغي الطلب أو تعذّر تنفيذه، وتظهر الشركة في التطبيق ما دام رصيدها أعلى من صفر. والمحفظة بتصميم جديد: «كيف تعمل محفظتك» والمعاملات مجمّعة حسب الشهر مع الرصيد بعد كل معاملة وفرز (الكل · الرصيد المضاف · رسوم الطلبات · المبالغ المستردة · معلّقة أو فاشلة). وللطلبات المسعّرة خطوات الشركة: إرسال العرض المبدئي ← جدولة الزيارة واختيار الفني ← تسجيل المعاينة ← إرسال العرض النهائي.
  - **للمطورين:** القسم 5 يصف حقول العرضين والزيارة والمعاينة وحالاتها، ورسوم الطلبات في المحفظة (`kind: order`)، و`shop.php?a=track` و`delivery: standard` و`free_all`. **ولم تُنقل هذه التغييرات بعد إلى الموقع ولوحة التحكم الفعلية (cleany.qa)**: ما زالت تبيع الباقات وتدعم عرض سعر واحدًا.
- **الإصدار 1.7 · متجر كليني في تطبيق العملاء:**
  - الشريط السفلي: **الرئيسية · حجوزاتي · المتجر · البحث · حسابي**، وعلى تبويب المتجر نقطة صغيرة حتى يُفتح المتجر أول مرة.
  - **في الرئيسية لافتة «تعرّف على متجر كليني»** بصورة رف المنتجات و«تسوّق الآن»، وشريط البحث يبحث في الخدمات والمنتجات.
  - **تبويب المتجر:** السلة وعدد عناصرها، والبحث في المنتجات، و«مجموعة كليني» (توصيل مجاني للطلبات فوق 150 ر.ق)، والأقسام الستة (منظفات الأسطح، العناية بالغسيل، العناية بالمطبخ، أدوات التنظيف، معطّرات المنزل، العناية بالحمّام)، والأكثر مبيعًا، وطلباتك، وكل المنتجات. وصفحة المنتج بالسعر والمخزون (متوفر · بقي 3 فقط · نفدت الكمية) والوصف وطريقة الاستخدام والكمية و«أضف إلى السلة».
  - **السلة وإتمام الطلب:** رسوم التوصيل 10 ر.ق، ومجانًا من 150 ر.ق. يوم وموعد توصيل خلال 7 أيام (10 ص–2 م، 2–6 م، 6–9 م، والجمعة من 2 م، ويُغلق الموعد قبل بدايته بساعتين) إلى عنوان محفوظ أو جديد، أو **مع زيارة كليني القادمة** مجانًا ويحضره الفريق. والدفع إلكترونيًا (تؤكده كليني مع البنك قبل تأكيد الطلب) أو بالبطاقة أو نقدًا عند الاستلام. والضيف يُطلب منه تسجيل الدخول عند إتمام الطلب ويعود إليه مع الاحتفاظ بسلته.
  - **بعد الطلب:** شاشة تأكيد الطلب برقمه (CS-2026-…)، و«طلباتي» في حسابي والمتجر، وصفحة التتبع: تم تأكيد الطلب ← تم التجهيز ← في الطريق ← تم التوصيل، مع الإيصال. ويمكن الإلغاء حتى التجهيز مع استرداد الدفع الإلكتروني، و«اشترِ مرة أخرى» للطلبات المسلّمة، وإشعارات فورية لكل مرحلة. وإذا أُلغيت الزيارة التي يأتي معها الطلب، ينتقل إلى أول موعد في اليوم التالي مجانًا ويُبلَّغ العميل.
  - **بعد طلب الحجز:** بطاقة «حافظ على النظافة بين الزيارات» بثلاثة منتجات يستخدمها فريقنا و«تسوّق الأساسيات».
  - **أدوات لوحة التحكم التجريبية:** تشغيل المتجر وإيقافه، وإظهار لافتة الرئيسية، ورسوم التوصيل والحد المجاني، ونقل آخر طلب إلى «تم التجهيز» أو «في الطريق» أو «تم التوصيل»، وإعلان نفاد منتج.
  - **للمطورين:** القسم 5 «Cleany Shop API» يصف نقاط `api/shop.php` المقترحة وقواعدها (الأسعار والمخزون من الخادم، رسوم التوصيل، المواعيد، مفتاح عدم التكرار، التحقق من الدفع الإلكتروني في الخادم) وما تحتاجه لوحة التحكم. وأسماء المنتجات وأسعارها ومخزونها تجريبية.
- **الإصدار 1.6 · تطبيق الفريق للشركات الشريكة:**
  - أصبح تطبيق الفريق تطبيقًا للشركة: **الرئيسية · الطلبات · المحفظة · الملف**، وأُزيل دخول العاملين بالرقم الوظيفي. وتُنفَّذ زيارات كليني والشركات التي لا تستخدم التطبيق تلقائيًا في العرض التجريبي.
  - **التسجيل يبدأ بالتحقق من البريد:** البريد وكلمة المرور (8 إلى 200 حرف بحروف وأرقام) واللغة، ثم رمز من 6 أرقام (صالح 15 دقيقة و5 محاولات، و3 رموز في اليوم)، والإجابة واحدة دائمًا سواء كان للبريد حساب أم لا. ثم **طلب الشركة**: الاسم ورقم السجل التجاري والعنوان والمدينة والشخص المسؤول والجوال والخدمات والمستندات (شهادة السجل التجاري مطلوبة)، والبريد هو بريد الحساب. ومن قدّم عبر الموقع ينشئ حسابًا بالبريد نفسه فيُربط طلبه. و«نسيت كلمة المرور» يرسل رابطًا. والطلب المرفوض يتيح «التقديم من جديد».
  - **بانتظار التفعيل:** اعتماد المستندات، وتوقيع الاتفاقية واعتمادها (توقّع إلكترونيًا من رابط الموقع)، وتعبئة المحفظة بمبلغ التفعيل (500 ر.ق)، ثم تفعيل كليني. والتعبئة وحدها لا تفعّل الحساب.
  - **المحفظة:** الرصيد وإضافة الرصيد (100 ر.ق على الأقل) بالبطاقة أو الدفع الإلكتروني أو **التحويل البنكي** ببيانات كليني ومرجع البنك وصورة الإيصال، ويبقى «قيد التحقق» حتى تؤكده كليني. ولا يتاح في الموقع حاليًا إلا التحويل البنكي حتى ربط بوابة دفع.
  - **الباقات:** الأساسية 250 ر.ق (حتى 5 خدمات)، والمميزة 600 ر.ق (حتى 15 خدمة وأولوية في الترتيب)، والمؤسسات 1200 ر.ق (كل الخدمات والظهور ضمن الشركات المميزة)، لمدة 30 يومًا. وعند نقص الرصيد تُفتح إضافة الرصيد بالمبلغ الناقص. والباقة نفسها تُمدَّد، والباقة المختلفة تبدأ الآن وتعود الأيام غير المستخدمة إلى المحفظة.
  - **المعاملات** مع الفرز والحالات (ناجحة · قيد التحقق · فشلت · مستردة) وإيصال قابل للطباعة، و**الإشعارات** لكل حدث في المحفظة (رصيد منخفض، باقة تنتهي خلال 7 أيام، انتهاء الباقة وإخفاء الخدمات) وللطلبات الجديدة.
  - **الطلبات:** القادمة · الجارية · السابقة، مع قبول الطلب وتعيين أعضاء الفريق والفريق في الطريق والوصول والبدء وقائمة المهام والإنهاء وتحصيل الدفعة، وقبول طلب الإلغاء أو رفضه.
  - **الملف:** ملف الشركة وخدماتها (الاسم بالعربية والإنجليزية والفئة والوصف والصورة ونوع السعر والسعر والحد الأدنى للساعات والإتاحة)، وأيام وساعات العمل والمناطق والشعار والغلاف، ثم «إرسال للمراجعة» لتعتمده كليني وتنشره، وعدد الخدمات التي تعرضها الباقة.
  - **تطبيق العملاء يتبع الباقات:** لا تظهر إلا الشركات المفعّلة ذات الباقة السارية، والمؤسسات أولًا كشركات مميزة.
  - **أدوات لوحة التحكم التجريبية** في العرض على الكمبيوتر، وفي الجوال من ملف تطبيق الفريق ← أدوات العرض: اعتماد المستندات وإرسال الاتفاقية واعتمادها ونشر الملف وتأكيد التحويل أو رفضه والتفعيل والإيقاف والاسترداد ومبلغ التفعيل وأسعار الباقات وبوابة الدفع.
  - **للمطورين:** القسم 5 «Team app API» يسرد نقاط `api/company.php` كما هي الآن، و`api/app.php?a=config` و`?a=companies`.
- **الإصدار 1.6 · تطبيق العملاء:**
  - **الرئيسية من جديد:** شريط بحث بدل زر «احجز تنظيفًا»، وعرض شرائح واحد لخدمات كليني للتنظيف والصيانة (يتحرك تلقائيًا ويمكن سحبه، مع نقاط و«عرض الكل»)، وقسم **الفئات** بفئات النموذج الإحدى عشرة تُحدد لوحة التحكم ظهورها وترتيبها، وكل فئة تفتح صفحة بخدمات كليني والشركات الشريكة التي تقدمها. وأُزيلت أقسام التنظيف والصيانة المنفصلة وأقرب موعد متاح وأفضل 10 وبطاقة عرض الصباح (ويبقى خصم الصباح في خطوة الموعد).
  - **معلومات مفيدة قبل الحجز:** نافذة لكل خدمة بنصيحة خاصة بفئتها وطريقة التسعير والفترة ومن ينفذ الخدمة وقواعد التغيير، مع «متابعة الحجز» و«ليس الآن».
  - **نافذة أقرب المواعيد:** حتى أربع فترات متاحة للخدمة التي تصفحها العميل (أو آخر حجز له، أو تنظيف المنزل)، و«احجز هذا الموعد» يفتح النموذج بالتاريخ والفترة. وتحدد لوحة التحكم متى تظهر (عند فتح التطبيق أو بعد تصفح خدمة والعودة دون حجز)، ولمن (الجميع أو من ليس لديه حجز قادم)، وكل كم يومًا، وكم يومًا مقدمًا (`api/app.php?a=config`).
  - **البحث** بدل التحديثات في الشريط السفلي: الرئيسية · حجوزاتي · البحث · حسابي. يبحث في الخدمات والفئات والشركات بالعربية والإنجليزية، مع عمليات البحث الأخيرة والشائعة.
  - **العروض والأخبار** خلف الجرس في الرئيسية بجانب الإشعارات.
  - **الحجوزات:** القادمة · الجارية · السابقة، مع العدد وحالة فارغة لكل قسم.
  - **لا مدة للخدمة في النموذج** (الإصدار 2 من ملف النموذج المشترك مع الموقع)، وتُخطط الزيارة الفنية لساعتين.
  - في العرض التجريبي على الكمبيوتر: **إعدادات لوحة التحكم (تجريبية)** لإظهار الفئات وإخفائها وترتيبها وتغيير قواعد النافذة (بالقيم الافتراضية للوحة: لمن ليس لديه حجز قادم، كل 1 أو 3 أو 7 أيام، و3 أو 7 أو 14 يومًا مقدمًا).
  - **الشركات المميزة** مرتبة حسب الباقة: المؤسسات أولًا ثم المميزة ثم الأساسية.
- **الإصدار 1.5 (نموذج الحجز):**
  - **نموذج حجز من ست خطوات مشترك مع الموقع** (`https://cleany.qa/book/`): بيانات العميل (فرد أو شركة)، اختيار الخدمة (11 فئة ثم حتى أربعة أنواع منها)، تفاصيل العقار والموقع، الموعد، المتطلبات الإضافية (التعليمات والمعدات ومواد التنظيف وعدد العمال وحتى 6 صور أو مقاطع فيديو)، ثم المراجعة والتأكيد. الأسئلة والخيارات والأسعار والقواعد من ملف الموقع `api/booking-kit.json`، وتُحدَّث في التطبيق بالأمر `npm run sync-kit`.
  - **أسئلة تتغير حسب الخدمة:** التنظيف (نوع العقار والمساحة والغرف ودورات المياه والتكرار)، والصيانة (المشكلة ومتى بدأت ومدى الاستعجال وعدد الوحدات)، والإصلاحات (الضرر ومكانه)، وإدارة المرافق (نوع المرفق والمساحة والطوابق والوحدات والخدمات ونوع العقد).
  - **سعر تقديري أو عرض سعر:** يظهر للتنظيف سعر تقديري بنفس معادلة الموقع، ثم تُطبَّق عروض التطبيق في سطر خصم واحد (أول حجز 15% أو فترة الصباح من الأحد إلى الأربعاء 10% أو عرض الشركة، والأكبر فقط). وتحصل الصيانة والإصلاحات وباقي الخدمات على عرض سعر يوافق عليه العميل أو يرفضه من صفحة الحجز.
  - **الفترة ثم موعد الوصول:** يختار العميل «فوري» أو تاريخًا وفترة (صباحًا 8–12، ظهرًا 12–4، مساءً 4–8، والجمعة من 1 ظهرًا) وتاريخًا بديلًا اختياريًا، ثم تؤكد كليني موعد الوصول بالضبط ضمن الفترة. وتغيير الموعد يكون بتاريخ وفترة جديدين بالسعر نفسه.
  - **حالات الطلب:** تم استلام الطلب ← المراجعة ← إرسال عرض السعر ← الموافقة أو الرفض ← تأكيد موعد الوصول ← تعيين الفريق ← العمل جارٍ ← مكتمل. وتعرض صفحة الحجز عرض السعر وكل الإجابات والصور.
  - **الدفع:** نقدًا، أو بالبطاقة (للفريق أو برابط دفع)، أو دفع إلكتروني.
  - **ربط النظام:** يرسل التطبيق الطلب نفسه إلى `api/booking.php?a=submit` بقيمة `source: "app"`، فيظهر في لوحة التحكم ضمن «طلبات الحجز». ملاحظة للمطورين: يحفظ الخادم السعر التقديري دون عروض التطبيق، فيجب إضافتها على الخادم أو إظهارها للفريق كملاحظة.
- **الإصدار 1.4:**
  - تبويب **أفضل 10** في الشريط السفلي بدل المحفظة: أفضل عشر شركات شريكة حسب التقييم وعدد التقييمات والمهام المنجزة، دون أي ترتيب مدفوع.
  - **خدمات كليني** (التنظيف والصيانة) تُحجز مع كليني دائمًا دون اختيار شركة، والشركات الشريكة تُحجز من صفحاتها فقط. وصفحة الفئات أصبحت «خدمات كليني» بقسمين: التنظيف والصيانة.
  - **عدة خدمات في زيارة واحدة:** لكل خدمة ساعاتها، وفريق واحد وموعد واحد وإجمالي واحد حتى 10 ساعات، وطلب معاينة واحد لعدة خدمات صيانة.
  - **لا إلغاء مباشر:** خدمات كليني تُعدَّل مواعيدها فقط، وحجوزات الشركات الشريكة تُلغى بطلب إلغاء تقبله الشركة أو ترفضه، مع رسوم 50% إذا كان الطلب خلال 24 ساعة من الموعد.
  - **الدفع:** ادفع الآن بالبطاقة، أو ادفع لاحقًا (بالبطاقة للفريق أو برابط دفع)، أو **الدفع عند الاستلام** نقدًا.
  - **أُزيلت** محفظة كليني ومحادثة الدعم وعلامات «مباشر».
  - **وضع الضيف:** تصفّح التطبيق كاملًا، وعند الحجز أو الطلب تظهر صفحة تسجيل الدخول أو إنشاء حساب، ثم يكمل من حيث توقف.
  - في الرئيسية شريط **أقرب موعد متاح**، وست شركات تجريبية جديدة منها خدمات لا تقدمها إلا الشركات الشريكة: مكافحة الحشرات وتنسيق الحدائق وتنظيف الواجهات والنوافذ وتنظيف المفروشات والسجاد.
- **الأسعار والسياسات** الحالية مؤقتة وتحتاج إلى اعتماد (القسم 6).
