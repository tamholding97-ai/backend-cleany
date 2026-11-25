# Cleany Mart: the server design

Cleany Shop becomes **Cleany Mart**: a marketplace for cleaning products, tools and equipment only, inside the
customer app (the Shop tab). Cleany's own shop comes first, with the big banner; partner companies' shops come below
it, each with its own branches, categories, products, staff and drivers, kept in its company dashboard. From the
requirements "Cleany Mart: Comprehensive Functional, Operational & Technical Requirements" (21 November 2026); this note
is the server's side and what the app and design teams build on. A picture version for everyone: the PDF "Cleany Mart -
Workflow (EN-AR)".

## Decisions (22 November 2026)

| Topic | Decided |
| --- | --- |
| Payment at launch | As today: the customer pays the shop in cash on delivery; Cleany's fee (the shop's commission %) comes from the shop's company wallet when it accepts an order, back if it's cancelled. |
| Card payments (later) | Cleany collects the card money and settles with each company (balances owed to shops and payouts), with the card gateway. |
| Paying by card (delivery 8, part 1, done; decided 23 November) | At checkout, "Pay online": the order is made with its stock and delivery time held, and the app opens the payment page. Paid: it goes to the shop as a new order. Failed or left: "Pay now" again from the order. Not paid within 15 minutes: cancelled, the stock back, the customer told; the shop never sees it. Cleany's fee is taken from the shop's wallet as for cash orders (the shops' balances and payouts are part 2). Until the gateway is chosen, test servers use a stand-in payment page (Pay, Fail, let the 15 minutes pass; no money taken); the live server keeps online payment off. Cleaning bookings' card payments aren't part of it. |
| Refunds to the card (delivery 8, part 1, done) | Automatic, by the gateway, each with its reference: the whole amount when the customer cancels, the shop rejects or Cleany cancels; a return's amount when it's refunded (with the delivery fee when the whole order comes back); a payment that came after the order was cancelled, or a second payment of an order paid already, straight back. A refund the gateway refuses is tried again every minute (up to 10 times). |
| The shops' card money (delivery 8, part 2; decided 24 November) | Once a partner shop's card order is delivered, its total goes into the company's main wallet (the one Cleany's order fees come from, so it can pay them); a return refunded to the card comes off it. It can be paid out after the company's payout days in its terms (`settlement_days`), counted from delivery. Cleany's team pays it by bank transfer when it chooses and records each payout with the bank's reference (step 2b); the shop sees it and gets an email. Cleany pays the card gateway's fee: the shop gets the whole amount. Done: step 2a (the money in the wallets) and step 2b (payouts, Partners → Wallets → Payouts). |
| Categories | Each shop's own (delivery 3): its company adds, names, orders, switches off and removes its categories and the subcategories under them. Cleany's team keeps Cleany's own shop's, can change any shop's, and can hide one from the app with a note the company sees. |
| Which branch delivers | A branch delivers to its delivery areas (none: every area) and, with a radius, within so many km of its map pin. The order goes out from the branch that delivers to the address, is open, is nearest, and has everything in stock (delivery 3). A shop without branches delivers to every area. |
| The shops list | Every shop in the app, open ones first and closed ones at the bottom; with the customer's location, the ones that deliver there nearest first and the ones that don't at the end; without a location, all of them (Qatar). Cleany's own shop stays the banner at the top. |
| Delivery fee | By distance: the shop's fee covers so many km from the branch, each km more (or part of one) adds so much (both per shop; 0 a km: the same fee anywhere). Free delivery from an amount, as before. |
| Delivered now | "Arriving in 20–40 mins", for shops that turn it on (Cleany's own shop keeps its delivery windows). The arrival time: the branch's preparation, the drive at 30 km/h, 10 minutes at the door; the order keeps it. |
| Prices | One price per shop (not per branch); an offer is a price before the offer, or Buy X, get Y free (delivery 7, done): one at a time on a product. |
| Order steps (delivery 4, done) | The shop (owner or manager) accepts or rejects, marks it ready for pickup and assigns the driver; the driver picks it up, is on the way, arrives (optional), takes the delivery photo and delivers it. The customer is told when it's accepted, on its way and delivered (not when it's ready). |
| A failed delivery (delivery 4, done) | The driver marks it failed with a reason (no answer, wrong address, refused, couldn't reach the address, other with a note): it goes back to the shop, ready for pickup, with no driver; the customer and the shop are told; the shop gives it to a driver again or rejects it (until a driver picks it up). |
| The delivery photo (delivery 4, done) | Needed before a driver's delivery is marked delivered (not for an order coming with a visit); the shop sees how far from the address's pin it was taken. The app opens the camera only. Since 24 November a photo counts for its own delivery attempt: after a failed delivery the next attempt needs a new one (the earlier photos are kept). |
| A delivery without its photo (after delivery 8, done; 24 November) | When the driver can't take the photo (the camera, the upload, the customer doesn't want one, something else), they ask from the Team app; the shop's company (its owner, a manager, a branch or orders login) or Cleany's team approves or refuses with why, and each step is kept on the order's timeline. Approved, that driver may mark it delivered without the photo, for that attempt only (a failed delivery ends it); a photo taken withdraws a request still waiting. Never delivered by itself. |
| Extra preparation time for large orders (after delivery 8, done; 24 November) | Each branch can set it next to its preparation time: from so many items in the basket (2 to 1000), so many more minutes (5 to 240); off until set. A delivery now's arrival time adds it when the basket reaches it (the cart, checkout, and the order keeps it, so delay alerts count from it), with a line telling the customer why; the shops list keeps the branch's own time, and delivery windows don't change (they already close 2 hours before). Cleany's team sets it for any shop. |
| The shop's notices by email (after delivery 8, done; 24 November) | New orders, cancellations, orders running late, complaints, new returns and low stock also go by email to the company's logins whose role covers them (a login kept to some branches: its branches'), each in its language with a button to the page; each login turns each one off in Email notices (all on at first). Not by email: a driver asking to deliver without the photo (email is too slow while the driver waits) and the steps the shop does itself. Cleany's own company gets no low-stock email (its shop's stock is kept in Cleany's dashboard). |
| Complaints about a shop order (after delivery 8, done; 24 November) | A customer's Help & Support request can be about one of their shop orders; Cleany's team answers it as any request, and the shop's company is told and reads it on the order, read-only (the customer's words and photos and the conversation with Cleany, never the internal notes). |
| Live tracking (delivery 4, done) | A small Socket.IO service (`realtime/`) next to the APIs, sharing the database (Postgres LISTEN/NOTIFY): each API gives a short ticket naming the rooms (the customer their orders, the company its orders and drivers, the driver their deliveries, Cleany's team every order). The driver's phone sends its position about every 5 seconds through the Companies API (HTTP works in the background), only while a delivery is under way (picked up until delivered); the distance and arrival time are worked out again with each one; positions are deleted 30 days after. Asking every few seconds stays as the fallback. New notices are pushed at once. |
| Driver's number | Shown to the customer only while the delivery is under way. |
| Drivers | The Team app, not a new app. A team member the company makes a driver (delivery 5, done): its vehicle, plate, licence and expiry, the branches it delivers from (none: every branch) and whether it's available now (its switch in the Team app); the shop's drivers come first when it gives an order to someone. |
| Who does what (delivery 5, done) | A shop's company logins have one of six roles: owner (everything), manager (everything but the wallet's money and the logins), branch manager (the shop orders, stock and drivers of its branches), products (products, categories, stock), orders (the shop orders and their drivers: every branch or some) and accounts (the wallet and reports). The Companies API checks the role on every call (`NOT_ALLOWED`); a login kept to some branches sees and hears those branches' orders only. |
| Inviting team members (delivery 5, done) | The company makes an invitation link (or its code) and sends it from its own phone (WhatsApp, SMS); the member chooses their own password with it (7 days, once), then signs in to the Team app. The company can still set a password itself. |
| A shop's profile (delivery 5, done) | Its company changes what the app shows of its shop (names, lines, offer, tags, delivery time, smallest order, hours, logo, cover) and its delivery settings, live at once. Cleany's team keeps its fee, its place in the list, the review of its products, big brand and its status. |
| Adding a shop (delivery 6, done) | No sign-up form: Cleany's super admin adds a shop (Cleany Shop → Shops → Add shop), for a partner company or with a new company that only runs a shop (no cleaning services). The new company is approved at once and its contact person, its owner, gets the welcome email to set a password; it signs the agreement with the Cleany Mart annex, adds the activation amount to its wallet and gets its shop ready; Cleany then activates it. Only the super admin by default (the permission "Add shops with a new company", `shop.add`, can be given to other roles). |
| The Cleany Mart annex (delivery 6, done) | Part of the Cleany Partnership Agreement of every company that runs a shop, in English and Arabic, signed online with it: Cleany's fee on product sales, delivery and the delivery photo, returns and complaints, the product rules, suspension. Its wording is a draft until Cleany approves it. A cleaning partner that adds a shop later (like Sidra) signs an updated agreement with it; a shop can't be made active before its company's annex is in force. |
| Returns and refunds (delivery 7, done) | Within the shop's return days after delivery (7 by default; each shop sets its own, 0 to 30, 0: none in the app), the customer asks to return some or all of an order's items for a problem only: damaged, wrong item, missing or expired, with photos (none for a missing item). The shop accepts or rejects it with a reason; a customer who disagrees takes it to Cleany within 3 days, and Cleany's team decides (final). |
| The refund (delivery 7, done) | Cash, given by the shop's driver when the items are collected (or the shop marks it refunded itself); each return keeps its refund method (delivery 8: an order paid by card online is refunded to the card when the return is marked refunded, no cash), so Cleany credit can come later. The items' price, and the delivery fee when the whole order comes back. Cleany's fee on the returned items goes back to the shop's wallet; the shop chooses which items go back in stock. |
| A shop's documents (delivery 6, done) | Optional: the CR certificate and the municipality's trade licence (a new document kind), added with the shop or later from the company's page. |
| Documents that expire (delivery 7, done) | The CR certificate and the trade licence carry their last valid day, entered whenever one is added (the website's application form doesn't ask it, decided 23 November: the company or Cleany's team adds it). The company is reminded 30 and 7 days before and on that day, in its bell and by email; from the next day the document shows Expired. Nothing changes in the app by itself: Cleany's team decides (it can suspend the company). One sent before the dates came in shows Date missing until the company (once) or Cleany's team adds it. |
| Renewals (delivery 7, done) | The company sends the renewed one from Documents & agreement with its new date; the one in force stays until Cleany's team approves it (Partners → Documents, or the company's page; the team can correct the date). Rejected, the company reads why and sends it again. |
| The trade licence's number (after delivery 8, done; 24 November) | Kept with the trade licence, like its date, and optional: the company types it when it sends the renewed licence (left empty, the renewal keeps the number of the licence in force), or adds it once to the licence in force; Cleany's team adds or corrects it on the company page, in Partners → Documents (also when approving a renewal) and in Add shop with a new company. It shows wherever the licence and its date show, and Partners → Documents finds a company by it. Each change is on the company's timeline and in the audit log. The CR certificate's number stays the company's CR number; the website's application form doesn't ask it. |
| A driver's photo (after delivery 8, done; 25 November) | The company adds, changes or removes it on the driver's page (Team → the member, Driver), with the other driver details: the logins that keep the drivers (a branch manager its own drivers'). Optional, cropped square and kept private. The shop sees it on its orders and when choosing a driver (an order's or a return pickup's); the customer only while the delivery is on its way, like the driver's phone number; the driver in the Team app (they don't change it themselves). The change log records it. |
| Drivers' licences (delivery 7, done) | A driver whose licence has expired can't be given deliveries or return pickups (greyed out in the lists, refused by the server); the company is reminded of each driver's licence 30 and 7 days before and on its last day. |
| The shop's reports (delivery 7, done) | A page for the shop's company (Shop reports: its owner, managers and accounts) and for Cleany's team (Cleany Shop → Shop reports: every shop or one, with a row per shop). A period (today to this year, or chosen dates) against the one before; filters: the shop, branch, payment method, driver. An order counts as a sale on the day it's delivered, a refund comes off on the day it's paid; orders placed count by the day they were placed, with their status today. Orders keep each item's price before an offer from 23 November 2026, so the discounts show from then. Every number says how it's counted, on the page and in the files. Downloads: Excel (everything: every order, products, branches, drivers, returns, low stock) and PDF (the summary), in the dashboard's language. |
| The change log (delivery 7, done) | Every change a shop company's logins make is recorded: products (added, changed, removed, photos, imports), prices and offers, stock (each change with its reason), categories and subcategories, branches, the shop's profile and delivery settings, logins and roles, team members, Team app sign-ins and invitations, drivers. Each entry says who, when, which shop, what, and each field before → after; never passwords or codes; kept for good, never edited. Cleany's team's changes to a shop go in the same log, and the company reads them as "Cleany". The owner and managers read it (Change log); Cleany's team on the company's page (Change log) and in System → Audit log (by who and by company). Order and return steps keep their own timelines. |
| Buy X, get Y free (delivery 7, done) | A shop sets it on a product (X and Y from 1 to 10), from and to a day or until it's taken off: every X + Y units in a basket, Y are free; the cart says how many are free and "Add 1 more, it's free". One offer at a time: it ends a price before the offer, and the other way round. Stock and the limit per order count every unit; Cleany's fee is on what the customer pays; the order keeps the offer and its free units even if it ends before delivery; a returned unit gives back what it cost (the line's total shared among its units); the reports count the free units' value as discounts. |
| Products | Live straight away; Cleany can hide any product; a "review new products" switch per shop. |
| Baskets | One shop per basket (already so since C170). |
| Joining | The partner application that exists today for cleaning companies; a shop is added by Cleany (delivery 6). |
| A staging server (delivery 8, done; 24 November) | A test copy on the same VPS (the `dev` branch, its own database, folder, ports, PM2 names and staging-* addresses, card payments on the stand-in page, emails and SMS to the logs, noindex): `deploy/hostinger` (`deploy-staging.sh`, `ecosystem.staging.config.cjs`, `nginx.staging.conf`; README: Staging). Set up on the server by you, once. |
| The shop's overview (after delivery 8, done; 24 November) | A shop's company sees its shop's overview on its home (the company dashboard's Overview): what needs it now (new orders, ready ones with no driver, failed deliveries back, returns to decide or collect), today and this month against the period before (counted as in Shop reports) and the last 30 days, the card money Cleany owes it, its stock (low, out, waiting for Cleany), and what to look at (a shop out of the app, documents and drivers' licences running out). Each part by role; each line opens the page and tab where it's dealt with. |
| The reports' additions (after delivery 8, done; 24 November) | Shop reports filter by product, category and employee too. With a product or a category, the money is its lines (the orders are the ones that include it) and what's only counted per order (delivery fees, collected and owed, Cleany's fees, what the shop keeps) shows "—"; with an employee, the orders that login accepted or rejected. New parts: each employee's work (orders accepted with the minutes to accept, rejected, ready, given to a driver, cash recorded; returns decided and refunded; stock changes), card payments (paid, failed, not finished, orders cancelled before their payment, refunds to the card done and waiting; card brands with the gateway) and card money (for the whole company: card sales into the wallet, returns refunded to the card, payouts, and what Cleany owes now and later). In the Excel (an Employees sheet; card payments and card money in the Summary) and the PDF. |
| Later | The database's own row-level security (set aside on 23 November, and again on 24 November: a separate database login for the Companies API would avoid changing the backups); more photos on a shop's profile (set aside on 25 November); the real card gateway once it's chosen. |

The section's name, "Cleany Mart", is a text in the dashboard (Customer app → Home & pop-up → texts), not code.

## Who uses what

| Who | Where | API |
| --- | --- | --- |
| Cleany team | Main dashboard: Cleany Shop → Shops, Products & stock, Shop orders, Delivery & drivers | Dashboard API |
| The shop's company: its owner and its logins by role (delivery 5) | Company dashboard → Shop, Shop orders, Team, Users | Companies API |
| The shop's team and drivers | Team app | Companies API (`/staff`) |
| Customer | Cleany app → Shop tab | App API |

## A shop's status

`setup` (being prepared, out of the app) → `active` (in the app, taking orders) → `suspended` (out of the app for now)
or `closed` (for good). Cleany sets it (PATCH `/shop/stores/{key}` `{ status, statusReason }`); the shop's company gets a
`shop_status` notice with the reason. Suspended or closed: no new orders, the open ones carry on.

A shop is **in the app** (`live`) while it's active and its company is onboarded and active (`partner_status` and
`account_status` both `active`; Cleany's own shop: while it's active). So a suspended company's shops leave the app by
themselves. **Active** is refused (`STORE_NOT_READY`, `details.missing`) until the shop has: its company onboarded and
active, a branch that's on, a product on and in stock, a logo, and (delivery 6) its company's Cleany Mart annex in
force (`annex`: its verified agreement has the annex). Cleany's own shop: a product in stock. A shop already active
stays so.

## The data

Already there (C170 and before): `shop_stores` (one per shop, run by a company; Cleany's has none), `shop_products`,
`shop_categories` (Cleany's list), `shop_carts`, `shop_orders` (with the shop, the fee taken), `shop_order_items`,
`shop_order_events`, `shop_stock_moves` (who changed the stock), `wallet_tx.shop_order_id` (the fee),
`company_staff` (the Team app's people), `company_users` (owner, manager).

Delivery 1 (migration `034_mart_stores`):

- `shop_stores.status`, `status_reason`, `status_at` (`is_active` goes).
- `shop_branches`: name (English, Arabic), the area it's in, address, map pin (`lat`, `lng`, in Qatar), phone (+974),
  delivery areas (`zones`: service area keys; none: every area), hours, preparation minutes, the main one, on/off.
- `shop_orders.branch_id`: the branch an order goes out from.
- `shop_store_categories`: the categories a shop chose from Cleany's list, in its order, some hidden (replaced by each
  shop's own categories in delivery 3).
- `shop_subcategories`: a shop's own subcategories under one of its categories; `shop_products.subcategory_id`.

Delivery 2 (migration `035_mart_products`):

- `shop_products`: `group_id` (its sizes and packs: products of one group, each with its own price, SKU, barcode and
  stock, so baskets and orders stay per product), `sku` (one per shop, any case), `barcode`, `brand_en` / `brand_ar`,
  `unit` (piece, bottle, can, bag, box, carton, pack, set, roll, litre, kg, metre), `warning_en` / `warning_ar`,
  `sds_url` (the safety data sheet), `max_per_order` (none: the shop's limit), `review_status` (pending · approved ·
  rejected, with `review_note`) and `cleany_hidden` (with `hidden_note`).
- `shop_stores.review_products`: the shop's new products wait for Cleany's review (off: live straight away).
- `shop_branch_stock`: each branch's stock of each product; the product's `stock` is their total. A shop's first branch
  takes the stock there is; a removed branch's goes to the main one (a `transfer`). Stock changes say which branch
  (`shop_stock_moves.branch_id`; new reasons `transfer` and `import`).
- More photos: up to 5 per product after its main picture (attachments, purpose `gallery`).
- A product the app shows: on, approved, not hidden by Cleany, in a category that's on, of a shop in the app. Its
  status in the shop's eyes: on or off (the shop's switch, as before), waiting for Cleany, not approved, hidden by Cleany.
- The stock is taken when an order is placed, from the branch the order goes out from, and put back there if it's
  cancelled (so an order holds its stock until it's delivered). Crossing the low-stock line sends the shop's company a
  `shop_low_stock` notice.

Delivery 3 (migrations `036_mart_categories`, `037_mart_delivery`):

- `shop_categories` is each shop's (`store_key`; a key is unique within its shop), with `cleany_hidden` and its
  `hidden_note`, and removed ones kept (`deleted_at`, for the products removed before). Cleany's list became Cleany's own
  shop's; each partner shop got a copy of the ones it chose or had products in, in its order. Products and subcategories
  point to their own shop's category. `shop_store_categories` goes.
- `shop_branches.radius_km` (needs the branch's pin), `shop_stores.big_brand`, the shop's settings `fee_base_km`,
  `fee_per_km` and `deliver_now`.
- `shop_orders`: `delivery_type` `now` (no window), `distance_km`, `eta_min` and `eta_max` (the arrival time it was
  given, in minutes from when it was placed).

Delivery 4 (migration `038_mart_order_steps`):

- `shop_orders`: `assigned_at` (its driver given), `arrived_at` (at the door), `failed_at`, `fail_reason`
  (no_answer · wrong_address · refused · no_access · other), `fail_note`, `fail_count`, `failed_by` (the last failed
  delivery), `proof_lat`, `proof_lng`, `proof_m` (where the delivery photo was taken, and metres from the address's pin).
  The timeline's kinds add `arrived` and `failed`.
- `shop_driver_positions`: a driver's positions while a delivery was under way (the deliveries then, the place, heading,
  speed, accuracy, when the phone took it); deleted after 30 days (the job `driver-positions-cleanup`).
- Triggers: `shop_orders_live` (an order's change: NOTIFY `cleany_live` for the live service) and `notices_push` (a new
  customer, company or team member notice: NOTIFY `cleany_push`, and the Dashboard API pushes it at once).

Delivery 5 (migration `039_mart_roles_drivers`):

- `company_users.role`: owner · manager · branch_manager · products · orders · accounts; `branch_ids` (the branches a
  branch manager covers, one at least; an orders login's, none: every branch; none for the other roles).
- `staff_invites`: a team member's invitation to the Team app (the code's sha256, who made it, until when, used,
  cancelled: a newer one, a password set by the company, the sign-in turned off or the member removed).
- `company_staff`: `is_driver`, `vehicle` (car · van · motorbike · bicycle), `plate`, `licence_no`, `licence_expiry`,
  `driver_branch_ids` (none: every branch), `available`, `available_at`.
- The trigger `shop_orders_live` adds the order's branch (the live service's `branch:<id>` rooms).

Delivery 6 (migration `040_mart_shop_companies`):

- `companies.offers_services` (true by default): false for a company that only runs a shop. Its onboarding skips the
  services profile: once its agreement is verified, its `partner_status` is `active` (the activation still waits for
  the activation amount and Cleany's Activate), and its company dashboard has no bookings, schedule, hours, services,
  profile or reviews.
- A new document kind, `doc_trade` (the trade licence; one at a time, like the CR certificate).
- The permission `shop.add` ("Add shops with a new company"): the super admin's (the migration gives it), not the
  admin's.
- The agreement's `document.annex` (`{ title, intro, clauses }`, in both languages): the Cleany Mart annex, in what a
  company that runs a shop signs. The partner kit's `mart_annex` holds its text (`draft`: true until Cleany approves
  the wording) and `contract.shop_purpose` the purpose clause of a company that only runs a shop (the clauses about
  services are marked `services` and left out for it).
- The timeline's kinds add `shop_added`; the company's notices `shop_added`, `agreement_update`,
  `agreement_update_verified` and `agreement_verified_shop`.

Delivery 7, part 1 (migration `041_mart_returns`):

- `shop_returns`: RT-2026-0001; its order and customer; `status` requested · accepted · rejected · escalated ·
  refunded · cancelled (one under way per order: requested, accepted or escalated); `reason` damaged · wrong_item ·
  missing · expired and the customer's `note`; the money back (`items_amount`, `fee_amount`: the delivery fee when the
  whole order comes back, `refund_amount`) and `refund_method` (cash; card and credit later); the shop's decision
  (`decided_at`, `decided_by`, `reject_reason`); taken to Cleany (`escalated_at`, `escalation_note`) and Cleany's
  decision (`cleany_decision`, `cleany_note`, `cleany_by`, `cleany_at`); the driver collecting it (`staff_id`,
  `assigned_at`) and the last failed pickup (`failed_at`, `fail_reason`, `fail_note`, `fail_count`); refunded
  (`refunded_at`, `refunded_by_type` staff · company_user, `refunded_by`) and Cleany's fee given back (`fee_back`).
- `shop_return_items`: what comes back (the order's names, sizes and prices), how many, and `restock` (goes back in
  stock when it's refunded: the shop's choice; a wrong item by default).
- The customer's photos: `attachments` (owner_type `shop_return`, purpose `return_photo`, private).
- `shop_order_events`: kind `return` (`status`: the return's step) and `return_id`; `shop_stock_moves`: reason
  `return`; `wallet_tx.shop_return_id` (Cleany's fee given back: a `refund` of the order's fee, once per return).
- A shop's settings: `return_days` (7 by default).

Delivery 7, part 2 (migration `042_document_expiry`):

- `company_documents`: a CR certificate's or trade licence's date and review, by its file (`attachment_id`):
  `expires_on` (the last valid day), `status` approved (in force, or one a renewal replaced) · pending (a renewal
  waiting for Cleany's team) · rejected (with `review_note`) · replaced (a renewal sent again before the review),
  `reviewed_by`, `reviewed_at`. A document in force without a row has no date yet ("Date missing").
- A renewal's file: `attachments` purpose `renew_cr` / `renew_trade` (one waiting at a time); approved, it becomes
  `doc_cr` / `doc_trade` and the one before is marked removed.
- `expiry_reminders`: the reminders sent (a document's file or a driver, `company_staff`), each stage (30, 7, 0) once a
  date.
- The timeline's kinds add `document_renewal_sent`, `document_renewed`, `document_renewal_rejected`,
  `document_date_set`.

Delivery 7, part 3 (migration `043_shop_reports`):

- `shop_order_items.list_price`: the item's price before an offer when the order was placed (the product's
  `was_price`, when it was higher than the price; null otherwise, and on every order placed before), for the reports'
  discounts.
- Indexes for the reports: the shops' orders by the day they were delivered, the returns by the day they were refunded.

Delivery 7, part 4 (migration `044_change_log`):

- `audit_log` says who did it and what it's about: `actor_type` (user: Cleany's team · company_user: a company login ·
  staff: a team member, from the Team app · system), `company_user_id`, `staff_id`, `actor_name` (the name then),
  `company_id` (the company it's about) and `store_key` (the shop), with an index by company and time. The entries
  already there get their company and shop where they name a company or a shop (Cleany's own shop: Cleany's company).

Delivery 7, part 5 (migration `045_mart_offers`):

- `shop_products.offer_buy`, `offer_get` (1 to 10), `offer_from`, `offer_to` (Qatar days; none: from now, until it's
  taken off): Buy X, get Y free; one offer at a time (not with `was_price`: a check in the database).
- `shop_order_items.free_qty` (the units free), `offer_buy`, `offer_get` (the offer the order kept).

Delivery 8, part 1 (migration `046_mart_card_payments`):

- `shop_orders.payment_status` adds `pending` (paid online, waiting for its card payment); `pay_by` (15 minutes after
  it was placed: not paid by then, the job `shop-unpaid-orders` cancels it) and `paid_at`.
- `shop_payments`: each payment page of an order (`provider`: test until the gateway; `status` pending · paid · failed
  · cancelled; `session_id`, `url`, `provider_ref`: the gateway's reference; one paid per order).
- `shop_refunds`: each refund to the card (`reason` cancelled · return · late_payment · duplicate; `status` pending ·
  done · failed, with `attempts` and `last_error`; `provider_ref`; `return_id` for a return's).
- The live service's trigger (`shop_orders_live`) tells no company about an order waiting for its card payment (or
  cancelled before it was paid), only its customer.

Delivery 8, part 2, step 2a (migration `047_mart_card_settlement`):

- `wallet_tx.payable_at`: when a shop's card sale (an `order_payment` row with its `shop_order_id`) can be paid out.
- One order payment per shop order; a return's rows each once (Cleany's fee back, a refund of the order fee, and its
  card money out, a refund of the order payment: `(shop_return_id, refund_of)`).

Delivery 8, part 2, step 2b (migration `048_mart_payouts`):

- `wallet_tx.paid_on`: a payout's day (the day Cleany's bank transfer was made; payouts only).

After delivery 8, part 3 (migration `049_mart_late_orders`):

- `shop_orders.late_at`: when the customer and the shop were told it's running late (once per order; the migration
  marks the orders already late, so they aren't told when it runs).

After delivery 8, part 4 (migration `050_mart_no_photo`):

- `shop_photo_exceptions`: a driver's request to deliver without the photo: the order, the driver and the attempt (the
  order's `fail_count` then), `reason` (camera · upload · customer · other) and `note`, `status` (pending · approved ·
  refused · withdrawn; one pending per order), the decision (`decided_at`, `decided_by_type` company_user · admin,
  `decided_by`, `decision_note`) and `closed_at`. A trigger tells the live service (the shop, its branch, the driver,
  Cleany's team), as an order's change does.
- `shop_order_events.kind` adds `no_photo` (`status` asked · approved · refused · withdrawn; asked's note: the reason
  and the driver's words, withdrawn's: photo · failed · cancelled).

After delivery 8, part 5 (migration `051_mart_complaints`):

- `support_requests.shop_order_id`: the shop order a customer's support request is about (its `company_id`: the
  company that runs the order's shop); the type `shop_order`.

After delivery 8, part 6 (migration `052_mart_emails`):

- `company_notices.email_status`: null until the job shop-emails has looked at the notice, then sent · none (nobody to
  email) · failed (no email went) · skipped (another kind, over 6 hours old, or from before the migration).
- `company_users.email_off`: the kinds the login turned off (Email notices).
- A low-stock notice's `data.branchId`: the branch whose stock change made the product low.

After delivery 8, part 7 (migration `053_mart_large_orders`):

- `shop_branches.large_from_items` (2 to 1000) and `large_extra_minutes` (5 to 240): a large order's extra preparation
  time; both or neither (none).

After delivery 8, part 8 (migration `054_trade_licence_number`):

- `company_documents.licence_no` (1 to 40 characters): the trade licence's number, on the licence in force and on a
  renewal (approved, the number comes with it); the trade licence only (`kind = 'trade'`); null: not given.

After delivery 8, part 9 (no migration): a driver's photo is the member's attachment (`attachments`: owner_type
`company_staff`, purpose `photo`, private; one active at a time), as the core schema planned for team members' photos.

Planned (each with its own migration):

- Set aside (23 and 24 November): the database's row-level security (a separate database login for the Companies API
  would leave the backups as they are).
- After delivery 8, what the requirements (21 November) still ask, one at a time: the shop's overview on the company's
  home (done, 24 November); the reports' additions (done, 24 November: filters by product, category and employee, each
  employee's work, card payments, card money paid out and still owed); delay alerts for late deliveries (done, 24
  November); a delivery without its photo, approved by the shop or Cleany (done, 24 November); complaints about a shop
  order in Help & Support (done, 24 November); which notices a company also gets by email (done, 24 November); extra
  preparation time for large orders (done, 24 November); the trade licence's number (done, 24 November); a driver's
  photo (done, 25 November); more photos on a shop's profile (set aside, 25 November); then the handover: user guides
  for shops and for Cleany's team (done, 25 November: "Cleany Mart: the shop's guide" and "Cleany Mart: the team's
  guide", each in English and Arabic, see BUILD-PLAN.md), Mart test data for staging (done, 25 November: "Test data"
  below), the test report against the 17 release tests, a daily database backup, and the workflow PDF brought up to
  date.
- With the gateway: the real card gateway once it's chosen (its connector replaces the stand-in).

## Order steps (delivery 4, done)

So that the apps already in use keep working, orders keep their `status` (`placed`, `confirmed`, `packed`,
`out_for_delivery`, `delivered`, `cancelled`) and get a `stage` with the finer step, and `stages`, the timeline:

| Stage | Who | Status |
| --- | --- | --- |
| `new` | the customer placed it | placed |
| `accepted` | the shop accepted it (or `rejected`, with the reason the customer reads) | confirmed |
| `ready` | the shop marked it ready for pickup | packed |
| `driver_assigned` | the shop gave it to a driver (before or after it's ready) | confirmed or packed |
| `picked_up` | the driver picked it up (ready then, if the shop didn't mark it) | packed |
| `on_the_way` | the driver is on the way: the customer is told and follows the map | out_for_delivery |
| `arrived` | the driver is at the door (optional) | out_for_delivery |
| `delivered` | the driver delivered it, after the photo (or `failed`: back at the shop, ready, no driver) | delivered |
| `with_team` | an order coming with a visit: the visit's team has it (no photo needed) | out_for_delivery |
| `cancelled` | the customer (until it's ready) or Cleany's team | cancelled |

The customer is told when it's accepted (`shop_accepted`), on its way (`shop_out`), delivered (`shop_delivered`), and
when it's rejected or cancelled (`shop_cancelled`), its delivery failed (`shop_failed`) or moved (`shop_moved`). The shop
is told of a new order (`shop_new`), a cancelled one, a failed delivery (`shop_failed`) and one delivered unpaid; the
driver when a delivery is given to them, taken off them or cancelled. Every notice is pushed at once.

## API: delivery 1 (done)

App API (the customer):

- `GET /shop/mart?area` → `{ title, intro, featured (Cleany's shop, for the banner), stores, shopOn }`.
- `GET /shop/stores?area` → each shop's `deliversHere` (null without `area`); only shops in the app.
- `GET /shop?store=…&category&subcategory` → the shop's own categories in its order, each with `subcategories`
  (`{ id, name, products }`); products have `subcategory` (`{ id, name }` or null).
- `POST /shop/orders` → also `NOT_DELIVERED_HERE` (no branch delivers to the area); the order has `branch { name }`.

Companies API (the shop owner, company dashboard → Shop):

- `GET /shop/stores` → its shops: `status`, `statusReason`, `live`, `readiness { ready, missing, checks }`.
- `GET /shop/areas`; `GET|POST /shop/branches`, `PATCH|DELETE /shop/branches/{id}`.
- `GET|PUT /shop/store-categories` (delivery 3: replaced by `/shop/categories`); `POST /shop/subcategories`,
  `PATCH|DELETE /shop/subcategories/{id}`.
- Products take `subcategory`; shop orders have `branch` and filter by `branch`.

Dashboard API (Cleany): the same branch, category and subcategory calls for any shop; `PATCH /shop/stores/{key}`
`{ status, statusReason }`; `POST /shop/categories`, `DELETE /shop/categories/{key}` (Cleany's list).

## API: delivery 2 (done)

App API (the customer):

- Lists (`GET /shop`, `GET /shop/search`, the app's search) show a product's sizes once: `sizes` (how many; 1: this one
  only) and `priceFrom` (the lowest; null: one size). The one listed is one that matches the filters, in stock first.
- Every product: `brand`, `unit { key, name }`, `maxPerOrder` (its own limit, or the shop's `settings.maxPerProduct`).
- `GET /shop/products/{id}` → also `photos` (the main one first, then up to 5 more), `warning`, `sdsUrl` and
  `variants` (its sizes in the shop's order, this one too with `current: true`; empty: one size). `related` leaves out
  its own sizes.
- `POST /shop/cart` → `MAX_QTY { max }` with the product's own limit; `POST /shop/orders` → `MAX_QTY { items }` if a
  limit was lowered since, and `OUT_OF_STOCK { items }` when there's enough in all but no branch that delivers there has
  it all. Products waiting for Cleany or hidden by Cleany aren't shown (and leave baskets).

Companies API (the shop owner):

- Products take `sku`, `barcode`, `brandEn`, `brandAr`, `unit`, `warningEn`, `warningAr`, `sdsUrl`, `maxPerOrder`;
  `variantOf` (a new size of a product) and `leaveGroup`; the opening stock and stock changes take a `branch`.
  `GET /shop/products/{id}` has `variants` and `branches` (each branch's stock); `moves` say the branch.
- `?stock=review`: waiting for Cleany, not approved or hidden by Cleany (with Cleany's note); a changed product that was
  not approved goes back to Cleany.
- `POST /shop/products/{id}/gallery`, `DELETE /shop/products/{id}/gallery/{photoId}` (up to 5).
- `GET /shop/products/import-template` (CSV); `POST /shop/products/import?store&apply=false|true` (an .xlsx or .csv
  file): checked first (each row: create, update or error, with notes), then applied (the rows that are fine). A row
  with an SKU the shop has changes that product (its stock: a count); rows sharing `group` become sizes of one product;
  a new subcategory named in the file is added. Up to 1,000 rows and 5 MB.

Dashboard API (Cleany): the same for any shop, and `POST /shop/products/{id}/moderate { action: approve | reject |
hide | show, note }` (the company is told, with the note); `?stock=review` (waiting) and `?stock=hidden`;
`PATCH /shop/stores/{key} { reviewProducts }`; more photos with POST `/attachments` (purpose `gallery`).

## API: delivery 3 (done)

App API (the customer). Where the customer is, on the Mart's calls: `addressId` (a saved address, signed in), or
`lat` & `lng` (a pin: its area from the areas' outlines), or `area`:

- `GET /shop/mart`, `GET /shop/stores` → every shop in the app, open first, closed at the bottom; with a location, the
  ones that deliver there nearest first, the others at the end. Each shop: `branch { id, name, distanceKm, openNow }`
  (the one that serves the customer), `distanceKm`, `deliversHere`, `eta` (from the branch: preparation, the drive,
  the door), `deliveryFee` (by distance), `offerPct` ("20% OFF"), `freeDelivery`, `bigBrand`. The Mart page adds
  `brands` (big brands near you) and `openCount`.
- `GET /shop?store=…`, `GET /shop/products/{id}` → with a location, the stock of the branch that serves the customer.
- `GET /shop/search?q` (from the Shop page) → also `groups` by shop (a shop whose name matched first, with its
  products; then every shop that sells what was typed, nearest first) and `others` (other shops near you, when a shop's
  name was typed).
- The cart (`GET|POST /shop/cart`, `POST /shop/quote`) → `subtotalBefore`, `discount`, `feeBefore` (struck through when
  free); with the address: `branch`, `distanceKm`, `eta`, the fee by distance, `short` lines against the branch's stock,
  and `deliversHere` (false: the app asks before emptying the basket: `DELETE /shop/cart`). The quote refuses an address
  the shop doesn't deliver to (`NOT_DELIVERED_HERE`, the cart in `data`).
- `GET /shop/delivery?store` → `now { offered, available, eta, why }`; `POST /shop/orders { delivery: { type: "now" } }`
  (`NOW_UNAVAILABLE`); orders have `delivery.eta` and `delivery.distanceKm`, the label "As soon as possible (35–50 min)".
- A category switched off, or hidden by Cleany, takes its products out of the app.

Companies API (the shop owner): `GET|POST /shop/categories`, `PATCH|DELETE /shop/categories/{id}`,
`PUT /shop/categories/order`, `POST|DELETE /shop/categories/{id}/photo` (the shop's own categories; removing one with
products: `CATEGORY_IN_USE`); a product's `category` is one of its shop's, by its key; the import makes a category named
in the file that the shop doesn't have; branches take `radiusKm` (with the pin).

Dashboard API (Cleany): the same categories for any shop (`?store`, none: Cleany's), `POST /shop/categories/{id}/moderate
{ action: hide | show, note }` (the company is told); `PATCH /shop/stores/{key} { bigBrand }`; `PUT /shop/settings
{ feeBaseKm, feePerKm, deliverNow }`; branches take `radiusKm`.

## API: delivery 4 (done)

Every order, in the three APIs: `stage`, `stages` (the timeline by stage, with each one's time, `done`, `current`),
`failed` (`{ at, reason, reasonText, note, count }` the last failed delivery, or null), `times.assigned`, `arrived`,
`failed`.

App API (the customer):

- `GET /shop/orders`, `GET /shop/orders/{id}`, `GET /shop/orders/{id}/track` → also `stageLabel`, `live` (where its
  driver is while it's under way: `{ position { lat, lng, heading, speedKmh, at }, km, etaMin, eta }`, null otherwise)
  and `driver.phone` (only while it's under way, picked up until delivered).
- `GET /shop/live` → a ticket for the live service (below).

Companies API, the shop (its owner or manager; the company dashboard's Shop orders and the Team app):

- `GET /shop/orders?tab=new|preparing|ready|out|current|past` (with every tab's count); each row's `stage`, `failed`.
- `POST /shop/orders/{id}/ready` (accepted → ready for pickup); `POST …/reject` until a driver picks it up (a ready
  order and a failed one too); `POST …/assign` until the driver picks it up, a delivery now too (`GET …/candidates`:
  `window.from` / `to`); the order's `can.ready`, `proof` and `live`.
- `GET /shop/live` → a ticket: every change of its shops' orders (`order`) and where its drivers are (`position`).

Companies API, the driver (Team app, `/staff`):

- `POST /staff/deliveries/{id}/arrived` (optional), `POST …/photo` (multipart: 1–4 `photos`, `lat`, `lng`),
  `POST …/failed { reason, note? }` (back at the shop; `role: was_driver` for 15 minutes), `POST …/delivered`
  (`PHOTO_REQUIRED` without the photo; the visit's team needs none). The delivery's `can.arrive`, `photo`, `fail`,
  `needsPhoto`, `failReasons`, `stage`, `stages`; My jobs' rows have `delivery.stage` and a delivery now's times.
- `POST /staff/position { lat, lng, heading?, speedKmh?, accuracyM?, at? }` about every 5 seconds while a delivery is
  under way (`tracking: false`: nothing is, stop sending); `GET /staff/live` → a ticket (their deliveries' changes).

Dashboard API (Cleany): every order's `stage`, `stages`, `failed`, `proof`, `live`; `GET /shop/live` → a ticket for
every shop order; the customer isn't told when Cleany's team marks it packed.

**The live service** (`realtime/`, Socket.IO 4): connect within 2 minutes with the ticket: `io(url, { path, auth:
{ ticket } })`; each reconnection needs a new ticket. Events: `order { id, ref, status, at }` (an order changed: ask
the API for it) and `position { lat, lng, heading, speedKmh, at, orders: [{ id, km, etaMin, eta }], staffId? }` (a
customer hears their own delivery only; a shop and Cleany's team the driver's, with `staffId`). Without it (`LIVE_OFF`),
the apps ask every few seconds as before. On the server: PM2's `cleany-realtime` and nginx's `/socket.io/` on each
API's address (`deploy/hostinger/README.md`).

The details and examples: each API's Swagger (`/api/docs`).

## API: delivery 5 (done)

Companies API, the company's logins:

- Every call is checked against the login's role (`NOT_ALLOWED`; a GET answers 200 with it); each operation in the
  Swagger lists its roles. `GET /me` → `user.role`, `user.roleName { en, ar }`, `user.branches`, and `user.can`: what
  the role opens (`bookings`, `team`, `teamEdit`, `drivers`, `shopView`, `shopOrders`, `catalogue`, `stock`,
  `shopSettings`, `walletView`, `money`, `reports`, `company`, `logins`), to show only those sections.
- `POST /users { email, name, role, branches? }`, `PATCH /users/{id} { role?, branches?, status? }` (the owner):
  `NO_SHOP`, `BRANCHES_REQUIRED`, `BRANCH_NOT_FOUND`. The wallet's money (moves, bank transfers): the owner and accounts.
- A login kept to some branches: `GET /shop/orders` and each order of those branches only (another's:
  `SHOP_ORDER_NOT_FOUND`); `GET /shop/live` → `rooms: ["branch:…"]` (their orders, and their drivers with those
  deliveries); `POST /shop/products/{id}/stock` names one of its branches (`BRANCH_NOT_YOURS`).
- `POST /team/{id}/invite` → `{ employeeId, code, expiresAt, link { en, ar }, message { en, ar } }` (owner or manager);
  `DELETE /team/{id}/invite`. `PATCH /team/{id}/driver { isDriver, vehicle, plate, licenceNo, licenceExpiry, branches,
  available }` (a branch manager: its own drivers' details and availability, not `isDriver` or `branches`). Each
  member's `invite { status, sentAt, expiresAt, usedAt }` and `driver { …, licence: valid · expiring · expired }`.
- `GET /shop/orders/{id}/candidates`: each member's `driver { isDriver, available, servesBranch, vehicle, licence }`;
  the shop's drivers available for that branch first.
- `GET|PATCH /shop/stores/{key}` (the shop's profile), `POST|DELETE /shop/stores/{key}/logo` and `/cover`,
  `GET|PUT /shop/settings?store=` (its delivery settings): the owner or a manager, live at once.

Companies API, the Team app (`/staff`):

- `GET /staff/auth/join?code=` (who it's for, from which company) and `POST /staff/auth/join { code, password }`: the
  member's own password, their sign-in turned on, signed in (`signIn: false`: only the password, the web page's way).
  `INVITE_INVALID`.
- `GET /staff/me` → `driver` (null: not a driver); `POST /staff/availability { available }` (`NOT_A_DRIVER`).

The company dashboard: Users (six roles with what each does, a branch manager's branches), a member's page (the
invitation link with WhatsApp and the code; the driver's details), Shop (Shop profile with the logo and cover,
Delivery), the menu by role (a page the role doesn't open says so), and the invitation's page
(`/<lang>/company/join?code=…`).

## API: delivery 6 (done)

Dashboard API, Cleany's team:

- `POST /shop/stores { key, companyId | company, branch?, …the shop }`: `company` (the permission `shop.add`) adds a new
  company that only runs this shop, with the shop: `{ legalName, nameEn, nameAr?, crNumber?, city?, address?,
  contactName, contactTitle?, contactPhone, contactEmail, lang, message? }`. It's approved, its contact person is its
  owner (the welcome email with the link to set a password), and it's told in its bell (`shop_added`, also for a
  partner company). `branch`: the shop's first branch (the fields of `POST /shop/branches` without `store`).
  `EMAIL_IN_USE`, `CR_TAKEN`, `AREA_NOT_FOUND`, `PERMISSION_DENIED`. Each shop's `readiness.checks.annex`.
- `POST /companies/{id}/documents` (multipart `kind`: cr · trade · profile · license · other, `file`) and
  `DELETE /companies/{id}/documents/{docId}`: the team adds and removes a company's documents (`applications.manage`
  or `shop.add`).
- `GET /companies/{id}`: `company.offersServices`, `shops`, `annex { inForce, needed, draft }`, `agreement.update`,
  `can.sendUpdate`.
- The agreement for a company past its onboarding: `POST /companies/{id}/agreement` sends an updated one (the annex
  for a shop added later, or new terms) when `can.sendUpdate`; the company's status stays and the agreement in force
  stays until the team verifies the new one (`/agreement/review`, `/verify`, `/corrections` work the same).
  `/agreement/verify` of a company that only runs a shop ends its onboarding (`active`).

Companies API:

- `GET /me` → `company.offersServices` (false: only a shop; `user.can.bookings` false; `visible` once one of its shops
  is live).
- `GET /agreement` → `agreement.update` and `document.annex`; `POST /agreement/sign` signs an updated agreement the
  same way (its status stays).
- `GET /application` → `info`: what a company that only runs a shop reads once its agreement is verified.

The main dashboard: Shops → Add shop with "A new company" (its details, the CR certificate and the trade licence, the
first branch), the company's page (a "Shop only" badge, no Profile or Services tabs, the annex in force or needed,
"Send an updated agreement", the draft's warning, adding and removing documents), the agreement's text with the annex,
the timeline's shop added and updated agreement. The company dashboard: the menu and pages without the services for a
shop-only company, Getting started (the agreement, the wallet, Cleany's activation, the shop live), and the updated
agreement to sign.

## API: delivery 7, part 1: returns and refunds (done)

App API, the customer:

- An order (`GET /shop/orders`, `/shop/orders/{id}`): `returns { state (none · requested · partial · returned), label,
  canAsk, until, days, why, whyText, open, refunded }` and `can.return`; with its items, each one's `returnable` and
  `returns.list`. `history` has kind `return` (its step in `status`, in words in `label`).
- `GET /shop/returns/reasons` (the form's choices in the app's language); `POST /shop/orders/{id}/returns`
  (multipart: `reason`, `note`, `items` as JSON `[{ productId, qty }]`, 1–4 `photos`; JSON without photos for a
  missing item): `RETURN_NOT_DELIVERED`, `RETURN_NOT_PAID`, `RETURNS_OFF`, `RETURN_TOO_LATE`, `RETURN_OPEN`,
  `RETURN_NOTHING_LEFT`, `RETURN_ITEMS`, `RETURN_PHOTO_REQUIRED`.
- `GET /shop/returns` (`tab` open · done, `orderId`), `GET /shop/returns/{id}` (items, photos, the decisions, the
  driver while it's collected, `history`, `can { cancel, escalate }`), `POST /shop/returns/{id}/escalate { note? }`
  (within 3 days of the shop's rejection: `ESCALATE_TOO_LATE`), `POST /shop/returns/{id}/cancel` (until a driver is
  collecting it), `GET /shop/returns/{id}/files/{fileId}`.
- The customer's notices: `shop_return_accepted`, `shop_return_rejected`, `shop_return_decided` (Cleany's),
  `shop_return_failed`, `shop_return_refunded` (`data`: `shopReturnId`, `shopOrderId`, `ref`, `order`; the screen:
  the order).

Companies API, the shop (the area of the shop's orders: owners, managers, branch managers and orders logins; a login
kept to some branches sees those branches' returns):

- `GET /shop/returns` (`tab` new · accepted · escalated · done, `q`, `store`, `branch`) with `counts`;
  `GET /shop/returns/{id}`; `POST …/accept { restock? }`; `POST …/reject { reason }`; `GET …/candidates`;
  `POST …/assign { staffId, restock? }`; `POST …/refunded { restock? }` (the shop gave the money back itself);
  `GET …/files/{fileId}`. `restock`: the products that go back in stock when it's refunded. An order's `returns`
  (the list: `state`, `open`, `refunded`; one order: with `list`).
- The company's notices: `shop_return_new`, `shop_return_escalated`, `shop_return_decided`, `shop_return_cancelled`,
  `shop_return_failed`.
- The Team app, the driver: `GET /staff/returns` (`tab` active · past), `GET /staff/returns/{id}` (`collectItems`
  false for a missing item: just the money), `POST …/done` (collected and the money given: refunded),
  `POST …/failed { reason, note? }` (back to the shop), `GET …/files/{fileId}`; their notices `return_assigned`,
  `return_removed`, `return_cancelled`.
- `GET` and `PUT /shop/settings`: `returnDays` (0 to 30; left out of a save: kept as it is).

Dashboard API, Cleany's team (`shopOrders.manage`): `GET /shop/returns` (`tab` escalated · open · done · all,
`store`, `q`), `GET /shop/returns/{id}`, `POST /shop/returns/{id}/decide { decision: accept | reject, note }` (final;
a note is needed to reject), `GET …/files/{fileId}`; an order's `returns` and the list's `returnState`;
`returnDays` in a shop's settings.

The dashboards: Shop orders → Returns, in the company dashboard (New, To collect, With Cleany, Done: accept with what
goes back in stock, reject with the reason, give it to a driver, mark it refunded) and in the main dashboard (To
decide, With the shops, Done, All: Cleany's decision); an order's returns in its dialog; the days to ask for a return
in Delivery (both).

## API: delivery 7, part 2: documents that expire (done)

The rules: `@cleany/rules/documents` (which documents, their states, the reminders, the notices in English and
Arabic); the shared steps: `@cleany/server/documents`. Migration 042: `company_documents` (a document's date and
review, by its file: `approved` in force, `pending` a renewal waiting, `rejected` with its note, `replaced`) and
`expiry_reminders` (each stage sent once a date). A renewal's file is `renew_cr` / `renew_trade` until it's approved,
then the document in force (`doc_cr` / `doc_trade`). A date is the last valid day: `expiry` is `missing`, `expired`
(the day has passed), `expiring` (within 30 days, the day itself included) or `valid`; `daysLeft` is 0 on the day.

Companies API (owners and managers):

- `GET /documents`: `documents` (every document in force, the CR certificate and the trade licence with `expiresOn`,
  `expiry`, `daysLeft`) and `expiring` (`cr` and `trade`: `current`, `renewal` pending or rejected with its `note`,
  `can { renew, addDate }`).
- `POST /documents/renew` (multipart `kind`, `file`, `expiresOn` after today): the renewal waits for Cleany's team (one
  sent before it is replaced). `PUT /documents/{id}/expiry { expiresOn }`: the missing date, once. Codes:
  `EXPIRY_REQUIRED`, `EXPIRY_INVALID`, `EXPIRY_PAST`, `EXPIRY_TOO_FAR`, `EXPIRY_SET`, `APPLYING`.
- `POST /apply/documents` takes `expiresOn` too (optional); the application's documents carry it.
- The company's notices: `document_expiring`, `document_expired` (the date came after the day), `document_renewed`,
  `document_rejected` (the note quoted), `driver_licence_expiring`, `driver_licence_expired` (`data.staffId`).
- Deliveries and return pickups: `candidates` carry `assignable` (false for a driver whose licence has expired, listed
  last); `assign` answers `LICENCE_EXPIRED` (`details.expiredOn`).

Dashboard API: `GET /partners/documents` (`tab` review · expiring · expired · missing, `kind`, `q`, with `counts`;
`companies.view`), `POST /companies/{id}/documents/{docId}/review { decision: approve | reject, note?, expiresOn? }`
and `PUT /companies/{id}/documents/{docId}/expiry { expiresOn | null }` (applications.manage, companies.manage or
shop.add); `POST /companies/{id}/documents` needs `expiresOn` for the CR certificate and the trade licence; a company's
page has `expiring`; `GET /partners/counts` → `documents` (the renewals to review). The job `expiry-reminders`, every
hour: the documents and the drivers' licences, each stage once (none while a renewal waits), in the bell and by email.

The dashboards: Partners → Documents (Renewals to review, Expiring, Expired, Date missing; review, add or change a
date) with its badge; the company page's documents with their dates and the renewal to review; Add shop with a new
company and the company page ask the date of a CR certificate or trade licence; the company's Documents & agreement
(each one's date, Send the renewed one, Add its date, the renewal waiting or turned down); the drivers' lists grey out
an expired licence; the bell opens Documents & agreement (a document) or Team (a driver's licence).

## API: delivery 7, part 3: the shop's reports (done)

The numbers: `@cleany/server/shop-reports` (the queries, shared by both APIs) and `@cleany/rules/shop-reports` (what
each number means, the status groups, the payment methods, the files' words in English and Arabic); the files:
`@cleany/server/shop-report-files` (the Excel workbook, written by `@cleany/server/xlsx` with no library, and the PDF,
printed by the server's browser like the agreements: `PDF_BROWSER`, else `PDF_UNAVAILABLE`).

The period: `from`, `to` (Qatar days, this month so far by default, up to 400 days), against the period before of the
same length; by day up to 62 days, else by month. Filters: `store`, `branch`, `method` (cash · card_on_delivery ·
online), `driver`. What counts where (also in each report's `definitions`):

| Number | How it's counted |
| --- | --- |
| Orders placed | Placed in the period, whatever happened since, by their status today (new · preparing · ready for pickup · out for delivery · delivered · cancelled or rejected; and how many were returned, some or all) |
| Gross sales | The products of the orders delivered in the period, at their price before any offer (no delivery fees) |
| Discounts | What offers took off those products: a lower price, and the units free with Buy X, get Y free (orders placed from 23 November 2026 on) |
| Returns | The products refunded in the period, at the price paid (returns marked refunded on a day of the period) |
| Net sales | Gross sales − discounts − returns |
| Delivery fees | Of the orders delivered in the period, less the ones refunded with a whole order's return in the period |
| Collected / Still owed | The orders delivered in the period whose money was taken (cash, card at the door, online) / not yet |
| Cleany's fees | Charged on the orders accepted in the period, less the ones given back in it (cancelled orders, returns); Cleany's own shop pays none |
| What the shop keeps | Net sales + delivery fees − Cleany's fees, before the shop's own costs (not the cash received) |

Companies API (owners, managers, accounts: the `reports` area; a company that runs a shop): `GET /shop/reports` (the
cards `now` and `before`, `orders.byStatus`, `returns`, `cleany`, `timeline`, `byMethod` with `cardNote` until card
payments are on, `products { top, fewest, returned }`, `categories`, `branches` with the average minutes from placed to
delivered, `drivers` (deliveries, the cash they took, failed deliveries, returns collected and refunds paid),
`lowStock` (now; a branch's stock with `branch`), `options` (the filters' choices), `definitions`);
`GET /shop/reports/orders` (`status`, `page`, `pageSize`: each order's dates, shop, branch, driver, payment, items,
products, discount, delivery fee, total, Cleany's fee net of any given back, refunded); `GET /shop/reports/file?format=
xlsx|pdf&lang` (the login's language by default). Another company's shop: `STORE_NOT_FOUND`.

Dashboard API (`reports.view`): the same three under `/shop/reports`, every shop or one (`store`), and `shops` (a row
per shop) without `store`.

The files: Excel sheets Summary, By day (or By month), Orders (every order, up to 10,000), Products, Categories,
Branches, Drivers, Returns, Low stock, Shops (Cleany's team, every shop), How each number is counted; Arabic sheets
read right to left. The PDF: the numbers, orders by status and by payment, returns and fees, low stock, the best and
fewest sold, the shops, branches and drivers, how each number is counted. Named
`cleany-shop-report-<shop or all>-<from>-to-<to>`.

The dashboards: Cleany Shop → Shop reports (Cleany's team) and Shop reports (a shop's company): the filters, the
numbers with their change (each one's meaning on hover), orders and sales by day or month, orders by status, payments,
returns and fees, categories, products (best sellers, fewest sold, most returned), the shops (Cleany's team), branches,
drivers, low stock, every order a page at a time, how each number is counted, and the Excel and PDF buttons.

## API: delivery 7, part 4: the change log (done)

Writing: `@cleany/server/change-log`: `snapshot` (a product, category, subcategory, branch, shop, its delivery
settings, a login or a team member as people read them: names, not ids), `diffSnapshots` (the fields that differ;
something added: the fields it has), `logChange` (writes an entry; never throws; an edit that changed nothing isn't
written) and `changeOwner` (the company and shop a team's entry is about). The Companies API writes its logins'
changes: products (added, changed, removed, photos, imports: an entry per product and one for the file), stock (the
change, its reason, quantity, note and branch), categories, subcategories, branches, the shop's profile and delivery
settings, logins, team members, Team app sign-ins and invitations, drivers. The Dashboard API's audit log writes Cleany's
team's, the same way for the shop side. Never a password, token or code: a sign-in turned on says only that a new
password was set. The words: `@cleany/rules/change-log` (the areas, each action's and field's name in English and
Arabic, how a value reads: money, roles, units, reasons…).

Companies API (owners and managers: the `company` area): `GET /change-log?q&area&by&store&from&to&page&pageSize` →
`{ items, total, page, pageSize, pages, people }`, newest first. An item: `{ id, at, area, action, actionText,
entity { type, id, name }, store, by { type, id, name, label }, changes: [{ field, label, kind, before, after }] }`.
`area`: products · stock · categories · branches · shop · logins · team. `by` (the filter): a login's or team member's
id, or `cleany`; `people`: who appears in the log (the filter's choices). The company sees its own logins' and team
members' entries and Cleany's team's changes to its shops (`by.type` cleany, `label` "Cleany", no name; a search finds
them by "Cleany", never by the person's name).

Dashboard API (`companies.view`): `GET /companies/{id}/change-log` (the same, with the team member's name).
`GET /audit-log` adds `actor` (team · companies) and `companyId`, and each row's `actor`, `company` and `store`;
`GET /audit-log/actions` adds `companies` (the Company filter's choices).

The dashboards: Change log (a company's owner and managers: search; area, who, from and to; a day at a time, each field
before → after), Partners → a company → Change log, and System → Audit log's Who and Company filters (the companies'
entries with their company).

## API: delivery 7, part 5: Buy X, get Y free (done)

The rules: `@cleany/rules/shop` (`offerOn` by the Qatar day, `freeUnits`: every buy + get units, get are free, and in a
set begun past its buy units those past them; `addFree`: how many more come free now; `lineAmount`; `cartTotals` with
the free units in the discount; `buyGetText`) and `@cleany/rules/returns` (`returnShare`: what returned units cost, the
line's total shared among its units so its returns never come to more than it cost).

The Companies API and the Dashboard API: a product's `offer { buy, get, from?, to? }` on `POST /shop/products` and
`PATCH /shop/products/{id}` (`null` takes it off); one offer at a time (`VALIDATION_ERROR` for both at once; each ends
the other; an import's `was_price` ends it); products show `offer { buy, get, from, to, on, text }`; the change log
records it. Orders' items have `free` and `offer` on both APIs and in the Team app's deliveries.

The App API: products' `offer { buy, get, until, label }` (on today; each size its own); the cart's and quote's lines
`free`, `addFree` and `total`, the free units in `discount`; checkout keeps the offer on the order's items
(`free_qty`); the customer's order and the receipt show them; returns give back what the units cost.

The dashboards: the product form's Buy X, get Y free (on or off, X and Y, from and to, how it reads; the price before
the offer off while it's on), a badge in the product lists (greyed out when it isn't on today), "2 free" on order lines.

## API: delivery 8, part 1: card payments, ready for the gateway (done)

The gateway's connector (`@cleany/server/payments`): make a payment page, check a payment's result, refund, read the
gateway's notices. `PAYMENTS` in the three APIs: `off` (the default: the app offers cash only) or `test` (the
stand-in, test servers only: a production build needs `PAYMENTS_TEST_SERVER=yes` too); the real gateway comes as its
own value. The payment steps: `newPayment` (a new page; the order's earlier ones stop counting), `paymentResult` (paid
or failed; sent twice: as it was), `runRefunds` (sends the refunds waiting; never throws), `cancelUnpaid` (the job).

The App API: `values.shopPaymentMethods`'s online is `available` with the gateway. `POST /shop/orders` with
`payMethod: "online"` (and `returnUrl`, the app's link the page sends back to): the order `placed`, `payment.status`
pending, `payment.url` (the page), `payment.payBy`, `can.pay`; no "Order placed" and no shop notice until it's paid.
`POST /shop/orders/{id}/pay` makes a new page (`ONLINE_PAYMENT_OFF` · `NOT_PENDING` · `PAY_EXPIRED`). The order's
`payment.txn` (the payment's reference) and `payment.refundedToCard`. The stand-in's page:
`GET|POST /shop/payments/test/{id}` (a signed link; Pay, Fail, Let the 15 minutes pass); the gateway's notices:
`POST /shop/payments/notify/{provider}`.

The Companies API and the Dashboard API: an order waiting for its card payment, or cancelled before it was paid, isn't
listed, counted, opened (`SHOP_ORDER_NOT_FOUND`) or in the reports; the order's page has `card { provider, ref,
amount, paidAt, refunded, refunds[] }`. Rejecting or cancelling a paid order, and marking a card return refunded (the
shop, or the driver's Done), refund the card at once. The job `shop-unpaid-orders` (every minute, `JOBS=on`, in the
Dashboard API) cancels the orders not paid in time and sends again the refunds the gateway refused.

The dashboards: the card payment's reference and what was refunded to the card (or is being refunded) on the order's
payment, and the return's refund confirmation says the money goes back to the card.

Outside Cleany Mart (agreed 24 November): Cleany's general reports count a card order once it's paid (one never paid
isn't placed or cancelled there), and the customer's Payments list (`GET /payments`) shows a card order's payment
reference (`txn`) and when it was paid.

## API: delivery 8, part 2, step 2a: the shops' card money in their wallets (done)

`@cleany/server/settlement`: `creditCardSale` (a partner shop's card order delivered: an `order_payment` of its total
into the company's main wallet, `method` online, `payable_at` = delivered + the company's `settlement_days`; Cleany's
own shop left out), `debitCardReturn` (a return refunded to the card: a `refund` of that payment, out of the same
wallet) and `cardSettlement` (a company's figures). The Companies API's `GET /wallets` and the Dashboard API's company
page (`wallets.cards`) give `cards { payableNow, due, coming, nextAt, paidOut, orders }` (null: no card sale yet):
`payableNow` is the card money past its date, less its returns and the payouts so far, and never more than the main
wallet's balance. Both wallet histories give each row's `payableAt` (a card sale's; null for others).

The dashboards: the company's Wallet page has a Card sales panel (payable now, coming with the next date, paid out);
the team's company Wallet tab shows the same; the history says when each card sale is payable.

## API: delivery 8, part 2, step 2b: payouts (done)

The Dashboard API's `GET /payouts` (wallets.view): every company with a shop's card money, owed now first, each with
`cards` (as on its Wallet page), `shops`, `bank` (the bank account in its agreement in force, or null) and
`lastPayout`; `recent` (the last 20 payouts) and `totals { payableNow, coming, owed }`. `POST /payouts { companyId,
amount, reference, paidOn?, note? }` (wallets.manage): Cleany paid the company by bank transfer; the company's row is
locked first, the amount must be at most `payableNow` (`PAYOUT_TOO_MUCH`; `NOTHING_TO_PAY`; `INVALID_DATE` for a day
after today), and it becomes a `payout` row in the main wallet (method bank_transfer, the bank's `reference`,
`paid_on`). The company gets a wallet notice ("payout_sent": the dashboard's bell, and an email, never the Team app's),
its timeline a "Payout sent" event, and Cleany's audit log a "payout.sent" entry. Both wallet histories give a
payout's `paidOn`; every receipt shows a shop order's line, a card sale's payable day and a payout's day.

The dashboard: Partners → Wallets has two tabs, Bank transfers and Payouts (with the number of shops owed now): what's
owed now and coming, each shop's company with its bank account and last payout, Record payout (the bank details, the
amount up to what's owed, the day, the bank's reference, a note), and the recent payouts.

## API: after delivery 8, part 1: the shop's overview (done)

The Companies API's `GET /shop/overview` (every login of a company that runs a shop; `NO_SHOP` otherwise): the company
home's shop section, each part only for the roles that open it (null otherwise; a login kept to some branches counts
those branches' orders, returns and drivers):

- `needs` (shop orders): `orders { new, noDriver, failed, out }` (to accept or reject; ready for pickup with no driver;
  back at the shop after a failed delivery; on the way) and `returns { decide, collect, withCleany }` (to accept or
  reject; accepted with no driver yet; with Cleany).
- `stock` (products and stock): `{ low, out, waiting, turnedDown }`, as Products & stock counts them (Cleany's own
  company: none, its shop is kept in Cleany's dashboard).
- `numbers` (reports): `today` against yesterday and `month` (this month so far) against the same number of days before
  it, each with `cards` (`now`, `before`) counted as in `GET /shop/reports` (`definitions`), and `days`: the last 30
  days (orders placed and delivered, sales, refunds). Shared with the report: `shopReportNumbers` in
  `@cleany/server/shop-reports`.
- `cards` (the wallet): `{ payableNow, coming, nextAt }`, as on the Wallet page (null: no card money yet).
- `alerts`: `shops` (out of the app: `setup` with what's `missing`, `suspended` or `closed` with Cleany's `reason`, or
  `active` while the company isn't), `documents` (owners and managers: the CR certificate and trade licence expired,
  ending within 30 days, without a date, or a renewal turned down) and `drivers` (licences expired or ending within 30
  days).

The company dashboard: the Overview of a partner that runs a shop has its shop's section under the tiles: Needs you
now, To look at, Stock and Card payments (each line opening Shop orders on the right tab, Products & stock on the right
filter, Documents & agreement, Team or the Wallet), then Today and This month (the report's numbers with their meaning
on hover and the change against the period before) and the last 30 days (sales or orders placed). Shop orders open on
`?tab=` (and `&returns=` for the returns' tab), Products & stock on `?stock=`. Companies without a shop see the page as
before.

## API: after delivery 8, part 2: the reports' additions (done)

Both APIs' `GET /shop/reports` (and `/orders`, `/file`) take `product`, `category` (their ids) and `employee` (a login
of the shop's company; its orders: the ones it accepted or rejected). With a product or a category, `byLine` is true:
the money is its lines (gross, discounts, returns and net sales, the timeline's sales and refunds, `byMethod`'s amount,
the products, categories and branches) and the orders are the ones that include it; what's only counted per order is
null: the cards `deliveryFees`, `collected`, `owed`, `cleanyFees`, `keeps`, `byMethod`'s `collected` and `owed`,
`returns.deliveryFees` and `refunded`, `cleany`, the drivers' `cash` and `refunds`, the shops' `refunds` and
`cleanyFees` (Cleany's team). New parts:

- `employees`: each login of the shops' companies who did something in the period on the report's orders: `accepted`
  (with `minutesToAccept`, the average from placed), `rejected`, `ready`, `drivers` (given a driver), `collected` (cash
  recorded at the shop), `returnsDecided`, `refundsMarked`, `stockChanges` (by shop, branch, product and category).
- `payments` (null with a product or a category): card payments online in the period, each `{ count, amount }`: `paid`,
  `failed`, `waiting` (a payment page not finished), `unpaidOrders` (cancelled before their payment: the shop never
  saw them), `refunded` and `refundsWaiting` (refunds to the card). Card brands come with the gateway.
- `cardMoney` (null without a partner company's shop; Cleany's own shop keeps its money): for whole companies whatever
  the other filters (a shop narrows it to its company): `sales` (card sales into the wallets), `returns` (refunded to
  the card), `payouts` in the period, and now `payableNow`, `coming`, `nextAt`.
- `notes` (how these are counted, in English and Arabic); `options.products` (up to 500), `categories`, `employees`.

The files: Excel's Summary adds the card payments and card money, a new Employees sheet, the new filters and notes;
the PDF adds Employees, Card payments and Card money. The dashboards' Shop reports (both): the Category, Product and
Employee filters, "—" with "Counted per order" on the cards a product or category leaves out, Card payments (once
they're on), Card money, and Employees (a name sets the Employee filter).

## API: after delivery 8, part 3: delay alerts (done)

An order is **running late** once it's 10 minutes (`SHOP_LATE_AFTER_MINUTES`) past the latest time its customer was
given and isn't delivered or cancelled yet, whichever step it's at: a delivery now's arrival time ends at `placed +
eta.max`, a window (or a standard delivery's) at its window's end in Qatar (w10: 2 PM, w14: 6 PM, w18: 9 PM). An order
coming with a visit follows the visit and is never late. The rule is in `@cleany/rules/shop` (`shopOrderDue`,
`shopOrderLate`) and its SQL twin in `@cleany/server/shop` (`ORDER_DUE_SQL`, `SHOP_LATE_SQL`).

- The job **shop-late-orders** (every 5 minutes, Dashboard API; `alertLateOrders`) tells every order that has just
  started running late, once (`shop_orders.late_at`, migration 049): its customer gets `shop_late` ("sorry for the
  wait": the new arrival time with the driver's name once it's on its way, from the driver's position when there is
  one; else "the shop is still getting it ready"), and its shop's company gets `shop_late` in its bell and the Team app
  (how late, and where it is: waiting to be accepted, being prepared, ready for pickup waiting for its driver or with
  no driver, picked up, on the way). An order already a day late (the jobs were off) is only marked, nobody told; the
  migration marks the ones already late when it runs.
- Every order (both APIs) has `late`: `{ minutes, toldAt }` (null: not late). The Companies API's Shop orders take
  `tab=late` (the most late first; `counts.late`), and the overview's `needs.orders.late` counts them.

The company dashboard: Shop orders has a Running late tab and "25 min late" on each late row; the Overview's Needs you
now starts with the orders running late (opening that tab). Cleany's dashboard: "25 min late" on the Shop orders rows.

## API: after delivery 8, part 4: a delivery without its photo (done)

The requirements' 10B.2: when photography can't be completed, a delivery exception with an authorised review and a
logged decision, never delivered by itself. The rules: `@cleany/rules/shop` (`NO_PHOTO_REASONS` with their words,
`deliverySteps`' `askNoPhoto` and `needsPhoto`, the driver's notices); the steps: `@cleany/server/shop-no-photo`
(`askNoPhoto`, `decideNoPhoto`, `noPhotoRequest`) and the delivered step in `@cleany/server/shop`, which takes an
approval of the order's current attempt (its driver, its `fail_count`) in place of the photo.

- The Team app (the driver, once it's picked up and no photo is up): `POST /staff/deliveries/{id}/no-photo { reason:
  camera · upload · customer · other, note }` (`other` needs a note). The delivery has `can.askNoPhoto`,
  `noPhotoReasons` and `photoException` (this attempt's request: `status`, `reason`, `reasonText`, `note`, `decidedBy`,
  `decisionNote`); approved, `can.needsPhoto` is false. `PHOTO_TAKEN`: the photo is up already. The driver's notices:
  `delivery_no_photo_approved`, `delivery_no_photo_refused` (with why).
- The shop (the shop orders' logins; a branch login: its branches'): `shop_no_photo` in its bell and the Team app;
  `POST /shop/orders/{id}/no-photo { decision: approve · refuse, note }` (a note to refuse) while `can.decideNoPhoto`;
  each order's `noPhoto` in the lists and `photoException` on its page; the overview's `needs.orders.noPhoto`.
  `NO_PHOTO_NOT_ASKED`: nothing waits.
- Cleany's team (`shopOrders.manage`): the Dashboard API's `POST /shop/orders/{id}/no-photo` the same way (in the audit
  log), each order's `noPhoto`, `photoException` and `canDecideNoPhoto`.
- A photo sent meanwhile, a failed delivery or a cancelled order withdraws a request still waiting; an approval counts
  for its attempt only (after a failed delivery, the next one needs the photo or a new approval).

The dashboards: the order's dialog shows the request (who, why, the driver's words) with Approve and Refuse (why, for
the driver), then who decided and the note, and "Delivered without the photo" once it is; "No photo" on its row; the
timeline's steps; the company's Overview has a line for the requests waiting (opening On the way), and its bell opens
that tab (and the Running late tab for a late order).

## API: after delivery 8, part 5: complaints about a shop order (done)

A customer's support request (Help & Support) can be about one of their shop orders: Cleany's team answers it in
Support requests as any other, and the company that runs the order's shop is told and reads it on the order, read-only
(the customer's words and photos, and the conversation with Cleany; never the team's internal notes). The shared code:
`@cleany/server/shop-complaints` (`noticeShopComplaint`, `complaintStates`, `orderComplaints`); the type in
`@cleany/rules/support` (`shop_order`, `aboutShopOrder`).

- The App API: `POST /support-requests` takes `shopOrderId` (needed with the type `shop_order`; one of the customer's
  orders the shop sees; not with a booking: `SHOP_ORDER_NOT_FOUND`, `VALIDATION_ERROR`); each request has `shopOrder`.
- The Companies API (the shop orders' logins; a branch login: its branches'): `shop_complaint` in the bell and the Team
  app; the order's `complaints` (newest first: `ref`, `type`, `status`, `resolution`, `description`, `photos`,
  `messages`), each row's `complaint` (open · in_review · resolved), and the photos:
  `GET /shop/orders/{id}/complaints/{requestId}/photos/{photoId}`.
- The Dashboard API: each support request's `shopOrder`; the search finds the order's reference.

The dashboards: the company's order dialog shows its complaints (the type, status and resolution, the customer's words
and photos, the conversation) and its row says "Complaint open"; the bell's `shop_complaint` opens that order. Cleany's
team's Support requests show the shop order (with "the shop reads this request on the order") and filter by "A shop
order".

## API: after delivery 8, part 6: the shop's notices by email (done)

Which and to whom: `@cleany/rules/shop-emails` (`SHOP_EMAIL_KINDS`, the role area each needs, `shopEmailKinds`, the page
each opens); the email: `@cleany/server/shop-emails` (who gets it, in the login's language only). The Dashboard API's job
**shop-emails** (every minute, and at once when a company notice comes, like the Team app's pushes) emails each shop
notice waiting (`company_notices.email_status`, migration 052) to its company's active logins whose role covers it and
who didn't turn it off, then marks it (sent · none · failed; the other kinds skipped):

| Notice | Who (the role's area) | The button opens |
| --- | --- | --- |
| `shop_new` | the shop orders' logins: owner, manager, branch manager, orders | the order (New) |
| `shop_cancelled` | the same | the order (Done) |
| `shop_late` | the same | the order (Running late) |
| `shop_complaint` | the same | the order |
| `shop_return_new` | the same | Returns (New) |
| `shop_low_stock` | products and stock: owner, manager, branch manager, products (a partner's shop) | Products & stock (Low or Out) |

A login kept to some branches gets its branches' only: an order's branch, or the branch whose stock change made the
product low (the notice's `data.branchId`). The Companies API: `GET /me/emails` (the login's kinds, each on or off, and
the address) and `PATCH /me/emails { key, enabled }` (`NOT_ALLOWED` for a kind its role doesn't get); every login may
call them. The company dashboard: Email notices (Account): the login's kinds by group (Shop orders, Products & stock),
each with a switch.

## API: after delivery 8, part 7: extra preparation time for large orders (done)

The rule: `@cleany/rules/shop` (`largeOrderMinutes`: a basket of so many units adds the branch's extra minutes;
`largeOrderText`, the customer's line in English and Arabic); a branch's `largeOrder` in `@cleany/server/mart` (its
answer, checks, adding and changing; the customer's branch, `Serving.largeOrder`).

- The Companies API and the Dashboard API: each branch has `largeOrder { fromItems, extraMinutes }` (null: none), set
  with `POST /shop/branches` and `PATCH /shop/branches/{id}` (`{ fromItems: 2–1000, extraMinutes: 5–240 }` or null;
  `VALIDATION_ERROR` otherwise); the change log records it (Large orders: from, more minutes).
- The App API: with the address, the cart and the quote add the extra minutes to `eta` and give `largeOrder { fromItems,
  extraMinutes, text }` when the basket's units reach the branch's rule; `GET /shop/delivery` does the same in `now`
  for the caller's basket of that shop; checkout's delivery now keeps the longer `eta` on the order. The shops list's
  `eta` and the delivery windows don't change.

The dashboards' branch form (both): "Large orders take longer to get ready", from (items) and more minutes, and the
branch's line in the list ("large orders from 20 items: +15 min").

## API: after delivery 8, part 8: the trade licence's number (done)

The rule: `@cleany/rules/documents` (`documentHasNumber`: the trade licence only; `LICENCE_NUMBER`: up to 40 letters,
digits, spaces and `- / .`, starting with a letter or digit); `@cleany/server/documents` (`checkLicenceNumber`: the
spaces trimmed and joined; `documentNumbers`, `setLicenceNumber`). Codes: `NUMBER_REQUIRED`, `NUMBER_INVALID`,
`NUMBER_NOT_TAKEN` (the CR certificate: its number is the company's CR number), `NUMBER_SET`.

- The Companies API (owners and managers): `GET /documents` gives each document's `number` (the trade licence's; null:
  not given, or another kind), `expiring[].current.number` and `renewal.number`, and `can.addNumber` (the trade licence
  in force has none). `POST /documents/renew` takes `number` (optional: a trade licence's renewal without one keeps the
  number of the licence in force). `PUT /documents/{id}/number { number }`: the number of the trade licence in force
  that has none, once (`NUMBER_SET` after that: Cleany's team corrects it).
- The Dashboard API: `POST /companies/{id}/documents` takes `number` (a trade licence, optional);
  `POST /companies/{id}/documents/{docId}/review` takes `number` when approving (otherwise the renewal's, as the company
  sent it); `PUT /companies/{id}/documents/{docId}/number { number | null }` adds, corrects or clears the number of the
  trade licence in force (applications.manage, companies.manage or shop.add, as the date). The company page's documents
  and `expiring` carry `number`; `GET /partners/documents` gives `number` and its `q` finds it.
- Each change is on the company's timeline (`document_number_set`, with the number before) and in the audit log
  (`company.document_number`); the other document events carry the number (`document_added`, `document_renewal_sent`,
  a renewal's approval with `sentNumber` when the team corrected it).

The dashboards: the company's Documents & agreement (the number on the trade licence's card and in its list, Add its
number, the number in Send the renewed one, filled in from the licence in force); the company page's Documents (the
number, Add number or Change number with No number to clear it, the number when adding a trade licence); Partners →
Documents (each row's number, Add number or Change number, the number in the review dialog); Add shop with a new
company (the trade licence's number); the timeline's line.

## API: after delivery 8, part 9: a driver's photo (done)

`@cleany/server/team`: `setDriverPhoto`, `removeDriverPhoto` (the member's checks: `driverPhotoMember`), `staffPhotos`,
`staffPhotoFile`, and `photoOf` (a photo as the APIs give it: `{ url, updatedAt }`, `url` the API's own address with
`?v=` the photo's id, so a cached copy refreshes). The picture is turned the right way up and cropped square (512 × 512
WebP), kept private.

- The Companies API: `POST /team/{id}/driver/photo` (multipart `photo`, a JPG, PNG or WebP up to 10 MB; a driver's:
  `NOT_A_DRIVER`; `FILE_REQUIRED`, `FILE_TOO_LARGE`, `FILE_NOT_IMAGE`) and `DELETE /team/{id}/driver/photo`
  (`PICTURE_NOT_FOUND`) answer the member; `GET /team/{id}/driver/photo` gives it (`FILE_NOT_FOUND`). The logins that
  keep the drivers (the `drivers` area: owner, manager, branch manager, orders; a branch manager changes its own
  drivers' only, `BRANCH_NOT_YOURS`). The member's `driver.photo` (`GET /team`), each candidate's `driver.photo` (an
  order's and a return pickup's), and the shop order's `driver.photo` (the lists and the order).
- The Team app: `GET /staff/me` → `driver.photo` and `GET /staff/me/photo` (their own; they don't change it).
- The App API: the order's `driver.photo` (also on `/track`) only while the delivery is under way (picked up until
  delivered; not with a visit), as the driver's phone; `GET /shop/orders/{id}/driver-photo` (the customer's token;
  `FILE_NOT_FOUND` before or after).
- The change log: `staff.photo` (Changed a driver's photo, with the file's name) and `staff.photo_remove`.

The company dashboard: the driver's page (Team → the member, Driver: the photo with Add photo or Change photo and
Remove photo, sent at once); Shop orders: the driver's photo by its name on the order, and the chosen driver's photo
beside Give it (an order's and a return pickup's).

## API: after delivery 8: the customer's tracking map and the driver's vehicle (the mobile team's list of 25 November, done)

The rule: `@cleany/rules/shop` `shopOrderPromise` (the arrival given at checkout, kept on the order: a delivery now's
range from when it was placed, or its window on its day; null with a visit), whose `max` is `shopOrderDue` (running late
counts from it, as before). The order's query (`SHOP_ORDER_SELECT`) adds the branch's pin and the driver's vehicle and
plate.

- The App API, on the order (the list and one order) and `GET /shop/orders/{id}/track`: `destination { lat, lng }`
  (the address's pin; null without one), `branch { name, lat, lng }` (the branch it comes from, with its pin),
  `etaOriginal { min, max }` (the promise above, as times; "Originally …" next to `live.eta`) and the driver's `plate`
  and `vehicle { key, name }` (car · van · motorbike · bicycle, in the request's language), as its company set them on
  the driver, only while the delivery is under way, like the phone and photo (C172, C173, C174).
- The sample data (`006_app_testing_demo.sql`): Cleany's E1003 Ana (a car) and E1004 Rahul (a van) are drivers, set
  once (P57).

## Test data (the handover, done 25 November)

Every step of Cleany Mart to try on the test server (and locally): `npm run db:seed:mart`, after the sample data
(`npm run db:seed:demo`); on the test server with `NODE_ENV=production` (deploy/hostinger README, Staging, step 4).
The file: `database/seeds/mart-test/001_mart_test.sql` (its ids start `5a1d0000-0000-4000-83`). It isn't part of the
sample data, so the CI tests never see it. `database/scripts/db.mjs` refuses sample and test data with
`NODE_ENV=production` on any database but the test server's (`cleany_staging`, as `deploy-staging.sh` checks); before,
`db:seed:demo` refused it there too, though the staging steps asked for it.

Run again, it starts its own data over: the test orders, returns, card money, complaint and notices come back with
fresh dates and the same order numbers, whatever was done with them (what the testers added to them goes: returns,
photos, wallet rows, notices); the test products' stock, every account's password below (`cleany123`) and the two
companies' documents go back too. What the testers made themselves (orders, accounts, products) stays.

| | |
| --- | --- |
| Shops | Sidra Mart (sample data) gets a second branch, Al Wakrah (radius 12 km; 20 items or more: 15 minutes more). Najma Home Services runs a second live shop, **Najma Store** (Al Waab, 12%, window deliveries only, QAR 10 fee, free over QAR 80; its products reviewed by Cleany first). Neither company has signed the Cleany Mart annex and neither shop has a logo: both stay live, but one taken off the app needs the two before it can be made active again (the updated agreement is a step to try). |
| Logins | Sidra's six roles: `ops@sidra.qa` (owner) and `desk@sidra.qa` (manager) from the sample data, `branch@sidra.qa` (Khalid, branch manager of Al Wakrah), `products@sidra.qa`, `orders@sidra.qa`, `accounts@sidra.qa`; Najma: `ops@najma.qa` (owner). |
| Drivers | `E1001` Maria and `E1002` Joy (Sidra, sample data), `E1101` Yusuf (Sidra, Al Wakrah; his licence expires in 12 days), `E1102` Ibrahim (Najma); Cleany Shop's `E1003` Ana and `E1004` Rahul (sample data). |
| Customers | `demo@cleany.qa` (Mariam, sample data), `demo2@cleany.qa` / +974 5512 3461 (Noor, Al Wakrah), `demo3@cleany.qa` / +974 5512 3462 (Ahmed, Al Waab). |
| Products | Floor Cleaner in three sizes (1 L, 2 L, 5 L), Glass Cleaner on Buy 2 get 1 free (for two weeks), Microfibre Cloths running low, Oven Degreaser out of stock (a safety warning, its SDS, at most 3 an order), Bleach hidden by Cleany; Najma Store: Grout Cleaning Gel waiting for Cleany's review, Drain Unblocker turned down. Each branch's stock goes back to the same numbers every run. |
| Orders | Sidra Mart (Al Sadd): new · preparing (card on delivery) · ready with no driver · Maria's to pick up · on the way with Joy, at the door, asking to deliver without the photo (her positions on the map) · on the way with Maria and late · failed (no answer), back at the shop · delivered yesterday, cash collected, with a complaint · paid by card two days ago · rejected by the shop · cancelled by the customer · four delivered, each with a return (below) · two older card sales. Al Wakrah: new · Yusuf's to pick up (card on delivery) · delivered with the cash not collected. Najma Store: new · delivered by Ibrahim. Open ones go out in the next delivery windows, so they stay on time until then; the "now" ones run late within the hour. |
| Returns | New (damaged, with a photo) · accepted, Maria collects it · rejected by Sidra and taken to Cleany (Cleany's team decides) · collected and refunded by Joy, Cleany's fee on it back in Sidra's wallet. |
| Money | Cleany's fee on every accepted order (from the companies' main wallets; Najma gets a QAR 200 top-up first). Sidra's card sales: one payable in 12 days, one owed now (QAR 89: Payouts), one paid out three days ago (FT-26-120417). |
| Documents | Sidra's CR certificate expires in 20 days; its trade licence (TL-48213) in 12, the renewed one waiting for Cleany's review; Najma's trade licence has no date yet. |
| Complaint | Mariam's about yesterday's order (wet toilet rolls), in review, with Cleany's first reply. |
| Notices | Unread for both companies (new orders, the failed delivery, the request without a photo, a new return, the complaint, the cash not collected, running low, Najma's product turned down), the drivers (a delivery each, Maria's return pickup) and the customers. The Dashboard API's jobs add the rest as on the live site: the two late orders' alerts (within 5 minutes) and the CR's and Yusuf's licence reminders (within the hour). |

The two made-up pictures (a parcel at a door, a leaking bottle) are in `database/seed-media-private/demo`, copied to
the private files folder with the sample data.

## For the app team

- The Mart page from `GET /shop/mart`; a shop's page from `GET /shop?store=…` (its categories, then subcategories,
  then products). Send where the customer is on every Mart call (`addressId`, or `lat` & `lng`): the shops nearest
  first with their branch, distance, arrival time and fee, and the branch's stock.
- Delivery 3: the cart's Discount line from `discount`, the delivery fee struck through from `feeBefore` when `fee` is
  0, and the ? sheet ("based on your location and how far you are from the store"). When the address changes, read
  `GET /shop/cart?addressId=…`: `deliversHere` false means asking before emptying the basket. Checkout's "Arriving in
  20–40 mins" from `GET /shop/delivery` `now`, and `POST /shop/orders` with `delivery: { type: "now" }`. Search from
  the Shop page shows `groups` (and `others` for a shop's name).
- Delivery 2: a list item with `sizes` > 1 shows "from QAR `priceFrom`" and opens the product page; the product page
  shows a size picker from `variants` (tapping one loads its own `GET /shop/products/{id}`), the photos carousel from
  `photos`, the brand and unit, the warning and a "Safety data sheet" link, and keeps the quantity stepper to
  `maxPerOrder` and the stock.
- Delivery 4, the customer app: the order's timeline from `stages` (and `stageLabel`); while it's under way the live
  map from `live` (the driver's pin, km and minutes left) and a Call button from `driver.phone`; a failed delivery's
  note from `failed.reasonText`. Connect to the live service (`GET /shop/live`) on the order and tracking screens;
  without it ask `GET /shop/orders/{id}/track` every 10 seconds.
- Delivery 4, the Team app: the shop's steps for owners and managers (Accept, Reject, Ready for pickup, the driver from
  `candidates`), the driver's steps (Picked up, On the way, Arrived, the camera-only delivery photo, Delivered, Failed
  with `failReasons`); while a delivery is under way, the phone's position every 5 seconds (`POST /staff/position`,
  also in the background: Google Play's location declaration and prominent disclosure, Apple's "Always" reason, the
  Privacy policy).
- Delivery 5, the Team app: "I have an invitation" on the sign-in screen (the code, then the password:
  `POST /staff/auth/join`, which signs them in); for a driver (`GET /staff/me` → `driver`), an Available switch
  (`POST /staff/availability`). The company's logins: show only the sections `GET /me` → `user.can` opens; a branch
  manager's shop orders are its branches' (the API keeps to them).
- Delivery 6, the Team app: a company that only runs a shop (`GET /me` → `company.offersServices` false) has no
  bookings: show its shop orders and deliveries only.
- Delivery 7, the customer app: "Return items" on a delivered order while `can.return` (else `returns.whyText`): the
  items with how many to return (up to `returnable`), the reason (`GET /shop/returns/reasons`), photos from the camera
  or gallery (not for a missing item), a note; then the return's screen (`GET /shop/returns/{id}`): its status and
  timeline, the money back in cash, "Ask Cleany to review" while `can.escalate`, Cancel while `can.cancel`; the order
  shows `returns.label`.
- Delivery 7, the Team app: the shop's Returns for owners and managers (accept, reject, give to a driver, refunded),
  and the driver's return pickups (`GET /staff/returns`: Done, Failed with `failReasons`).
- Delivery 7, part 2, the Team app: in the driver lists (an order's and a return's `candidates`), a member with
  `assignable` false shows "Licence expired" and can't be chosen (`LICENCE_EXPIRED`). For owners and managers, if the
  app shows the company's documents: `GET /documents`, Send the renewed one (`POST /documents/renew`) and the notices
  `document_*` and `driver_licence_*`.
- Delivery 7, part 3, the Team app (optional): the shop's reports for owners, managers and accounts from
  `GET /shop/reports` (the numbers with `now` and `before`, each one's meaning in `definitions`) and the files from
  `GET /shop/reports/file` (open or share the Excel or PDF).
- Delivery 7, part 4, the Team app (optional): the change log for owners and managers from `GET /change-log` (each
  entry's `actionText`, `by` and `changes` with each field's `label`, `before` and `after`; Cleany's team reads as
  "Cleany"). A member's own switch in the Team app (a driver's Available) isn't in it.
- Delivery 7, part 5, the customer app: a "Buy 1, get 1 free" badge from a product's `offer.label`; on the cart's
  lines, `free` ("1 free") and `addFree` ("Add 1 more, it's free"); the order's and receipt's items' `free`. The Team
  app: order lines' `free` ("2 free"), and the offer on the product form if it edits products.
- Delivery 8, part 1, the customer app: "Pay online" at checkout while `values.shopPaymentMethods` says online is
  `available` (send `returnUrl`, the app's link); open `payment.url` in the browser, then read the order again when the
  customer comes back. While `can.pay`: "Pay now" (`payment.url`, or `POST /shop/orders/{id}/pay` for a new page when
  it's null) and the time left until `payment.payBy`. Paid: the order as usual; `payment.refundedToCard` ("Refunded to
  your card") on a cancelled order or after a return. The Team app: a card order shows "Paid online" (the driver
  collects nothing); a return of one is refunded to the card (`refund.method` card: no cash to give).

- After delivery 8, the Team app (optional): Shop reports take `product`, `category` and `employee` too, with
  `employees`, `payments` and `cardMoney` (null parts: not shown).
- After delivery 8, the Team app (optional): the shop's overview from `GET /shop/overview` on the home of a shop's
  logins (only the parts that come for the login's role; each line opening the matching list).
- After delivery 8, the customer app: by the delivery now's arrival time in the cart and at checkout, the line
  `largeOrder.text` when the basket is a large order (its `eta` already has the extra minutes).
- After delivery 8, the Team app (optional): Email notices in the account, `GET|PATCH /me/emails` (the login's kinds,
  each with a switch).
- After delivery 8, the customer app: Help & Support's "A shop order" (`aboutShopOrder`): choose one of their orders
  (`shopOrderId`) and say that the shop will see it; the request shows its `shopOrder`. The Team app (optional): an
  order's `complaints` for the shop's logins, read-only.
- After delivery 8, the Team app: "Can't take the photo?" on a delivery while `can.askNoPhoto` (the reasons from
  `noPhotoReasons`, a note), then its state from `photoException` (waiting; approved: Delivered without the photo;
  refused: the shop's words, then the photo, Failed or ask again). For the shop's logins: `shop_no_photo` opens the
  order, with Approve and Refuse (`POST /shop/orders/{id}/no-photo`).
- After delivery 8, the Team app (optional, if it shows the company's documents): the trade licence's `number`, Add its
  number while `can.addNumber` (`PUT /documents/{id}/number`), and the number when sending the renewed one.
- 25 November, the customer app: the tracking map's delivery point (`destination`) and branch (`branch.lat`, `lng`),
  "Originally …" from `etaOriginal` next to the updated arrival (`live.eta`), and the driver's vehicle and plate
  (`driver.vehicle.name`, `driver.plate`) by their name while it's on its way.
- After delivery 8, the customer app: the driver's photo (`driver.photo.url`, loaded with the customer's token) by
  their name and Call button while the delivery is on its way; none: their first letter. The Team app: the driver's own
  photo on their profile (`GET /staff/me` → `driver.photo`), and for the shop's logins the drivers' photos in the
  driver choice and on the order (`driver.photo`); optional: Add or Change photo on a driver
  (`POST /team/{id}/driver/photo`).

## For the design team

Customer: the Mart page (banner, big brands near you, all stores with distance, arrival time and fee), a shop's page
with its categories and subcategories, the product page with sizes and packs, search grouped by shop, the cart's
discount and fee lines, checkout's "Arriving in 20–40 mins", the closed and empty states, the live map with the arrival
time. Team app: the driver's steps and the camera screen. Dashboards: already in place for delivery 1 (Shops: Status,
Branches; company Shop: status banner, Branches), delivery 2 (Products & stock: Import, the product's brand, unit, SKU,
barcode, warnings, safety data sheet and limit, its sizes, more photos, each branch's stock; the team's Review and its
tabs To review and Hidden by Cleany; the shop's "review new products" switch), delivery 3 (Categories for each shop,
with photos, order, on/off and Cleany's hide; a branch's delivery radius; the big brand switch; the fee by distance
and delivering now in Delivery & drivers) and delivery 4 (the company's Shop orders: New, Preparing, Ready for pickup,
On the way, Done; accept, reject, ready, the driver; the timeline, a failed delivery, the delivery photo's place and
where the driver is, live; the team's Shop orders with the same) and delivery 5 (Users with six roles and branches; a
member's invitation link and driver details; Shop profile and Delivery; the menu by role; the invitation page) and
delivery 6 (Add shop with a new company, its documents and first branch; the company page's annex and updated
agreement; the agreement's annex; Getting started for a shop) and delivery 7 (Shop orders → Returns on both
dashboards, the return's dialog with the customer's photos, what goes back in stock and Cleany's decision; the days to
ask for a return; Partners → Documents and the company's documents with their dates and renewals; Shop reports on both
dashboards; the company's Change log, the company page's Change log and the audit log's Who and Company filters; Buy
X, get Y free on the product form, its badge, "2 free" on order lines) and delivery 8 (the order's card payment and
refunds; the Wallet page's Card sales panel; Partners → Wallets → Payouts and its dialog) and after delivery 8 (the company home's shop
section: Needs you now, To look at, Stock, Card payments, Today, This month, the last 30 days; Shop reports' Category,
Product and Employee filters, Card payments, Card money and Employees); more screens with each delivery. The customer app's return form and return screen, and the Team
app's returns and pickups, are the app team's. The Team app's invitation screen and the driver's Available switch are the app team's.

## Still open

The card gateway (a gateway licensed in Qatar with a hosted payment page, notices and refunds by API: its connector
replaces the stand-in), the maps provider (routes, traffic, arrival times), the SMS provider (invitations by SMS), the
Cleany Mart annex's final wording (a draft until Cleany approves it: `packages/rules/src/partner-kit.json` →
`mart_annex`, then `draft: false`; its fee clause could add that Cleany's fee on returned and refunded items goes back to
the wallet, as delivery 7 does), which documents become required for shops under Qatar's rules (and whether an expired
one should suspend a company by itself: for now Cleany's team decides), the commission percentages and payout days each
company agrees, and whether Cleany's own drivers deliver for shops.
