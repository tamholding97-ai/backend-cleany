# Dashboard

The admin website: Next.js (App Router), React, TanStack Query, Tailwind CSS and next-intl (English and
Arabic, right-to-left). It talks only to the Dashboard API (`NEXT_PUBLIC_API_URL`).

```powershell
npm run dev:dashboard    # from the repo root: http://localhost:3030
npm run lint:dashboard
```

## Layout

```
src/
  app/[locale]/(dashboard)/<page>/page.js   pages behind sign-in (RequirePermission inside)
  app/[locale]/(auth)/                      sign-in, forgot / reset password, invite
  features/<feature>/                       components/ and hooks/ (TanStack Query) per feature
  services/<feature>.service.js             the API calls (apiFetch / apiDownload)
  components/layout/                        sidebar, top bar, nav-items.js (the menu), theme toggle
  components/ui/                            buttons, dialogs, tables, filters, searchable selects…
  lib/features.js                           which parts this project has (set by the generator)
  lib/brand.js                              the logo badge's initials
  styles/globals.css                        colours (light and dark) as design tokens
messages/en.json, messages/ar.json          every text, in both languages
```

## Adding a page

1. `services/things.service.js`: the API calls.
2. `features/things/hooks/use-things.js`: queries and mutations (refresh the list after a change).
3. `features/things/components/things-view.js`: the screen, built from `components/ui`.
4. `app/[locale]/(dashboard)/things/page.js`: the page, wrapped in `RequirePermission`.
5. `components/layout/nav-items.js`: the menu item (`permission`, and `feature` / `superAdmin` if needed).
6. `messages/en.json` and `messages/ar.json`: the texts (the same keys in both), and the API's new
   error codes under `errors`.

Colours come from tokens (`bg-surface`, `text-ink`, `text-muted`, `border-line`, `bg-brand`…), so pages
work in dark mode with no extra work. Error texts come from `useErrorMessage()`, by the API's `code`.
