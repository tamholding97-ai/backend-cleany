# Your requests, item by item

The answer to "What the Cleany apps need from the backend" (14 November 2026), by its numbers. Read `README.md`
first: it explains the APIs, the flows and what changed.

## Your list of 26 November, and C176

| Item | Answer |
| --- | --- |
| P61 | **Done: a delivery always needs its photo.** POST /staff/deliveries/{id}/no-photo and POST /shop/orders/{id}/no-photo (the Companies API, and Cleany's dashboard's) answer `PHOTO_ALWAYS_REQUIRED` (400). `can.askNoPhoto` is always false, and POST /staff/deliveries/{id}/delivered answers `PHOTO_REQUIRED` until this attempt has a photo (a photo from an earlier, failed attempt doesn't count). An approval given before today no longer lets a delivery through. The fields `photoException` and `noPhoto` stay on the order (null) so older builds don't break. |
| P57 | **Code done; the test data is Cleany's team's step.** A company marks a driver in the company dashboard (an owner or a manager): Team → the member → Driver → turn on deliveries, the vehicle, plate, licence and expiry, the branches → Save. Through the API it's `PATCH /team/{id}/driver { isDriver: true, vehicle, plate, licenceNo, licenceExpiry, branches }` (a separate endpoint from the member's own details; `GET /team` shows each member's `driver`). E1003 Ana and E1004 Rahul become drivers when Cleany's team reloads the test accounts on the server (`deploy/hostinger/README.md`, "Test accounts for the apps' developers"). |
| P56 | **Confirmed in code and tests.** `order` is sent whenever one of your orders changes (a database trigger on shop orders: its status, its driver, a step). `position` is sent when a driver's phone sends its position (POST /staff/position) while a delivery is under way. Since no driver is set up on the server yet (P57), no `position` can arrive today. To see an `order` event: connect as a customer with an order in progress, then accept it or move it on in the shop's dashboard. |
| Google key | **Yes: 201.18.207.190** is the server's outbound IP (the same as inbound). |
| C175 | **Cleany's team's step (content and onboarding)**, not code: partner shops are added in the dashboard (Cleany Shop → Shops → Add shop, with logo, cover, branches and delivery areas), and so are Cleany's shop's logo and cover. |
| P53, C161, C37, C109/C157, C163, C162, C110, C116, C118, C18 | Cleany's team, in the dashboard (content), and the sample staff at go-live. |
| C108 | **Done** (see the C108 row below): `families[].subtitle` and `families[].photo` on GET /catalog; the content is Cleany's team's to fill in. |
| P36 | Fine: we'll check it together on the next accepted quotation. |
| C176 | **Done.** `GET /shop/stores` now answers a page: `{ items, total, page, pageSize, pages, openCount, filters }` (**it was the bare list: read `items`**). `filter` (repeat it or separate with commas; every one must match): `offers` (`offerPct` set) · `free_delivery` · `fast` (`eta.max` ≤ 30 minutes); an unknown one answers VALIDATION_ERROR. `q`: the shop's name or tags, English or Arabic, at least 2 characters. `bigBrand=true`: only the big brands that deliver to the customer (for "See all"). `page`, `pageSize` (default 20, up to 50); `addressId` / `lat`&`lng` / `area` as before. `openCount` counts all that match, not only the page. `GET /shop/mart` has the same `filters: [{ key, label, icon }]` (labels in the request's language; icons: tag, truck, zap). |

## The list of 25 November ("Cleany Backend Open Items")

The three backend items are done (README §4.13, "The driver and the live map", and §8); the rest is set up on the
server or in the dashboard, or yours.

| Item | Answer |
| --- | --- |
| C172 | **Done:** the order and `/track` have `destination { lat, lng }` (the delivery point: the address's pin; null without one) and `branch { name, lat, lng }` (the shop's branch it comes from, with its pin; null: none). |
| C173 | **Done:** `etaOriginal { min, max }` (times) on the order and `/track`. It's the arrival given at checkout and kept on the order (not set again when the shop accepts it): a delivery now's range from when it was placed, or its window; it never moves (running late counts from its `max`). Null with a visit. Show "Updated arrival" from `live.eta`, "Originally …" from it. |
| C174 | **Done:** `driver.plate` and `driver.vehicle { key: car · van · motorbike · bicycle, name }` (in the request's language: "Motorbike" / "دراجة نارية"), as the company set them on the driver; like `phone` and `photo`, only while the delivery is under way (null otherwise, or not given). |
| P56 | **Not code: the server.** The live service is built (since 23 November); `LIVE_OFF` means it isn't set up on the server yet (its `LIVE_SECRET`, `LIVE_URL` and nginx's `/socket.io/`: Cleany's team, `deploy/hostinger/README.md`, "After the update of 23 November"). Once it is, `https://app-api.cleany.qa/socket.io/health` answers `success`. Until then, refreshing is right. |
| P57 | **How a company does it:** the company dashboard (an owner or a manager), Team → the member → Driver: turn on deliveries, the vehicle, plate, licence and its expiry, the branches (none: every branch), Save; or `PATCH /team/{id}/driver { isDriver: true, vehicle, plate, licenceNo, licenceExpiry, branches }`. Then the Team app has `GET /staff/me` → `driver` (the Available switch) and the driver choice puts available drivers first. **The test accounts:** E1003 Ana (a car) and E1004 Rahul (a van) are drivers in the sample data now, once Cleany's team loads the test accounts again on the server (Sidra's E1001 and E1002 already are). |
| C175 | **As designed:** a server with only the sample companies lists Cleany's shop alone; real partner shops (Lulu, Al Meera…) are added by Cleany's team (Cleany Shop → Shops → Add shop). To try every Mart step (a second shop, branches, drivers, orders and returns at every step), the test server (`staging-…`) has Cleany Mart's test data (`docs/mart/README.md`, "Test data"). Cleany's shop's logo and cover: Cleany Shop → Shops (content). |
| P53 | At go-live, as you say (the "Sample:" staff come with the sample data). |
| P58 | Right: `live` stays until 10 minutes after the last position, then null (`tracking`'s estimate). |
| P59, P36 | Nothing for the backend. |
| C161, C37, C109/C157, C163, C162, C110, C116, C118, C18 | Content, Cleany's team in the dashboard. |
| C108 | Done (26 Nov). GET /catalog's `families` now have `subtitle` (a short line under the name, in the request's language; null: none set) and `photo` (the usual picture object with small, medium and large; null: none set). Cleany's team sets both in the dashboard: Services & pricing → Categories & services → Service families. Show the name only when they're null. The booking confirmation note (C110's part) is content (Booking form & rates). |
| C158 | Cleany's own (Google Cloud). The backend doesn't call Google's APIs yet (the arrival times are estimated without a maps provider), so the server key isn't needed until the maps provider is connected; then it goes in the server's settings, never in the code. |

## Who's coming, paid promotion, partner applications (25 November)

| Item | What changed for the apps |
| --- | --- |
| Who's coming to a booking | `GET /bookings/{id}` → each `team[]` member has `photo` (`{ url, updatedAt }` or null). Load `url` with the customer's token (or the website's booking token): `GET /bookings/{id}/team/{staffId}/photo`, a square WebP, only while that member is on the booking. Show it with the name on the booking screen |
| Team members' photos | A company now adds every team member with a photo (required), and may give the year they came to Qatar and their last job (`GET /team` → `photo`, `qatarSince`, `lastJob`). A driver's photo is the same one as before (`driver.photo`) |
| Paid promotion | Companies can buy Featured or Premium; the app's lists already put `premium`, then `featured` first (`listing` / `featured` on each company). Nothing new to call: the order of `GET /companies`, a category's services and search now includes the promotions running |
| Partner applications | Website only: the contact's QID, the CR certificate and the trade licence are required, and the applicant accepts the Partner terms (`GET /apply/terms`, `POST /apply/submit { consent, termsVersion }`). The Partner terms never show in the customer app |

## Cleany Mart, after delivery 8: a driver's photo (25 November)

From the requirements' drivers (each driver: name, contact phone, photo, branch, vehicle type, plate, licence details,
availability; the photo was the one missing). README §4.13 ("The driver and the live map"), §5.6 (item 6) and §5.7.

| Item | Done |
| --- | --- |
| The driver's photo | Set by the company on the driver's page (`POST|DELETE /team/{id}/driver/photo`, multipart `photo`; cropped square, kept private); the change log records it |
| The customer sees it | The order's `driver.photo` only while the delivery is on its way, as the driver's phone (`GET /shop/orders/{id}/driver-photo` with the customer's token) |
| The shop sees it | `driver.photo` on the order and in the driver choice (an order's and a return pickup's candidates) |
| The driver sees it | `GET /staff/me` → `driver.photo` (`GET /staff/me/photo`); they don't change it themselves |

## Cleany Mart, after delivery 8: the trade licence's number (24 November)

From the requirements' merchant details ("trade license number and expiry": the expiry came with delivery 7). README
§5.6 (item 10). Optional in the app; in the company dashboard already.

| Item | Done |
| --- | --- |
| The trade licence's number | Kept with the trade licence, optional: each document's `number` in `GET /documents` (and the `expiring` entries'); up to 40 letters, digits, spaces and `- / .` |
| The company gives it | With the renewed licence (`POST /documents/renew`'s `number`; left out, the number of the licence in force), or once on the licence in force (`PUT /documents/{id}/number` while `can.addNumber`) |
| Cleany's team corrects it | The company page, Partners → Documents (and when approving a renewal) and Add shop with a new company; each change on the company's timeline and in the audit log |
| The CR certificate's number | The company's CR number, as before (`NUMBER_NOT_TAKEN` if one is sent with it) |

## Cleany Mart, after delivery 8: extra preparation time for large orders (24 November)

From the requirements' delivery settings (each merchant sets its preparation time "and extra preparation time for large
orders; branches may differ"). README §4.13 ("A large order").

| Item | Done |
| --- | --- |
| Extra preparation time for large orders, per branch | A branch's `largeOrder { fromItems, extraMinutes }` (from 2 to 1000 items, 5 to 240 minutes; null: none), set in the company's branch form (Cleany's team the same) |
| The arrival time shows it | A delivery now's `eta` adds it when the basket reaches it (the cart, the quote, `GET /shop/delivery`'s `now`), and the order keeps it; the shops list keeps the branch's own time; windows don't change |
| The customer knows why | `largeOrder.text` ("A large order (20 items or more): 15 more minutes to get it ready.") |

## Cleany Mart, after delivery 8: the shop's notices by email (24 November)

From the requirements' notifications (14: the merchant's new order, cancellation, driver delay and low stock). README
§5.5.

| Item | Done |
| --- | --- |
| New order, cancellation, driver delay, low stock by email | `shop_new`, `shop_cancelled`, `shop_late` and `shop_low_stock` go by email to the company's logins whose role covers them (a login kept to some branches: its branches'), in the login's language, with a button that opens the page |
| Also by email | A complaint (`shop_complaint`) and a new return (`shop_return_new`): someone has to act on them |
| Each login's choice | `GET|PATCH /me/emails` (the company dashboard's Email notices): all on until the login turns one off; the bell and the Team app always get every notice |
| Already by email | The company's documents (expiring, renewed, turned down), its agreement and its payouts |

## Cleany Mart, after delivery 8: complaints about a shop order (24 November)

From the requirements' Cleany admin (monitoring complaints). Not yet: requirement 14's alert to Cleany's team (a new
request shows only in Support requests' Open tab). README §4.9, §5.5 and §5.6 (item 17).

| Item | Done |
| --- | --- |
| A complaint about a shop order | Help & Support's type `shop_order` with `shopOrderId` (the customer's order; `aboutShopOrder` in `requestTypes`); each request's `shopOrder` |
| Cleany handles it | Support requests as any request (the order shown, its reference found by the search, the type in the filter) |
| The shop knows | `shop_complaint` in its bell and the Team app; the order's `complaints` (the customer's words, photos and the conversation with Cleany, never internal notes) and each row's `complaint`, read-only |

