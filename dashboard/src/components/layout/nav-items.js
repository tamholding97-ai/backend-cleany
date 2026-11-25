import {
  TextSearch,
  BadgePercent,
  Bell,
  Bug,
  Building2,
  CalendarCheck,
  CalendarDays,
  CalendarX,
  ChartColumn,
  ChartColumnIncreasing,
  ChartLine,
  ClipboardCheck,
  FileClock,
  ClipboardList,
  FileSignature,
  FileText,
  Globe,
  Headset,
  IdCard,
  Inbox,
  KeyRound,
  LayoutGrid,
  LayoutTemplate,
  LifeBuoy,
  ListChecks,
  LockKeyhole,
  Mail,
  MapPin,
  Megaphone,
  Package,
  Power,
  Settings,
  ShoppingBag,
  Store,
  Smartphone,
  Sparkles,
  Star,
  Tags,
  Timer,
  Truck,
  UserCog,
  UsersRound,
  Wallet,
} from "lucide-react";
import { FEATURES } from "@/lib/features";

// The sidebar: Cleany's main dashboard (BUILD-PLAN.md lists every page and its permission).
// `group` -> messages nav.groups.<group>, `key` -> messages nav.items.<key>
// `permission` -> hidden unless the signed-in user has it (see useAuth().can)
// `superAdmin` -> only the super admin role sees it (the Super Admin section)
// `feature` -> hidden unless the project has it (lib/features)
// `badge` -> a count next to it (see the sidebar)
// Pages not built yet show "Coming soon" (components/layout/coming-soon.js) until their section is built.
export const NAV_GROUPS = [
  {
    group: "main",
    items: [{ key: "overview", href: "/dashboard", icon: LayoutGrid }],
  },
  {
    // Bookings from the app and the website, every team's schedule (to oversee: Cleany's own team works in its
    // company dashboard, /company, like a partner), and what customers ask for
    group: "operations",
    items: [
      { key: "bookings", href: "/bookings", icon: CalendarCheck, permission: "bookings.view" },
      { key: "schedule", href: "/schedule", icon: CalendarDays, permission: "schedule.view" },
      { key: "cancellations", href: "/cancellations", icon: CalendarX, permission: "bookings.view" },
      { key: "supportRequests", href: "/support-requests", icon: Headset, permission: "supportRequests.manage" },
    ],
  },
  {
    group: "customers",
    items: [
      { key: "members", href: "/members", icon: IdCard, permission: "members.view", feature: "appUsers" },
      { key: "reviews", href: "/reviews", icon: Star, permission: "reviews.manage" },
      { key: "feedback", href: "/feedback", icon: Inbox, permission: "feedback.manage", feature: "feedback", badge: "feedback" },
    ],
  },
  {
    // Partner companies: the program, their accounts and wallets
    group: "partners",
    items: [
      { key: "applications", href: "/applications", icon: FileSignature, permission: "applications.view", badge: "applications" },
      { key: "companies", href: "/companies", icon: Building2, permission: "companies.view", badge: "companies" },
      { key: "serviceReviews", href: "/service-reviews", icon: ClipboardCheck, permission: "companies.view", badge: "serviceReviews" },
      // Delivery 7: the companies' CR certificates and trade licences (renewals to review, expiring, expired, date missing)
      { key: "documents", href: "/documents", icon: FileClock, permission: "companies.view", badge: "documents" },
      { key: "wallets", href: "/wallets", icon: Wallet, permission: "wallets.view", badge: "transfers" },
      // Paid promotion (25 November 2026): the prices, and who's on top in the app now
      { key: "promotions", href: "/promotions", icon: Megaphone, permission: "companies.view" },
    ],
  },
  {
    group: "catalogue",
    items: [
      { key: "services", href: "/services", icon: Sparkles, permission: "catalogue.view" },
      { key: "cleanyServices", href: "/cleany-services", icon: Tags, permission: "catalogue.view" },
      { key: "bookingForm", href: "/booking-form", icon: ListChecks, permission: "catalogue.view" },
      { key: "offers", href: "/offers", icon: BadgePercent, permission: "offers.manage" },
      { key: "areas", href: "/areas", icon: MapPin, permission: "catalogue.view" },
    ],
  },
  {
    group: "shop",
    items: [
      { key: "shopStores", href: "/shop/stores", icon: Store, permission: "shop.view" },
      { key: "shopProducts", href: "/shop/products", icon: Package, permission: "shop.view" },
      { key: "shopOrders", href: "/shop/orders", icon: ShoppingBag, permission: "shopOrders.manage" },
      { key: "shopDelivery", href: "/shop/delivery", icon: Truck, permission: "shop.view" },
      // Delivery 7: every shop's sales, orders, returns and fees, or one shop's (Excel and PDF)
      { key: "shopReports", href: "/shop/reports", icon: ChartColumnIncreasing, permission: "reports.view" },
    ],
  },
  {
    // What the customer app shows that the team edits
    group: "customerApp",
    items: [
      { key: "appHome", href: "/app-home", icon: LayoutTemplate, permission: "appContent.manage" },
      { key: "appNews", href: "/app-news", icon: Megaphone, permission: "appContent.manage" },
      { key: "appSearch", href: "/app-search", icon: TextSearch, permission: "appContent.manage" },
      { key: "notifications", href: "/notifications", icon: Bell, permission: "notifications.send", feature: "pushNotifications" },
      { key: "support", href: "/support", icon: LifeBuoy, permission: "support.manage", feature: "appUsers" },
      { key: "legal", href: "/legal", icon: FileText, permission: "support.manage", feature: "appUsers" },
    ],
  },
  {
    group: "website",
    items: [
      { key: "website", href: "/website", icon: Globe, permission: "website.manage" },
      { key: "inquiries", href: "/inquiries", icon: Mail, permission: "inquiries.manage" },
      { key: "visitors", href: "/visitors", icon: ChartLine, permission: "visitors.view" },
    ],
  },
  {
    group: "reports",
    items: [{ key: "reports", href: "/reports", icon: ChartColumn, permission: "reports.view" }],
  },
  {
    group: "admin",
    items: [
      { key: "admins", href: "/admins", icon: UserCog, permission: "users.view" },
      { key: "roles", href: "/roles", icon: KeyRound, permission: "roles.view" },
      { key: "permissions", href: "/permissions", icon: LockKeyhole, permission: "roles.view" },
    ],
  },
  {
    // Only the super admin: settings where a mistake affects everyone at once
    group: "superAdmin",
    items: [
      { key: "appVersions", href: "/app-versions", icon: Smartphone, superAdmin: true, feature: "appVersions" },
      { key: "maintenance", href: "/maintenance", icon: Power, superAdmin: true, feature: "appUsers" },
      { key: "jobs", href: "/jobs", icon: Timer, superAdmin: true },
    ],
  },
  {
    group: "system",
    items: [
      { key: "settings", href: "/settings", icon: Settings, permission: "settings.view" },
      { key: "auditLog", href: "/audit-log", icon: ClipboardList, permission: "auditLog.view" },
      { key: "errorLogs", href: "/error-logs", icon: Bug, permission: "errorLogs.view" },
    ],
  },
].map((g) => ({ ...g, items: g.items.filter((item) => !item.feature || FEATURES[item.feature]) }));

// Pages that aren't in the sidebar but still get a top bar title (messages nav.titles.<key>)
const OTHER_ROUTES = [{ key: "accountSecurity", href: "/account/security" }];

const ALL_ROUTES = [...NAV_GROUPS.flatMap((g) => g.items), ...OTHER_ROUTES];

export function findRoute(pathname) {
  return ALL_ROUTES.find((r) => pathname === r.href || pathname.startsWith(`${r.href}/`));
}
