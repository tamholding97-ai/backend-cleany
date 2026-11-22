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
| Payment at launch | As today: the customer pays the shop in cash on delivery; Cleany's fee (the shop's commission %) comes from the shop's company wallet when it accepts an order, back if it's cancelled. Cards, balances owed to shops and payouts come with the card gateway (the requirements' open question). |
| Which branch delivers | The first branch that's on (the main one first, then in order) whose delivery areas include the address's area; from delivery 2 also with everything in stock. A shop without branches delivers to every area. |
| Live tracking | The driver's app sends its position about every 10 seconds while the delivery is out; the customer's app asks about every 10 seconds. Positions are deleted 30 days after delivery. A live push channel can come later. |
| Drivers | The Team app, not a new app. |
| Products | Live straight away; Cleany can hide any product; a "review new products" switch per shop. |
| Arrival time | Preparation time + a travel estimate from the distance, until a maps provider is chosen. |
| Baskets | One shop per basket (already so since C170). |
| Joining | The partner application that exists today (Cleany can also add a shop for a company itself). |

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
- `shop_store_categories`: the categories a shop chose from Cleany's list, in its order, some hidden. The categories its
  products are in count too (after the chosen ones); a product put in a category adds it at the end.
- `shop_subcategories`: a shop's own subcategories under one of its categories; `shop_products.subcategory_id`.

Planned (each with its own migration):

- Delivery 2: product images (several), sizes and packs as sibling products of a group (`group_id`, each its own price,
  SKU, barcode and stock, so baskets and orders stay per product), brand, unit, warnings, safety data sheets, statuses
  (draft · review · published · hidden), purchase limits, stock per branch (`shop_branch_stock`; the product's stock is
  their total), stock held from order to delivery, low-stock notices, Excel/CSV import with a preview.
- Delivery 3: company users' roles (owner, branch manager, products, orders, drivers, accounts) with the branches they
  cover, invitations instead of passwords the owner sets, drivers (vehicle, plate, licence, availability, branches).
- Delivery 4: the order steps below, the driver's steps, the delivery photo (`shop_delivery_proofs`), failed deliveries.
- Delivery 5: drivers' positions (`shop_driver_positions`, deleted after 30 days), the arrival time.
- Delivery 6: returns (`shop_returns`, `shop_return_items`), the change log with before and after for the shop's side,
  document expiry dates and renewals, the shop's reports.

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
- `GET|PUT /shop/store-categories`; `POST /shop/subcategories`, `PATCH|DELETE /shop/subcategories/{id}`.
- Products take `subcategory`; shop orders have `branch` and filter by `branch`.

Dashboard API (Cleany): the same branch, category and subcategory calls for any shop; `PATCH /shop/stores/{key}`
`{ status, statusReason }`; `POST /shop/categories`, `DELETE /shop/categories/{key}` (Cleany's list).

The details and examples: each API's Swagger (`/api/docs`).

## For the app team

- The Mart page from `GET /shop/mart`; a shop's page from `GET /shop?store=…` (its categories, then subcategories,
  then products); ask `?area=` with the chosen address's area to grey out shops that don't deliver there.
- Later: sizes and packs on the product page (delivery 2); the order's new steps and the live map (deliveries 4, 5);
  in the Team app, the driver's steps, the camera-only delivery photo and the position while a delivery is out
  (background location: Google Play's declaration and prominent disclosure, Apple's "Always" reason, the Privacy policy).

## For the design team

Customer: the Mart page (banner, "Companies & stores"), a shop's page with its categories and subcategories, the
product page with sizes and packs, the closed and empty states, the live map with the arrival time. Team app: the
driver's steps and the camera screen. Dashboards: already in place for delivery 1 (Shops: Status, Branches,
Categories; company Shop: status banner, Branches, Categories); more screens with each delivery.

## Still open

The card gateway (and with it who collects the money and pays the shops), the maps provider (routes, traffic,
arrival times), the SMS provider (invitations by SMS), the documents each kind of shop must give under Qatar's rules,
the commission and payout terms, and whether Cleany's own drivers deliver for shops.
