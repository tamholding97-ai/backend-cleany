import { CalendarDays, ChartColumn, ClipboardList, FileText, KeyRound, LayoutGrid, Rocket, Sparkles, Star, Store, UserCog, UsersRound, Wallet } from "lucide-react";

// The companies' dashboard's menu (BUILD-PLAN.md lists every page).
// `group` -> messages nav.groups.<group>, `key` -> messages nav.items.<key>
// `ownerOnly` -> only the company's owner sees it (managers do everything else)
// `untilActive` -> shown until Cleany activates the company (Getting started)
// Pages not built yet show "Coming soon" until their section is built.
export const NAV_GROUPS = [
  {
    group: "main",
    items: [
      { key: "gettingStarted", href: "/getting-started", icon: Rocket, untilActive: true },
      { key: "overview", href: "/dashboard", icon: LayoutGrid },
    ],
  },
  {
    group: "work",
    items: [
      { key: "orders", href: "/orders", icon: ClipboardList },
      { key: "schedule", href: "/schedule", icon: CalendarDays },
      { key: "team", href: "/team", icon: UsersRound },
    ],
  },
  {
    group: "company",
    items: [
      { key: "services", href: "/services", icon: Sparkles },
      { key: "profile", href: "/profile", icon: Store },
      { key: "reviews", href: "/reviews", icon: Star },
    ],
  },
  {
    group: "money",
    items: [
      { key: "wallet", href: "/wallet", icon: Wallet },
      { key: "reports", href: "/reports", icon: ChartColumn },
    ],
  },
  {
    group: "account",
    items: [
      { key: "users", href: "/account/users", icon: UserCog, ownerOnly: true },
      { key: "documents", href: "/account/documents", icon: FileText },
      { key: "security", href: "/account/security", icon: KeyRound },
    ],
  },
];

const ALL_ROUTES = NAV_GROUPS.flatMap((g) => g.items);

export function findRoute(pathname) {
  return ALL_ROUTES.find((r) => pathname === r.href || pathname.startsWith(`${r.href}/`));
}
