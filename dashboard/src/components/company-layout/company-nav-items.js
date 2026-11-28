import { CalendarDays, Clock, ChartColumn, ChartColumnIncreasing, ClipboardList, FileText, History, KeyRound, LayoutGrid, MailCheck, Megaphone, Package, Rocket, ShoppingBag, Sparkles, Star, Store, Truck, UserCog, UsersRound, Wallet } from "lucide-react";

// A partner company's menu, under /company (BUILD-PLAN.md lists every page).
// `group` -> messages company.nav.groups.<group>, `key` -> messages company.nav.items.<key>
// `ownerOnly` -> only the company's owner sees it (managers do everything else)
// `untilActive` -> shown until Cleany activates the company (Getting started)
// `partnerOnly` -> not for Cleany's own company (it uses this dashboard for its team, hours, schedule and orders;
//   its services, prices and profile are kept in the main dashboard, and it has no wallet or agreement)
// `shopOnly` -> only a partner that runs a shop on Cleany (C170: its products and stock; Cleany's shop is kept in the main dashboard)
// `services` -> a company with cleaning services (Mart step 6: not one that only runs a shop: no bookings, schedule,
//   hours, services, profile or reviews)
// `area` -> what the login's role must open (Mart step 5: GET /me → user.can; a list: any of them). A page whose area
//   the role doesn't open shows why not (company-app-shell.js); its calls answer NOT_ALLOWED.
// Pages not built yet show "Coming soon" until their section is built.
export const COMPANY_NAV_GROUPS = [
  {
    group: "main",
    items: [
      { key: "gettingStarted", href: "/company/getting-started", icon: Rocket, untilActive: true, partnerOnly: true, area: "company" },
      { key: "overview", href: "/company", icon: LayoutGrid },
    ],
  },
  {
    group: "work",
    items: [
      { key: "orders", href: "/company/orders", icon: ClipboardList, area: "bookings", services: true },
      // Cleany Mart step 4: its shop's orders (accept, ready for pickup, the driver), for a company that runs a shop
      { key: "shopOrders", href: "/company/shop-orders", icon: ShoppingBag, shopOnly: true, area: "shopOrders" },
      { key: "schedule", href: "/company/schedule", icon: CalendarDays, area: "bookings", services: true },
      { key: "team", href: "/company/team", icon: UsersRound, area: "team" },
      // 26 November 2026: a partner shop's drivers in one place, one form to add one (Cleany's own are in the main
      // dashboard: Cleany Shop -> Delivery & drivers)
      { key: "drivers", href: "/company/drivers", icon: Truck, partnerOnly: true, shopOnly: true, area: "drivers" },
      { key: "hours", href: "/company/hours", icon: Clock, area: "bookings", services: true },
    ],
  },
  {
    group: "company",
    items: [
      { key: "services", href: "/company/services", icon: Sparkles, partnerOnly: true, area: "company", services: true },
      { key: "shop", href: "/company/shop", icon: Package, partnerOnly: true, shopOnly: true, area: ["catalogue", "stock", "shopSettings"] },
      { key: "profile", href: "/company/profile", icon: Store, partnerOnly: true, area: "company", services: true },
      { key: "reviews", href: "/company/reviews", icon: Star, area: "bookings", services: true },
    ],
  },
  {
    group: "money",
    items: [
      { key: "wallet", href: "/company/wallet", icon: Wallet, partnerOnly: true, area: "walletView" },
      // Paid promotion (25 November 2026): Featured or Premium on top in the app, paid from the main wallet
      { key: "promotion", href: "/company/promotion", icon: Megaphone, partnerOnly: true, services: true, area: "walletView" },
      { key: "reports", href: "/company/reports", icon: ChartColumn, area: "reports" },
      // Delivery 7: its shops' sales, orders, returns and Cleany's fees (Excel and PDF)
      { key: "shopReports", href: "/company/shop-reports", icon: ChartColumnIncreasing, shopOnly: true, area: "reports" },
    ],
  },
  {
    group: "account",
    items: [
      { key: "users", href: "/company/users", icon: UserCog, ownerOnly: true, area: "logins" },
      // Delivery 7: who changed what (products, prices, stock, the shop, logins, the team), for the owner and managers
      { key: "changeLog", href: "/company/change-log", icon: History, area: "company" },
      { key: "documents", href: "/company/documents", icon: FileText, partnerOnly: true, area: "company" },
      // After delivery 8: the shop notices this login also gets by email (its role's), each on or off
      { key: "emailNotices", href: "/company/email-notices", icon: MailCheck, shopOnly: true, area: ["shopOrders", "stock"] },
      { key: "security", href: "/company/security", icon: KeyRound },
    ],
  },
];

const ALL_ROUTES = COMPANY_NAV_GROUPS.flatMap((g) => g.items);

/** The menu item a page belongs to. The Overview (/company) only matches itself: every page starts with it. */
export function findCompanyRoute(pathname) {
  return ALL_ROUTES.find((r) => pathname === r.href || (r.href !== "/company" && pathname.startsWith(`${r.href}/`)));
}