## Cleany Mart, after delivery 8: a delivery without its photo (24 November)

From the requirements' proof of delivery (10B.2: "When photography cannot be completed, open a delivery exception
requiring authorized review and logged resolution; never silently auto-confirm Delivered"). README §5.5, §5.6 (items
1, 15 and 16) and §5.7.

| Item | Done |
| --- | --- |
| A delivery exception when the photo can't be taken | The driver: `POST /staff/deliveries/{id}/no-photo { reason, note }` (camera · upload · customer · other), `can.askNoPhoto`, `photoException` |
| An authorised review | The shop's company (owner, managers, branch and orders logins) or Cleany's team: `POST /shop/orders/{id}/no-photo { decision, note }` (a note to refuse); `shop_no_photo` in the bell and the Team app |
| A logged resolution | Each step on the order's timeline (`no_photo`: asked · approved · refused · withdrawn, who and why); Cleany's team's decisions in the audit log |
| Never delivered by itself | Delivered still answers `PHOTO_REQUIRED` until a photo is up or the request is approved, for that attempt only; a photo taken withdraws a request waiting |

## Cleany Mart, after delivery 8: delay alerts (24 November)

From the requirements' live tracking and ETA (10A: "proactively notify customers of material delays"; the admin
monitors delays) and notifications (14: the merchant's driver delay). README §4.8, §5.5 and §5.6 (items 1 and 15).

| Item | Done |
| --- | --- |
| The customer told of a delay | `shop_late`, once per order, 10 minutes past the latest time they were given: the new arrival time and the driver's name once it's on its way, else "the shop is still getting it ready" |
| The merchant told of a delay | `shop_late` in the admin's bell and the Team app: how late, and where it is (waiting to be accepted, being prepared, waiting for its driver, on the way) |
| Delays to monitor | The shop's Shop orders tab `late` (`counts.late`, each order's `late { minutes, toldAt }`), the overview's `needs.orders.late`; Cleany's team sees `late` on every order |

## Cleany Mart, after delivery 8: the reports' additions (24 November)

From the requirements' reports (12.1–12.3) and merchant dashboard (Payments, Wallet). README §5.6 (item 11).

| Item | Done |
| --- | --- |
| Filters by product, category and employee | `GET /shop/reports?product&category&employee` (also `/orders` and `/file`): a product's or category's lines (`byLine`; per-order numbers null), an employee's orders (accepted or rejected) |
| Employee performance | `employees`: accepted (minutes to accept), rejected, ready, drivers given, cash recorded, returns decided and refunded, stock changes |
| Failed and pending card payments, refunds | `payments`: paid, failed, not finished, orders cancelled before their payment, refunds to the card done and waiting (brands with the gateway) |
| Paid and unpaid settlements | `cardMoney`: card sales into the wallet, returns refunded to the card, payouts in the period; payable now and coming |

## Cleany Mart, after delivery 8: the shop's overview (24 November)

From the requirements' merchant dashboard (its Overview: orders, sales, payments, returns, alerts and charts). README
§5.6 (item 15).

