import type { CompanyRole } from "./statuses";

// Who does what in a company (Cleany Mart step 5, docs/mart/README.md). Each company login has one role; the Companies
// API checks the area of every call against it (NOT_ALLOWED), and the dashboard's company pages and the Team app show
// only what the role may use (GET /me → `user.can`).
//
//   owner           everything
//   manager         everything but the wallet's money and the logins
//   branch_manager  the shop orders, stock and drivers of its branches (at least one)
//   products        the shops' products, categories and stock
//   orders          the shop orders and their drivers (every branch, or the ones chosen)
//   accounts        the wallet (its money too) and the reports

export const COMPANY_AREAS = [
  /** The company's bookings (services), its schedule, hours and reviews */
  "bookings",
  /** The team list (reading) */
  "team",
  /** Adding, changing and removing team members, and their Team app sign-ins */
  "teamEdit",
  /** Drivers' details and availability */
  "drivers",
  /** Seeing its shops, branches, categories and delivery settings */
  "shopView",
  /** The shop orders: accept or reject, ready, the driver, payments */
  "shopOrders",
  /** Products, categories and subcategories (adding, changing, removing; the import) */
  "catalogue",
  /** Seeing products and changing their stock */
  "stock",
  /** The shop's profile, logo, cover, hours, branches and delivery settings */
  "shopSettings",
  /** Seeing the wallets */
  "walletView",
  /** The wallet's money: transfers in, moving money between the wallets */
  "money",
  /** Reports */
  "reports",
  /** The company itself: its profile, services and prices, documents and agreement */
  "company",
  /** The company's logins (Users) */
  "logins",
] as const;
export type CompanyArea = (typeof COMPANY_AREAS)[number];

const ALL: readonly CompanyArea[] = COMPANY_AREAS;

export const ROLE_AREAS: Record<CompanyRole, readonly CompanyArea[]> = {
  owner: ALL,
  manager: ALL.filter((a) => a !== "money" && a !== "logins"),
  branch_manager: ["shopView", "shopOrders", "stock", "team", "drivers"],
  products: ["shopView", "catalogue", "stock"],
  orders: ["shopView", "shopOrders", "team", "drivers"],
  accounts: ["shopView", "walletView", "money", "reports"],
};

/** May this role use this area? */
export const roleCan = (role: string, area: CompanyArea) => (ROLE_AREAS[role as CompanyRole] ?? []).includes(area);

/** Every area, true or false, for the apps to show their menus (GET /me → `user.can`) */
export const roleAreas = (role: string) => Object.fromEntries(COMPANY_AREAS.map((a) => [a, roleCan(role, a)])) as Record<CompanyArea, boolean>;

/** The roles that may be kept to some branches: a branch manager must be (one at least), an orders login may be */
export const BRANCH_ROLES: readonly CompanyRole[] = ["branch_manager", "orders"];
export const branchesRequired = (role: string) => role === "branch_manager";

/** The roles only a company that runs a shop gives */
export const SHOP_ROLES: readonly CompanyRole[] = ["branch_manager", "products", "orders"];

export const ROLE_TEXT: Record<CompanyRole, { en: string; ar: string; aboutEn: string; aboutAr: string }> = {
  owner: { en: "Owner", ar: "مالك", aboutEn: "Everything, the wallet's money and the logins too", aboutAr: "كل شيء، بما في ذلك أموال المحفظة وحسابات الدخول" },
  manager: { en: "Manager", ar: "مدير", aboutEn: "Everything but the wallet's money and the logins", aboutAr: "كل شيء ما عدا أموال المحفظة وحسابات الدخول" },
  branch_manager: { en: "Branch manager", ar: "مدير فرع", aboutEn: "The shop orders, stock and drivers of its branches", aboutAr: "طلبات المتجر ومخزونه وسائقوه في فروعه" },
  products: { en: "Products", ar: "المنتجات", aboutEn: "Products, categories and stock", aboutAr: "المنتجات والفئات والمخزون" },
  orders: { en: "Orders", ar: "الطلبات", aboutEn: "The shop orders and their drivers", aboutAr: "طلبات المتجر وسائقوها" },
  accounts: { en: "Accounts", ar: "الحسابات", aboutEn: "The wallet and reports", aboutAr: "المحفظة والتقارير" },
};

// ---------------------------------------------------------------- drivers

export const VEHICLES = ["car", "van", "motorbike", "bicycle"] as const;
export type Vehicle = (typeof VEHICLES)[number];
export const VEHICLE_TEXT: Record<Vehicle, { en: string; ar: string }> = {
  car: { en: "Car", ar: "سيارة" },
  van: { en: "Van", ar: "شاحنة صغيرة" },
  motorbike: { en: "Motorbike", ar: "دراجة نارية" },
  bicycle: { en: "Bicycle", ar: "دراجة هوائية" },
};

/** A driver's licence: expired, expiring within 30 days, fine, or not given */
export function licenceState(expiry: string | null, today: string): "expired" | "expiring" | "valid" | null {
  if (!expiry) return null;
  if (expiry < today) return "expired";
  const soon = new Date(`${today}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + 30);
  return expiry <= soon.toISOString().slice(0, 10) ? "expiring" : "valid";
}

/** A Team app invitation's code: 8 letters and digits that can't be mistaken for one another */
export const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const INVITE_DAYS = 7;
export const normalizeInviteCode = (code: string) => code.replace(/[\s-]+/g, "").toUpperCase();
