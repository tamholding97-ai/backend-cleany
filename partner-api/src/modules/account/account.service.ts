import { roleAreas, ROLE_TEXT } from "@cleany/rules/company-roles";
import { SERVICE_JOINS, SERVICE_SHOWS } from "@cleany/rules/catalog";
import { activationChecklist, isVisible, type AccountStatus, type CompanyRole, type PartnerStatus } from "@cleany/rules/statuses";
import { toNumber } from "@cleany/rules/money";
import { WALLET_NOTICE_KINDS } from "@cleany/rules/partners";
import { companyStores } from "@cleany/server/shop";
import { db, queryOne, queryRows } from "@/lib/db";
import { toIso } from "@/utils/validation";

// The signed-in login and its company, as the dashboard's company pages and the Team app show them: who you
// are, your company, where it stands (the activation checklist) and whether customers can see it.

interface AccountRow {
  user_id: string;
  email: string;
  name: string;
  user_name_ar: string;
  phone: string | null;
  role: CompanyRole;
  branch_ids: string[];
  user_lang: "en" | "ar";
  company_id: string;
  kind: "cleany" | "partner";
  ref: string;
  legal_name: string;
  name_en: string;
  name_ar: string;
  partner_status: PartnerStatus;
  partner_status_at: Date | null;
  account_status: AccountStatus;
  activated_at: Date | null;
  suspended_at: Date | null;
  suspend_reason: string | null;
  commission_pct: string;
  settlement_days: number;
  profile_status: string;
  offers_services: boolean;
  wallet_balance: string;
  company_created_at: Date;
  activation_amount: number | null;
  unread: string;
  pending_deposits: string;
  live_services: number;
  open_categories: number;
}

/** The dashboard's company pages send `X-Client: dashboard`: they show the wallet's notices, which the Team app
 *  (no wallet) leaves out */
export const walletNoticesFor = (req: Request) => req.headers.get("x-client") === "dashboard";
/** The notice kinds a caller leaves out of its bell and its unread count */
export const hiddenNoticeKinds = (req: Request) => (walletNoticesFor(req) ? [] : WALLET_NOTICE_KINDS);

export async function loadAccount(userId: string, { walletNotices = false }: { walletNotices?: boolean } = {}) {
  const r = await queryOne<AccountRow>(
    `SELECT u.id AS user_id, u.email, u.name, u.name_ar AS user_name_ar, u.phone, u.role, u.branch_ids, u.lang AS user_lang,
            c.id AS company_id, c.kind, c.ref, c.legal_name, c.name_en, c.name_ar, c.partner_status, c.partner_status_at,
            c.account_status, c.activated_at, c.suspended_at, c.suspend_reason, c.commission_pct, c.settlement_days,
            c.profile_status, c.offers_services, c.wallet_balance, c.created_at AS company_created_at,
            (SELECT (value->>'activation_amount')::numeric FROM platform_settings WHERE key = 'wallet') AS activation_amount,
            (SELECT count(*) FROM company_notices n WHERE n.company_id = c.id AND n.read_at IS NULL AND n.kind <> ALL($2::text[])) AS unread,
            (SELECT count(*) FROM wallet_tx t WHERE t.company_id = c.id AND t.kind = 'deposit' AND t.status = 'pending') AS pending_deposits,
            (SELECT count(*)::int FROM company_services s ${SERVICE_JOINS} WHERE s.company_id = u.company_id AND ${SERVICE_SHOWS}) AS live_services,
            (SELECT count(*)::int FROM company_wallets w WHERE w.company_id = c.id AND w.category_key = ANY(c.categories) AND w.balance > 0) AS open_categories
       FROM company_users u
       JOIN companies c ON c.id = u.company_id
      WHERE u.id = $1`,
    [userId, walletNotices ? [] : WALLET_NOTICE_KINDS],
  );
  if (!r) return null;
  const stores = await companyStores(db, r.company_id);
  // Mart step 5: the branches the login covers (none: every branch)
  const branches = r.branch_ids?.length
    ? await queryRows<{ id: string; store_key: string; name_en: string; name_ar: string }>(
        `SELECT id, store_key, name_en, name_ar FROM shop_branches WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL ORDER BY is_main DESC, sort_order, name_en`,
        [r.branch_ids],
      )
    : [];
  const balance = toNumber(r.wallet_balance) ?? 0;
  const activationAmount = Number(r.activation_amount ?? 500);
  return {
    user: {
      id: r.user_id,
      email: r.email,
      name: r.name,
      nameAr: r.user_name_ar,
      phone: r.phone,
      /** owner · manager · branch_manager · products · orders · accounts (Mart step 5) */
      role: r.role,
      roleName: { en: ROLE_TEXT[r.role]?.en ?? r.role, ar: ROLE_TEXT[r.role]?.ar ?? r.role },
      /** The branches the login covers (empty: every branch) */
      branches: branches.map((b) => ({ id: b.id, store: b.store_key, nameEn: b.name_en, nameAr: b.name_ar || b.name_en })),
      /** What the role may use, area by area (show only these menus): @cleany/rules/company-roles */
      can: { ...roleAreas(r.role), ...(r.offers_services ? {} : { bookings: false }) },
      lang: r.user_lang,
    },
    company: {
      id: r.company_id,
      kind: r.kind,
      /** Runs a shop on Cleany (Cleany's own company: Cleany's shop; a partner shop's company, C170): the Shop's orders and deliveries are open to it */
      shop: stores.length > 0,
      /** Its shops ({ id: "lulu", nameEn, nameAr, active: in the customer app now, status: setup · active · suspended · closed }) */
      stores: stores.map((x) => ({ id: x.key, nameEn: x.name_en, nameAr: x.name_ar || x.name_en, active: x.live, status: x.status })),
      ref: r.ref,
      legalName: r.legal_name,
      nameEn: r.name_en,
      nameAr: r.name_ar,
      partnerStatus: r.partner_status,
      partnerStatusAt: toIso(r.partner_status_at),
      accountStatus: r.account_status,
      activatedAt: toIso(r.activated_at),
      suspendedAt: toIso(r.suspended_at),
      suspendReason: r.suspend_reason,
      commissionPct: toNumber(r.commission_pct),
      settlementDays: r.settlement_days,
      profileStatus: r.profile_status,
      /** Cleaning services (Mart step 6: false for a company that only runs a shop: no services, profile, bookings or schedule) */
      offersServices: r.offers_services,
      balance,
      createdAt: toIso(r.company_created_at),
    },
    checklist: activationChecklist({
      partnerStatus: r.partner_status,
      accountStatus: r.account_status,
      activatedAt: r.activated_at,
      balance,
      activationAmount,
    }),
    /** Customers can find the company in the app: at least one of its services shows (a company that only runs a shop: one of its shops is live) */
    visible:
      r.kind === "cleany" ||
      (r.offers_services ? isVisible({ partnerStatus: r.partner_status, accountStatus: r.account_status, liveServices: r.live_services }) : stores.some((x) => x.live)),
    /** Services customers can book now, and categories whose wallet holds money */
    liveServices: r.live_services,
    openCategories: r.kind === "cleany" ? null : r.open_categories,
    unreadNotices: Number(r.unread),
    pendingDeposits: Number(r.pending_deposits),
  };
}

export type Account = NonNullable<Awaited<ReturnType<typeof loadAccount>>>;
