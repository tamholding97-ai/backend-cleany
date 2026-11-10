# @cleany/rules

Cleany's business rules, written once and used by all three APIs (and by the seed that fills the
database). Nothing here talks to the database or the network: plain data and small functions.

```ts
import { BOOKING_KIT, kitType, typePricing } from "@cleany/rules/kits";
import { activationChecklist, isVisible, BOOKING_STATUSES } from "@cleany/rules/statuses";
import { orderFee, formatMoney } from "@cleany/rules/money";
import { priceVisit } from "@cleany/rules/pricing";
import { cleanPrice, serviceShows, SERVICE_JOINS, SERVICE_SHOWS } from "@cleany/rules/catalog";
import { readBooking, readDiscounts, estimateRules } from "@cleany/rules/settings";
```

An app that uses it lists it in `package.json` (`"@cleany/rules": "0.1.0"`) and in `next.config.mjs`
(`transpilePackages: ["@cleany/server", "@cleany/rules"]`).

## What's in it

| File | What |
| --- | --- |
| `src/booking-kit.json` | The customer booking form, taken from the app prototype (v1.8): its steps, the 11 service categories and their types, the questions and their options, the estimate rates (square metres per hour, minimum hours, workers), the limits, the booking statuses and stages, the emails' wording, all in English and Arabic. |
| `src/partner-kit.json` | The partner program, from the same prototype: the application's stages and statuses, the categories, company types, cities and areas, team sizes, working days, emergency call-outs, the document kinds and upload limits, the default terms, and the Cleany Partnership Agreement (Cleany as a party, its clauses). |
| `src/kits.ts` | The two kits with their types, and lookups: `kitCategory(key)`, `kitType(categoryKey, typeKey)`, `typePricing(...)` (estimate or quotation), `SERVICE_AREAS`, `say(bilingual, lang)`. |
| `src/statuses.ts` | Every status list with its order: bookings (15) and the quoted steps (11), payments, cancellations, quotations, the partner application (14, from `draft` to `active` / `declined`), company accounts, logins' roles, and the wallet's kinds (`move` between a company's wallets included), methods and statuses. Also `activationChecklist(...)` (the five steps a company sees on Getting started) and `isVisible(...)` (whether customers can find a company: an active partner, an active account and at least one service showing). |
| `src/money.ts` | `CURRENCY` (QAR), `round2`, `toNumber` (PostgreSQL `numeric` comes back as text), `orderFee(total, pct)`, `formatMoney(value, lang)`, `yearlyRef(prefix, year, n, digits)`. |
| `src/pricing.ts` | **The price calculator**, ported rule for rule from the prototype's estimate, with each company's own prices: `estimate(request, rules)` (worker-hours from the catalogue's time model, the team, hours rounded up, the visit's minimum, each service hourly or fixed, materials, VAT, and why a request goes to a quotation instead), `bestDiscount(...)` (one discount, the largest: first booking, the morning time of day, a company's own offer; never on materials) and `priceVisit(...)` (both, then VAT on what is left). The dashboard's preview and the App API's estimate both call it, so they always agree. |
| `src/catalog.ts` | Who shows where and how a company prices a service: `PRICE_TYPES` per catalogue service (`priceTypesFor`: estimated services can be hourly or fixed too; the others from / quote), `cleanPrice(...)` (the price checks the APIs answer with codes), `categoryOpen(...)` (a category's wallet holds money; Cleany's always open), `serviceShows(...)` and the same in SQL (`SERVICE_JOINS` + `SERVICE_SHOWS`, for queries over many services), `pendingText(...)` (what waits for Cleany's approval after a company renames a live service). |
| `src/settings.ts` | The platform settings the APIs read (`platform_settings › booking` and `› discounts`) as typed values with the prototype's defaults: `readBooking` / `writeBooking` (hours per day, times of day, limits, rounding, VAT, team sizes, a new company's materials price; keys this file doesn't know are kept), `estimateRules(booking)`, `readDiscounts` / `writeDiscounts`. |
| `test/pricing.test.ts` | The calculator, the discounts and the visibility rules, case by case (`npm test -w packages/rules`, also in `npm run check`). |

## Changing it

- A new status or kind: add it here **and** in the `CHECK` of its table, with a new migration
  (`database/migrations/003_…`). The lists here and the database's checks must say the same thing.
- The kits are where services, questions and rates start. After changing `booking-kit.json`, write the
  seed again: `npm run catalogue-seed -w packages/rules` (it rewrites
  `database/seeds/005_cleany_catalogue.sql`), then `npm run db:seed`. The seed only adds what's missing,
  so once Cleany's team edits services in the dashboard, the dashboard is where they change.
- A change to how prices are calculated goes in `src/pricing.ts` with a test in `test/pricing.test.ts`:
  every API picks it up, and the dashboard's preview shows it at once.
- `npm run typecheck -w packages/rules` and `npm test -w packages/rules` (both part of `npm run check`).