| Item | Done |
| --- | --- |
| What needs the shop now | `GET /shop/overview` → `needs`: new orders, ready ones with no driver, failed deliveries back at the shop, on the way; returns to decide, to collect, with Cleany (a branch login: its branches') |
| Today's and this month's numbers, a chart | `numbers`: `today` against yesterday, `month` against the same number of days before it (counted as in `GET /shop/reports`, with `definitions`), `days`: the last 30 days |
| Stock and alerts | `stock { low, out, waiting, turnedDown }`; `alerts`: a shop out of the app, documents and drivers' licences running out |
| Card money | `cards { payableNow, coming, nextAt }`, as on the Wallet page |

Each part comes only to the roles that open it (null otherwise). Optional in the Team app (its home for a shop's
logins); in the company dashboard's Overview already.

## Cleany Mart, delivery 8, part 1 (23 November)

Paying by card at checkout, ready for the card gateway. README §4.13 ("Paying by card") and §5.6 (item 14).

| Item | Done |
| --- | --- |
| "Pay online" at checkout | `payMethod: "online"` (with `returnUrl`) while `values.shopPaymentMethods` has online `available`: the order waits for its payment (`payment.status` pending, `payment.url`, `payment.payBy`: 15 minutes), its stock held |
| Pay again | `can.pay`: `POST /shop/orders/{id}/pay` for a new payment page |
| Not paid in time | Cancelled within a minute, its stock back, the customer told why; the shop never sees it |
| Refunds to the card | By themselves: a cancelled order's whole amount, a return's refund; `payment.refundedToCard` |
| The shop's side | Card orders show once paid ("Paid online", nothing to collect), with `card` on the order |
| Until the gateway | Test servers: a stand-in payment page (Pay, Fail, let the 15 minutes pass; no money taken). The live server: online stays off |
| Payments list | `GET /payments`: a shop order paid by card online shows its payment's reference (`txn`) and when it was paid (`paidAt`) |

Next: the shops' balances and payouts for card orders (delivery 8, part 2), then the real card gateway once it's chosen.

## Cleany Mart, delivery 7, part 5 (23 November)

Buy X, get Y free. README §4.13 ("Buy X, get Y free") and §5.6 (item 13).

| Item | Done |
| --- | --- |
| A "Buy 1 Get 1" badge | Products' `offer { buy, get, until, label }` (on today) in the shop's lists, search and the product page (each size its own) |
| The basket counts it | Each cart line's `free` (units free now), `addFree` ("Add 1 more, it's free") and `total`; the free units' value is in `discount` |
| The order keeps it | Its items' `free` and `offer`, on the order, the shop's order and the receipt, even if the offer ends before delivery |
| Returns | A returned unit gives back what it cost (the line's total shared among its units) |
| Shops set it | `offer { buy, get, from?, to? }` on a product (Companies API and the dashboards); one offer at a time, not with a price before the offer |

Delivery 7's row-level security is set aside for now; next, card payments and settlements once the card gateway is
chosen.

## Cleany Mart, delivery 7, part 4 (23 November)

The change log. README §5.6 (item 12).

| Item | Done |
| --- | --- |
| Who changed what in the company | `GET /change-log` for owners and managers: products, prices and stock (with the reason), categories, branches, the shop's profile and delivery, logins and roles, the team, Team app sign-ins and invitations, drivers; newest first |
| Before and after | Each entry's `changes`: each field's name in English and Arabic, its value before and after; never passwords or codes |
| Cleany's changes | Cleany's team's changes to the company's shops are in it too, as "Cleany" |
| Filters | `q`, `area`, `by` (a person, or `cleany`), `store`, `from`, `to`, a page at a time; `people` lists who appears |

## Cleany Mart, delivery 7, part 3 (23 November)

The shop's reports. README §5.6 (item 11).

| Item | Done |
| --- | --- |
| Sales, orders, returns and fees over a period | `GET /shop/reports` for owners, managers and accounts: each number now and against the period before, filtered by shop, branch, payment method and driver |
| No vague numbers | Each number's meaning in `definitions` (English and Arabic): a sale on the day it's delivered, a refund on the day it's paid, discounts from the price before an offer, Cleany's fees less the ones given back, what the shop keeps |
| Every order | `GET /shop/reports/orders` with its money (products, discount, delivery fee, total, Cleany's fee, refunded), by status, a page at a time |
| Excel and PDF | `GET /shop/reports/file?format=xlsx|pdf&lang`: Excel with everything, the PDF's summary; Arabic reads right to left |

## Cleany Mart, delivery 7, part 2 (23 November)

Documents that expire. README §5.6 (items 6, 9 and 10).

| Item | Done |
| --- | --- |
| A driver whose licence has expired | Can't be given deliveries or return pickups: `assignable` false in `candidates` (listed last; show "Licence expired", greyed out), `LICENCE_EXPIRED` from `assign` |
| The CR certificate and the trade licence expire | Their last valid day (`expiresOn`); `GET /documents` for owners and managers; the company is reminded 30 and 7 days before and on the day (`document_expiring`, `document_expired`) |
| Renewals | `POST /documents/renew` with the file and its new date; Cleany's team approves it (`document_renewed`) or not (`document_rejected` with why); the one in force stays until then |
| Drivers' licences | The company is reminded 30 and 7 days before and on the day (`driver_licence_expiring`, `driver_licence_expired`, `data.staffId`) |
| The application | `POST /apply/documents` takes an optional `expiresOn` for the CR certificate and the trade licence |

## Cleany Mart, delivery 7, part 1 (23 November)

Returns and refunds. README §4.6 (the customer app), §5.6 (the shop), §5.7 (the driver).

| Item | Done |
| --- | --- |
| Return some or all of an order's items | Within the shop's return days after delivery (7 by default, each shop sets its own): `can.return`, `POST /shop/orders/{id}/returns` with the items, the reason (damaged, wrong item, missing, expired) and 1–4 photos (none for a missing item) |
| The shop decides | Accept (choosing what goes back in stock) or reject with a reason the customer reads (Companies API `/shop/returns`) |
| Cleany steps in | The customer takes a rejection to Cleany within 3 days (`POST /shop/returns/{id}/escalate`); Cleany's team decides in its dashboard (final) |
| The refund | Cash, given by the shop's driver when the items are collected (Team app `/staff/returns`), or the shop marks it refunded; the delivery fee too when the whole order comes back; each return keeps its method (card or credit later) |
| The shop's side | The chosen items back in stock; Cleany's fee on the returned items back to the wallet; the order shows "Return requested", "Partly returned" or "Returned" |
| Notices | The customer: `shop_return_accepted`, `_rejected`, `_decided`, `_failed`, `_refunded`; the shop: `shop_return_new`, `_escalated`, `_decided`, `_cancelled`, `_failed`; the driver: `return_assigned`, `return_removed`, `return_cancelled` |

## Cleany Mart, delivery 6 (23 November)

Shops added by Cleany, with a new company when needed, and the Cleany Mart annex. README §3.2.

| Item | Done |
| --- | --- |
| A shop's sign-up | No form: Cleany's super admin adds the shop, with a new company that only runs it (its owner gets the welcome email); company dashboard and Team app as for any company |
| A company that only runs a shop | `GET /me` → `company.offersServices` false, `user.can.bookings` false (no bookings, schedule, services or profile) |
| The Cleany Mart annex (fee on product sales, delivery and the photo, returns, product rules) | In the agreement signed online (`GET /agreement` → `document.annex`); a company adding a shop later signs an updated agreement (`agreement.update`); a shop can't go live before |
| The trade licence | A document kind (`trade`), optional, like the CR certificate |

## Cleany Mart, delivery 5 (23 November)

Who does what in a shop's company, the Team app's invitation, drivers, and the shop's own profile. README §3.2, §3.3,
§5.6, §5.7.

| Item | Done |
| --- | --- |
| Roles: owner, manager, branch manager, products, orders, accounts | `POST /users { role, branches? }`, `PATCH /users/{id}`; `GET /me` → `user.role`, `roleName`, `branches`, `can` (what the role opens); `NOT_ALLOWED` on every other call |
| A branch manager's orders, stock and drivers | Its branches' shop orders only (list, order, live: `rooms: ["branch:…"]`); stock changes name one of its branches (`BRANCH_NOT_YOURS`); its drivers' details |
| Invitations instead of a password the company sets | `POST /team/{id}/invite` → a link and code to send by WhatsApp or SMS; `GET|POST /staff/auth/join` (the member's own password, signed in); `INVITE_INVALID` |
| Drivers: vehicle, plate, licence, branches, available | `PATCH /team/{id}/driver`; each member's `driver`; `GET /staff/me` → `driver`; `POST /staff/availability`; the candidates' `driver` hints (drivers first) |
| The shop's profile and delivery settings (live at once) | `GET|PATCH /shop/stores/{key}`, `POST|DELETE …/logo`, `…/cover`; `GET|PUT /shop/settings` (company dashboard → Shop) |

## Cleany Mart, delivery 4 (23 November)

The order's steps by who does them, as decided on 22 November, and Adnan's tracking list. README §4.13 (the customer),
§5.6 (the shop), §5.7 (the driver).

| Item | Done |
| --- | --- |
| Accepted or rejected (the shop) | `POST /shop/orders/{id}/accept`, `…/reject { reason }` (until the driver picks it up) |
| Ready for pickup (the shop) | `POST /shop/orders/{id}/ready`; the tabs `preparing`, `ready`, `out` |
| Driver assigned (the shop) | `POST /shop/orders/{id}/assign` (a delivery now too); `GET …/candidates` |
| Picked up, on the way, delivered (the driver) | `POST /staff/deliveries/{id}/picked-up`, `…/on-the-way`, `…/arrived` (optional), `…/delivered` |
| The order's stage in the apps | Every order's `stage`, `stageLabel` (App API), `stages` (the timeline by stage) |
| Notices: accepted, on the way, delivered | `shop_accepted`, `shop_out`, `shop_delivered`, pushed at once (`shop_packed` isn't sent any more) |
| Live GPS and real-time status (Socket.IO) | `GET /shop/live` (customer, shop), `GET /staff/live` (driver): a ticket for the live service; events `order` and `position`; the driver's phone sends `POST /staff/position` every 5 seconds while a delivery is under way |
| Where the driver is, without the socket | `live { position, km, etaMin, eta }` on the order and `GET /shop/orders/{id}/track` |
| The driver's number only during delivery | `driver.phone` while it's under way (picked up until delivered) |
| The delivery photo | `POST /staff/deliveries/{id}/photo` (with where the phone is); delivered answers `PHOTO_REQUIRED` without it; the shop sees how far from the address it was taken (`proof.distanceM`) |
| A failed delivery | `POST /staff/deliveries/{id}/failed { reason, note? }`: back at the shop, ready, no driver; `shop_failed` to the customer and the shop; `failed` on the order |
| The shop's web page | Company dashboard → Shop orders (live) |

Next: company users' roles by branch, invitations, drivers' details, the shop's profile and delivery settings (delivery
5, done).

## Cleany Mart, delivery 3 (22 November)

From your app flow ("Cleaning Items Shop – App Screens & User Flow") and the decisions of 22 November.

| Item | Done |
| --- | --- |
| The delivery address at the top; the list follows it | Every Mart call takes `addressId`, or `lat` & `lng`, or `area`; README §4.13 |
| Big brands near you | `GET /shop/mart` → `brands` (each shop's `bigBrand`, set by Cleany) |
| All stores: branch and distance, delivery time and fee, offer badge | Each shop's `branch`, `distanceKm`, `eta`, `deliveryFee`, `offerPct`; filters from `offerPct`/`promo`, `freeDelivery`, `eta` |
| Closed stores at the bottom, "Opens tomorrow at 7:00 AM", the count of open ones | The lists' order, `opensAt`, the Mart page's `openCount` |
| All shops, nearest first; without a location, all of Qatar | The lists' order: delivering and open by distance, then closed, then the ones that don't deliver there |
| A shop's page: the branch, time, fee, minimum; its categories | `GET /shop?store=…` with the location: `store.branch`, `eta`, `deliveryFee`, `minOrder`; each shop's own `categories` |
| The branch's own stock | The catalogue, the product page, search and the cart, with the location |
| Search: a shop's name, or a product across shops; inside a shop or category | `GET /shop/search` → `groups`, `others`; `GET /shop?store=…&q=` (and `&category=`) |
| Cart: old price struck through, Discount, Free delivery struck through | Lines' `wasPrice`; the cart's `subtotalBefore`, `discount`, `feeBefore` |
| The delivery fee from the distance (the ? sheet) | `deliveryFee` and the cart's `fee` by distance from the branch |
| Checkout: "Arriving in 20–40 mins" | `GET /shop/delivery` → `now`; `POST /shop/orders { delivery: { type: "now" } }`; the order's `delivery.eta` |
| The branch picked from the address; asking before clearing the cart | `GET /shop/cart?addressId=…` → `branch`, `deliversHere` (false: ask), `DELETE /shop/cart` |
| Each company's own categories and subcategories | Companies API `/shop/categories`; the app's `categories` are the shop's |

Next: the order's steps, the delivery photo and the live map with Socket.IO (delivery 4).

## Cleany Mart, delivery 2 (22 November)

| Item | Done |
| --- | --- |
| Sizes and packs (1 L, 5 L…) | Lists show a product once: `sizes`, `priceFrom`; the product page's `variants` (`current: true` on this one); README §4.13 |
| Several photos | The product page's `photos` (its photo first, then up to 5 more) |
| Brand, unit, warnings, safety data sheet | Every product's `brand`, `unit { key, name }`; the product page's `warning`, `sdsUrl` |
| A limit per order | Every product's `maxPerOrder`; `MAX_QTY` with `data.max` on `POST /shop/cart`, and `MAX_QTY { items }` at checkout |
| Stock per branch | An order goes out from a branch that delivers there and has it all; `OUT_OF_STOCK { items }` otherwise |
| Cleany's review | A product waiting for Cleany's review, or hidden by Cleany, isn't shown (`PRODUCT_NOT_FOUND`) and leaves baskets |
| Shop owners: details, sizes, photos, branch stock, import | Companies API products' new fields, `variantOf`, `/gallery`, `branch` on stock, `/shop/products/import-template`, `/shop/products/import` |

Next: delivery 3 above.

## Cleany Mart, delivery 1 (22 November)

From the requirements "Cleany Mart" (21 November); the design and what comes next: `docs/mart/README.md`.

| Item | Done |
| --- | --- |
| Cleany's shop first, the other shops below ("Companies & stores") | `GET /shop/mart` (title, intro, `featured`, `stores`); README §4.13 |
| Only active shops, of active companies | Lists, pages and baskets leave out shops that aren't in the app; their orders still show |
| A shop's own categories and subcategories | `GET /shop?store=…` → `categories[].subcategories`, `&subcategory=`, products' `subcategory` |
| Branches and delivery areas | `?area=` → `deliversHere`; checkout `NOT_DELIVERED_HERE`; the order's `branch` |
| Shop owners: status, branches, categories | Companies API `/shop/stores`, `/shop/branches`, `/shop/areas`, `/shop/store-categories`, `/shop/subcategories` |

Next: delivery 2 above.

## C170: several shops (22 November)

Built as you proposed. The differences:

- **Envelope:** it stays `{ success, data, code, message }` (and `details` where said), not `status`.
- **409:** `CART_OTHER_STORE` is the one error answered with HTTP 409, on `POST /shop/cart`, `POST /shop/orders/{id}/buy-again`, and `POST /shop/quote` and `POST /shop/orders` when `store` isn't the cart's. Everything else keeps the usual rule: a GET's errors answer HTTP 200 with `success: false` (`STORE_NOT_FOUND`, and `VALIDATION_ERROR` for a search under 2 characters), and other calls answer 400.
- **Shop ids:** Cleany's shop is `cleany`. A partner shop's id is set when Cleany's team adds it (lower case, e.g. `lulu`) and never changes.

What exists now:

- **`GET /shop/stores`:** the fields you listed. `rating` and `ratingCount` are null, because there are no shop ratings yet. `eta` is null for Cleany's shop, which delivers in day windows.
- **`GET /shop?store=`:** also returns `store` (as in the list) and `shopOn` (the Shop tab's switch). `open` is now the shop's own state. `settings.minOrder` is the minimum. A partner shop lists only the categories it has products in.
- **`store` on every call:** `GET /shop/delivery?store=`, and `store` in the body of `POST /shop/quote` and `POST /shop/orders`. With no `store`, the call means Cleany's shop, as before.
- **Products:** each carries `store { id, name, logo }` and `wasPrice`. A product's `related` list comes from its own shop.
- **Cart:** the cart carries `store` and `minOrder`. Sending `replace: true` empties the basket and adds the item.
- **Signing in:** when a guest's basket and the customer's are from different shops, the guest's basket is kept.
- **Delivery with a visit:** offered only when the shop's own company does that visit, so Cleany's shop works as before.
- **Orders:** the list, the detail and the reply to placing an order carry `store`. Push `data` carries `store` too.
- **Receipts:** the receipt carries `store`, and its `seller` is the shop's company.
- **New errors:** `STORE_CLOSED` comes with `details.opensAt`, and `BELOW_MIN_ORDER` comes with `details { minOrder, subtotal }`.
- **`GET /shop/search?q=&store=`:** as you proposed. `total`, `page` and `pages` count the products.

Partner API (section 7):

- **Who fulfils a shop:** each shop is run by one company. Cleany's own company runs Cleany's shop, and a partner company runs its own shop.
- **What a company sees:** only its own shops' orders and deliveries. Another company's order answers `SHOP_ORDER_NOT_FOUND`.
- **`store`:** every Shop order row, detail and delivery carries it, with the logo where shown.
- **`GET /me`:** `company.shop` is true for any company that runs a shop, and `company.stores` lists its shops. A company without a shop gets `NO_SHOP` on the Shop calls; this replaces `CLEANY_ONLY`.
- **The fee:** when a partner accepts an order, Cleany's fee (the shop's share of the products) comes out of its wallet. The order's `orderFee` shows the amount, and the fee goes back if the order is cancelled or rejected.

Test data: a sample second shop, **Sidra Mart**, run by Sidra (`ops@sidra.qa`). Until Cleany's team adds a real partner shop, the live list holds only Cleany's shop, so the app keeps today's single Shop.

## The list of 21 November

- **C169:** the facility management form's `total_area` is optional (`required: false` on GET /booking/form, also on the website). POST /bookings and /estimate already took it as optional.
- **P30:** a refused number's limit is in the message again, a limit of 0 too: "At least 0." / "يجب ألا يقل عن 0". A limit that isn't allowed itself (a quantity): "More than 0." / "يجب أن يكون أكبر من 0". Prices may be 0, so a negative price says "At least 0.", not 0.01.
- **P53** (the "Sample:" staff): waiting for Cleany's decision; they keep most services bookable until the real team is entered.
- C161, C37, C109/C157, C163, C162, C108, C110, C116, C118, C18: content, Cleany's team in the dashboard.

## The list of 19 November (app versions)

- **0. Forced update:** the customer app's saved minimum of 1.0.6 is back to 1.0.4 (latest stays 1.0.6), by migration 032. Raise it in Super Admin → App versions once 1.0.6 is live in both stores.
- **1a.** The customer app's store links are set (Android `com.sayndtech.cleany`, iOS `id6825769650`).
- **1b.** Companies API: `GET /api/v1/app/version`, the same shape as the App API's (`maintenance.on` is always false). Team app: minimum 1.0.0, latest 1.0.1, its store links. Below the minimum, every endpoint answers `APP_UPDATE_REQUIRED`. The dashboard's App versions page has a Customer app / Team app switch.
- `APP_UPDATE_REQUIRED` in both APIs has `details: { storeUrl, minVersion, latestVersion }`.
- Companies API: an unknown address answers HTTP 404 (`ROUTE_NOT_FOUND`).
- 2 (content) and 3 (go-live, CLN-40095): Cleany's team, in the dashboard.

## C160 (18 November)

| # | What | Status |
| --- | --- | --- |
| C160 | "Free inspection" | **Done:** `booking.policy.siteVisitFee` on `GET /catalog` (0 = free), and `policy.siteVisitFee` on `GET /bookings/{id}`: 0 on a quotation booking, null on a priced one. A number if a fee ever applies. |

## The list of 17 November (backend: 4 small items)

| # | What | Status |
| --- | --- | --- |
| C150 | CLN-40080 | **Done (migration 031):** cancelled before 16 November without an accepted request, so 030 missed it. Every cancelled booking still holding the old words now has its request's reason, or `other` when it had none. |
| C135 | CLN-40011's typo | **Done (migration 031):** "Ask tQA test booking" reads "QA test booking". |
| C154 | Glass facade, hospital / clinic, sofas & carpets | **Intended:** these three are set to quotation-only in the catalogue (the work depends on the site), whatever their category's default. "Price by quotation" is right. |
| P58 | Field names in errors | **Done:** a refused field's `message` is the reason alone ("Up to 100."); `field` still names it. |

## The second list of 16 November ("still not fixed, checked live")

| # | What | Status |
| --- | --- | --- |
| B1 | Push | **Live since 16 November (77dc772):** every notice is pushed within about a minute (customers, company logins, employees), with `noticeId`. Firebase refused the pushes to your phones with `SENDER_ID_MISMATCH`: rebuild with `cleany-ea0f7`'s `google-services.json` / `GoogleService-Info.plist`, register the new token, then test. The iOS APNs key is uploaded. |
| C152 | Services nobody can take | **Test data (16 November):** Cleany's live team was two people trained for 13 of its 50 services. The test data adds four sample Cleany employees ("Sample: …"): a cleaner working 12–8 PM every day (home, after-construction, commercial and office cleaning: Cleany's evenings too), a technician (electrical, AC gas / installation / ducts, facility management), a handyman (general repairs, pest control) and a team member (other services). Every Cleany service can be booked once it's run on the server. They go at go-live with the rest of the test data; Cleany's real staff are entered in the dashboard (Team). |
| C153 | A big home | **Already right:** that visit (res_regular + res_move, 4 rooms / 3 baths, 15 h × 1) answers `pricing: "quote"`, `quote: "big"`, total 0 on `POST /estimate`: longer than `maxVisitHours`, so it's a quotation request. Send it as one (its site visit's times: `/availability` without `hours`), not as a 15-hour visit. |
| C150 | Older cancellations | **Done (migration 030):** every booking cancelled on the customer's request has the customer's reason in `cancelReason`. Bookings a company cancelled itself (unable, or Cleany's team: e.g. "QA concurrency test") keep the company's reason: that's who cancelled them. |
| C143 | SR-1002, CLN-40039 | Cleany's team in the dashboard (Support → close SR-1002; Operations → Cancellations → accept CLN-40039). |
| C156 | CLN-40058 | **Test data:** the sample AC repair waiting on its quotation now has its work day two working days ahead (run the test data again). |
| C159 | Timelines | **Test data:** the sample bookings' steps now take the booking's own times (confirmed, started, completed, cancelled). |
| C135 | CLN-40011 | **Not test data** (no seed file has that text): a booking made during testing, with the instructions typed then. Cancel it in the dashboard if it's in the way. |
| C151 | "doha" | **Done:** the receipt writes the city's name ("Doha"), not its key. |
| C154 | No estimate for three types | **Intended:** com_facade, com_hospital and deep_upholstery have no time model, so they're priced by quotation (each job differs too much to estimate). |
| C145, C146 | Driver, late | Live; `tracking.late` is in the examples and the description now. |
| C128 | CLN-40010 | The sample bookings get new references each time the test data runs (CLN-40010 was an earlier run's); the quotation timeline was fixed on 15 November (delivery 1), and C159 now does the same for the other samples. |
| P57 | Notices opening the wrong order | **Test data:** running it deletes every notice about the sample bookings first (the bookings come back with the same ids and new references), and the order notices written before 16 November (P50's 24-hour ones). Run it again. |
| P60 | Driver picker in Arabic | **Done:** `jobTitleAr` on `/shop/orders/{id}/candidates`. |
| P58 | English messages | **Done:** plain English ("Up to 100.", "At least 3 characters.", "Required.") and a new `reason`: the words without the field's name, to show under the field named by `field` (`message` keeps the name, for the dashboard). `field` is sent on a GET too, and when the code checks a field itself (`visit-candidates` without `start` → `field: "start"`). |
| P59 | `/orders` rows in the spec | **Done:** `cancelPending`, `area`, `immediate`, `endAt`, `paymentStatus`, `rescheduled`, `movedFrom`; `hours` and `total` numbers. |
| P62 | Moved by the customer | **Done:** each row has `rescheduled` (a count) and `movedFrom { date, window, start }` (before the last move; null if never moved). |
| P61 | Decline reasons | **Done:** `quotes.final.declineReasonName { en, ar }` with `declineReasonKey`, documented (both APIs). |
| P50 | Older notices | See P57: removed when the test data runs again. |
| P51, P52, P49, P30, P36 | — | Live as documented; for your next test round. |
| P43 | Item photos | Content (C37): no product has a photo yet. |

## The list of 16 November

Only what's new or still open. The rest of that list was answered below (15 November) and is live.

| # | What | Status |
| --- | --- | --- |
| B1 | Push | **Server, done:** the server's Firebase key is for `cleany-ea0f7`, but Firebase refused every push to the customer's phones with **`SENDER_ID_MISMATCH`** (15 November, server log): the tokens the app sent were made by another Firebase sender. **Apps:** check that `google-services.json` / `GoogleService-Info.plist` are the ones from project `cleany-ea0f7` (project number and app ids `com.sayndtech.cleany`, `com.sayndtech.cleanypartner`), rebuild, and register the new token. **New on the server:** customer notices go out within a minute (job `push-new`); the Team app's notices are pushed too (job `partner-push`): a company's notices to every active login's installs (not the wallet's), an employee's to theirs, with `noticeId`, `kind` and the notice's `data`. iOS: the APNs key (.p8) is uploaded in Firebase → Cloud Messaging by Cleany's team. |
| C126 | Cleany's team of 2 | **Checked live (16 November):** Cleany with several short services: `POST /estimate` answers `workers: 1`, `maxWorkers: 1`; `/availability` `need.teamSize: 1` with free mornings. A "No team" comes from a team of 2 the app sends or works out from the table: use `need.teamSize` / `workers` / `maxWorkers` from the server. |
| C131, C137 | Plumbing | Content (Cleany's team, or the test data again: Rahul is trained for all five). |
| C147 | "How do I pay?" | **Done:** cash only (EN/AR), unless Cleany's team had already changed that answer. |
| C133, P50 | 12-hour times | **Done since 15 November, 14:48:** CLN-40033's notice (14:41) was written just before. The test data's own notices ("15/11 15:45") are 12-hour now too, once the test data is run again: "Mon 16 Nov, 10:55 AM" / "الاثنين، 16 نوفمبر، 10:55 ص". |
| C127 | The morning offer | **Checked live:** an Immediate `POST /estimate` (no `date` / `window`) is 125, no discount, as `POST /bookings` saves it. The 115 is `/availability`'s `promo` used for an Immediate booking: send `bookingType=immediate` and no `promo` comes. |
| C149 | Rescheduling an assigned booking | **Answer: intended,** now in the spec: back to `received`, no team (the team is told, `job_moved`); the company accepts and assigns again; the customer is told. |
| C143 | Clean-up | Cleany's team in the dashboard (see 15 November). |
| P54 | Cash later | **Done:** `can.collect` (delivered, `payment.status: due`); `POST /staff/deliveries/{id}/payment { method? }` (the driver) and `POST /shop/orders/{id}/payment` (the office) → collected; `NOT_DUE` otherwise. |
| P55 | One notice read | **Done:** `POST /notices/{id}/read` and `POST /staff/notices/{id}/read` → `{ id, unread }`; the push `data` has `noticeId`. |
| P56 | The cancellation's reason | **Done:** `cancellation.reasonName { en, ar }` on `GET /orders/{id}`. |
| P53, P40 | `employeeId` on candidates | **Live since 15 November** on all three candidate lists: the `/team` join can go. |
| C141 | The cart | Live since 15 November (see below). |
| C135 | CLN-40011 | See 15 November: typed during testing. |
| C144 | Why a Shop order was cancelled | **Done:** `cancel { by: you · cleany, reason, at }` on the customer's order. |
| C145 | Who brings it | **Done:** `driver` as soon as Cleany chose them (accepted or packed), by name; `phone` stays null (team members' own numbers aren't shared: Help & Support). |
| C146 | Late | **Done:** `tracking.late` once the delivery time has ended; on its way past its time, a new `eta` / `etaMin` 15 minutes ahead. |
| C148 | `{company}` in options | **Done:** pricing's first `subtitle`, provider and materials `cleany`, workers `auto`: fill in `{company}`. |
| C150 | `cancelReason` | **Done:** keeps the customer's reason (`plans`…); the company's words are `cancellation.companyNote`. |
| C151 | The receipt's address | **Done:** the company's address names its city once. |
| P43 | Item photos | Already sent (`photo { small, medium, large }`, public URLs) when the product has one: none uploaded yet (C37). |
| B6 | Arabic job titles | **Test data:** every sample employee has `jobTitleAr` (Grace too) once it's run again; Cleany's real team: the dashboard. |

## The second list of 15 November ("what's still needed from the backend")

Only the new numbers are here. The others in that list (C126–C128, P24, P27, P29, P31–P37, C100–C125, P19–P30) were
answered in the four deliveries below and are on the server; if one still behaves differently on a release build,
send the request and the answer.

| # | What | Status |
| --- | --- | --- |
| C143 | Clean-up on the live server | **Cleany's team, in the dashboard (no code):** CS-2026-0148: Cleany Shop → the order → Cancel (until it's delivered; the stock goes back). CLN-40016: Operations → Cancellations → accept or decline (a Super admin answers a request a company left waiting). |
| P51 | Two assigns at once | **Done:** accepting, assigning and booking a site visit run one at a time per company (with new bookings and moves), so two at once can't both take one member for overlapping visits: the second answers `MEMBER_NOT_FREE` (or `NO_TEAM_FREE`). A Shop driver: the last choice stands; each answer is the order then (read it again to see who has it). |
| P52 | Steps sent twice | **Done:** an order's accept, on the way, arrived, start and finish, a Shop order's accept, and a delivery's picked up, on the way and delivered answer **200 with the order as it is** once that step is done (nothing done or told twice). `WRONG_STEP` is only for a step that isn't open; its message no longer says "refresh the page". |
| C141 | The cart after ordering | **Done:** `POST /shop/orders` takes off the cart only what it ordered; a line added (or raised) meanwhile stays, with what's left of it. |
| C142 | Cancelling a cancelled order | **Done:** `ALREADY_CANCELLED` ("This order is already cancelled"), for the customer's cancel and the company's reject. `TOO_LATE` is only for packed / picked up. |
| C137 | Plumbing: no team | **Test data:** only Water leak and Blocked drains had a trained Cleany technician. The test data now trains Rahul for all five plumbing services (run it again on the server). For go-live it's C131: Cleany's team trains its own staff or switches those services off. |
| C136 | `POST /profile/password` | **Answer:** the route is `POST /auth/change-password { currentPassword, newPassword }` (documented under Auth); there's no `/profile/password`. |
| C133 | Quotation request notices | **Done:** a quotation request's notice is "Quotation request received · {ref}: {company} will book a free site visit with you" (the company's name; the company's bell: "book the free site visit"). Times in every booking notice are 12-hour: "Mon 16 Nov, 1:00 PM" / "1:00 م". |
| C135 | CLN-40011's text | **Answer:** not in the test data: a booking made on the live server during testing, with the text as it was typed. |
| P50 | 12-hour times in notices | **Done:** see C133 (Shop windows were already "2 PM–6 PM"). |
| C138 | The mobile placeholder | **Done:** `XXXX XXXX`. |
| C139 | The texts' placeholders | **Done (documented):** `{h}` hours (est_line, est_line_1, est_team, est_team_1), `{n}` workers (est_line, est_team), `{rate}` the hourly rate (est_line, est_line_1) or the VAT percent (est_vat), `{company}` (est_note, confirm_note). |
| C140 | 4 photos | **Done:** `limits.files` 4 (40 MB in all); a fifth answers `TOO_MANY_FILES`. |
| C132 | Shop statuses | **Done:** the full list is documented (`placed` → `confirmed` → `packed` → `out_for_delivery` → `delivered`, or `cancelled`), and each order has `statusLabel` in the request's language: show it for a status the app doesn't know. |
| P38, P40 | `employeeId` on candidates | **Done:** on `/orders/{id}/candidates`, `/orders/{id}/visit-candidates` and `/shop/orders/{id}/candidates` (null without a Team app login). |
| P39 | Searching the team | **Done:** `GET /team?q&page&pageSize` (`q`: a name in English or Arabic, the employee ID, phone or job title); `total`, `page`, `pageSize`, `pages`. Without `pageSize`: the whole team, as before. |
| P41 | Collected on delivery | **Answer:** yes, all or nothing (`collected: true` = the order's total; `false` = all of it still owed). No part payments for a Shop order. |
| P42 | `delivery.visit` | **Documented:** `{ id, ref, status, startAt }` (not `bookingId` / `start`): the visit's booking id, reference, status and arrival time. |
| P43 | Product photos | **Content (C37):** an item's `photo` is its product's photo; none are uploaded on the live server yet. |
| P44 | Runs the Shop | **Done:** `GET /me` › `company.shop` (true for Cleany's own company). |
| P45 | Card on delivery | **Done:** cash only: `POST /shop/orders` with `card_on_delivery` answers `CARD_PAYMENT_OFF`; `/app/config` › `values.shopPaymentMethods` (with `available`). CS-2026-0141 was placed before this. |
| P46 | Delivery rows | **Done:** My jobs' delivery rows have `customer.phone` and `delivery.type`. |
| P47 | Lines and the total | **Done:** the order's `money` adds `services` (the lines' amounts) and `materials` (the cleaning materials): services + materials = subtotal; subtotal − discount + vat = total. |
| P48 | Lines done | **Done:** once the job is completed, every line not skipped is `done: true`, state `done` (jobs finished before too). |
| P49 | Paying too much | **Done:** more than `money.balance` answers `AMOUNT_TOO_HIGH`. |

## The list of 15 November ("what's still needed")

Answered in four deliveries, in your list's order. **Done** = on the server once that delivery is deployed.
Decided by Cleany (15 November): an Immediate order takes any free time today (P37); durations are whole numbers and
quantities may have decimals (P25); the team size the customer picks decides the free times (C124); Home's brand line
and welcome texts come from the dashboard (C123).

| # | What | Status |
| --- | --- | --- |
| P34 | Fresh test data | **Done (delivery 1).** Run the test data again on the server (`deploy/hostinger/README.md`). For Sidra and for Cleany: a new cleaning order, a new request priced by quotation (Sidra: sofa and carpet cleaning, the quotation service Sidra offers; Cleany: the leak repair), one with its site visit booked; one job per employee (E1001–E1004) that can start now (it starts half an hour after the data is loaded); unread notices for both admins and the four employees. Each run also gives the five test accounts their password back (`cleany123`). See README section 7. |
| C134 | Forgot password tells which numbers have an account | **Done (15 November):** `POST /auth/forgot-password` and `POST /auth/otp/send` give an unknown number (or an account that can't sign in) the same "sent" answer as a real one, but send no code; the next step answers `OTP_INVALID`. A badly written number still answers `INVALID_CREDENTIALS`. |
| C128 | CLN-40010's timeline | **Done (delivery 1):** the sample quotations' steps now follow their site visit (the inspection when it was recorded, the quotation after it). |
| P33, C106 | `quotes.final` amounts | **Done.** Sample data (delivery 1): CLN-40008's amount agrees with its lines (340, VAT 0). Delivery 2: `subtotal` (parts + labour) + `vat` = `total` (= `amount`), `vatRate` a percent; `parts` is a number (the materials' total; each one in `materials`). |
| C126 | Cleany's team of 2 | **Done (delivery 2):** `workers: auto` never picks a bigger team than the company can send for these services (its members trained for every one), in `/estimate`, `/availability` and `POST /bookings`. `POST /estimate` answers `maxWorkers` (1–5): the workers picker's most. |
| C127 | The morning offer | **Done (delivery 2):** for Scheduled visits only, on its days in its time of day. `/estimate` applies it with `date` and `window` (send neither for Immediate), the same as `POST /bookings`; `/availability` shows it per time of day (`promo`). |
| C129 | Sign-up numbers | **Done (delivery 2):** sign-up and a new number (`POST /profile/phone`) take Qatar mobiles only: +974 and 8 digits starting with 3, 5, 6 or 7 (`NOT_QATAR_MOBILE`). Signing in still takes any number already on an account. |
| P24 | Passwords | **Done (delivery 2):** `PUT /staff/me/password` now has the admins' rule (`POST /me/password` already had it): 8–200 characters with a letter and a number, `WEAK_PASSWORD`. |
| P32 | `can.start` | **Done (delivery 2):** false until `startOpensAt` (an hour before the arrival). |
| P29 | `can.scheduleVisit` | **Done (delivery 2):** false once the visit is booked (`visit_scheduled`); `can.moveVisit` is true then (moving it: `POST /site-visit` again). `/orders` rows have `visitAt` (the site visit's time, booked or done). |
| P27 | Wallet notices | **Done (delivery 2):** the wallet's notices (transfers, funds, adjustments, low balance, order fees) aren't in `GET /notices` or its `unread` (nor `unreadNotices` on `GET /me`); they stay in the dashboard (which sends `X-Client: dashboard` to get them). |
| P35 | One language | **Done (delivery 2):** `GET /me` has `user.lang` only (`company.lang` is gone). |
| C120 | Cash only | **Done (delivery 2):** only `cash` is `available` in `values.paymentMethods`; the website's booking form offers cash only too (delivery 3). |
| P31 | The quotation's most | **Done (delivery 2):** up to QAR 1,000,000 in all (`QUOTE_TOO_HIGH`). |
| P36 | Slots for quoted work | **Done (delivery 2):** the customer's day and alternative day first, then the next 14 days, from the day after the site visit (the work never on the visit's day), in the customer's time of day (`window`). |
| P37 | Slots for Immediate | **Answer (delivery 2, documented):** Immediate takes any free time today, or tomorrow, whatever the time of day (`window` null); its `timeWindow` is only the earliest free time of day when it was booked. |
| C130 | `{company}` in the confirmation | **Done (delivery 3):** `text.confirm_note` and `text.est_note` say `{company}`: fill in the company's name. |
| C103 | Several problem places | **Done (delivery 3):** `problemLocation` takes a key or a list (1–7), kept as a list (`answers.problemLocation`); bookings before 15 November may have one key as a string. |
| C104 | This visit's address notes | **Done (delivery 3):** with `addressId`, send `address: { notes }` (up to 500): added to the saved address's notes for this visit only. |
| C105 | Typed answers, money, lines | **Done (delivery 3):** Swagger types `booking.answers`, `booking.money`, `lines[]` (and `cancellation.companyNote`) on `GET /bookings/{id}`. |
| C113 | The form's limits | **Done (delivery 3):** `limits.fields` (each question's `max` characters, or `min` / `max` for numbers, as `POST /bookings` checks them), `limits.saved_address` (`POST /addresses`' own: zone 10, street 60, building 20…), `limits.cancel_note` (500), `limits.review_comment` (1000). |
| C124 | `workers` before the schedule | **Done (delivery 3):** `workers` is asked on the property step, before the schedule, so the customer's team size decides the free times. |
| C111 | Suggestions | **Done (delivery 3):** `options.access_suggestions` and `options.request_suggestions` (`{ key, name }`): tap to add the line to the text. |
| C125 | Photos only | **Done (delivery 3):** the field is "Photos" (EN/AR); `limits` has no video sizes or types any more (6 photos, 10 MB each, 60 MB in all); `POST /bookings/{id}/files` answers `MEDIA_NOT_ALLOWED` for a video. The website's form was already photos-free. |
| C112 | No map link | **Done (delivery 3):** `common.location` has no `map` any more (the address's pin). |
| C107 | The company's note | **Done (delivery 3):** `cancellation.companyNote` (the company's words with its decision, e.g. why it declined), or null. |
| C114 | `skipReason` | **Answer:** free text: the team member's own words (up to 200 characters), not a key. |
| C121 | Review tags | **Done (delivery 3):** the keys of `values.reviewTags`; anything else answers `VALIDATION_ERROR`. Swagger's example fixed. |
| C122 | Shop cut-off | **Done (delivery 3):** `GET /shop/delivery` has `cutoffMinutes` (120) and each window's `closesAt`. |
| C100 | `vatRate`'s unit | **Done (delivery 3, documented):** a percent (5 = 5 %); 0 today. |
| C101 | Always there | **Done (delivery 3):** `booking.leadMinutes` and `booking.daysAhead` are required in Swagger (always sent). |
| C102 | The delivery's hours | **Done (delivery 3):** `delivery.window { from, to }` was on the order already; now on the orders list's rows too (null with a visit). |
| P19 | Field limits in Swagger | **Done (delivery 4):** each Team app request body's schema is the server's own rules: `maxLength`, `minimum`, `maximum`, patterns (issue 1000, findings 4000, work 1–30 lines of 300, material name 120, qty above 0 to 10,000, price and labour 0–1,000,000, duration 1–365, reasons 500, passwords 8–200…), and `employeeId`: E and digits (E1001). |
| P23 | Money on My jobs | **Done (delivery 4):** a job done with cash still owed stays in Past; its row has `money { total, collected, balance }` (balance above 0: still to collect, `POST /staff/jobs/{id}/payment`). |
| P30 | Errors naming the row, in Arabic | **Done (delivery 4):** `VALIDATION_ERROR` answers `field` (`materials[1].price`) and a `message` naming it, in Arabic with `Accept-Language: ar`. |
| P25 | Whole numbers? | **Decided and done (delivery 4):** `duration.value` is whole hours or days (1–365); a material's `qty` may have decimals (2.5 m of pipe). |
| P26 | Arabic titles | **Done (delivery 4):** `jobTitleAr` on `/team`, `/staff/me`, the order's `team` and the candidates (set in `POST` / `PATCH /team` and the dashboard), and the admin's `user.nameAr` (`PATCH /me { nameAr }`). The test accounts have them. |
| P20 | Dates | **Done (delivery 4):** My jobs' rows add `createdAt` (with `doneAt`); orders' rows and the order always have `createdAt` and `preferredDate`, a done job `completedAt`. |
| P21 | Icons; QAR and Qatar time | **Done (delivery 4):** `icon` on each service and catalogue type of `/services`. Money is always QAR; times are UTC (ISO 8601), shown in Qatar time; days are Qatar days. |
| P22 | How far ahead | **Answer:** a new order is accepted only on the customer's day or alternative day (quoted work: up to 14 days from the day after the visit; Immediate: today or tomorrow). Once they've passed every slot is `past`: ask the customer to move it, or `POST /unable`. |
| P28 | `login.employeeId` | **Done (delivery 4, documented):** `login { employeeId, enabled, lastLoginAt }` on each `/team` member: the Team app sign-in, E and digits, null until turned on (`POST /team/{id}/login`). |
| C27, C117 | Done (15 November) | The Terms of use and the Privacy policy published in English and Arabic (new versions with `changes`, which customers accept), and Help & Support's phone, WhatsApp, address, hours and 15 FAQs in the six categories (`GET /support`). |
| C131, B1, C109, C37, C108, C110, C116, C118, C119, C18, C53 | Cleany's team (content, no code) | Content. C131: Cleany's team either trains a team member for Taps/sinks, Water heater and Water pump (Team → skills) or switches those services off. |
| C123 | Home's brand line and welcome texts | **Done (delivery 3):** `GET /app/config` › `texts { brandLine, welcomeTitle, welcomeText }` in the request's language, set in the dashboard (Customer app → Home & pop-up → Home's texts); Cleany's defaults until the team changes them. |

## The list of 14 November

**Status:** **Done** (on the server once this step is deployed) · **Answer** (it already works this way) ·
**Decided** (Cleany's decision) · **Step 2** (the Partner app, next) · **Step 3** (Cleany Shop in the Partner app) ·
**Later** (after steps 2 and 3, in this list's order) · **Content** (Cleany's team fills it in the dashboard; no code).

## 0. The flows

| Part | Status | Answer |
| --- | --- | --- |
| 0.1 Normal service | Done | Works today: Start straight from `assigned`, photos when finishing and the cash against the total (README §5.4), My jobs with Active / Past (§5.2). |
| 0.2 Inspection service | Done | Exactly your flow, for every company (Cleany included): no initial estimate, no visit approval; the visiting employee records the inspection with photos and sends the quotation. README §5.3. |
| 0.3 Shop order in the Partner app | Done | Shop orders are delivered by Cleany's own company: its drivers are Cleany team members who sign in with an employee ID. The admin's side, Cleany's company only: New / Current / History with counts, the order's details, accept, reject with a reason (refunded), give the delivery to a team member (README §5.6). The driver: deliveries in My jobs, picked up, on the way, delivered with photos and the payment; "With my next visit" on that visit's job, handed over by its team (README §5.7). |
| 0.4 Other paths | Answer | Cancel request, reschedule and unable work as listed. An expired quotation stays `quote_sent` with `quotes.final.expired: true`; accepting it answers `QUOTE_EXPIRED` and the company can send a new one. |
| 0.5 Status names | Done | One list for both APIs, and each tab's statuses: README §6. `visit_approval` / `visit_approved` stay only on requests made before step 2; `reviewing` exists (rare). |

## 1. Most urgent (P1)

| # | Status | Answer |
| --- | --- | --- |
| C2 | Done | Customer `+974 5512 3456` / `demo@cleany.qa`, password `cleany123`, with sample bookings in every state (README §7). |
| P4 | Done | Admins `ops@sidra.qa`, `desk@sidra.qa`, `ops@cleany.qa`; employees `E1001`–`E1004` (README §7). |
| C7 | Done | Exactly your flow: README §3.1. The email's confirmation is one email with a button **and** a 6-digit code (24 hours); `POST /profile/email/resend` and `POST /profile/email/verify { code }`. |
| C80 | Done | Every answer is a field of `POST /bookings` (README §4.2) and comes back in `booking.answers`; the full body is in Swagger. |
| C81 | Decided | `frequency` is kept on the booking (and shown to the company), but repeat visits aren't created yet. Show it as the customer's wish ("weekly, ask the company"), not as booked repeats. How repeats will work comes later. |
| C82 | Done | `address.lat`, `lng`, `buildingName`, `floor`, `propertyType` (a saved address's too). |
| C85 | Done | `GET /bookings/{id}`: `events[] { kind, status, note, createdAt }` (the timeline), `booking.createdAt`, `onTheWayAt`, `arrivedAt`, `startedAt`, `completedAt`, `cancelledAt`, `rescheduled` (a count). The confirmed time: `startAt` and `timeConfirmedAt`; what the customer asked: `preferredDate`, `timeWindow`, `altDate`. |
| C86 | Done | `booking.money { subtotal, discountKind, discount, vat, total, paymentMethod, paymentStatus }` and `lines[] { typeKey, nameEn, nameAr, hours, rate, amount }`; the team size is `booking.workers`. |
| C87 | Done | `booking.answers`: `rooms`, `bathrooms`, `size`, `workers`, `hours`, `materials`, `wantsQuote` and every answer of the form. |
| C4 | Done | The status list: README §6. The policy's `reason` values are listed with `GET /bookings/{id}/policy` in Swagger. |
| C6, C92 | Later | Card payments wait for the card gateway Cleany chooses. Already there: `due { amount, reason: outstanding · late_fee, expiresAt }` on the booking. `payment: "pay_link"` and `POST /bookings/{id}/pay` come with the gateway. |
| C1 | Done | Najma had no team in the sample data (it has two members now, so its times are real). Cleany's AC technician works from 12:00, so AC mornings answer `no_team` (new reason) instead of `full`. Sidra's Fridays: the morning is `closed` (Cleany serves Fridays from 13:00) and the rest `no_team` (Sidra's team doesn't work Fridays). Answers change during the day because of the lead time (a time less than `leadMinutes` away becomes `past`) and as other bookings take the team. |
| Employee sign-in | Done, Decided | Built: employees sign in with their **employee ID** and password, not an email (README §3.3). Forgot password: the company sets a new one. Start from `assigned`: done. The employee's inspection and final quotation: done. My jobs (`GET /staff/jobs`): done. |
| Job photos | Done | Up to 4 photos on finish (README §5.4). |
| P6 | Done | As decided (0.2): `POST /orders/{id}/site-visit` from `received`, `POST /staff/jobs/{id}/inspection`, `POST /staff/jobs/{id}/final-quote`. |
| P18 | Done | As decided (0.3): the admin's side (README §5.6) and the driver's (§5.7). |
| P10 | Done | `GET /orders/{id}` is documented in full in Swagger (README §5.1); every step answers the same shape. |

## 2. Customer app

### 2.1 Sign-in, sign-up and codes

| # | Status | Answer |
| --- | --- | --- |
| C49 | Answer | Every code is valid **3 minutes** (was 1 minute until 22 November). Forgot password: after the code is checked, the new password can be set for 10 minutes (that's the "10 minutes"). The sign-up email's confirmation: 24 hours. |
| C51 | Done | The sign-in's `deviceName` shows in `GET /sessions` (README §4.7). |

### 2.2 App start

| # | Status | Answer |
| --- | --- | --- |
| C52 | Done | `GET /app/version` → `maintenance { on, message, until }` (it answers during maintenance; every other call answers `MAINTENANCE`). |
| C53 | Content | Cleany's team sets the minimum and latest versions and the store links in the dashboard → App versions. |
| C54, C13 | Done | `/app/config`: `nextAvailable.max` (4, set in the dashboard), `defaults { category, type }`, `options` (the allowed `when`, `who`, `everyDays`, `aheadDays`, `max`) and `values` (every list with its names). Swagger has the full example. |
| C36 | Answer | Both read the same switch (dashboard → App home → Shop). Use `/app/config` at start; `/search/home`'s is for the search screen. |
| C55 | Answer | `Accept-Language` only; `X-Locale` isn't read. |

### 2.3 Profile, devices, addresses

| # | Status | Answer |
| --- | --- | --- |
| C56, C24 | Done | `GET /sessions` (id, deviceName, platform, model, appVersion, signedInAt, lastSeenAt, current), `DELETE /sessions/{id}`, `POST /sessions/sign-out-others`; a signed-out device gets `SESSION_ENDED` at once. Send `X-Device-Model` for the model. |
| C23 | Done | `POST` / `DELETE` / `GET /profile/photo` (square WebP, private) and `photo { url, updatedAt }` on the profile. |
| C47 | Answer | The API lets a member change a verified email or number with a code sent to the new one (`POST /profile/email`, `/profile/phone`). If the app shouldn't offer it, hide it; tell us if the API must refuse it too. |
| C43 | Done | `GET /areas` (key, names, zones, GeoJSON `boundary`, `bounds`, `center`) and `GET /areas/lookup?lat&lng`. The outlines are pasted in the dashboard → Areas & hours: send us your 12 and we'll load them. `/companies?area=` unknown now answers `AREA_NOT_FOUND` like `/companies/nearby`. |
| C8, C44, C45 | Done | `propertyType`: `apartment`, `villa`, `office`, `commercial`, `other` (the same 5 as the form); `townhouse` isn't accepted (`VALIDATION_ERROR`). `floor` up to 10 characters. Limits: `zone` 10, `street` 60, `building` 20, `buildingName` 100, `unit` 40, `label` 40, `accessNotes` 500 characters. The pin is `lat` / `lng`; `mapUrl` stays optional. |
| C46 | Answer | Yes: `isDefault: true` (new or edited) makes the earlier default stop being it. |
| C58 | Done | `kind` (`home`, `work`, `other`); POST and PATCH answer the whole address. Errors: `VALIDATION_ERROR`, `AREA_NOT_SERVED`, `TOO_MANY_ADDRESSES` (20), `ADDRESS_NOT_FOUND`; the pin isn't checked against the area. `accessNotes` stays (the address's standing notes; a booking's own notes are `instructions`). |

### 2.4 Notifications, offers & news

| # | Status | Answer |
| --- | --- | --- |
| C59, C20 | Done | `group` on each item (bookings · offers · support · shop), the `offers` filter (`messages` still works), `unreadByGroup`; every `kind` by group: README §4.8 and Swagger. |
| C60, C20 | Done | `data.screen` (booking · shop_order · support_request · update · none) with `bookingId`, `shopOrderId` (a shop order's key: `orderId` isn't used, bookings are orders too), `supportRequestId`, `updateId`, `ref`: the same in the push, with `notificationId`, `kind`, `group`. |
| C48 | Done | `pages`. |
| C21, C61 | Done | Every type with `group`, `icon`, `locked` (Bookings, Cleany Shop orders, Support, Account) and `channels { push, email }` (`email` null: not emailed); `PATCH { key, enabled?, channels? }`. SMS isn't used for notices (no SMS for them, only for sign-in codes). |
| C62, C14 | Done, Content | `button`, `companyId`, `pinned`, link kind `book`. `photo` works: the live items have none yet; add one in the dashboard → App → Offers & news. |

### 2.5 Support, FAQ, legal

| # | Status | Answer |
| --- | --- | --- |
| C22 | Done, Content | `contact.phone`, `whatsapp`, `address`, `hours` (null until set in the dashboard → Support), each FAQ's `category` and `faqCategories` (the tabs). The FAQs themselves: Cleany's team adds them in the dashboard → Support. |
| C27 | Done | **Published (15 November):** the Terms of use and the Privacy policy in English and Arabic, and the FAQs (docs/legal). |
| C57 | Done | `url` (`https://cleany.qa/{en\|ar}/privacy`, `/terms`: the stores' link) and `changes` (what changed, written when publishing; null if not) on `GET /legal/{kind}`, and `title`, `changes`, `url` on each `pending` item (`/legal/status`, the profile's `legalPending`). `LEGAL_NOT_FOUND` is in Swagger. |
| C63 | Done | Rows: `createdAt`, `updatedAt` (the latest message or status), `lastMessage { from, body, createdAt }`, `resolution`. |
| C64, C11 | Done | Swagger documents every field; `booking { id, ref, startAt, preferredDate, serviceName }`; `photos[] { id, url, thumbUrl, width, height }`; `from`: `you` · `cleany`; a status item is `{ kind: "status", status, body: null }`; `agent` (the team member's first name); `resolution { key, name }` (reclean, refund, partial_refund, credit, explained, no_action, other), set by the team in the dashboard. |
| C34, C65 | Done | `GET /support`: `requestTypes` (`{ key, name, icon, aboutBooking }`, with **`late`** and **`quality`** new), `statuses`, `resolutions`, `limits` (description 5–2000, reply up to 2000, feedback 10–1000, 4 photos per request and per reply, 10 MB each). Photos on a reply: multipart `photos` on `POST /support-requests/{id}/messages`. The photo links are signed (they open without the token for a day) and `thumbUrl` is a 400 px copy. |

### 2.6 Home, catalogue, companies, search

| # | Status | Answer |
| --- | --- | --- |
| C37 | Done, Content | `photo` on each type (`GET /catalog/{key}` → `types[].photo`, and `featured[].photo`: the service's own, else its category's). The photos themselves: Cleany's team uploads them (dashboard → Categories & services → a service; Shop → Products); partners add their logo and cover in their profile. |
| C66 | Done | `GET /catalog` → `featured[] { category, type, name, summary, icon, pricing, photo }` (Home's featured services, chosen in the dashboard), and `featured` on each type. |
| C68, C41 | Done | `GET /catalog` → `families[] { key, name }`; `booking.windows[]` has `name`. |
| C19, C40 | Done, Content | Each type: `summary`, `included[]`, `excluded[]`, `teamSize` (null: from the hours), `audience { key, name }` (home · business · both), `defaultHours` (null: the minimum). Cleany's team writes them in the dashboard → Categories & services. |
| C69 | Done | Each type's `estimate { minHours, base, room, bath, sqm }` (null for a quoted service); `booking.estimate { roundTo, autoWorkers, maxWorkers, materialsPerHour }` (the Auto team table: [up to worker-hours, team]). The rate is each company's own: `providers[].services[].price`. |
| C70 | Done | `GET /catalog?include=providers`: each category's providers, Cleany first, with its services (Cleany offers what its company has switched on in the dashboard → Cleany's services). Quoted tiles: the types with `pricing: "quote"`. The extras (instructions, equipment, materials, team): the booking form's Extras step (`GET /booking/form`, 2.8). |
| C39, C71 | Done | `booking.policy { rescheduleMinHours: 24, freeCancelHours: 24, lateCancelFeePct: 50, siteVisitMinutes: 45, quoteValidDays: 3, confirmationNote }`; `booking.estimate.maxWorkers: 5` (the form's 1–5 is right). The site visit is **45 minutes**, not 2 h. Each category's `tips` ("Good to know") and the note after booking: written in the dashboard. |
| C67 | Done | `discounts.firstBooking { pct, categories, eligible }`: `categories` are the ones priced in the booking form; `eligible` true or false when signed in (null for a guest). |
| C72 | Done | `record=false` on `GET /catalog/{key}` and `GET /companies/{id}`. |
| C73, C9 | Done | `GET /catalog?include=types,providers` (one call at start); company rows add `about`, `website`, `materialsPerHour`, `rating`, `reviewsCount`, `jobsDone`. |
| C18, C42, C74 | Done, Content | Rows add `badges[] { key, name, icon }`, `languages[] { key, name }`, `responseMinutes` (the median time to answer a new request, last 90 days; null under 3), `jobsDone`, `promo`, `listing` (standard · featured · premium), `featured`, `coverPosition`; premium and featured show first. Cleany's team sets them on the company's page in the dashboard → Profile → In the app. Providers in `/catalog/{key}` have `logo` and `areas`. `logo` is null until the company uploads one. |
| C38 | Done, Content | `GET /companies/{id}` works for Cleany's own company (`kind: "cleany"`): badges, areas, languages, reviews (`/companies/{id}/reviews`). Its about text, logo and cover: Cleany's company profile; its badges and languages: the dashboard → Cleany's services → In the app. |
| C9, C91 (tags) | Done | Tags are the ids (`punctual`, `thorough`…); their names: `GET /app/config` → `values.reviewTags` (with `positive`). `items[].id` on `/companies/{id}/reviews`. The comment can be 1000 characters. `review.id` on the booking: 2.9. |
| C75 | Done, Content | Each category: `nameEn`, `nameAr` and `keywords` (both languages); search matches them ("maid", "مكيف"…). A first list is in; the team edits them in the dashboard → Categories & services. |

### 2.7 Availability and estimate

| # | Status | Answer |
| --- | --- | --- |
| C76 | Done | `area` or `addressId` (signed in) on `GET /availability` and `POST /estimate`: a company that doesn't work there answers `AREA_NOT_SERVED` at once (`AREA_NOT_FOUND` for an unknown area, `ADDRESS_NOT_FOUND` for an address not theirs). |
| C77 | Done | `GET /availability` takes the form's answers (`rooms`, `bathrooms`, `size`, `workers`, `typeHours=res_regular:3,deep_home:2`) and works out the hours and team as `POST /estimate` does (`need { hours, teamSize }` says what it used); `workers` is accepted (`teamSize` still works). Without answers: 2 hours, 1 person; without `types`: any member counts. Each time of day has `promo` (`{ kind: "morning", pct }` on the quiet mornings, else null). `no_team` is there. |
| C78, C25 | Done (part) | `POST /estimate`'s body schema is now in Swagger (from the server's rules: `hours` `{ typeKey: 1–8 }`, `workers` `"auto"` or 1–5, `materials` `company` · `customer`, `size` in m²). `quote` reasons: `family` (priced by quotation), `type` (a service without estimate rules), `mixed`, `big` (longer than the longest visit), `empty`. `discount.kind`: `first` (first booking), `morning` (quiet mornings), `company` (the company's offer). Rate limit: 120 a minute per address. |

### 2.8 Booking form

| # | Status | Answer |
| --- | --- | --- |
| C80–C82 | Done | Section 1. |
| C79 | Done | `GET /booking/form`: the steps, each family's questions per step (`{ key, required, when }`, with `conditions` saying which answer turns a `when` on), every question's label, placeholder and hint, every list of options and the limits, in the app's language, from the same kit as the website and the server's checks. A new category is asked its family's questions. |
| C5, C83 | Done | Swagger has every field and value: `contact.type` `individual` · `business`, `contact.business` (the company's name; there's no `contact.company`), `contact.vat`, `payment` `cash` · `card_on_site` (`pay_link` and online with the card gateway), `schedule.type` `immediate` · `scheduled`, `workers` `"auto"` or 1–5, `wantsQuote`, `materials` `company` · `customer`. |
| C10 | Done | `POST /bookings/{id}/files` (README §4.3). Send iPhone photos as JPEG. |

### 2.9 My bookings

| # | Status | Answer |
| --- | --- | --- |
| C85–C87 | Done | Section 1. |
| C16, C84 | Done | Rows: `company { id, kind, nameEn, nameAr }` (**`company` is now an object**; the name as text is `companyName`), `services`, `hours`, `workers`, `address`, `reviewed`, `completedAt`, `endAt`, `arrivedAt`, `cancelRequest`, and `counts` per tab. |
| C88 | Done | `team[] { id, name, nameAr, jobTitle }` (no personal phones: decided for the team's privacy; team members have no photos yet); the checklist: `lines[].state` (`done` · `skipped` · `todo`) with `skipReason` (the Team app sends `skipped: [{ id, reason }]`); `address.buildingName`, `floor`; parking goes in the access notes (the form's hint: "Security, parking, entry, gate code…"), no field of its own; `cancellation { id, reason, note, fee, feePct, free, refund, status, createdAt, decidedAt }`; `booking.cancelReason` and `cancelledAt`; `can.review` and `reviewUntil`: **30 days** after the visit (confirmed). |
| C17 | Done | `quotes.final`: `work`, `materials` (`name`, `nameAr`, qty, price, amount), `parts`, `labour`, `duration`, `amount`, `validUntil`, `expired`, `status`, `sentAt`, `decidedAt`, `declineReason`, **`declineReasonKey`** and **`basis`** (`site_visit`: priced after the site visit · `review`: from the request). A quotation is one price for the job (labour and materials), not per service. |
| C89 | Done | `GET /bookings/{id}/policy`: `reschedule.minHours` (24), `cancel.freeCancelHours` (24), `cancel.lateFeePct` (50), `cancel.paid`, `cancel.refund` (what would go back: paid less the fee) and `reasons[] { key, name }`. |
| C90 | Done | The cancellation reasons are exactly yours: `plans`, `mistake`, `time`, `price`, `other` (and `note`). **`reasonKey`** on `/quote/decline` and `/visit/decline` (`price`, `time`, `other_co`, `not_needed`, `other`; names: `/app/config` → `values.declineReasons`), with `reason` for the words. `/visit/decline` leaves the request `quote_declined` (the closed state of a quoted request; its event is `visit.declined`); `BOOKING_NOT_FOUND` is in Swagger. Only requests made before 14 November use the visit's approval. |
| C91 | Done | Tags are the ids; `comment` up to 1000 characters (600 in the app is fine); `review { id, rating, tags, comment, status, reply, createdAt }` on the booking; `status`: `published` · `pending_moderation` (a comment with a link) · `hidden`. |

### 2.10 Payments and receipts

| # | Status | Answer |
| --- | --- | --- |
| C6, C92 | Later | With the card gateway (section 1). |
| C35, C93 | Done | `GET /payments` rows: `source` (booking · shop: **Cleany Shop orders are in the list**), `kind` (charge · refund · cancellation_fee), `status` (pending · succeeded · failed · cancelled), `paidAt`, `collectedAt`, `collectedBy` (the team member, else "company"; "driver" for a shop order), `hasReceipt`, `receiptNo`, `booking { status, paymentStatus, startAt, company, services }` (`paymentStatus`: due · collected · outstanding · paid · refund_pending · refunded · partially_refunded · void), `shopOrder { status, paymentStatus }`. `card` and `txn` with the card gateway; refunds aren't linked to a charge until then (`refundOf`: later). |
| C94 | Done | The receipt adds `company.address`, `phone`, `vatNumber` (null: no VAT in Qatar today), `visit.end`, each payment's `collectedBy`, `card`, `txn`, and `refunds[]`; **`htmlUrl`**: the printable page as a signed link (7 days, no token: open it in a browser or share it). The shop receipt has `htmlUrl` too. |

### 2.11 Shop

| # | Status | Answer |
| --- | --- | --- |
| C95 | Done | `GET /shop/orders/{id}/receipt` once `can.receipt` (delivered, or paid online), and `?format=html` for the printable page (README §4.6). |
| C96 | Done | The order history: `GET /shop/orders?tab=past` with `counts { active, past }`; each order's timeline in `steps[]`; `payment { method, status, amount, paidAt, refundedAt, cardBrand, cardLast4, txn, receiptNo }` (status: due · collected · paid · refunded · void; the card's details with the gateway); `history[] { kind, status, at, by }` on the order, a moved delivery included (`kind: "moved"`). |
| C102 | Done | `delivery.window { from, to }` on every order (the customer's, the admin's and the driver's). |
| C31 | Done | "With my next visit": the order shows on that visit's job (`shopOrders`) and its team hands it over (README §5.7). `GET /shop/delivery` → `visit` adds `endAt` and `address`; `why` (a shut slot): `friday` · `closed` · `past` · `full`, in Swagger. |
| C98 | Done | The driver on `/track` (and on the order): the Cleany team member's name while it's on its way, with `steps`; the delivery photos on the order. A new order is `placed` before `confirmed`, with `shop_accepted`. `GET /shop/cart` without a sign-in or `X-Device-Id`: `CART_NEEDS_DEVICE` (in Swagger now). `POST /shop/orders/{id}/cancel`: `reason` optional (no body is fine). Buy again: `added` and `skipped` are product ids (skipped: out of stock or no longer sold). There's no live position of the driver: `/track` and the order have `mapUrl` (the delivery address on a map, from its pin). The error codes of `/shop/quote`, buy again, `PRODUCT_NOT_FOUND` and `SHOP_ORDER_NOT_FOUND`: in Swagger. |
| C32 | Done | Order rows: `summary { items: [{ productId, name, qty }] (the first three), more }`. |
| C33 | Done, Content | Products: `stock.count` (how many there are; `left` stays for "Only 3 left"), `usedByTeam` ("Used by our team", set per product in the dashboard → Shop → Products), `category` on an order's items. Products have no ratings (no product reviews). The photos: added in the dashboard → Shop → Products. |
| C97 | Done, Content | `GET /shop` categories: `nameEn`, `nameAr`, `icon`, `tint`, `photo`, `order` (set in the dashboard → Shop → Products → Categories; a first icon and colour are in). |

### 2.12 The spec in general

| # | Status | Answer |
| --- | --- | --- |
| C30, C99 | Done | Both APIs: request bodies from the server's own rules, answers typed from their examples, every path parameter, and the booking routes marked with their sign-in (Bearer, or the website's `X-Booking-Token`). |
| B2 | Done (part) | Each endpoint lists its error codes in Swagger (on the 400 answer; GETs on the 200 answer). |
| C100 | Answer | `vatRate` is a **percent** (`5` = 5 %), `0` today. Don't read ≤ 1 as a fraction. |
| C101 | Answer | `booking.leadMinutes` and `booking.daysAhead` are always sent. |
| C102 | Step 3 | See 2.11. |

## 3. Partner app

| # | Status | Answer |
| --- | --- | --- |
| Employee sign-in | Done, Decided | With the employee ID (not an email), README §3.3. |
| Photos when finishing | Done | `POST /staff/jobs/{id}/finish` with up to 4 `photos` (multipart); `finishPhotos` for the admin, the employee and the customer. |
| P6 | Done | As you wrote it: README §5.3. |
| P7 | Done | Up to 4 photos with the inspection (`multipart/form-data`, `photos`), in `siteVisit.photos` for the admin, the employee and the customer. |
| P8 | Done | `reason` optional (up to 500 characters; send `{}` without one), shown to the customer as `booking.cancelReason`. |
| P9 | Done | Allowed: the amount is kept as taken; `money.collected` and `money.balance` give "collected X of Y"; less than the total leaves `paymentStatus: outstanding`, the rest can be collected later, and the customer's booking shows it in `due`. |
| P18 | Done | Decided (0.3). The admin: `GET /shop/orders?tab=new|current|past`, `GET /shop/orders/{id}`, `POST …/accept`, `POST …/reject { reason }`, `GET …/candidates`, `POST …/assign { staffId }` (README §5.6). The driver: deliveries in `GET /staff/jobs`, `GET /staff/deliveries/{id}`, `POST …/picked-up`, `…/on-the-way`, `…/delivered` with photos and the payment; the visit's team hands over "with my next visit" orders (§5.7). |
| Order totals | Done | `GET /orders` → `counts { new, upcoming, active, past, total, completed, waiting }`; `waiting` = the New tab plus the accepted orders still without a team. |
| P10 | Done | Section 1. |
| P14 | Done | `quoteRules { vatRate (percent), validDays, visitMinutes }` on the job and the order. |
| P17 | Done | `startOpensAt` on the order, the job and My jobs' rows: an hour before the arrival time (the API doesn't refuse an earlier start). |
| P11 | Done | `window { key, from, to }` on the order rows and the order (`timeWindow` stays the key). |
| P12 | Done | `GET /orders/{id}/slots?day=`: every half hour inside the customer's time of day, `free` or a `reason`; then `POST /accept`. |
| P13 | Done | `GET /orders/{id}/visit-slots?day=` with the free `technicians` per time; the visit's length is `quoteRules.visitMinutes` (45). |
| P16 | Done | `jobsToday` on each member of `GET /team`. |
| P15 | Answer | README §6: `quote_accepted` and `inspected` are in **New** (the company has the next step), `visit_scheduled` and `quote_sent` in Current. |
| P4 | Done | Section 1. |
| P5 | Done | Every kind for admins and employees with its `data` (README §5.5); employees have their own bell (`GET /staff/notices`) and push registration (`POST /staff/devices/register`). Push itself waits for Firebase (B1). |

## 4. Both apps

| # | Status | Answer |
| --- | --- | --- |
| B1 | Content | Cleany's team creates the Firebase apps (`com.sayndtech.cleany`, `com.sayndtech.cleany.partner`, and the iOS APNs key) and puts the service account on the server. |
| B2 | Done (part) | See 2.12. |
| B3 | Answer | `MAINTENANCE` and `APP_UPDATE_REQUIRED` use the normal failure answer: HTTP 400 for writes, HTTP 200 with `success: false` for GETs. |

## 5. Decided (no action)

Agreed: `DELETE /profile` deletes at once; the address's pin is `lat` / `lng`.
