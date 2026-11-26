# Cleany apps: the backend guide

For the developers of the **Cleany customer app** and the **Cleany Partner app** (the Team app), and for the Claude
that helps them. Read this file first, then `REQUESTS.md` (the answer to your list "What the Cleany apps need from the
backend", item by item). For every field, type and error code, the live Swagger is the source of truth.

Last updated **14 November 2026** (step 1 of your requests; step 2: the quotation flow, the end of a job, My jobs
and notifications, the admin's helpers; step 3: Cleany Shop's orders in the Team app, the drivers' deliveries and
what the customer sees). Each later step adds a "What changed" section here (section 8).

> **For Claude:** treat this guide and the Swagger JSON as the contract. Fetch `…/api/openapi.json` of each API when
> you need a field's exact name or type, branch on `code` (never on `message`), and keep every status name in one
> place in the app (section 6). Items marked **step 2** or **step 3** are not on the server yet: build the screen,
> keep it behind a flag, and wire it when this guide says it's done.

## Contents

1. The two APIs
2. Every request: headers, answers, errors, tokens, photos
3. Signing in (customer, company admin, employee)
4. The customer app: booking and after
5. The Partner app: the admin and the employee
6. Statuses and tabs (one list for both apps)
7. Test accounts
8. What changed (step by step)
9. What comes next

---

## 1. The two APIs

| App | API | Base URL | Swagger (try it) | Swagger JSON |
| --- | --- | --- | --- | --- |
| Customer app | App API | `https://app-api.cleany.qa/api/v1` | `https://app-api.cleany.qa/api/docs` | `https://app-api.cleany.qa/api/openapi.json` |
| Partner app (admin and employee) | Companies API | `https://partner-api.cleany.qa/api/v1` | `https://partner-api.cleany.qa/api/docs` | `https://partner-api.cleany.qa/api/openapi.json` |

Both share one database: an order the customer books in the App API is the same order the company sees in the
Companies API (the booking `id` is the order `id`). On a developer's computer they run on ports 4130 (App API) and
4230 (Companies API).

Since 14 November the Swagger of both APIs has **real schemas**: request bodies are generated from the same rules
the server checks them with (types, required fields, allowed values, lengths, ranges, defaults), and answers from
their examples.

## 2. Every request

### Headers

| Header | Value | Notes |
| --- | --- | --- |
| `Accept-Language` | `en` or `ar` | **The only language header read** (`X-Locale` is ignored). Error messages, labels, notices and legal texts come back in it. |
| `X-Platform` | `android` or `ios` | Every call from the apps |
| `X-App-Version` | the app's version, e.g. `1.4.0` | Compared with the minimum version (`APP_UPDATE_REQUIRED`) |
| `X-Device-Id` | a stable id per install | Needed for the cart, push, devices and "recently viewed" (`CART_NEEDS_DEVICE`, `INVALID_DEVICE_HEADERS` without it) |
| `X-Device-Model` | the phone's model, e.g. `iPhone 15` | Optional: shown in the signed-in devices list (`GET /sessions`) |
| `Authorization` | `Bearer <accessToken>` | Signed-in calls |
| `X-Booking-Token` | a booking's `trackingToken` | Only the website (a booking without an account); the apps don't need it |

### Answers

```json
{ "success": true, "data": { … } }                                   // HTTP 200, or 201 when something is created
{ "success": false, "code": "BOOKING_NOT_FOUND", "message": "…" }      // a failure
```

- **POST / PUT / PATCH / DELETE failures:** HTTP **400**.
- **GET failures:** HTTP **200** with `success: false` and an empty `data` (`null`, `[]` or an empty page), so a
  screen shows its empty state. **Check `success`, not only the HTTP status.**
- **401** only for sign-in and token problems: on `TOKEN_EXPIRED` refresh the tokens and retry once; on any other 401
  (`AUTH_REQUIRED`, `TOKEN_INVALID`, `SESSION_ENDED`, `REFRESH_TOKEN_*`, `ACCOUNT_SUSPENDED`…) sign in again.
- **429** `TOO_MANY_REQUESTS` from the server's front door when one address floods it; `TOO_MANY_ATTEMPTS` (HTTP 400)
  for per-account limits. Treat both as "wait a moment".
- `message` is ready to show, in the `Accept-Language` language. Each endpoint's codes are listed in Swagger.
- Companies API: a refused field (`VALIDATION_ERROR`) also has `field`, its path (`materials[1].price`), which
  `message` names too, in English or Arabic. Every request body's limits are in its Swagger schema.

### On any call

- `MAINTENANCE`: Cleany's team switched maintenance mode on. Show `message` (it's the team's text) and retry later.
  Not answered by `/app/version`, `/app/errors` and `/legal/{kind}`, so the app can still start and show the texts.
- `APP_UPDATE_REQUIRED`: the app is older than the minimum version of its platform. Show "please update" with
  `storeUrl` from `GET /app/version` (call it at start; it never answers `APP_UPDATE_REQUIRED` itself).

### Tokens

- App API: `accessToken` valid `expiresIn` seconds (900); `refreshToken` until 7 days without a sign-in or a
  refresh (`refreshTokenExpiresAt`). `POST /auth/refresh { refreshToken }` answers a new pair and the old refresh
  token stops working; using an old one again answers `REFRESH_TOKEN_REUSED` and signs that session out everywhere.
- Companies API: `expiresIn` 900 and `refreshExpiresAt` (30 days from the last use); reusing an old refresh token
  answers `SESSION_ENDED`. Admins refresh with `POST /auth/refresh`, employees with `POST /staff/auth/refresh`.
- Refresh once and retry the call. Never refresh twice in parallel with the same token (the second one counts as
  reuse): queue the calls while one refresh runs.

### Values

- Times are ISO 8601 in UTC (`2026-11-16T10:00:00.000Z`); show them in Qatar time (UTC+3, no daylight saving).
  Days are `YYYY-MM-DD` in Qatar time.
- Money is in QAR, numbers with up to 2 decimals. `vatRate` is a **percent** (`5` = 5 %); it is `0` today.
- Ids are UUIDs; references look like `CLN-40001` (bookings).

### Photos you send

- On the live server one request can carry up to **12 MB** in all (`POST /bookings/{id}/files` up to 110 MB).
  Over that, the server's front door answers HTTP **413** before the API sees it (not JSON). So shrink photos
  before sending (about 2000 px on the long side, JPEG quality 80: usually under 1 MB each); then 4 photos fit
  easily, although each one may be up to 10 MB.
- iPhone photos: send them as JPEG (HEIC photos coded in HEVC answer `MEDIA_NOT_ALLOWED`).

## 3. Signing in

### 3.1 Customer app (App API)

**Sign-up with the mobile number and the email** (the app's flow):

1. `POST /auth/register { name, phone, email, password, acceptedLegal }` → a 6-digit code **by SMS** to the mobile
   number (valid 3 minutes; `resendAfterSeconds` 60; call again to resend). Neither the number nor the email may belong
   to another account (`PHONE_ALREADY_EXISTS`, `EMAIL_ALREADY_EXISTS`). `acceptedLegal: { terms, privacy }`: the
   `version` of each text shown (`GET /legal/terms`, `GET /legal/privacy`).
2. `POST /auth/register/verify { phone, code, deviceName? }` → the account is created and signed in (tokens and
   `member`). The mobile number is verified (`phoneVerified: true`); the email is saved **unconfirmed**
   (`emailVerified: false`) and **one email** goes to it with a **Confirm my email** button and the same as a 6-digit
   code, both valid 24 hours.
3. The email never blocks anything: the member can book straight away. In Profile, while `emailVerified` is false:
   show "Confirm your email", a field for the code (`POST /profile/email/verify { code }`) and **Send email again**
   (`POST /profile/email/resend`: a new email, the earlier code and button stop working; within a minute it sends
   nothing and answers `resendAfterSeconds`). The button opens a page on the API (English and Arabic) that confirms
   it; the app sees it on the next `GET /profile`.

**Booking needs no extra code:** the account's mobile number was confirmed at sign-up. (A booking's contact phone can
be another number; it is the number the team calls.)

**Signing in:** `POST /auth/login { phone | email, password }`, or by code (`POST /auth/otp/send` →
`POST /auth/otp/verify`), or Google / Apple (`POST /auth/google`, `/auth/apple`). Two-step verification, when the
member turned it on, answers a challenge for `POST /auth/2fa/verify`.

**Forgot password:** `POST /auth/forgot-password { phone | email }` (a code, 3 minutes) →
`POST /auth/forgot-password/verify` (then the new password can be set within 10 minutes) →
`POST /auth/reset-password`.

**SMS on the test server:** until the SMS gateway is connected, no SMS is sent. Ask Cleany's team for the fixed test
code the server accepts (`SMS_FIXED_CODE`), or use the test accounts (section 7), which sign in with a password.

Passwords: 8–72 characters with an uppercase letter, a lowercase letter, a number and a symbol (`WEAK_PASSWORD`).

### 3.2 Partner app: the company's admin (Companies API)

The company's **owner and managers** sign in with their **email and password**, the same login as the company's
pages on admin.cleany.qa: `POST /auth/login { email, password }` → `accessToken`, `refreshToken` and `account`
(the same as `GET /me`: the user with its `role`, the company). Forgot password: `POST /auth/forgot-password { email }`
emails a link to choose a new password in the browser (3 days, once); the app then signs in again. Companies don't
register in the Partner app (they apply on the website), and the app has no wallet or services screens.

**Roles** (Cleany Mart step 5): a login is the owner, a manager, a branch manager, products, orders or accounts.
`GET /me` → `user.role`, `user.roleName { en, ar }`, `user.branches` (a branch manager's, or an orders login kept to
some) and **`user.can`**: what the role opens (`bookings`, `team`, `teamEdit`, `drivers`, `shopView`, `shopOrders`,
`catalogue`, `stock`, `shopSettings`, `walletView`, `money`, `reports`, `company`, `logins`). Show only those
sections; a call the role doesn't make answers `NOT_ALLOWED` (a GET with 200, like every GET failure). The Swagger
lists each call's roles.

**A company that only runs a shop** (Cleany Mart step 6, added by Cleany with its shop): `GET /me` →
`company.offersServices` false and `user.can.bookings` false. It has no bookings, schedule, hours, services, profile or
reviews: show its shop orders and deliveries only.

### 3.3 Partner app: the employee (Companies API, `/staff`)

**Employees sign in with their employee ID, not an email** (decided 14 November; built 12 November):

- The company turns the sign-in on for a team member and sets the password (dashboard → Team → the member → Team
  app sign-in, or `POST /team/{id}/login`). The member gets an **employee ID** like `E1001` (unique across companies).
- `POST /staff/auth/login { employeeId, password }` → tokens and `staff` (id, employeeId, name, company).
- `GET /staff/me`, `PUT /staff/me/password { currentPassword, newPassword }` (8 characters or more),
  `POST /staff/auth/refresh`, `POST /staff/auth/logout`.
- **An invitation** (Cleany Mart step 5): the company sends the member a link or a code (`ABCD-EF23`) by WhatsApp or
  SMS; the member chooses their own password (7 days, once). In the app, "I have an invitation" on the sign-in screen:
  `GET /staff/auth/join?code=…` → `{ employeeId, name, nameAr, company { nameEn, nameAr }, expiresAt }` (spaces,
  dashes and small letters are fine), then `POST /staff/auth/join { code, password }` → as signing in (tokens, `staff`)
  with `employeeId`: they're signed in. `INVITE_INVALID`: wrong, used, expired or withdrawn (ask the company for a new
  one). The link opens a web page that does the same; the member then signs in to the app.
- **Forgot password:** there is no email; the company sets a new one on the member's page (it signs the member out), or
  sends a new invitation.
- An employee's token works only on `/staff/…`, and an admin's token doesn't work there.

**One sign-in screen for both:** one field "Email or employee ID" and the password. If the text contains `@`, call
`POST /auth/login`; if it looks like an employee ID (`E` and digits), call `POST /staff/auth/login`. Keep which one
signed in, to call the right endpoints afterwards.

## 4. The customer app: booking and after

### 4.1 Booking a service

1. `GET /catalog`: the categories (photo, family, pricing), the booking rules (`booking.leadMinutes`,
   `booking.daysAhead`, `vatRate`, times of day…), closed days, discounts.
