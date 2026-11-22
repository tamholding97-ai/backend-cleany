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
| Categories | Each shop's own (delivery 3): its company adds, names, orders, switches off and removes its categories and the subcategories under them. Cleany's team keeps Cleany's own shop's, can change any shop's, and can hide one from the app with a note the company sees. |
| Which branch delivers | A branch delivers to its delivery areas (none: every area) and, with a radius, within so many km of its map pin. The order goes out from the branch that delivers to the address, is open, is nearest, and has everything in stock (delivery 3). A shop without branches delivers to every area. |
| The shops list | Every shop in the app, open ones first and closed ones at the bottom; with the customer's location, the ones that deliver there nearest first and the ones that don't at the end; without a location, all of them (Qatar). Cleany's own shop stays the banner at the top. |
| Delivery fee | By distance: the shop's fee covers so many km from the branch, each km more (or part of one) adds so much (both per shop; 0 a km: the same fee anywhere). Free delivery from an amount, as before. |
| Delivered now | "Arriving in 20–40 mins", for shops that turn it on (Cleany's own shop keeps its delivery windows). The arrival time: the branch's preparation, the drive at 30 km/h, 10 minutes at the door; the order keeps it. |
| Prices | One price per shop (not per branch); offers as a price before the offer. "Buy 1 Get 1" comes later. |
| Order steps (delivery 4) | The shop (owner or manager) accepts or rejects, marks it ready for pickup and assigns the driver; the driver picks it up, is on the way, delivers (with the photo). The customer is told when it's accepted, on its way and delivered. |
| Live tracking (delivery 4) | A small Socket.IO service next to the APIs, sharing the database (Postgres LISTEN/NOTIFY): rooms by the token (the customer their orders, the company its orders and drivers, the driver their deliveries, Cleany's team by permission). The driver's position about every 5 seconds while a delivery is out (by the socket, or an HTTP call in the background), the arrival time worked out again with each one, positions shared only from pickup to delivered or cancelled and deleted 30 days after. Asking every few seconds stays as the fallback. |
| Driver's number | Shown to the customer only while the delivery is under way. |
| Drivers | The Team app, not a new app. |
| Products | Live straight away; Cleany can hide any product; a "review new products" switch per shop. |
| Baskets | One shop per basket (already so since C170). |
| Joining | The partner application that exists today (Cleany can also add a shop for a company itself). |
| Later | A staging server, and the database's own row-level security, in the plan's later deliveries. |

The section's name, "Cleany Mart", is a text in the dashboard (Customer app → Home & pop-up → texts), not code.

## Who uses what

| Who | Where | API |
| --- | --- | --- |
| Cleany team | Main dashboard: Cleany Shop → Shops, Products & stock, Shop orders, Delivery & drivers | Dashboard API |
| Shop owner (a partner company) | Company dashboard → Shop | Companies API |
| The shop's team and drivers | Team app | Companies API (`/staff`) |
| Customer | Cleany app → Shop tab | App API |

## A shop's status

`setup` (being prepared, out of the app) → `active` (in the app, taking orders) → `suspended` (out of the app for now)
or `closed` (for good). Cleany sets it (PATCH `/shop/stores/{key}` `{ status, statusReason }`); the shop's company gets a
`shop_status` notice with the reason. Suspended or closed: no new orders, the open ones carry on.

A shop is **in the app** (`live`) while it's active and its company is onboarded and active (`partner_status` and
`account_status` both `active`; Cleany's own shop: while it's active). So a suspended company's shops leave the app by
themselves. **Active** is refused (`STORE_NOT_READY`, `details.missing`) until the shop has: its company onboarded and
active, a branch that's on, a product on and in stock, and a logo (Cleany's own shop: a product in stock).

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

Planned (each with its own migration):

- Delivery 4: the order steps below, the driver's steps, the delivery photo (`shop_delivery_proofs`), failed deliveries,
  pushes sent at once, the companies' web Orders page, the driver's contact; the Socket.IO service with the drivers'
  positions (`shop_driver_positions`, deleted after 30 days) and the arrival time worked out again as they move.
- Then: company users' roles (owner, branch manager, products, orders, drivers, accounts) with the branches they cover,
  invitations instead of passwords the owner sets, drivers (vehicle, plate, licence, availability, branches); the shop's
  version of the sign-up form; companies changing their shop's profile and delivery settings.
- Then: returns (`shop_returns`, `shop_return_items`), the change log with before and after for the shop's side,
  document expiry dates and renewals, the shop's reports (Excel and PDF), the database's row-level security.
- Then: card payments and the shops' settlements; a staging server.

## Order steps (delivery 4)

The requirements' steps are New, Accepted, Preparing, Ready for pickup, Driver assigned, Picked up, On the way,
Arriving, Delivered, Completed, with Rejected, Cancelled, Delivery failed and returns. So that the apps already in use
keep working, orders keep today's `status` (`placed`, `confirmed`, `packed`, `out_for_delivery`, `delivered`,
`cancelled`) and get a `stage` with the finer step; the apps switch to `stage` with the "update required" check.

The driver's steps: assigned → accepted → arrived at the shop → picked up → on the way → arrived at the customer →
photo → delivered. **The photo**: "arrived at the customer" opens a slot for that order and driver (about 30 minutes);
the photo goes up against that slot, once; "delivered" is refused without it. The server can't tell a camera photo from
a gallery one: the app opens the camera only. A delivery that can't be photographed or finished goes to "delivery
failed" with a reason (given to another driver, or back to the branch, its stock back).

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

The details and examples: each API's Swagger (`/api/docs`).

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
- Later: the order's new steps and the live map (deliveries 4, 5);
  in the Team app, the driver's steps, the camera-only delivery photo and the position while a delivery is out
  (background location: Google Play's declaration and prominent disclosure, Apple's "Always" reason, the Privacy policy).

## For the design team

Customer: the Mart page (banner, big brands near you, all stores with distance, arrival time and fee), a shop's page
with its categories and subcategories, the product page with sizes and packs, search grouped by shop, the cart's
discount and fee lines, checkout's "Arriving in 20–40 mins", the closed and empty states, the live map with the arrival
time. Team app: the driver's steps and the camera screen. Dashboards: already in place for delivery 1 (Shops: Status,
Branches; company Shop: status banner, Branches), delivery 2 (Products & stock: Import, the product's brand, unit, SKU,
barcode, warnings, safety data sheet and limit, its sizes, more photos, each branch's stock; the team's Review and its
tabs To review and Hidden by Cleany; the shop's "review new products" switch) and delivery 3 (Categories for each shop,
with photos, order, on/off and Cleany's hide; a branch's delivery radius; the big brand switch; the fee by distance
and delivering now in Delivery & drivers); more screens with each delivery.

## Still open

The card gateway (and with it who collects the money and pays the shops), the maps provider (routes, traffic,
arrival times), the SMS provider (invitations by SMS), the documents each kind of shop must give under Qatar's rules,
the commission and payout terms, and whether Cleany's own drivers deliver for shops.
