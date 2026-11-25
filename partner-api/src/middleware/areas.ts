import { roleCan, type CompanyArea } from "@cleany/rules/company-roles";

// Which area each company call belongs to (Cleany Mart step 5): the route wrapper checks it against the login's role
// (NOT_ALLOWED; @cleany/rules/company-roles says which role may use which area). A path not listed here is the
// company's own business (`company`: owners and managers), except the ones every login uses (its own account, its
// bell, its devices, signing in and out). The Team app's employees (/staff) have their own sign-in and aren't checked here.

const EVERYONE = /^\/api\/v1\/(me|notices|devices|app|auth|health)(\/|$)/;

type Areas = CompanyArea | CompanyArea[];
/** [path, reading (GET), changing (other methods; none: as reading)] */
const RULES: Array<[RegExp, Areas, Areas?]> = [
  [/^\/api\/v1\/users(\/|$)/, "logins"],
  [/^\/api\/v1\/shop\/reports(\/|$)/, "reports"],
  [/^\/api\/v1\/shop\/(orders|returns|live)(\/|$)/, "shopOrders"],
  [/^\/api\/v1\/shop\/products\/[^/]+\/stock$/, ["catalogue", "stock"]],
  [/^\/api\/v1\/shop\/products(\/|$)/, ["catalogue", "stock"], "catalogue"],
  [/^\/api\/v1\/shop\/(categories|subcategories)(\/|$)/, "shopView", "catalogue"],
  [/^\/api\/v1\/shop\/(stores|branches|areas|settings)(\/|$)/, "shopView", "shopSettings"],
  // The company home's shop overview: every login of a shop's company (each part by its role: modules/shop/overview.ts)
  [/^\/api\/v1\/shop\/overview$/, "shopView"],
  [/^\/api\/v1\/wallets(\/|$)/, "walletView", "money"],
  // Paid promotion (25 November 2026): seen with the wallet, bought with its money
  [/^\/api\/v1\/promotion$/, "walletView", "money"],
  [/^\/api\/v1\/reports(\/|$)/, "reports"],
  // A driver's details and (after delivery 8) its photo: the logins that see and keep the drivers
  [/^\/api\/v1\/team\/[^/]+\/driver(\/photo)?$/, "drivers"],
  [/^\/api\/v1\/team(\/|$)/, "team", "teamEdit"],
  [/^\/api\/v1\/(orders|schedule|work-hours|reviews)(\/|$)/, "bookings"],
];

/** The areas a call needs (any one of them), or null when every login may make it */
export function areasOf(method: string, path: string): CompanyArea[] | null {
  if (EVERYONE.test(path)) return null;
  const reading = method === "GET" || method === "HEAD";
  for (const [re, read, write] of RULES) {
    if (!re.test(path)) continue;
    const a = reading ? read : (write ?? read);
    return Array.isArray(a) ? a : [a];
  }
  return ["company"];
}

/** May this role make this call? */
export const mayCall = (role: string, method: string, path: string) => {
  const areas = areasOf(method, path);
  return !areas || areas.some((a) => roleCan(role, a));
};