2. `GET /catalog/{category}`: its services (types) and the companies offering them (Cleany first).
3. `POST /estimate`: the price while the customer fills in the form (or `quote` when it's priced by quotation).
   Rate limit: 120 a minute per address; call it when an answer changes, not on every keystroke.
4. `GET /availability?company&types&hours&teamSize&from&days` (`types` comma-separated; `hours` and `teamSize`
   from the estimate): each day's times of day (`morning`, `afternoon`, `evening`): free (`ok`, with the first
   `start`), or `reason`:
   - `past`: over, or less than the lead time away (today's answers change as the day goes on);
   - `closed`: Cleany or the company is closed then (a Friday for a Saturday–Thursday company, a closed day);
   - `no_team`: not enough people trained for these services work then, even with no other visits (new on 14
     November): another time or another company;
   - `full`: they're busy with other visits then, or the visit doesn't fit.
   `next`: the next four free times.
5. `POST /bookings`: the request (below). Answers `{ id, ref, status: "received", pricing, total, … }`.
6. `POST /bookings/{id}/files`: the photos and videos of step 5 of the form, right after (below).
7. `GET /bookings/{id}`: the booking.

### 4.2 `POST /bookings`

The full schema is in Swagger. In short:

| Field | What |
| --- | --- |
| `companyId` | The company chosen (omit: Cleany) |
| `category`, `types[]` | The category and its services (1–10) |
| `rooms`, `bathrooms`, `size`, `workers` (`"auto"` or 1–5), `hours` (`{ typeKey: 1–8 }`), `materials` (`company` · `customer`), `wantsQuote` | The estimate's inputs, as in `POST /estimate` |
| `schedule` | `{ type: "immediate" }` or `{ type: "scheduled", date, window: morning · afternoon · evening, altDate? }` |
| `contact` | `{ type: individual · business, name, phone, email?, business?, vat? }` (`business` is the company's name) |
| `address` | `{ area, zone, street, building, buildingName, unit, floor, lat, lng, propertyType, mapLink, notes }`, or `addressId` (a saved address) when signed in |
| `instructions` | Notes for the team (1000 characters) |
| `payment` | `cash` (default). **Cash only for now** (`/app/config` `values.paymentMethods`: only cash is `available`); card payments wait for the card gateway |
| `idempotencyKey` | A key made once per form: sending it again (a retry) answers the same booking |
| **The form's answers** | Top level, as the form asks them per family (each optional, checked against its allowed values): |
| `propertyType` | `apartment` · `villa` · `office` · `commercial` · `other` |
| `frequency` | `once` · `daily` · `weekly` · `monthly` (kept on the booking; repeat visits aren't created yet) |
| `equipment` | `cleany` (the team brings it) · `customer` |
| `description` | What needs doing / the problem (2000 characters) |
| `started` | Maintenance: `today` · `days` · `weeks` · `unsure` |
| `urgency` | `urgent` · `soon` · `flexible` |
| `problemLocation` | Repair: `kitchen` · `bathroom` · `living` · `bedroom` · `outdoor` · `whole` · `other` |
| `requiredServices[]` | Facility management: `cleaning` · `hvac` · `electrical` · `plumbing` · `pest` · `landscaping` · `pools` · `waste` · `security` · `reception` · `handyman` |
| `contract` | `one_time` · `monthly` · `yearly` |
| `facilityType` | `residential_building` · `compound` · `office_building` · `retail` · `hotel` · `warehouse` · `school` · `healthcare` · `other` |
| `totalArea`, `floors`, `facilityUnits`, `units` | Facility management: numbers |
| `taxNumber` | A business's tax number (or `contact.vat`) |
| `termsVersion` | The Terms version accepted on the last step |

Every answer is kept on the booking (`booking.answers`) and shown to the company and its team.

### 4.3 Photos and videos with a request

`POST /bookings/{id}/files`, `multipart/form-data`, field **`files`** (one or more), right after `POST /bookings`:

- **photos only** (since 15 November; a video answers `MEDIA_NOT_ALLOWED`): up to **6** per booking, each up to
  **10 MB** (JPG, PNG or WebP; kept as WebP, resized), **60 MB** in all. The type is read from the file's content.
- **iPhone photos:** send them as JPEG (ask the picker for the compatible / JPEG version). HEIC photos coded in
  HEVC, the iPhone's default, can't be read by the server and answer `MEDIA_NOT_ALLOWED`.
- until the work starts (`FILES_CLOSED` after); `TOO_MANY_FILES`, `FILE_TOO_LARGE` (a photo), `VIDEO_TOO_LARGE`,
  `FILES_TOO_LARGE` (the total), `MEDIA_NOT_ALLOWED`. 30 uploads an hour per address.
- answers the booking's `files[]`: `{ id, kind: image · video, name, mimeType, sizeBytes, width, height, createdAt, url }`.
- **They're private:** load each `url` (`/api/v1/bookings/{id}/files/{fileId}`) with the `Authorization` header
  (images: pass the headers to the image loader; videos: download, then play).
- Upload them one request per file if you want a progress bar for each; a failed file saves nothing of that request.

### 4.4 My bookings

- `GET /bookings?tab=upcoming|active|past&page&pageSize` → `items[]` and **`counts: { upcoming, active, past }`**.
  Each row: `id`, `ref`, `status`, `pricing`, `categoryKey`, `preferredDate`, `timeWindow`, `startAt`, `endAt`,
  `arrivedAt`, `completedAt`, `total`, **`company: { id, kind: cleany · partner, nameEn, nameAr }`**
  (`companyName`: its name as text, as before), `services[]`, `hours`, `workers`, `address` (area, zone, street,
  building), `reviewed`, `cancelRequest`.
- `GET /bookings/{id}`:
  - `booking`: everything about the visit: `status`, `pricing`, `category`, `answers` (every answer of the form),
    `address` (pin, building name, floor, notes), `area`, `instructions`, the day and time of day, the times
    (`startAt`, `endAt`, `timeConfirmedAt`, `onTheWayAt`, `arrivedAt`, `startedAt`, `completedAt`, `cancelledAt`),
    `rescheduled` (how many times it was moved), `termsVersion`, and `money` (`subtotal`, `discountKind`, `discount`,
    `vat`, `total`, `paymentMethod`, `paymentStatus`);
  - `lines[]`: the services (`typeKey`, names, `hours`, `rate`, `amount`, `done` on the team's checklist);
  - `company`, `team[] { name, nameAr, jobTitle }` (no personal phones), `payments[]`;
  - `quotes: { initial, final }` (a quoted request; `final.expired` once its 3 days are over), `siteVisit`;
  - `cancellation`: the customer's request (`reason`, `note`, `fee`, `feePct`, `status`, `createdAt`, `decidedAt`);
  - `files[]`: the photos and videos sent with it;
  - `due`: what is still owed (`{ amount, reason: outstanding · late_fee, expiresAt }`), else null;
  - `events[]`: the timeline (`kind`, `status`, `note`, `createdAt`);
  - `can`: the customer's decisions open now (`acceptFinal`, `declineFinal`, `review`, `receipt`, …);
  - `review` (once rated) and `reviewUntil` (rating closes 30 days after the visit).
- After booking: `POST /bookings/{id}/quote/accept`, `/quote/decline`, `/cancel-request { reason: plans · mistake ·
  time · price · other, note? }`, `/reschedule`, `/review { rating 1–5, tags[] (up to 6, your ids are fine), comment
  (1000) }`, `GET /bookings/{id}/policy` (what cancelling or moving costs now), `GET /bookings/{id}/receipt`.

### 4.5 Saved addresses

`POST /addresses`, `PATCH /addresses/{id}`: `label` (free text), **`kind`** (`home` · `work` · `other`: the icon),
**`propertyType`** (`apartment` · `villa` · `office` · `commercial` · `other`), `area`, `zone`, `street`, `building`,
`buildingName`, `unit`, **`floor`** (10 characters), `lat` / `lng` (the pin), `accessNotes`, `isDefault`. Both answer
the whole address. `isDefault: true` makes it the default (the earlier one stops being it). Up to 20 addresses.

### 4.6 Cleany Shop orders (My orders)

- `GET /shop/orders?tab=active|past` → `items[]` and **`counts { active, past }`**. Active: on their way (placed,
  accepted, packed, out for delivery), soonest first; Past: the order history (delivered or cancelled), newest first.
  (`active=true` still works.)
- Each order: `status` (`placed` first: show "Waiting to be accepted"), `delivery { type, day, slot, label, window
  { from, to }, visit }`, `driver` (while it's on its way: a Cleany team member by `name` only, `phone` and `plate`
  null), `tracking`, `times` (with `accepted` and `pickedUp`), **`steps[]`** (the timeline: `key`, `label` in the
  app's language, `at`, `done`, `current`; placed → accepted → packed → on the way, "With your team" for an order
  coming with a visit → delivered; a cancelled order ends with `cancelled`) and `can { cancel, buyAgain, receipt }`.
- `GET /shop/orders/{id}` adds `items[]` and **`deliveryPhotos[]`** (the driver's photos: load each `url` with the
  customer's token, `GET /shop/orders/{id}/files/{fileId}`).
- `GET /shop/orders/{id}/track` → `status`, `tracking`, `driver`, `steps` (ask again every few seconds while it's on
  its way).
- **Receipt:** `GET /shop/orders/{id}/receipt` once `can.receipt` (delivered, or paid online): `number`, `issuedAt`,
  `seller`, `customer`, `address`, `delivery`, `items` (both languages), `money { subtotal, fee, total }`, `payment`,
  `paid`, `due`; `?format=html` is the printable page in English and Arabic (open it in a browser view with the
  token). Before that: `SHOP_RECEIPT_NOT_READY`.
- **Returns** (Cleany Mart delivery 7): a delivered order shows "Return items" while **`can.return`** (until
  `returns.until`: the shop's return days after delivery, 7 by default); otherwise `returns.whyText` says why (not
  delivered, not paid, the shop takes none in the app, too late, one under way, all returned). `returns.state`: none ·
  requested · partial · returned, in words in `returns.label`; `returns.refunded`: the money given back so far. With
  the items, each one's **`returnable`** and `returns.list`.
  1. The form: `GET /shop/returns/reasons` (damaged · wrong item · missing · expired, in the app's language, and
     whether each needs a photo), how many of each item (up to `returnable`), 1–4 photos (none for a missing item), a
     note.
  2. `POST /shop/orders/{id}/returns`, multipart/form-data: `reason`, `note`, `items` (JSON `[{ productId, qty }]`),
     `photos` (JSON without photos for a missing item) → 201 the return. Refused: `RETURN_NOT_DELIVERED`,
     `RETURN_NOT_PAID`, `RETURNS_OFF`, `RETURN_TOO_LATE` (`details.until`), `RETURN_OPEN`, `RETURN_NOTHING_LEFT`,
     `RETURN_ITEMS` (`details.left`), `RETURN_PHOTO_REQUIRED`, `TOO_MANY_PHOTOS`.
  3. The return's screen: `GET /shop/returns/{id}` → `status` (requested · accepted: the shop's driver collects it and
     gives the money back in cash, `driver` with their phone · rejected: `shopDecision.reason` · escalated: with
     Cleany · refunded · cancelled), `refund { items, deliveryFee, total, method }` (the delivery fee comes back with
     the whole order), `items`, `photos` (load each `url` with the token), `cleany` (your note and Cleany's decision),
     `failed` (the last pickup that failed: the shop will contact you) and `history` (the timeline, with labels).
     "Ask Cleany to review" while **`can.escalate`** (until `escalateUntil`, 3 days after the shop's decision):
     `POST /shop/returns/{id}/escalate { note? }`; Cancel while **`can.cancel`**: `POST /shop/returns/{id}/cancel`.
  4. All of them: `GET /shop/returns?tab=open|done&orderId`. Notices (the shop group; the screen: the order, with
     `data.shopReturnId`): `shop_return_accepted`, `shop_return_rejected`, `shop_return_decided`,
     `shop_return_failed`, `shop_return_refunded`.

### 4.7 Account and app start

- **At start:** `GET /app/version` (no sign-in) answers even during maintenance: **`maintenance { on, message, until }`**:
  show the maintenance screen when `on` (every other call answers `MAINTENANCE` meanwhile). `GET /app/config` adds
  `nextAvailable.max` (how many free times the pop-up shows), **`defaults { category, type }`** (a new visitor's first
  choice), **`options`** (the pop-up settings' allowed values) and **`values`**: every list the app shows, each item
  `{ key, name }` in the request's language: `families` (+ `pricing`), `windows` (+ `from`, `to`), `propertyTypes`,
  `customerTypes`, `frequencies`, `addressKinds`, `paymentMethods` (+ `available`), `cancelReasons`,
  `declineReasons`, `reviewTags` (+ `positive`). Use these names instead of copies in the app.
- **Signed-in devices** (Profile → Security): `GET /sessions` → `items[] { id, deviceName, platform, model, appVersion,
  signedInAt, lastSeenAt, current }` (this device first; `model` from `X-Device-Model`, `deviceName` from the sign-in's
  `deviceName`). `DELETE /sessions/{id}` signs one out: its calls answer **`SESSION_ENDED`** (401) at once and its push
  stops; `POST /sessions/sign-out-others` signs out all but this one. On `SESSION_ENDED`, sign in again (refreshing won't
  help).
- **Profile photo:** `POST /profile/photo` (multipart, `photo`: JPG, PNG or WebP up to 10 MB; send iPhone photos as
  JPEG) → the profile with `photo { url, updatedAt }`; it's cropped square (512 × 512 WebP) and private: load `url`
  with the token (it changes with each photo, so a cached copy refreshes). `DELETE /profile/photo` removes it.
- **Areas on the map:** `GET /areas` → `items[] { key, name, nameEn, nameAr, zones, boundary, bounds, center }`
  (`boundary`: GeoJSON Polygon or MultiPolygon in [longitude, latitude], null until Cleany's team pastes it in the
  dashboard → Areas & hours; your 12 outlines can be loaded there). `GET /areas/lookup?lat&lng` → `{ area }` (null
  outside them all). `GET /companies?area=` with an area Cleany doesn't serve now answers `AREA_NOT_FOUND`, like
  `/companies/nearby`.

### 4.8 The bell, notification settings and Offers & news

- **The bell:** `GET /notifications?group&page&pageSize&unreadOnly` → `items[] { id, kind, group, title, body, data, read,
  createdAt }`, `total`, `unreadCount`, **`unreadByGroup { bookings, offers, support, shop }`** (the filters' dots),
  `page`, `pageSize`, **`pages`**. `group` is the filter: `bookings` (the bookings' and the account's notices),
  `offers` (Cleany's messages; `messages` still works), `support`, `shop`. **`data.screen`** says what to open:
  `booking` (`data.bookingId`), `shop_order` (`data.shopOrderId`), `support_request` (`data.supportRequestId`), `update`
  (`data.updateId`) or `none`; `data.ref` is the booking's or order's reference. The push carries the same keys with
  `notificationId`, `kind` and `group`. The kinds: bookings `booking_received`, `booking_confirmed`, `team_assigned`,
  `team_on_the_way`, `visit_started`, `visit_completed`, `visit_reminder`, `visit_scheduled`, `inspection_done`,
  `final_quote`, `quote_expired`, `booking_rescheduled`, `booking_unable`, `cancel_accepted`, `cancel_declined`; offers
  `admin_message`; support `support_request`; shop `shop_placed`, `shop_accepted`, `shop_packed`, `shop_out`,
  `shop_delivered`, `shop_cancelled`, `shop_moved`, `shop_failed`, `shop_late` (after delivery 8: running late, once
  per order) (Swagger lists them too).
- **Notification settings:** `GET /notifications/settings` → `items[] { key, group, icon, title, description, enabled,
  locked, channels { push, email } }` and `channels: ["push", "email"]`. Every type the super admin has on is listed:
  Bookings, Cleany Shop orders, Support and Account are **`locked`** (always on: show them without a switch); the others
  (Announcements…) have one. `channels.email` is null for a type that isn't emailed (no switch). `PATCH
  /notifications/settings { key, enabled?, channels?: { push?, email? } }` (any of them) answers the whole list; turning
  a locked type off answers `NOTIFICATION_TYPE_LOCKED`. The bell always has everything; push or email off only stops
  that channel. SMS isn't used for notices.
- **Offers & news:** `GET /updates` items add **`button`** (the button's words; null: your own, e.g. "Book now"),
  **`companyId`** (the company the offer is from: a category or book link goes to that company) and **`pinned`**. New
  link kind **`book`**: "Book now" for the category in `link.value`. `photo` is the one added in the dashboard → App →
  Offers & news (16:9); the items on the server have none yet.

### 4.9 Help & Support and the legal pages

- **Help & Support** (`GET /support`, no sign-in): `faqs[] { id, category, question, answer }` and `faqCategories[] { key,
  name, icon }` (the tabs: only those with questions); `contact { title, text, email, phone, whatsapp, address, hours,
  tips }` (null: not offered: hide that button); and for a request: `requestTypes[] { key, name, icon, aboutBooking }`
  (booking, team, **late**, **quality**, damage, payment, app, account, other; `aboutBooking`: offer to choose the
  booking), `statuses`, `resolutions` and `limits` (description 5–2000 characters, a reply up to 2000, feedback 10–1000,
  4 photos per request and per reply, 10 MB each).
- **Requests:** each row (list and detail) has `type`, `status`, `resolution { key, name }` (null until the team sets
  it), `booking { id, ref, startAt, preferredDate, serviceName }`, `hasReply`, `lastMessage { from, body, createdAt }`,
  `createdAt` and `updatedAt`. The detail adds `photos[]` and `messages[]`: `{ kind: "message", from: "you" | "cleany",
  agent, body, photos }` or `{ kind: "status", status, body: null }`; `agent` is the team member's first name.
  **Replying with photos:** `POST /support-requests/{id}/messages` as multipart (`body`, `photos` up to 4) or JSON
  `{ body }`; words or a photo. **Photo links** (`url`, `thumbUrl`: 400 px) are signed: they open without the token for a
  day (an `Image.network` needs no headers); fetch the request again for fresh links.
- **About a shop order** (Cleany Mart, after delivery 8): the type `shop_order` (`aboutShopOrder: true` in
  `requestTypes`) needs `shopOrderId`, one of the customer's shop orders (`GET /shop/orders`; not with a `bookingId`):
  choose it as for a booking. `SHOP_ORDER_NOT_FOUND`: not theirs. Each request has `shopOrder { id, ref, status, store
  { id, name } }` (null: none). Cleany's team answers it as any request; the company that runs its shop is told and reads
  it on the order (the customer's words, photos and the conversation, never Cleany's internal notes), so say so in the
  form ("The shop will see this too").
- **Legal pages:** `GET /legal/{kind}` adds `changes` (what changed in this version, null when not written) and `url`
  (the page on the website: the stores' privacy policy link). Each `pending` item (`GET /legal/status`, the profile's
  `legalPending`) has `title`, `changes` and `url`: show them on the "We've updated our terms" screen.

### 4.10 Home, the catalogue and companies

- **One call at start:** `GET /catalog?include=types,providers` gives every category with its `types` and `providers`
  (as `GET /catalog/{key}`), with `families`, `featured` (Home's featured services), `booking` and `discounts`. Each
  category has `nameEn`, `nameAr`, `keywords` (search words, both languages) and `tips` ("Good to know").
- **The booking form's numbers:** `booking.windows[]` with `name`; `booking.estimate { roundTo, autoWorkers, maxWorkers,
  materialsPerHour }`; each type's `estimate { minHours, base, room, bath, sqm }` (null: quoted): worker-hours = base +
  rooms × room + bathrooms × bath (or size ÷ sqm), at least minHours, rounded up to `roundTo`; the Auto team from
  `autoWorkers` ([up to worker-hours, team]). The price is still `POST /estimate`'s.
- **The rules:** `booking.policy { rescheduleMinHours, freeCancelHours, lateCancelFeePct, siteVisitMinutes (45), siteVisitFee (0 = a free inspection),
  quoteValidDays, confirmationNote }`. `discounts.firstBooking { pct, categories, eligible }` (`eligible` when signed in).
- **A service (type):** `summary`, `photo`, `included[]`, `excluded[]`, `teamSize`, `audience { key, name }`,
  `defaultHours`, `featured`.
- **Companies:** each row (and `GET /companies/{id}`) has `kind`, `about`, `website`, `materialsPerHour`, `rating`,
  `reviewsCount`, `jobsDone`, `responseMinutes`, `badges[] { key, name, icon }`, `languages[] { key, name }`, `listing`,
  `featured`, `promo`, `coverPosition`; premium and featured first. `GET /companies/{id}` works for Cleany's own company.
  Reviews have `id`.
- **Recently viewed:** opening `GET /catalog/{key}` or `GET /companies/{id}` records it; add `record=false` when loading in
  the background.

### 4.11 Booking: the form, free times, the policy and decisions

- **The form:** `GET /booking/form` (no sign-in) gives the steps, each family's questions per step (`{ key, required,
  when }`; `conditions` says which answer turns a `when` on: scheduled, business, home, size), the labels, options and
  limits, in the app's language. Build the form from it: a new category needs no app update.
- **Free times:** `GET /availability` takes the form's answers (`rooms`, `bathrooms`, `size`, `workers`,
  `typeHours=res_regular:3`) and works out the visit as the estimate does (`need { hours, teamSize }`), and `area` or
  `addressId` (a company that doesn't work there: `AREA_NOT_SERVED` at once; `POST /estimate` too). Each time of day has
  `promo` (the quiet-morning discount, or null).
- **The policy:** `GET /bookings/{id}/policy` adds `reschedule.minHours`, `cancel.freeCancelHours`, `cancel.lateFeePct`,
  `cancel.paid`, `cancel.refund` and `reasons` (the cancellation's reasons with their names).
- **Declining a quotation:** `POST /bookings/{id}/quote/decline { reason?, reasonKey? }` (`reasonKey`: price, time,
  other_co, not_needed, other); `quotes.final` has `declineReasonKey`, `basis` (site_visit · review) and each material's
  `nameAr`.
- **The visit:** each line's `state` (done · skipped · todo) and `skipReason`; `team[].id`; `cancellation.free` and
  `refund`; `review.id` and `review.status`.

### 4.12 Payments, receipts and the shop's extras

- **Payments:** `GET /payments` lists the bookings' and the Cleany Shop orders' payments (`source`), each with what it
  was for (`booking { status, paymentStatus, startAt, company, services }` or `shopOrder`), `paidAt`, `collectedAt`,
  `collectedBy`, `hasReceipt` / `receiptNo`. `txn`: the payment's reference (a Cleany Mart order paid by card online:
  its card payment's, and `paidAt` is when it was paid); `card` comes with the card gateway.
- **Receipts:** both receipts (`/bookings/{id}/receipt`, `/shop/orders/{id}/receipt`) have **`htmlUrl`**: the printable
  page as a signed link that opens without the token for 7 days (open it in a browser, or share it). The booking's adds
  the company's address and phone, `visit.end`, each payment's `collectedBy` and `refunds[]`.
- **The shop:** categories have `nameEn`, `nameAr`, `icon`, `tint`, `photo`, `order`; products `stock.count` and
  `usedByTeam`; order rows `summary`; an order `payment { method, status, amount, paidAt, refundedAt, …, receiptNo }`,
  `history[]`, `mapUrl` (also on `/track`) and each item's `category`; `GET /shop/delivery` → `visit.endAt` and
  `address`; cancelling needs no body.

### 4.13 Cleany Mart: the shops, a shop's page, its branches

The Shop tab is **Cleany Mart** (docs/mart/README.md): Cleany's own shop first, with the big banner, then partner
companies' shops, each with its own categories and products. One shop per basket.

- **The Mart page:** `GET /shop/mart` → `title` and `intro` (set in the dashboard, both languages), `featured` (Cleany's
  shop as `GET /shop/stores` shows it: its `cover`, `tagline` and `promo` make the banner; null when it's off),
  `stores` (the others, "Companies & stores"), `shopOn`. `GET /shop/stores` still lists them all, Cleany's first.
- **Only shops in the app** are listed: active, and their company onboarded and active. A suspended or closed shop
  disappears from the lists, its page answers `STORE_NOT_FOUND`, its products leave baskets' totals; the customer's
  past and open orders from it still show.
- **Where the customer is** (delivery 3): send it on every Mart call: `addressId` (a saved address, signed in), or
  `lat` & `lng` (the phone's location or a pin; its area comes from the areas' outlines), or `area`. A shop delivers
  from its branches: a branch delivers to its delivery areas and, with a radius, within so many km of its pin; the one
  that serves the customer is open, then nearest. Without a location everything works as before (no distance; the
  shop's own arrival time and fee).
- **The shops near you** (delivery 3): `GET /shop/mart` and `GET /shop/stores` list every shop in the app, open first
  and closed ones at the bottom (`opensAt`: "Opens tomorrow at 7:00 AM"); with a location, the ones that deliver
  there nearest first and the others last. Each shop: `branch { id, name, distanceKm, openNow }`, `distanceKm`,
  `deliversHere` (false: grey it out; null without a location), `eta { min, max }` (from the branch: its preparation,
  the drive, the door), `deliveryFee` (by distance), `offerPct` ("20% OFF"), `freeDelivery` and `bigBrand`; the
  filters Offers, Free delivery and Under 30 mins work on these. The Mart page adds `brands` ("Big brands near you")
  and `openCount` (the count above the list). Checkout refuses with `NOT_DELIVERED_HERE` when none of its branches
  delivers to the address; the order shows `branch { name }`.
- **A shop's page:** `GET /shop?store=…`: `categories` are the shop's own (each shop makes its own: delivery 3), in
  its order, each with `subcategories` (`{ id, name, products }`, only the ones with products); `&subcategory=<id>`
  lists that subcategory's products; each product has `category` (the shop's key) and `subcategory` (`{ id, name }`
  or null). With a location, `store` has the branch, distance, arrival time and fee, and each product's `stock` is
  that branch's (also on `GET /shop/products/{id}`).
- **Search from the Shop page** (delivery 3): `GET /shop/search?q` → `groups` by shop: a shop whose name was typed
  first (`nameMatch: true`, with its products), then every shop that sells what was typed, nearest first; each
  `{ store, products (the first 6), total, nameMatch }`. `others`: the other shops near you when a shop's name was
  typed. Inside a shop or a category, keep `GET /shop?store=…&q=…` (and `&category=`).
- **The cart and checkout** (delivery 3): the cart and quote have `subtotalBefore` and `discount` (the Discount line,
  shown when above 0) and `feeBefore` (the normal fee, struck through when `fee` is 0: "QAR 9.00 Free"). With the
  address (`GET /shop/cart?addressId=…`, `POST /shop/quote { …, addressId }`): `branch`, `distanceKm`, the fee by
  distance, `eta` and each line's `short` against the branch's stock. When the customer changes the address, read the
  cart with the new one: `deliversHere` false means asking before emptying the basket (`DELETE /shop/cart`); the
  quote refuses it with `NOT_DELIVERED_HERE` (the cart in `data`). Checkout's "Arriving in 20–40 mins":
  `GET /shop/delivery?store=…&addressId=…` → `now { offered, available, eta, why }` (why not: not_offered · closed ·
  not_delivered_here), then `POST /shop/orders { delivery: { type: "now" }, addressId, … }` (`NOW_UNAVAILABLE`
  otherwise). The order keeps `delivery.eta` (minutes from when it was placed), its label is "As soon as possible
  (35–50 min)" and `tracking` counts down to it. Shops that don't deliver now keep the day-and-time windows.
- **A large order** (after delivery 8): a shop's branch can take longer to get a large order ready (from so many items
  in the basket, so many more minutes). The cart and the quote (with the address) have **`largeOrder`** `{ fromItems,
  extraMinutes, text }` when the basket reaches it (null: not a large order), and their `eta` has the extra minutes;
  `GET /shop/delivery` gives `now.largeOrder` and the longer `now.eta` for the caller's basket of that shop (signed in,
  or the guest's `X-Device-Id`). Show `text` by the arrival time ("A large order (20 items or more): 15 more minutes to
  get it ready."). Delivered now, the order keeps the longer time; delivery windows don't change.
- **Sizes and packs** (delivery 2): a product that comes in several sizes (1 L, 5 L…) is listed once in `GET /shop`,
  `GET /shop/search` and the app's search: `sizes` (how many; 1: this one only) and `priceFrom` (the lowest, "from
  QAR 12"; null: one size). The one listed matches the filters (in stock first). On the product page,
  `GET /shop/products/{id}` → `variants`: its sizes in the shop's order, this one too (`current: true`), each
  `{ id, size, price, wasPrice, offer, stock, current }`; empty: one size. Tapping another loads that one. Each size has its
  own price, offer, stock and basket line.
- **Buy X, get Y free** (delivery 7, part 5): a product can have `offer { buy, get, until, label }` (on today; `label`
  "Buy 1, get 1 free" in the app's language for a badge on its card and page; `until` its last day, null: none set).
  A product has one offer at a time: `offer` or `wasPrice`, never both. In the cart (`GET|POST /shop/cart`,
  `POST /shop/quote`), every buy + get units of it, get are free: each line's `free` (the units free now: "1 free"),
  `addFree` (how many more can be added free now: "Add 1 more, it's free"; 0: none) and `total` (what the line costs:
  units − free, at its price); the free units' value is in `discount`. The order keeps them (`items[].free`,
  `items[].offer`: its words) even if the offer ends before delivery; the receipt shows them. A return gives back what
  the units cost: the line's total shared among its units (Buy 1 get 1 at QAR 10: QAR 5 a unit).
- **A product's details** (delivery 2): every product has `brand` (empty: none), `unit` (`key`: piece · bottle · can ·
  bag · box · carton · pack · set · roll · litre · kg · metre; `name` in the app's language) and `maxPerOrder` (its own
  limit, or the shop's `settings.maxPerProduct`: keep the quantity stepper to it and the stock). The product page also
  has `photos` (its photo first, then up to 5 more: a carousel), `warning` (safety warnings to show; empty: none) and
  `sdsUrl` (a "Safety data sheet" link; null: none). `POST /shop/cart` answers `MAX_QTY` with `data.max`;
  checkout answers `MAX_QTY { items: [{ id, max }] }` when a limit was lowered since, and `OUT_OF_STOCK { items }`
  when the shop has enough but no branch that delivers to the address has it all.
- **Cleany's review** (delivery 2): a product waiting for Cleany's review, or hidden by Cleany, isn't listed or shown
  (`PRODUCT_NOT_FOUND`) and leaves baskets, like a product switched off.

- **The order's steps** (delivery 4): every order has `stage` (new · accepted · ready · driver_assigned · picked_up ·
  on_the_way · arrived · with_team · delivered · failed · rejected · cancelled), `stageLabel` (in words) and `stages`
  (the timeline by stage: each `{ key, label, at, done, current }`; use it instead of `steps`). The customer is told
  when it's accepted (`shop_accepted`), on its way (`shop_out`) and delivered (`shop_delivered`); also when it's
  rejected or cancelled, moved, or its delivery failed (`shop_failed`: `failed { at, reason, reasonText }` on the
  order, the shop contacts them and sends it again or cancels it).
- **The driver and the live map** (delivery 4): `driver { name, phone, plate }` once the shop chose them; `phone` only
  while it's under way (picked up until delivered): a Call button. After delivery 8, **`driver.photo`** the same way
  (`{ url, updatedAt }`, set by the shop; null: none, or not under way): load `url`
  (`GET /shop/orders/{id}/driver-photo?v=…`) with the customer's token and show it by the name (none: their first
  letter); `v` changes with each photo, so a cached copy refreshes. Since 25 November (C174), **`driver.plate`** and
  **`driver.vehicle`** `{ key, name }` the same way (`key`: car · van · motorbike · bicycle; `name` in the app's
  language), as the company set them on the driver. `live` on the order and on
  `GET /shop/orders/{id}/track`: where the driver is (`{ position { lat, lng, heading, speedKmh, at }, km, etaMin, eta
  }`), null when it isn't under way or no position came in the last 10 minutes (then `tracking`'s estimate). For the
  map (25 November, C172 and C173), the order and `/track` also have `destination { lat, lng }` (the delivery point:
  the address's pin; null without one), `branch { name, lat, lng }` (the branch it comes from, with its pin; null:
  none) and **`etaOriginal { min, max }`** (the arrival given at checkout, as times: a delivery now's range from when
  it was placed, or its window; it doesn't move, so "Updated arrival" comes from `live.eta` and "Originally …" from
  it; null with a visit).
- **Live updates** (delivery 4): `GET /shop/live` → `{ url, path, ticket, expiresIn, rooms, events }`. Connect with
  socket.io-client 4 within 2 minutes: `io(url, { path, auth: { ticket } })` (pass `auth` as a function that asks for a
  new ticket: each reconnection needs one). Events: `order { id, ref, status, at }` (ask the order again) and
  `position { lat, lng, heading, speedKmh, at, orders: [{ id, km, etaMin, eta }] }` (move the driver's pin). `LIVE_OFF`
  (or no connection): ask `GET /shop/orders/{id}/track` every 10 seconds while it's under way.
- **Paying by card** (delivery 8, part 1): offer "Pay online" while `GET /app/config` → `values.shopPaymentMethods`
  has online `available` (with the card gateway; on test servers a stand-in page, no money taken).
  1. `POST /shop/orders { …, payMethod: "online", returnUrl }` (`returnUrl`: the app's link the payment page sends the
     customer back to) → 201 the order, `placed` with `payment.status` **pending**: its stock and delivery time are
     held, `payment.url` is the payment page, `payment.payBy` its deadline (15 minutes) and `can.pay` true. Open
     `payment.url` in the browser; when the customer comes back, read the order again.
  2. Paid (`payment.status` paid, `paidAt`, `txn`: the payment's reference): the order goes to the shop, the
     customer gets "Order placed" (`shop_placed`) and the order goes on as usual.
  3. Failed or left: while `can.pay`, show "Pay now" and the time left until `payBy`: open `payment.url`, or when it's
     null (the last one failed) `POST /shop/orders/{id}/pay { returnUrl }` → `{ url, payBy, amount }`.
     `NOT_PENDING`: paid already; `PAY_EXPIRED`: too late.
  4. Not paid by `payBy`: cancelled within a minute (`payment.status` void, its stock back), the customer told why
     (`shop_cancelled`); the shop never saw it. A payment that comes after that goes straight back to the card.
  5. Refunds go back to the card by themselves: the whole amount when the order is cancelled (by the customer, the
     shop or Cleany: `payment.status` refunded), a return's refund once the shop gives it back (`refund.method` card).
     `payment.refundedToCard`: what was given back to the card so far ("Refunded to your card").

## 5. The Partner app

### 5.1 The admin: a normal service

1. `GET /orders?tab=new|upcoming|active|past` (+ `q`, `category`, `from`, `to`, `sort`, `page`) → `orders[]` and
   `counts` per tab. Your **New** = `new`; **Current** = `upcoming` + `active`; **History** = `past`. For Home,
   `counts` also has `total` (every order), `completed` and `waiting` (the New tab plus the accepted orders still
   without a team: "N orders waiting for you"). Each row has `window { key, from, to }`: the customer's time of
   day with its hours (also on the order).
2. `GET /orders/{id}`: the order (customer, address, answers, files, services, money and the order fee, team,
   payments, timeline) and **`can`**: the steps open now, each a POST below. Every step answers the order as it is
   after it, so the screen just redraws.
3. **The times to offer:** `GET /orders/{id}/slots?day=` → `days` (the days it can be accepted on), `window`,
   `hours`, `needed` and `slots[{ start, free, reason }]`: every half hour inside the customer's time of day, `free`
   when a trained team is free for the whole visit, else `reason` (`past` · `closed` · `outside_window` · `no_team` ·
   `full`). Then `POST /orders/{id}/accept { start }` with a free one (`received` → `confirmed`). Errors:
   `TIME_OUTSIDE_WINDOW`, `TIME_CLOSED`, `NO_TEAM_FREE`, `TIME_PAST`.
4. `GET /orders/{id}/candidates` → who is free and trained; `POST /orders/{id}/assign { staffIds }` (exactly the
   team size) → `assigned`. The team list (`GET /team`) has each member's `jobsToday`.
5. The team: `POST /orders/{id}/start` (**straight from `assigned`**: On the way and Arrived are optional),
   `/checklist { done: [line ids] }`, `/finish` (→ `completed`; up to 4 photos, section 5.4), `/payment { method:
   cash, amount }` (section 5.4).
6. `POST /orders/{id}/unable { reason? }` before it starts (your "Reject"): the reason is optional and the customer
   sees it; `POST /orders/{id}/cancellation { decision: accept · decline, note? }` for the customer's cancellation
   request.
7. `GET /orders/{id}/files/{fileId}`: any of the order's files (the customer's, the inspection's, the finished
   work's) with the admin's token.

Notices: `GET /notices`, `POST /notices/read-all` (section 5.5); push: `POST /devices/register { fcmToken }` (with
`X-Device-Id` and `X-Platform`).

### 5.2 The employee

- **My jobs:** `GET /staff/jobs?tab=active|past&page&pageSize` → `items[]` and `counts { active, past }`. Active: the
  jobs they're on that are assigned or under way, and the site visits booked with them (soonest first). Past: the
  jobs done and the visits inspected (latest first). Each row: `bookingId`, `ref`, `kind` (`job` · `site_visit`),
  `status`, `start`, `end`, **`startOpensAt`** (when to show Start: an hour before the arrival time; the job's
  `can.start` is false until then), `doneAt`, `category`, `services[]`, `customer.name`, `area`, `address` (zone, street,
  building, building name, unit, floor). A job taken off them, moved or cancelled leaves the list; their notice says
  so. Cleany's own team also gets **deliveries** here (`kind: delivery`, section 5.7).
- `GET /staff/schedule?from&days` → their days: the shift (or off) and their jobs and site visits in order.
- `GET /staff/jobs/{bookingId}` → the job: `order` (no order fee, no customer email), `role` (`work` or
  `site_visit`), `lines`, `team`, `payments`, `files` (load each `url` with the employee's token) and `can`.
- Steps on their own jobs: `POST /staff/jobs/{id}/start` (**from `assigned`**; `can.start` says when), `/checklist`,
  `/finish`, `/payment { method: cash, amount }`, `/issue { note }` (to the office). `on-the-way` and `arrived` exist
  but are optional.
- A site visit (`role: site_visit`, the technician the admin chose): `POST /staff/jobs/{id}/inspection` (the issue
  found, notes and up to 4 photos), then `POST /staff/jobs/{id}/final-quote` (section 5.3). `can.inspect` and
  `can.sendFinal` say when; `quoteRules` gives what the quotation's preview needs.

- `GET /staff/notices` and `POST /staff/notices/read-all` (their bell, section 5.5); push:
  `POST /staff/devices/register { fcmToken }` with `X-Device-Id` and `X-Platform`.

### 5.3 A service priced by quotation (maintenance, repairs, AC…)

No initial quotation and no approval of the visit, for every company, Cleany included (on the server since 14
November):

```
received → (admin) POST /orders/{id}/site-visit { start, staffId } → visit_scheduled   (the customer is told)
         → (the employee who visits) POST /staff/jobs/{id}/inspection → inspected
         → (the same employee, or the office) POST /staff/jobs/{id}/final-quote → quote_sent
         → (customer) POST /bookings/{id}/quote/accept → quote_accepted
              → (admin) accept { start } → confirmed → assign → assigned → start → in_progress → finish → completed → payment
         → (customer) POST /bookings/{id}/quote/decline → quote_declined (closed)
```

- **Booking the visit (admin):** `GET /orders/{id}/visit-slots?day=` → `days`, `window`, `minutes` (45) and
  `slots[{ start, free, technicians, reason }]` (every half hour inside the customer's time of day, with how many
  trained technicians are free); then `GET /orders/{id}/visit-candidates?start=` → who; then
  `POST /orders/{id}/site-visit { start, staffId }` (`can.scheduleVisit`). Once booked, `can.scheduleVisit` is false
  and `can.moveVisit` true: moving it is the same call again. The `/orders` rows have `visitAt`. The technician sees
  it in My jobs and gets a `visit_assigned` notice.
- **The inspection (employee):** `POST /staff/jobs/{id}/inspection` as JSON `{ issue, findings? }` or as
  `multipart/form-data` with the fields `issue`, `findings` and `photos` (0–4 pictures, JPG, PNG or WebP, 10 MB each;
  iPhone photos as JPEG). The photos come back in `siteVisit.photos` (each with its `url`), for the admin
  (`GET /orders/{id}`), the employee and the customer (`GET /bookings/{id}`). Errors: `TOO_MANY_PHOTOS`,
  `FILE_TOO_LARGE`, `FILE_NOT_ALLOWED`.
- **The quotation (employee):** `POST /staff/jobs/{id}/final-quote { issue, work[], materials[{ name, qty, price }],
  labour, duration: { value, unit: hours · days }, note? }` (the same body as the admin's
  `POST /orders/{id}/final-quote`). For the preview before sending: `quoteRules { vatRate (percent), validDays,
  visitMinutes }` on the job and the order; the total is materials + labour, plus VAT, up to QAR 1,000,000
  (`QUOTE_TOO_HIGH`). Sent, `quotes.final` has `subtotal` (parts + labour) + `vat` = `total` (= `amount`), `vatRate`
  (a percent) and `parts` (a number: the materials' total; each one in `materials`). Sending it again replaces it
  until the customer answers.
- The final quotation is valid 3 days. When nobody answers, it stays `quote_sent` with `quotes.final.expired: true`;
  accepting answers `QUOTE_EXPIRED` and the company can send a new one (it replaces the old).
- Requests made before 14 November may still be in `visit_approval` (the customer approves the visit:
  `POST /bookings/{id}/visit/approve`) or `visit_approved` (the admin books the visit). New ones never are.

### 5.4 The end of a job: photos and the cash collected

- **Photos when finishing:** `POST /staff/jobs/{id}/finish` (or the admin's `POST /orders/{id}/finish`) with no
  body, or as `multipart/form-data` with `photos` (0–4 pictures, JPG, PNG or WebP, 10 MB each; iPhone photos as
  JPEG). They come back in `finishPhotos` (each with its `url`) on the job, the order and the customer's booking.
  Errors: `TOO_MANY_PHOTOS`, `FILE_TOO_LARGE`, `FILE_NOT_ALLOWED`.
- **The cash collected:** `POST /staff/jobs/{id}/payment { method: cash, amount }` keeps any amount as taken
  (prefill it with `order.money.balance`). The order's `money` then has `collected` and `balance` (total −
  collected):
  - the total or more → `paymentStatus: collected`, `balance` 0 or below;
  - less → `paymentStatus: outstanding`, `balance` = what's still owed: show "collected X of Y". `can.collect`
    stays true to collect the rest later the same way, and the customer's booking shows it in `due { amount,
    reason: outstanding }`.
  - Once all is collected, another payment answers `ALREADY_PAID`.

### 5.5 Notifications: what each one is and what it opens

Both bells answer `{ notices[{ id, kind, title, body, data, read, createdAt }], unread, more }` (`?limit&before` for
the next page), texts in `Accept-Language`. Branch on `kind`; open the screen from `data`. Push sends the same once
Firebase is connected (B1).

| Who | `kind` | When | `data` |
| --- | --- | --- | --- |
| Admin (`GET /notices`) | `order_new` | A new request: accept it (or book the site visit) | `bookingId`, `ref` |
| | `cancel_requested` | The customer asks to cancel: answer it | `bookingId` |
| | `order_rescheduled` | The customer moved it: accept it again at a time | `bookingId` |
| | `quote_accepted` / `quote_declined` | The customer answered the final quotation | `bookingId` |
| | `review_added` | A new review | `bookingId` |
| | `staff_issue` | A team member reported an issue | `bookingId`, `staffId` |
| | `cancel_decided_by_cleany` | Cleany's team answered a cancellation request | `bookingId` |
| | wallet and account kinds | Transfers, funds, low balance… (the company dashboard's) | varies |
| Employee (`GET /staff/notices`) | `job_assigned` | A job given to them | `bookingId`, `ref`, `start` |
| | `job_removed` | The office gave it (or their site visit) to someone else | `bookingId`, `ref` |
| | `job_moved` | The customer moved it: the office sets the new time and the team | `bookingId`, `ref` |
| | `job_cancelled` | Cancelled, or the company can't do it | `bookingId`, `ref` |
| | `visit_assigned` / `visit_moved` | A site visit with them, or its new time | `bookingId`, `ref`, `start` |
| | `quote_accepted` / `quote_declined` | The customer answered their quotation | `bookingId`, `ref` |

`data.bookingId` opens the order (`GET /orders/{id}`) for the admin and the job (`GET /staff/jobs/{id}`) for the
employee. A notice can outlive what it's about (a job taken off them): show the job's own answer then.

**Cleany Mart's shop orders** (the company that runs the shop, Cleany's or a partner's, and its team;
`data.shopOrderId` opens the order: `GET /shop/orders/{id}` for the admin, `GET /staff/deliveries/{id}` for the
employee):

| Who | `kind` | When | `data` |
| --- | --- | --- | --- |
| Admin (`GET /notices`) | `shop_new` | A new shop order: accept it and choose who delivers it | `shopOrderId`, `ref` |
| | `shop_cancelled` | The customer (or Cleany's team) cancelled it | `shopOrderId`, `ref` |
| | `shop_moved` | The visit it was coming with was cancelled: it goes out in a delivery window now, so choose who delivers it | `shopOrderId`, `ref` |
| | `shop_unpaid` | Delivered, but the payment wasn't collected: it's still owed | `shopOrderId`, `ref` |
| | `shop_failed` | The delivery failed (the reason is in the text): it's back, ready for pickup, with no driver: give it to a driver again or reject it | `shopOrderId`, `ref` |
| | `shop_late` | After delivery 8: an order running late, 10 minutes past the time the customer was given (the text says how late and where it is: waiting to be accepted, being prepared, waiting for its driver, on the way); once per order | `shopOrderId`, `ref` |
| | `shop_no_photo` | After delivery 8: a driver can't take the delivery photo (who, and why): approve or refuse delivering it without one (§5.6, item 16) | `shopOrderId`, `ref` |
| | `shop_complaint` | After delivery 8: a customer wrote to Cleany about an order (its type and how it starts): read it on the order (§5.6, item 17) | `shopOrderId`, `ref` |
| Employee (`GET /staff/notices`) | `delivery_assigned` | A delivery given to them | `shopOrderId`, `ref`, `day`, `slot` |
| | `delivery_removed` | The office gave it to someone else | `shopOrderId`, `ref`, `day`, `slot` |
| | `delivery_cancelled` | It won't go out | `shopOrderId`, `ref`, `day`, `slot` |
| | `delivery_no_photo_approved` | After delivery 8: they may deliver it without the photo | `shopOrderId`, `ref` |
| | `delivery_no_photo_refused` | After delivery 8: delivering it without the photo was refused (why, in the text): take the photo, mark it failed, or ask again | `shopOrderId`, `ref` |

**By email too** (after delivery 8): `shop_new`, `shop_cancelled`, `shop_late`, `shop_complaint`, `shop_return_new` and
`shop_low_stock` (a product running low or out; `data.productId`, `stock` and `branchId`: the branch whose stock change
made it low) also go by email, within a minute, to the company's logins whose role covers them: the shop orders' logins
(owner, manager, branch manager, orders) for the first five, the products and stock logins (owner, manager, branch
manager, products) for low stock (a partner's shop; Cleany's own shop's stock is kept in Cleany's dashboard); a login
kept to some branches only for its branches. Each in the login's language, with a button that opens the page. Each
login turns each one off: **`GET /me/emails`** → `{ email, items: [{ key, area, title, description, enabled }] }` (its
role's kinds, all on at first; none for an accounts login) and **`PATCH /me/emails { key, enabled }`** (answers the
list; `NOT_ALLOWED` for a kind its role doesn't get). The bell and the Team app always get every notice. Optional in
the Team app (the company dashboard: Email notices).

The customer's bell (App API, `GET /notifications`) has the shop's own kinds: `shop_placed`, **`shop_accepted`**,
`shop_out`, `shop_delivered`, `shop_cancelled` (with the reason when the shop rejected it), `shop_moved` and
**`shop_failed`** (Mart step 4: the delivery failed, the shop will contact them); `shop_packed` isn't sent any more
(older ones stay in the bell). After delivery 8, **`shop_late`**: their order is running late (10 minutes past the
time they were given), with the new arrival time and the driver's name once it's on its way; once per order. `data.shopOrderId` opens the order (`GET /shop/orders/{id}`). Every notice is pushed at
once (Mart step 4), not within the minute.

### 5.6 Cleany Mart: the shop's admin (its owner, a manager, a branch manager or an orders login)

The logins of the company that runs a shop (Cleany's own for Cleany's shop, `ops@cleany.qa`; a partner for its own,
e.g. `ops@sidra.qa` for Sidra Mart) run its orders; a company without a shop gets `NO_SHOP` (`GET /me` →
`company.shop`). Mart step 5: the owner, managers, branch managers and orders logins (`user.can.shopOrders`); a login
kept to some branches (`user.branches`) sees and hears those branches' orders only (another's:
`SHOP_ORDER_NOT_FOUND`). The drivers are the company's team members with employee IDs. The company's dashboard has the
same page (Shop orders). Mart step 4, who does what:

| Step | Who | Call |
| --- | --- | --- |
| Accept, or reject (with the reason the customer reads) | the shop | `POST /shop/orders/{id}/accept`, `…/reject` |
| Ready for pickup | the shop | `POST /shop/orders/{id}/ready` |
| Driver assigned | the shop | `POST /shop/orders/{id}/assign { staffId }` |
| Picked up, on the way, (arrived), the photo, delivered, or failed | the driver | section 5.7 |

1. `GET /shop/orders?tab=new|preparing|ready|out|current|past|late` (+ `q`: the reference, the customer's name or phone;
   `day`: the delivery day; `store`, `branch`, `page`, `pageSize`) → `orders[]` and `counts { new, preparing, ready,
   out, current, past, late }`. Your **New** = `new` (waiting to be accepted, oldest first); **Current** = `current`
   (accepted, ready or on the way, soonest delivery first; inside it **preparing** = accepted, **ready** = ready for
   pickup (a failed delivery back at the shop too), **out** = picked up or on the way); **History** = `past`
   (delivered or cancelled, latest first). Each row: `ref`, `status`, **`stage`** (the finer step: section 4.13),
   `failed`, `customer { name, phone }` (the number to call for this order), `area`, `delivery { type, day, slot,
   label { en, ar }, visit }`, `itemCount`, `total`, `payment { method, status }`, `driver` (the team member, or
   null), `createdAt`. After delivery 8: **Running late** = `late` (the orders 10 minutes past the latest time the
   customer was given, the end of a delivery now's arrival time or of its window, and not delivered yet, whichever
   step they're at; the most late first; never an order coming with a visit), and each row's **`late`** `{ minutes,
   toldAt }` (null: not late; show "25 min late"). The customer and the admin are told once (`shop_late`, section 5.5),
   by a job every 5 minutes. Each row's **`noPhoto`**: its driver's request to deliver it without the photo (pending:
   show "No photo: approve or refuse"; item 16).
2. `GET /shop/orders/{id}` → the order: the customer (with `email`), the `address` (zone, street, building, unit,
   floor, notes, map link, area), the customer's `notes`, `items[]` (both languages, size, price, qty, total and the
   product's `photo { small, medium, large }`; delivery 7 part 5: `free`, the units free with a Buy X get Y, and
   `offer { buy, get, text { en, ar } }`: show "2 free" on the line), `subtotal`, `fee`, `total`, `payment`, the delivery day and time,
   `driver`, `times` (placed, accepted, packed, picked up, out, delivered, cancelled), `cancel { at, by, reason }`,
   `deliveryPhotos[]` (the driver's photos when it was delivered: load each `url` with the admin's token, `GET
   /shop/orders/{id}/files/{fileId}`), the timeline `events[]` (`kind`: status · driver · picked_up · arrived · failed
   · payment · moved · note; `by { type, name }`) and **`can { accept, reject, ready, assign, collect }`**. Every step
   below answers the order as it is after it. `delivery.window { from, to }`: the delivery time's hours. Mart step 4:
   `stage`, `stages` (the timeline by stage, labels in both languages), `failed` (the last failed delivery: `{ at,
   reason, reasonText, note, count }`), `proof` (where the delivery photo was taken: `{ lat, lng, distanceM }` from the
   address's pin) and `live` (where its driver is now, while it's under way: `{ position, km, etaMin, eta }`).
3. **Accept:** `POST /shop/orders/{id}/accept` (`placed` → `confirmed`; the customer gets `shop_accepted`).
   `WRONG_STEP` once it isn't new.
4. **Ready for pickup** (Mart step 4, optional): `POST /shop/orders/{id}/ready` (`confirmed` → `packed`, `stage:
   ready`; the customer isn't told). A driver picking it up marks it ready if the shop didn't.
5. **Reject:** `POST /shop/orders/{id}/reject { reason }` (new, accepted or ready, until its driver picks it up): it's
   cancelled, the stock goes back, anything paid online is refunded (on delivery: nothing to collect), and the
   customer's notification carries the reason, so write it for them (1–500 characters). Its driver is told it won't go
   out. `TOO_LATE` once its driver picked it up, or it's delivered.
6. **The driver:** `GET /shop/orders/{id}/candidates` → `window` (with `from` and `to`: a delivery now goes out from now
   until the end of its arrival time) and `members[]`: every active team member, with hints: `onShift`, `jobs` (their
   jobs and site visits then), `deliveries` (the ones they have then already), `appLogin` (can see it in the Team app)
   and `current`; Mart step 5: `driver { isDriver, available, servesBranch, vehicle, licence }` (the shop's drivers
   available for that branch come first); after delivery 8 `driver.photo` (`{ url, updatedAt }`, load it with the
   admin's token; null: none, or not a driver), on the order's `driver` too. Delivery 7: **`assignable`** false for a driver whose licence has expired
   (listed last: show it greyed out with "Licence expired"; choosing them answers `LICENCE_EXPIRED`, with
   `details.expiredOn`). Then `POST /shop/orders/{id}/assign { staffId }` (after accepting, until the driver picks it up;
   choosing someone else takes it from the one before). They get `delivery_assigned`; the one before
   `delivery_removed`. An order coming with the customer's visit (`delivery.type: visit`) goes with the visit's team:
   no driver (`VISIT_DELIVERY`, and `can.assign` is false).
7. Picked up, on the way, arrived, the photo and delivered, or a failed delivery, are the driver's steps in the Team app
   (section 5.7); the admin follows them (`stage`, `times`, `events`, `live`). Delivered without the money, the admin
   gets `shop_unpaid`. **A failed delivery** comes back ready for pickup with no driver (`stage: failed`, the tab
   ready, `shop_failed` in the bell): give it to a driver again (`assign`) or reject it.
8. **Live** (Mart step 4): `GET /shop/live` → a ticket for the live service (Socket.IO): every change of the company's
   orders (`order`) and where its drivers are (`position`); without it ask the list every 30 seconds. Section 4.13.
9. **Returns** (delivery 7): `GET /shop/returns?tab=new|accepted|escalated|done` (with `counts`) and
   `GET /shop/returns/{id}` (the items with `restock`, the customer's `photos`, `history`, `can`). A new one
   (`shop_return_new`): `POST /shop/returns/{id}/accept { restock? }` (the products that go back in stock when it's
   refunded) or `POST …/reject { reason }` (the customer reads it, and can take it to Cleany within 3 days:
   `shop_return_escalated`, then `shop_return_decided` with Cleany's decision). Accepted: give it to a driver
   (`GET …/candidates`, `POST …/assign { staffId, restock? }`: `assignable` and `LICENCE_EXPIRED` as for an order),
   who collects the items and gives the money back in cash in the Team app, or mark it refunded yourself
   (`POST …/refunded { restock? }`). A pickup that failed comes
   back without a driver (`shop_return_failed`). Refunded, the chosen items go back in stock and Cleany's fee on them
   back to the wallet. The days to ask for a return: `returnDays` in `GET`/`PUT /shop/settings`.
10. **Documents that expire** (delivery 7, part 2; owners and managers; in the company dashboard already, optional in
   the app): `GET /documents` → `documents` (every document in force; the CR certificate and the trade licence with
   `expiresOn`, their last valid day, `expiry`: missing · expired · expiring (within 30 days) · valid, and `daysLeft`)
   and `expiring` (one entry each for `cr` and `trade`: `current`, `renewal` (`pending` while Cleany's team reviews it,
   or `rejected` with `note`) and `can { renew, addDate }`). Send the renewed one: `POST /documents/renew` (multipart
   `kind`, `file`, `expiresOn` after today); the one in force stays until Cleany approves it. A document without a
   date: `PUT /documents/{id}/expiry { expiresOn }` (once). The company is reminded 30 and 7 days before and on the day:
   `document_expiring`, `document_expired`, then `document_renewed` or `document_rejected`; its drivers' licences:
   `driver_licence_expiring`, `driver_licence_expired` (`data.staffId`). Nothing changes in the app when one expires,
   except that a driver with an expired licence can't be given deliveries or return pickups. **The trade licence's
   number** (after delivery 8, optional): each document's `number` (null: not given, or the CR certificate, whose
   number is the company's CR number), `expiring[].current.number` and `renewal.number`, and `can.addNumber`;
   `POST /documents/renew` takes `number` (left out, a trade licence's renewal keeps the number of the one in force);
   `PUT /documents/{id}/number { number }` adds it once to the trade licence in force (then `NUMBER_SET`: Cleany's
   team corrects it). Up to 40 letters, digits, spaces and `- / .` (`NUMBER_INVALID`; `NUMBER_REQUIRED`;
   `NUMBER_NOT_TAKEN` for the CR certificate).
11. **Shop reports** (delivery 7, part 3; owners, managers and accounts; in the company dashboard already, optional in
   the app): `GET /shop/reports?from&to&store&branch&method&driver` (Qatar days, this month so far by default, up to
   400) → `cards` (orders, grossSales, discounts, returns, netSales, deliveryFees, collected, owed, cleanyFees, keeps:
   each `now` and `before`, the period before of the same length), `orders.byStatus`, `returns`, `cleany`, `timeline`
   (by day up to 62 days, else by month), `byMethod` (`cardNote` until card payments are on), `products { top, fewest,
   returned }`, `categories`, `branches`, `drivers`, `lowStock`, `options` (the filters' choices) and `definitions`
   (how each number is counted, `label` and `text` in English and Arabic: show them, e.g. on a tap). Every order of the
   period: `GET /shop/reports/orders?…&status&page&pageSize`. The files: `GET /shop/reports/file?format=xlsx|pdf&lang`
   (Excel: everything; PDF: the summary; open or share them). A sale counts on the day it's delivered, a refund on the
   day it's paid.
   After delivery 8: `product`, `category` (ids) and `employee` filters (with a product or a category, `byLine` true:
   its lines' money, and the numbers counted per order null: show "—"), and `employees` (each login's work),
   `payments` (card payments: paid, failed, not finished, unpaid orders, refunds to the card) and `cardMoney` (what
   Cleany owes the company: card sales, returns, payouts, payable now and later).
12. **Change log** (delivery 7, part 4; owners and managers; in the company dashboard already, optional in the app):
   `GET /change-log?q&area&by&store&from&to&page&pageSize` → `items` (newest first: `at`, `area`, `action`,
   `actionText { en, ar }`, `entity { type, id, name }`, `store`, `by { type, id, name, label }`, `changes [{ field,
   label { en, ar }, kind, before, after }]`), `total`, `pages`, `people` (who appears: the filter's choices). `area`:
   products · stock · categories · branches · shop · logins · team; `by`: a person's id, or `cleany`. Cleany's team's
   changes to the shops show as `by.label` "Cleany" (no name). A value's `kind` says how to read it (money, number,
   on/off, yes/no, a role, names…); `before` is null for something added and for what's said once (a stock change's
   reason). Never passwords or codes.
13. **Buy X, get Y free** (delivery 7, part 5; whoever manages the products; in the company dashboard already, optional
   in the app): a product's `offer { buy, get, from, to, on, text { en, ar } }` (`on`: today; null: none). Set it with
   `POST /shop/products` or `PATCH /shop/products/{id}` `{ offer: { buy, get, from?, to? } }` (1 to 10 each; days
   YYYY-MM-DD, Qatar, both counted; none: from now, until it's taken off) and take it off with `{ offer: null }`. One
   offer at a time: it ends `wasPrice`, a `wasPrice` ends it (both at once: `VALIDATION_ERROR`); an imported file's
   price before the offer ends it too.
14. **Orders paid by card** (delivery 8, part 1): an order paid online shows once it's paid (`payment.method` online,
   `payment.status` paid: "Paid online", the driver collects nothing); one waiting for its payment, or cancelled before
   it was paid, never shows. The order's page has `card { provider, ref, amount, paidAt, refunded, refunds[] }`.
   Rejecting it refunds the whole amount to the card at once; a return of it is refunded to the card when it's marked
   refunded (the shop's Refunded, or the driver's Done: `refund.method` card, no cash to give).
15. **The shop's overview** (after delivery 8; every login of a company that runs a shop; in the company dashboard's
   Overview already, optional as the Team app's home): `GET /shop/overview` → what needs the shop now, `needs { orders
   { new, noDriver, failed, out, late, noPhoto }, returns { decide, collect, withCleany } }` (each count opens its list:
   New, Ready for pickup, On the way, Running late, On the way again for `noPhoto`, the returns' tabs); `stock { low, out, waiting, turnedDown }`; `numbers` (today against
   yesterday, this month against the same number of days before it, each with `cards` counted as in Shop reports, and
   `days`: the last 30 days); `cards { payableNow, coming, nextAt }` (the card money Cleany owes the company); `alerts {
   shops, documents, drivers }` (a shop out of the app, documents and drivers' licences running out). A part the
   login's role doesn't open is null (show nothing for it); a login kept to some branches counts those branches'.
16. **A delivery without its photo** (after delivery 8): when its driver can't take the delivery photo they ask
   (`shop_no_photo` in the bell). The order's **`photoException`**: this attempt's request (`status` pending · approved ·
   refused · withdrawn, `reason`, `reasonText { en, ar }`, `note`, `driver`, `askedAt`, `decidedAt`, `decidedBy { type:
   shop · cleany, name }`, `decisionNote`; null: none) and **`can.decideNoPhoto`**: `POST /shop/orders/{id}/no-photo
   { decision: approve | refuse, note }` (a note to refuse: the driver reads it). Approved, the driver may mark it
   delivered without the photo, for that attempt only; refused, they take the photo, mark it failed or ask again.
   `NO_PHOTO_NOT_ASKED`: nothing waits. Cleany's team can decide it too.
17. **Complaints about an order** (after delivery 8; read-only): a customer's support requests about the order (Help &
   Support, §4.9), which Cleany's team answers. `shop_complaint` in the bell; each row's **`complaint`** (open ·
   in_review: one under way · resolved; null: none); the order's **`complaints`**: `{ ref, type { key, name { en, ar } },
   status, resolution, description, photos, messages [{ kind: message · status, from: customer · cleany, body, status,
   photos }], createdAt, resolvedAt }` (never Cleany's internal notes). Load each photo's `url` with the admin's token
   (`GET /shop/orders/{id}/complaints/{requestId}/photos/{photoId}`, `?size=small` for its 400 px copy).

### 5.7 Cleany Mart: the driver and the visit's team (the employee)

The team member the admin gave the delivery to sees it in **My jobs**; an order coming with the customer's visit is
on that visit's job for its team. Mart step 5: a member the company made a driver has `GET /staff/me` → `driver
{ isDriver, vehicle, plate, licenceNo, licenceExpiry, licence, branches, available, availableAt }` (null: not a
driver); show an **Available** switch: `POST /staff/availability { available }` → the member (`NOT_A_DRIVER`). The
shop sees it when giving an order to someone. After delivery 8, **`driver.photo`**: the photo the company set
(`{ url, updatedAt }`: `GET /staff/me/photo` with the employee's token; null: none); the member doesn't change it
(the company does: `POST|DELETE /team/{id}/driver/photo`, multipart `photo`, a JPG, PNG or WebP up to 10 MB, cropped
square; `GET /team/{id}/driver/photo` for the logins that see the drivers).

- **My jobs** (`GET /staff/jobs`) has deliveries as rows with **`kind: delivery`**: `shopOrderId` (open it with
  `GET /staff/deliveries/{shopOrderId}`), `bookingId` null, `ref` (CS-…), `status`, `start` and `end` (the delivery
  time; a delivery now: from when it was placed to the end of its arrival time), `doneAt` (delivered), `customer.name`,
  `area`, `address`, and `delivery { store, type, stage, itemCount, total, payment { method, status }, window { from, to
  } }`; `category` is null and `services` empty. Active: accepted, ready or on the way;
  Past: delivered. A delivery given to someone else or cancelled leaves the list (`delivery_removed`,
  `delivery_cancelled`). A job's row has `shopOrders`: how many shop orders come with that visit, still to hand over.
- `GET /staff/deliveries/{id}` → the delivery: `role` (`driver`, `visit_team` for an order coming with their visit, or
  `was_driver`: it failed with them, readable for 15 minutes, no step open), `customer { name, phone }` (the number to
  call), `address`, the customer's `notes`, `delivery` (day, time, label, `window`), `items[]` (both languages, size,
  qty, price, the product's `photo`), `subtotal`, `fee`, `total`, `payment` (collect the total when `status` is `due`;
  nothing when it's `paid` online), `times`, `deliveryPhotos[]`, `stage`, `stages`, `failed`, `failReasons` (the
  choices for failed: `{ key, name { en, ar }, noteRequired }`) and **`can { pickUp, onTheWay, arrive, photo,
  deliver, fail, needsPhoto, collect }`**. Anyone else gets `SHOP_ORDER_NOT_FOUND`.
- Steps (each answers the delivery as it is after it):
  - `POST /staff/deliveries/{id}/picked-up`: collected from the shop (ready then, if it wasn't). From here until it's
    delivered, send the phone's position (below).
  - `POST /staff/deliveries/{id}/on-the-way` (not with a visit): `out_for_delivery`; the customer gets `shop_out` and
    follows it on the map, with the driver's name and phone.
  - `POST /staff/deliveries/{id}/arrived` (optional, not with a visit): at the door (`stage: arrived`).
  - **The delivery photo** (Mart step 4): `POST /staff/deliveries/{id}/photo` as `multipart/form-data` with 1–4
    `photos` and `lat`, `lng` (where the phone is; without them its last position). Open the camera only. A driver's
    delivery is refused without it (`PHOTO_REQUIRED`); the visit's team needs none. Since 24 November a photo counts
    for its own delivery attempt: after a failed delivery, the next attempt needs a new one (`can.needsPhoto` says so).
  - `POST /staff/deliveries/{id}/delivered`: no body, JSON `{ collected?, method? }`, or `multipart/form-data` with the
    same fields, `lat`, `lng` and up to 4 `photos` (JPG, PNG or WebP, 10 MB each; send iPhone photos as JPEG). Paid on
    delivery: `collected` (true by default) marks the money taken; `false` leaves it owed and tells the admin
    (`shop_unpaid`). `method` (`cash` · `card_on_delivery`) when the customer paid another way than they chose. The
    customer gets `shop_delivered`.
  - **Can't take the photo** (after delivery 8): while `can.askNoPhoto` (picked up, no photo up, nothing waiting or
    approved), `POST /staff/deliveries/{id}/no-photo { reason, note? }` (`reason` from **`noPhotoReasons`**: camera ·
    upload · customer · other, a note with other) asks the shop. **`photoException`** shows its state: pending (wait;
    taking the photo after all withdraws it), approved (`can.needsPhoto` false: Delivered without the photo), refused
    (`decisionNote`: the shop's why; take the photo, mark it failed or ask again). The member is told
    (`delivery_no_photo_approved` / `_refused`). An approval counts for this attempt only. `PHOTO_TAKEN`: the photo is
    up already.
  - **Failed** (Mart step 4): `POST /staff/deliveries/{id}/failed { reason, note? }` (picked up or on the way; `reason`:
    no_answer · wrong_address · refused · no_access · other, `note` needed with other): it goes back to the shop,
    ready for pickup, with no driver; the customer (`shop_failed`) and the shop are told. Take it back to the shop.
  - `GET /staff/deliveries/{id}/files/{fileId}`: a delivery photo, with the employee's token.
- **Where the driver is** (Mart step 4): `POST /staff/position { lat, lng, heading?, speedKmh?, accuracyM?, at? }`
  every `every` seconds (5) while a delivery is under way, also in the background (send the ones taken offline with
  their `at`, up to an hour old) → `{ tracking, every, orders: [{ id, ref, km, etaMin }], kept }`. `tracking: false`:
  nothing is under way: stop until the next pickup. The customer of each delivery, its shop and Cleany's team see it.
  For the stores: Google Play's background location declaration and prominent disclosure, Apple's "Always" location
  reason, and the Privacy policy.
- **Live** (Mart step 4): `GET /staff/live` → a ticket for the live service: hear when their deliveries change
  (`order`: given to them, taken off, cancelled); without it, refresh My jobs every so often.
- **Return pickups** (delivery 7): `GET /staff/returns?tab=active|past` and `GET /staff/returns/{id}`: whom and where,
  what to collect (`collectItems` false: a missing item, just the money), `refund.total` to give back in cash, the
  customer's `photos`. `POST /staff/returns/{id}/done` once collected and paid back (refunded: the customer is told),
  or `POST …/failed { reason, note? }` (`failReasons`; it goes back to the shop and leaves the list). Notices:
  `return_assigned`, `return_removed`, `return_cancelled` (`data.shopReturnId`).
- **With the visit:** `GET /staff/jobs/{bookingId}` → **`shopOrders[]`** `{ id, ref, status, itemCount, total,
  payment, pickedUp, can }`: the team brings them and hands them over with the same steps (no `on-the-way`). `can`
  is all false until Cleany's company accepts the order. The admin's order (`GET /orders/{id}`) lists them too.

## 6. Statuses and tabs

One list for both APIs (`packages/rules/src/statuses.ts` on the server):

| Status | Means |
| --- | --- |
| `received` | New request, waiting for the company |
| `reviewing` | The company is looking at it (rare) |
| `visit_approval`, `visit_approved` | The old quotation steps (initial quotation, the customer's approval of the visit): **only on requests made before step 2** |
| `visit_scheduled` | The site visit is booked |
| `inspected` | The technician recorded the inspection |
| `quote_sent` | The final quotation waits for the customer (3 days) |
| `quote_accepted` | Accepted: the company books the work |
| `quote_declined` | Declined: closed |
| `confirmed` | Accepted at an exact time |
| `assigned` | The team is assigned |
| `in_progress` | Started |
| `completed` | Done |
| `cancelled` | Cancelled |
| `unable` | The company couldn't do it |

| Tab | Statuses |
| --- | --- |
| Customer: Upcoming | everything not in Active or Past |
| Customer: Active | `in_progress`, and `assigned` for today (or earlier) |
| Customer: Past | `completed`, `cancelled`, `unable`, `quote_declined` |
| Admin: New (`new`) | `received`, `reviewing`, `visit_approved`, `inspected`, `quote_accepted`, and any order with a cancellation request waiting |
| Admin: Current (`upcoming` + `active`) | `visit_approval`, `visit_scheduled`, `quote_sent`, `confirmed`, `assigned`; `active`: `in_progress` and `assigned` for today |
| Admin: History (`past`) | `completed`, `cancelled`, `unable`, `quote_declined` |

The server decides the tab: use `tab` on the lists and `counts` for the badges instead of filtering in the app.

**Cleany Shop's orders** (both apps; `packages/rules/src/shop.ts`):

| Status | Means | Team app tab |
| --- | --- | --- |
| `placed` | New: waiting for Cleany's company to accept it | New (`new`) |
| `confirmed` | Accepted: being prepared | Current (`current`) |
| `packed` | Packed, ready to go | Current |
| `out_for_delivery` | On its way | Current |
| `delivered` | Delivered | History (`past`) |
| `cancelled` | Cancelled by the customer (until it's packed), rejected by Cleany's company, or cancelled by Cleany's team | History |

The customer can cancel while it's `placed` or `confirmed` (`can.cancel`).

## 7. Test accounts

All passwords: **`cleany123`**. The sample bookings and notices are made again with fresh dates each time Cleany's team
loads them (`database/seeds/demo/006_app_testing_demo.sql`), so they always include today's and the coming days'; each
time, the customer's and the four employees' passwords go back to `cleany123`.

| Who | Sign in with | |
| --- | --- | --- |
| Customer | `+974 5512 3456` or `demo@cleany.qa` | Mariam Al Thani: mobile and email confirmed, two saved addresses (Home, Office) |
| Admin (Sidra Cleaning, a partner) | `ops@sidra.qa` (owner), `desk@sidra.qa` (manager) | |
| Admin (Cleany's own company) | `ops@cleany.qa` | Cleany's own orders (AC, repairs) and Cleany Shop's orders |
| Employee (Sidra) | `E1001` Maria Santos, `E1002` Joy Mendoza | |
| Employee (Cleany) | `E1003` Ana Reyes, `E1004` Rahul Nair (the AC technician) | Both are Cleany Shop's drivers (Ana a car, Rahul a van: the Available switch, the vehicle and plate on the customer's tracking) |

The customer's sample bookings:

| Company | Bookings |
| --- | --- |
| Sidra | new (received), accepted (confirmed), **Maria's (E1001) and Joy's (E1002) jobs to start now**, done and not rated yet, cancelled, a new sofa and carpet cleaning request (priced by quotation), and another with its site visit booked with Joy |
| Cleany | a new home cleaning, under way (Ana), **Ana's (E1003) job to start now**, done and rated, an AC repair with its final quotation waiting, an AC service with its site visit booked (Rahul), an AC service whose quotation the customer accepted: **Rahul's (E1004) job to start now**, and a new leak repair request |

The jobs to start now begin half an hour after the data is loaded (Start opens an hour before). Unread notices: the new
orders (and Cleany's new rating) for both admins, and each employee's new job (and site visit).
For a shop order, place one in the customer app with the test customer (cash or card on delivery): a Cleany Shop
order shows in the Team app's New tab for `ops@cleany.qa`; a **Sidra Mart** order for `ops@sidra.qa`, who accepts it,
marks it ready and gives it to `E1001` or `E1002` (Sidra's drivers), who pick it up, send their position, take the
delivery photo and deliver it in the Team app (Mart step 4).

**Cleany Mart's test data (the test server, `https://staging-app-api.cleany.qa` and `https://staging-partner-api.cleany.qa`;
locally `npm run db:seed:mart`; 25 November):** shop orders and returns at every step, so each screen has something to
show without placing orders first. Cleany's team loads it, and loads it again to start it over: the test orders come
back with fresh dates and the same numbers, the passwords go back to `cleany123`.

| Who | Sign in with | What they have |
| --- | --- | --- |
| Customer | `demo@cleany.qa` (Mariam) | Sidra Mart: new · ready · on the way with Joy, at the door (live position on `/track`) · on the way with Maria and late · delivered yesterday (delivery photo, a complaint in Help & Support with Cleany's reply) · paid by card · cancelled · three delivered with a return: new, accepted (to collect), taken to Cleany · an older card sale. Najma Store (a second shop): new. Unread notices. |
| Customer | `demo3@cleany.qa` (Ahmed, Al Waab) | accepted · Maria's to pick up · failed delivery · rejected by the shop · delivered with a refunded return · an older card sale · delivered by Najma Store |
| Customer | `demo2@cleany.qa` (Noor, Al Wakrah) | Sidra Mart's Al Wakrah branch: new · Yusuf's to pick up · delivered |
| Team app | `E1001` Maria, `E1002` Joy (Sidra) | Maria: a delivery to pick up, one on the way (late), a return to collect. Joy: one at the door, waiting for Sidra to approve delivering without the photo |
| Team app | `E1101` Yusuf (Sidra, Al Wakrah), `E1102` Ibrahim (Najma) | Yusuf: a delivery to pick up (his licence expires in 12 days). Ibrahim: one delivered |
| Team app (admins) | `ops@sidra.qa`, `branch@sidra.qa` (Al Wakrah only), `ops@najma.qa` | the shops' New, Preparing, Ready, Out and Late lists, returns, notices |

The full list (the shop roles, products, documents, card money) is in `docs/mart/README.md`, "Test data".

## 8. What changed

### Step 1 (14 November)

App API:

- **Sign-up** takes the mobile number **and** the email together (section 3.1). New: `POST /profile/email/resend`,
  `POST /profile/email/verify { code }` (the sign-up email's code), `GET /auth/confirm-email` (the email's button).
- **`POST /bookings`** keeps every answer of the form, `taxNumber`, `termsVersion`, and the address's `buildingName`,
  `floor`, `lat`, `lng`, `propertyType` (a saved address's too).
- New: **`POST /bookings/{id}/files`** and **`GET /bookings/{id}/files/{fileId}`**.
- **`GET /bookings`**: the rows' `company` is now an **object** (`{ id, kind, nameEn, nameAr }`; the name as text is
  `companyName`), plus `services`, `hours`, `workers`, `address`, `reviewed`, `cancelRequest`, `endAt`, `arrivedAt`,
  `completedAt`, and `counts` per tab.
- **`GET /bookings/{id}`**: `answers`, the times, `rescheduled`, the money's breakdown, `company`, `team` with
  `jobTitle`, `cancellation`, `files`, `due`, `reviewUntil`, `events` with notes, `can.review`, `can.receipt`.
- **Addresses**: `kind`, `propertyType`, `floor`.
- **`GET /availability`**: `reason: no_team`.

Companies API:

- `GET /orders/{id}` (and every step's answer): `files` with their `url`; new `GET /orders/{id}/files/{fileId}`.
- `GET /staff/jobs/{id}`: `files`; `can.start` is true from `assigned`; new `GET /staff/jobs/{id}/files/{fileId}`.
- The Swagger documents the order and the job in full (P10) and every path parameter.

### Step 2, part 1: the quotation flow (14 November)

Companies API:

- `POST /orders/{id}/site-visit` works straight from `received`; **`POST /orders/{id}/initial-quote` is gone** (and
  `can.sendInitial`).
- New: **`POST /staff/jobs/{id}/final-quote`** (the technician who did the visit). `GET /staff/jobs/{id}`:
  `can.sendFinal`, `quoteRules`, `siteVisit.photos`.
- `POST /staff/jobs/{id}/inspection` and `POST /orders/{id}/inspection` take `multipart/form-data` with up to 4
  `photos` too (JSON still works).
- `GET /orders/{id}`: `quoteRules`, `siteVisit.photos`.

App API:

- `GET /bookings/{id}`: `siteVisit.photos` (the inspection's); `quotes.initial` stays null on new requests.

### Step 2, part 2: the end of a job (14 November)

Companies API:

- `POST /staff/jobs/{id}/finish` and `POST /orders/{id}/finish` take up to 4 `photos` (multipart; no body still
  works). New `finishPhotos` on the job and the order.
- `POST …/payment`: any amount is kept; less than the total leaves `paymentStatus: outstanding` and the rest to
  collect later. New `money.collected` and `money.balance`; `can.collect` stays open while something is owed.
- `POST /orders/{id}/unable`: `reason` is optional (send `{}`).

App API:

- `GET /bookings/{id}`: `finishPhotos`, `booking.money.collected` and `balance`; `due` also after a partial
  collection; `booking.cancelReason` when the company gave a reason for `unable`.

### Step 2, part 3: My jobs and notifications (14 November)

Companies API:

- New: **`GET /staff/jobs?tab=active|past`** (My jobs, with `counts`), **`GET /staff/notices`**,
  **`POST /staff/notices/read-all`**, **`POST /staff/devices/register`**.
- `order.startOpensAt` on the order and the job (and on My jobs' rows).
- The employee's notices (section 5.5) are created as things happen; the admin's notice kinds are listed there.

### Step 2, part 4: the admin's helpers (14 November)

Companies API:

- New: **`GET /orders/{id}/slots`** (the arrival times to offer when accepting) and **`GET /orders/{id}/visit-slots`**
  (the site visit's times, with the free technicians).
- `GET /orders`: `counts.total`, `counts.completed`, `counts.waiting`; each row's `window { key, from, to }` (also
  `order.window` on the order). `timeWindow` stays the key.
- `GET /team`: each member's `jobsToday`.

### Step 3, part 1: Cleany Shop's orders for Cleany's own company (14 November)

Companies API (Cleany's own company only; section 5.6):

- New: **`GET /shop/orders?tab=new|current|past`**, **`GET /shop/orders/{id}`**, **`POST /shop/orders/{id}/accept`**,
  **`POST /shop/orders/{id}/reject { reason }`**, **`GET /shop/orders/{id}/candidates`**,
  **`POST /shop/orders/{id}/assign { staffId }`**. A partner's login gets `CLEANY_ONLY`.
- New notice kinds: the admin's `shop_new`, `shop_cancelled`, `shop_moved`; the employee's `delivery_assigned`,
  `delivery_removed`, `delivery_cancelled` (section 5.5).

App API:

- A new shop order is **`placed`** (waiting to be accepted) before `confirmed`: show it as "Waiting to be accepted".
  `GET /shop/orders?status=placed` works, `active=true` includes it, and `can.cancel` is true while it's `placed` or
  `confirmed`.
- New notification `shop_accepted`; `shop_cancelled` carries the reason when Cleany rejected the order;
  `times.accepted` on the order.

### Step 3, part 2: the deliveries, and what the customer sees (14 November)

Companies API:

- New: **`GET /staff/deliveries/{id}`**, **`POST /staff/deliveries/{id}/picked-up`**, **`…/on-the-way`**,
  **`…/delivered`** (photos and the payment), **`GET /staff/deliveries/{id}/files/{fileId}`** (section 5.7).
- `GET /staff/jobs`: rows with **`kind: delivery`** (`shopOrderId`, `delivery { … }`; `bookingId` and `category`
  null for them); every row has `shopOrderId`, `shopOrders` and `delivery` (null or 0 when not a delivery).
- `GET /staff/jobs/{id}` and `GET /orders/{id}`: **`shopOrders[]`**, the shop orders coming with the visit.
- `GET /shop/orders/{id}` (admin): `deliveryPhotos[]`, `times.pickedUp`, `delivery.window`; new
  `GET /shop/orders/{id}/files/{fileId}`. New admin notice: `shop_unpaid`.

App API (section 4.6):

- `GET /shop/orders?tab=active|past` with `counts`; on every order `delivery.window`, `steps[]`, `times.pickedUp`,
  `can.receipt`; `driver` is the Cleany team member's name while it's on its way.
- New: **`GET /shop/orders/{id}/receipt`** (and `?format=html`), **`GET /shop/orders/{id}/files/{fileId}`**;
  `deliveryPhotos[]` on the order; `steps` on `/track`.

### The customer app's other requests, group 1: account and app start (14 November)

App API (section 4.7): `maintenance` on `GET /app/version`; `defaults`, `options`, `values` and `nextAvailable.max` on
`GET /app/config`; new **`GET /sessions`**, **`DELETE /sessions/{id}`**, **`POST /sessions/sign-out-others`** (and
`SESSION_ENDED`, 401, for a device signed out); **`POST` / `DELETE` / `GET /profile/photo`** and `photo` on the profile;
**`GET /areas`**, **`GET /areas/lookup`**; `GET /companies?area=` unknown → `AREA_NOT_FOUND`. New header
`X-Device-Model` (optional).

### The customer app's other requests, group 2: notifications and Offers & news (14 November)

App API (section 4.8): `GET /notifications` adds `group` and `data.screen` on each item, `unreadByGroup`, `pages` and
the `offers` filter (`messages` still works); `GET /notifications/settings` lists every type with `group`, `icon`,
`locked` and `channels`, and `PATCH` takes `channels` (an always-on type answers `NOTIFICATION_TYPE_LOCKED`);
`GET /updates` adds `button`, `companyId`, `pinned` and the `book` link. A support reply's `data` has
`supportRequestId` (the older `requestId` stays). Dashboard: Offers & news has Book now, the offer's company and the
button's words; Bookings, Cleany Shop orders and Support are always on; sending a message works again.

### The customer app's other requests, group 3: Help & Support and the legal pages (14 November)

App API (section 4.9): `GET /support` adds the contact's `phone`, `whatsapp`, `address`, `hours`, each FAQ's `category`,
`faqCategories`, `requestTypes` (with `late` and `quality`), `statuses`, `resolutions` and `limits`; support requests
add `resolution`, `booking.startAt` / `preferredDate` / `serviceName`, `lastMessage`, `updatedAt`, a message's `agent`
and `photos`, photos on a reply (multipart) and signed photo links with `thumbUrl`; `GET /legal/{kind}` and the
`pending` items add `changes` and `url`. Dashboard: Support has the phone, WhatsApp, address, hours and each question's
category; a support request has its resolution and shows the customer's reply photos; Legal pages ask what changed.

### The customer app's other requests, group 4: Home, the catalogue and companies (14 November)

App API (section 4.10): `GET /catalog` adds `include=types,providers`, `families`, `featured`, the windows' names,
`booking.estimate`, `booking.policy`, the first booking's `categories` and `eligible`, and each category's `nameEn`,
`nameAr`, `keywords`, `tips`; a type adds `summary`, `photo`, `included`, `excluded`, `teamSize`, `audience`,
`defaultHours`, `featured`, `estimate`; providers add `logo` and `areas`; companies add their rating, reviews count, jobs
done, response time, badges, languages, listing, promotion line and cover position, and Cleany's own company has a page;
`record=false`; reviews' `id`; search uses the categories' keywords. Dashboard: a service's app fields and photo, a
category's tips and search words, a company's "In the app" panel (partners and Cleany), the note after booking.

### The customer app's other requests, group 5: booking (14 November)

App API (section 4.11): new **`GET /booking/form`**; `GET /availability` takes the form's answers, `workers`, `area` /
`addressId`, and answers `need` and each time of day's `promo`; `POST /estimate` takes `area` / `addressId`; the policy
adds its numbers, `paid`, `refund` and `reasons`; `reasonKey` on declining a quotation (and an older request's visit);
the booking adds `quotes.final.basis`, `declineReasonKey`, materials' `nameAr`, `lines[].state` / `skipReason`,
`team[].id`, `cancellation.free` / `refund`, `review.id`. Companies API: the checklist takes `skipped: [{ id, reason }]`.

### The customer app's other requests, groups 6 and 7: payments, receipts and the shop (14 November)

App API (section 4.12): `GET /payments` adds the shop's payments and each row's details; both receipts add `htmlUrl`
(a signed link) and the booking's receipt the company's address and phone, `visit.end`, `collectedBy`, `refunds`; the
shop adds the categories' tiles, `stock.count`, `usedByTeam`, the rows' `summary`, the order's `payment` details,
`history`, `mapUrl`, the items' `category`, the visit option's `endAt` and `address`; cancelling needs no body.
Dashboard: a shop category's icon, colour and photo; a product's "Used by our team".
The guide: section 2 "Photos you send" (the live server takes up to 12 MB per request, so shrink photos first).

### The list of 15 November, delivery 1: fresh test data (15 November)

The test data (section 7): both companies' new orders, quotation requests and site visits, a job to start now for each
employee, unread notices, and the test accounts' password back to `cleany123` on every run. The sample quotations'
timelines follow their site visit (C128) and CLN-40008's amount agrees with its lines (340, VAT 0).

### The list of 15 November, delivery 2: what the server did wrong (15 November)

App API: sign-up and a new number take **Qatar mobiles only** (+974 and 8 digits starting with 3, 5, 6 or 7:
`NOT_QATAR_MOBILE`, C129); **cash only** (`values.paymentMethods`, C120); `workers: auto` never picks a bigger team than
the company can send for the services, so Cleany's short visits get a team of one (`maxWorkers` on `POST /estimate`,
C126); the **morning offer is for Scheduled visits only**: `POST /estimate` applies it with `date` and `window`, never
for Immediate, as `POST /bookings` does (C127); `quotes.final` adds `subtotal`, `vat`, `vatRate`, `total` (C106).
Companies API: `can.start` is false until `startOpensAt` (P32); `can.scheduleVisit` false once the visit is booked,
`can.moveVisit` to move it, `visitAt` on the `/orders` rows (P29); `quotes.final`'s money as above, `parts` a number
(P33); a final quotation up to QAR 1,000,000 (`QUOTE_TOO_HIGH`, P31); `/orders/{id}/slots` for quoted work: the
customer's day first, in their time of day, from the day after the site visit (P36); Immediate: any free time today,
or tomorrow, whatever the time of day (`window` null, P37); an employee's new password: 8–200 characters with a letter
and a number (`WEAK_PASSWORD`, P24); the bell leaves out the wallet's notices (P27); `GET /me` has one language,
`user.lang` (P35).

### The list of 15 November, delivery 3: the customer app's fields (15 November)

`GET /booking/form`: `workers` before the schedule (C124); no map link in the location (C112); attachments are
"Photos" (C125); `limits.fields` (each question's characters or numbers, as `POST /bookings` checks them),
`limits.saved_address`, `limits.cancel_note`, `limits.review_comment` (C113); `options.access_suggestions` and
`options.request_suggestions` (C111); `text.confirm_note` and `est_note` with `{company}` (C130).
`POST /bookings`: `problemLocation` one or more places (a list, C103); `address.notes` with `addressId`, for this visit
(C104). `POST /bookings/{id}/files`: photos only (C125). `GET /bookings/{id}`: `answers`, `money` and `lines` typed in
Swagger (C105); `cancellation.companyNote` (C107); `lines[].skipReason` is the team member's own words (C114). Reviews:
`tags` are the keys of `values.reviewTags` (C121). `GET /shop/delivery`: `cutoffMinutes` and each window's `closesAt`
(C122); the orders list's rows have `delivery.window` like the order (C102). `GET /catalog`: `booking.vatRate` is a
percent, `leadMinutes` and `daysAhead` always there (C100, C101). `GET /app/config`: `texts` (Home's `brandLine`, the
welcome screen's `welcomeTitle` and `welcomeText`), set in the dashboard: Customer app → Home & pop-up (C123).

### The list of 15 November, delivery 4: the Companies API's fields (15 November)

Swagger: every request body of the Team app's work has its limits (`maxLength`, `minimum`, `maximum`, patterns),
from the server's own rules, and the employee ID's format (P19). A refused field answers `field` (its path,
`materials[1].price`) and a `message` that names it, in Arabic with `Accept-Language: ar` (P30). `duration.value`
is whole hours or days; a material's `qty` may have decimals (P25). Arabic: a team member's `jobTitleAr` (`/team`,
`/staff/me`, the order's team, the candidates) and the admin's `user.nameAr` (`GET` / `PATCH /me`), with a migration
(026) and the dashboard's team form (P26). My jobs' rows: `money { total, collected, balance }` (a job done with cash
still owed stays in Past with its balance) and `createdAt` (P23, P20). `/services`: each service's and catalogue
type's `icon` (P21). Documented: money in QAR and times in UTC shown in Qatar time (P21); accepting once the
customer's days have passed (P22); `login.employeeId` on `/team` (P28).

### Cleany Mart, delivery 1: branches, a shop's status and its own categories (22 November)

The App API: `GET /shop/mart` (the Mart page), `?area=` and `deliversHere` on the shops, a shop's own categories in
its order with `subcategories`, `?subcategory=`, products' `subcategory`, `NOT_DELIVERED_HERE` at checkout and the
order's `branch` (§4.13). Only shops in the app are listed. The Companies API (the company dashboard; the Team app can
use the same): `GET /shop/stores` (each shop's status and what it still needs), `/shop/branches`, `/shop/areas`,
`/shop/store-categories`, `/shop/subcategories`, products' `subcategory`, shop orders' `branch` and `?branch=`;
`GET /me` → `company.stores[].status`. A repeated accept at another time answers `ALREADY_ACCEPTED` (it used to
answer success without changing anything). The sample shop "Sidra Mart" sells cleaning supplies only (its "Groceries"
tag is gone) and has a main branch in Al Sadd delivering everywhere.

### Cleany Mart, delivery 2: sizes and packs, more photos, each branch's stock, the import, Cleany's review (22 November)

The App API (§4.13): lists show a product's sizes once (`sizes`, `priceFrom`); every product has `brand`, `unit` and
`maxPerOrder`; the product page has `variants`, `photos`, `warning` and `sdsUrl`; `MAX_QTY` uses the product's own
limit (`data.max`), and checkout can answer `MAX_QTY { items }`; an order goes out from a branch that has it all
(`OUT_OF_STOCK { items }` otherwise); products waiting for Cleany or hidden by Cleany aren't shown. The Companies API
(the company dashboard; the Team app can use the same): products' `sku`, `barcode`, `brandEn` / `brandAr`, `unit`,
`warningEn` / `warningAr`, `sdsUrl`, `maxPerOrder`, `variantOf` and `leaveGroup`; `review` and `cleanyHidden` (with
Cleany's note) and `?stock=review`; `POST|DELETE /shop/products/{id}/gallery` (up to 5 more photos); a `branch` on the
opening stock and stock changes, each branch's stock in `GET /shop/products/{id}` (`branches`) and the branch on
`moves`; `GET /shop/products/import-template` and `POST /shop/products/import` (an Excel or CSV file, checked then
applied). The company is told when Cleany approves, turns down or hides one of its products (`shop_product_review`)
and when a product's stock gets low (`shop_low_stock`).

### Cleany Mart, delivery 3: the shops near you, each shop's categories, delivered now (22 November)

The App API (§4.13): where the customer is (`addressId`, `lat` & `lng`, or `area`) on the Mart's calls; the shops
nearest first with their branch, distance, arrival time, fee by distance, `offerPct`, `freeDelivery`, `bigBrand`
(and the Mart page's `brands` and `openCount`); the branch's stock in the catalogue, the product page, search and the
cart; search grouped by shop (`groups`, `others`); the cart's `subtotalBefore`, `discount`, `feeBefore`, `branch`,
`distanceKm`, `eta`, `deliversHere`, and `DELETE /shop/cart`; `GET /shop/delivery` → `now`; orders delivered now
(`delivery.type: "now"`, `delivery.eta`, `NOW_UNAVAILABLE`). Each shop's categories are its own (a category's key is
the shop's; one switched off, or hidden by Cleany, takes its products out of the app). The Companies API: a shop's own
categories (`/shop/categories`: add, change, order, photo, remove; `/shop/store-categories` is gone), branches'
`radiusKm`, orders' `delivery.eta` and `distanceKm`, the new `now` delivery type. The sample shop "Sidra Mart" has its
own categories, delivers now within 15 km of its Al Sadd branch, and charges QAR 12 up to 3 km, then QAR 2 a km.

### Cleany Mart, delivery 4: the order's steps by who does them, the delivery photo, live tracking (23 November)

The App API (§4.13): every order's `stage`, `stageLabel`, `stages` and `failed`; `driver.phone` while it's under way;
`live` (where the driver is) on the order and `/track`; `GET /shop/live` (the live service's ticket); the new
notice `shop_failed`, and `shop_packed` isn't sent any more. The Companies API: the shop's steps (§5.6:
`POST /shop/orders/{id}/ready`, rejecting until the driver picks it up, a driver for a delivery now, the tabs
preparing / ready / out, `stage`, `stages`, `failed`, `proof`, `live`, `GET /shop/live`) and the driver's (§5.7:
`POST /staff/deliveries/{id}/arrived`, `…/photo`, `…/failed`, delivered refused without the photo (`PHOTO_REQUIRED`),
`POST /staff/position`, `GET /staff/live`, `role: was_driver`, `failReasons`, My jobs' `delivery.stage`). Notices are
pushed at once. The live service is new on the server (`deploy/hostinger/README.md`); until it's set up, `GET
/shop/live` answers `LIVE_OFF` and the apps ask as before.

### Cleany Mart, delivery 5: who does what, the Team app's invitation, drivers (23 November)

The Companies API (§3.2, §3.3, §5.6, §5.7): a company login's role (owner · manager · branch_manager · products ·
orders · accounts) and branches, `GET /me` → `user.can`, `NOT_ALLOWED`; a branch login's shop orders and live updates
kept to its branches; the Team app's invitation (`GET|POST /staff/auth/join`), the driver's details
(`GET /staff/me` → `driver`) and Available switch (`POST /staff/availability`), the candidates' `driver` hints. For the
company dashboard: `POST|DELETE /team/{id}/invite`, `PATCH /team/{id}/driver`, the shop's profile, logo, cover and
delivery settings (`/shop/stores/{key}`, `/shop/settings`). The sample Sidra Mart's Maria and Joy are drivers.

### Cleany Mart, delivery 6: shops added by Cleany, the Cleany Mart annex (23 November)

The Companies API (§3.2): `GET /me` → `company.offersServices` (false: a company that only runs a shop, no bookings);
`GET /agreement` → `agreement.update` (an updated agreement, the one in force staying until Cleany verifies it) and
`document.annex` (the Cleany Mart annex, for a company that runs a shop); `POST /agreement/sign` signs either. Nothing
changes in the customer app or the App API.

### Cleany Mart, delivery 7, part 1: returns and refunds (23 November)

The App API (§4.6): an order's `returns` and `can.return`, each item's `returnable`; `GET /shop/returns/reasons`,
`POST /shop/orders/{id}/returns`, `GET /shop/returns`, `GET /shop/returns/{id}`, `POST …/escalate`, `POST …/cancel`,
`GET …/files/{fileId}`; the notices `shop_return_*`. The Companies API (§5.6, §5.7): the shop's returns
(`/shop/returns…`), the driver's pickups (`/staff/returns…`), `returnDays` in the shop's settings.

### Cleany Mart, delivery 7, part 2: documents that expire (23 November)

The Companies API (§5.6 items 6, 9 and 10): the driver lists (`candidates` of an order and of a return) carry
`assignable` (false: the driver's licence has expired, listed last) and assigning such a driver answers
`LICENCE_EXPIRED`; `GET /documents`, `POST /documents/renew`, `PUT /documents/{id}/expiry`; `POST /apply/documents`
takes an optional `expiresOn` (the CR certificate's and the trade licence's last valid day); the notices
`document_expiring`, `document_expired`, `document_renewed`, `document_rejected`, `driver_licence_expiring`,
`driver_licence_expired`. Nothing changes in the customer app or the App API.

### Cleany Mart, delivery 7, part 3: the shop's reports (23 November)

The Companies API (§5.6 item 11): `GET /shop/reports`, `GET /shop/reports/orders`, `GET /shop/reports/file` for
owners, managers and accounts (the numbers, every order, the Excel and PDF). Orders now keep each item's price before
an offer (the reports' discounts); nothing else changes in the customer app or the App API.

### Cleany Mart, delivery 7, part 4: the change log (23 November)

The Companies API (§5.6 item 12): `GET /change-log` for owners and managers (who changed what, each field before and
after; Cleany's team's changes as "Cleany"). The Companies API's changes are recorded as they're made; their answers
don't change. Nothing changes in the customer app or the App API.

### Cleany Mart, delivery 7, part 5: Buy X, get Y free (23 November)

The App API (§4.13, "Buy X, get Y free"): products' `offer`, the cart's lines' `free` and `addFree`, the order's and the
receipt's items' `free` and `offer`; returns give back what the units cost. The Companies API: a product's `offer`
(§5.6). Nothing else changes for the customer app.

### Cleany Mart, delivery 8, part 1: paying by card (23 November)

The App API (§4.13, "Paying by card"): `payMethod: "online"` at checkout with `returnUrl`; the order's `payment.status`
pending, `payment.url`, `payment.payBy`, `can.pay`; `POST /shop/orders/{id}/pay`; `payment.txn` and
`payment.refundedToCard`; `values.shopPaymentMethods`'s online `available` with the card gateway (on test servers, a
stand-in page). The Companies API (§5.6, item 14): card orders show once paid, with `card` on the order; refunds to the
card. `GET /payments`: a shop order paid by card online has its payment's reference (`txn`) and `paidAt`, when it was
paid (§4.12). Cleaning bookings don't change.

### Cleany Mart, after delivery 8: the shop's overview (24 November)

The Companies API (§5.6, item 15): `GET /shop/overview` for every login of a company that runs a shop (each part by
role). Nothing changes in the customer app or the App API.

### Cleany Mart, after delivery 8: the reports' additions (24 November)

The Companies API (§5.6, item 11): Shop reports take `product`, `category` and `employee`; new `byLine`, `employees`,
`payments`, `cardMoney`, `notes` and the filters' choices; some numbers are null with a product or a category. Nothing
changes in the customer app or the App API.

### Cleany Mart, after delivery 8: delay alerts (24 November)

An order 10 minutes past the latest time its customer was given (a delivery now's arrival time, or its window) and not
delivered yet is running late: the customer gets **`shop_late`** (§4.8, §5.5: the new arrival time and the driver's
name once it's on its way, else "the shop is still getting it ready"), and the shop's admin gets `shop_late` in its
bell and the Team app (how late, and where it is), once per order. The Companies API (§5.6, items 1 and 15): the
Shop orders tab `late`, each order's `late { minutes, toldAt }`, and `needs.orders.late` on the overview. The
customer app needs nothing new: the notice opens the order as the others do (`data.screen: shop_order`).

### Cleany Mart, after delivery 8: a delivery without its photo (24 November)

The Companies API: the Team app's `POST /staff/deliveries/{id}/no-photo` with the delivery's `can.askNoPhoto`,
`noPhotoReasons` and `photoException`, and the member's `delivery_no_photo_approved` / `_refused` (§5.5, §5.7); the
shop's `POST /shop/orders/{id}/no-photo`, `shop_no_photo`, each order's `noPhoto`, the order's `photoException` and
`can.decideNoPhoto`, the overview's `needs.orders.noPhoto` (§5.6, items 1, 15 and 16). New codes `PHOTO_TAKEN` and
`NO_PHOTO_NOT_ASKED`. Nothing changes in the customer app or the App API.

### Cleany Mart, after delivery 8: complaints about a shop order (24 November)

The App API (§4.9): the support request type `shop_order` (`aboutShopOrder` in `GET /support`'s `requestTypes`),
`shopOrderId` on `POST /support-requests` (`SHOP_ORDER_NOT_FOUND`), each request's `shopOrder`. The Companies API
(§5.5, §5.6 item 17): `shop_complaint`, the order's `complaints` and their photos, each row's `complaint`. Since 24
November a delivery photo counts for its own attempt (§5.7).

### Cleany Mart, after delivery 8: the shop's notices by email (24 November)

The Companies API (§5.5): new orders, cancellations, orders running late, complaints, new returns and low stock also go
by email to the logins whose role covers them, each login's choice: `GET|PATCH /me/emails`. A low-stock notice's `data`
adds `branchId`. Nothing changes in the customer app or the App API.

### Cleany Mart, after delivery 8: extra preparation time for large orders (24 November)

The App API (§4.13, "A large order"): the cart's and quote's `largeOrder`, `GET /shop/delivery`'s `now.largeOrder`, the
extra minutes in their `eta` and in a delivered-now order's. The Companies API: a branch's `largeOrder { fromItems,
extraMinutes }` (`GET|POST /shop/branches`, `PATCH /shop/branches/{id}`).

### Cleany Mart, after delivery 8: the trade licence's number (24 November)

The Companies API (§5.6 item 10, optional in the app): `GET /documents`'s `number` and `can.addNumber`, `number` on
`POST /documents/renew`, the new `PUT /documents/{id}/number`; new codes `NUMBER_REQUIRED`, `NUMBER_INVALID`,
`NUMBER_NOT_TAKEN`, `NUMBER_SET`. Nothing changes in the customer app or the App API.

### Cleany Mart, after delivery 8: a driver's photo (25 November)

The App API (§4.13, "The driver and the live map"): the order's `driver.photo` while the delivery is under way (also on
`/track`), and `GET /shop/orders/{id}/driver-photo`. The Companies API (§5.6 item 6, §5.7): `driver.photo` on the
team's members, the candidates (an order's and a return pickup's) and the shop orders; `GET /staff/me` →
`driver.photo` and `GET /staff/me/photo`; `POST|DELETE|GET /team/{id}/driver/photo`.

### Cleany Mart, after delivery 8: the tracking's map and the driver's vehicle (25 November)

Your list of 25 November (`REQUESTS.md`). The App API (§4.13, "The driver and the live map"): on the order and
`GET /shop/orders/{id}/track`, `destination { lat, lng }` and `branch { name, lat, lng }` (C172), `etaOriginal { min,
max }` (C173), and `driver.plate` and `driver.vehicle { key, name }` while the delivery is under way (C174). The test
accounts (§7): E1003 and E1004 are drivers. Nothing changes in the Companies API.

## 9. What comes next

Every request in `REQUESTS.md` is done or answered, except what waits for outside services:

- **Card payments** (C6, C92): with the card gateway Cleany chooses (then `payment: "pay_link"`, `POST /bookings/{id}/pay`,
  `card` / `txn` on payments and receipts, refunds linked to their charge). Cleany Mart's online payment is ready for it
  (delivery 8, part 1: a stand-in page on test servers until then).
- **Push** (B1): with the Firebase apps and the service account on the server; the bell, the push data and the settings
  are ready.
- **Content** for Cleany's team in the dashboard: the photos (services, shop products and categories), the FAQs, the
  legal texts, Contact Support's phone, WhatsApp and hours, each service's summary and what's included, the categories'
  "Good to know" tips, the companies' badges and languages, and the area outlines.
