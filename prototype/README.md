# Prototypes

The spec for layout, fields, statuses, wording and look. Nothing here is shipped: every screen is rebuilt in
the apps, backed by the APIs and PostgreSQL. Open the files in a browser.

- `app/index.html`: the Cleany app prototype v1.8 (8 November 2026). On a computer it shows the phone in the
  middle, a guided tour on the left and, on the right, the **dashboard controls** (what the main dashboard sets
  for the app) and **company accounts** (what Cleany does for partner companies). Switch between the customer
  app and the Team app (partner companies) at the top left. Its data lives in the browser (Reset demo).
  Demo sign-ins: customer 5512 3456 / cleany123; companies ops@sidra.qa (active) and hello@marjan.qa
  (waiting for activation), password cleany123. Written spec: `docs/cleany-app-v1.8.md`.
- `website/index.html`: the cleany.qa design, one page in English and Arabic (the language button in the
  header), with its pictures in `website/img/`. Its request form sends a WhatsApp message; the built website
  uses the six-step booking form instead (see BUILD-PLAN.md).
