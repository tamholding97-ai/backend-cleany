// Every status in the platform, in one place, so the APIs, the database checks and the dashboards agree.
// The order of each list is the order things happen. The database has the same lists as CHECKs
// (database/migrations/002_cleany_core).

// ---------------------------------------------------------------- bookings

/**
 * A booking (one visit). Priced by estimate: received → confirmed → assigned → in_progress → completed.
 * Priced by quotation (decided 14 November 2026): received → visit_scheduled (the company books the free site visit)
 * → inspected → quote_sent (the final quotation) → quote_accepted → confirmed → assigned → in_progress → completed;
 * or quote_declined. visit_approval / visit_approved: the earlier initial quotation and the customer's approval of
 * the visit, only on requests made before then.
 * Any time before it starts: cancelled (only after an accepted cancellation request, or by Cleany) or unable.
 */
export const BOOKING_STATUSES = [
  "received",
  "reviewing",
  "visit_approval",
  "visit_approved",
  "visit_scheduled",
  "inspected",
  "quote_sent",
  "quote_accepted",
  "quote_declined",
  "confirmed",
  "assigned",
  "in_progress",
  "completed",
  "cancelled",
  "unable",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** The steps the apps show for a quoted request, and the statuses each one covers */
export const QUOTED_STEPS: Array<{ n: number; statuses: BookingStatus[]; en: string; ar: string }> = [
  { n: 1, statuses: ["received", "reviewing", "visit_approval", "visit_approved"], en: "Request submitted", ar: "تم إرسال الطلب" },
  { n: 2, statuses: ["visit_scheduled"], en: "Site visit scheduled", ar: "جدولة زيارة الموقع" },
  { n: 3, statuses: ["inspected"], en: "Site inspection completed", ar: "اكتمال المعاينة" },
  { n: 4, statuses: ["quote_sent"], en: "Quotation waiting for your approval", ar: "عرض السعر بانتظار موافقتك" },
  { n: 5, statuses: ["quote_accepted", "quote_declined"], en: "Quotation accepted / declined", ar: "قبول العرض أو رفضه" },
  { n: 6, statuses: ["confirmed", "assigned"], en: "Service confirmed", ar: "تأكيد الخدمة" },
  { n: 7, statuses: ["in_progress"], en: "Service in progress", ar: "الخدمة قيد التنفيذ" },
  { n: 8, statuses: ["completed"], en: "Service completed", ar: "اكتمال الخدمة" },
];

/** Bookings tabs (Upcoming · Active · Past), by status; "assigned" today counts as Active */
export const BOOKING_TABS = {
  upcoming: ["received", "reviewing", "visit_approval", "visit_approved", "visit_scheduled", "inspected", "quote_sent", "quote_accepted", "confirmed", "assigned"],
  active: ["assigned", "in_progress"],
  past: ["completed", "cancelled", "quote_declined", "unable"],
} as const satisfies Record<string, readonly BookingStatus[]>;

export const TIME_WINDOWS = ["morning", "afternoon", "evening"] as const;
export type TimeWindow = (typeof TIME_WINDOWS)[number];

export const PAYMENT_METHODS = ["cash", "card_on_site", "pay_link", "online"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** A booking's payment: Pay now paid → refunded; pay after due → collected / outstanding / paid; void if cancelled free */
export const PAYMENT_STATUSES = ["due", "collected", "outstanding", "paid", "refund_pending", "refunded", "partially_refunded", "void"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const CANCELLATION_STATUSES = ["pending", "accepted", "declined", "lapsed"] as const;
export const CANCELLATION_REASONS = ["plans", "mistake", "time", "price", "other"] as const;

export const QUOTE_KINDS = ["initial", "final"] as const;
export const QUOTE_STATUSES = ["sent", "approved", "accepted", "declined", "expired", "replaced"] as const;

// ---------------------------------------------------------------- companies

/** The partner program (the partner kit's statuses), from the application to a published partner */
export const PARTNER_STATUSES = [
  "draft",
  "submitted",
  "under_review",
  "info_required",
  "approved",
  "contract_sent",
  "contract_submitted",
  "contract_review",
  "corrections_required",
  "contract_verified",
  "profile_creation",
  "profile_review",
  "active",
  "declined",
] as const;
export type PartnerStatus = (typeof PARTNER_STATUSES)[number];

/** The company's account: pending until Cleany activates it; suspended and reinstated by Cleany */
export const ACCOUNT_STATUSES = ["pending", "active", "suspended"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/** A company's logins: the owner (everything) and managers (everything but the wallet's money and the logins) */
/**
 * A company login's role (Cleany Mart step 5: what each may do is in company-roles.ts): owner · manager · and, for a
 * company that runs a shop, branch_manager · products · orders · accounts
 */
export const COMPANY_ROLES = ["owner", "manager", "branch_manager", "products", "orders", "accounts"] as const;
export type CompanyRole = (typeof COMPANY_ROLES)[number];

const AT_LEAST = (status: PartnerStatus, from: PartnerStatus) =>
  status !== "declined" && PARTNER_STATUSES.indexOf(status) >= PARTNER_STATUSES.indexOf(from);

export interface ChecklistInput {
  partnerStatus: PartnerStatus;
  accountStatus: AccountStatus;
  activatedAt: Date | string | null;
  balance: number;
  activationAmount: number;
}

/**
 * What a company still needs before Cleany activates it (the Team app's Pending activation): its
 * application, the documents approved, the agreement verified, the activation amount in the wallet, and a
 * person at Cleany pressing Activate. Funding alone never activates a company.
 */
export function activationChecklist(c: ChecklistInput) {
  const applied = c.partnerStatus !== "draft";
  const documents = AT_LEAST(c.partnerStatus, "approved");
  const agreement = AT_LEAST(c.partnerStatus, "contract_verified");
  const activated = c.accountStatus === "active" || (c.accountStatus === "suspended" && Boolean(c.activatedAt));
  const funded = activated || c.balance >= c.activationAmount;
  return {
    applied,
    documents,
    agreement,
    funded,
    activated,
    suspended: c.accountStatus === "suspended",
    declined: c.partnerStatus === "declined",
    ready: documents && agreement && funded && !activated,
    balance: c.balance,
    activationAmount: c.activationAmount,
    needed: Math.max(0, Math.round((c.activationAmount - c.balance) * 100) / 100),
  };
}

/**
 * A partner shows in the customer app while it is published (an active partner), its account is active and at
 * least one of its services shows (catalog.ts serviceShows: approved, switched on, in a category whose
 * wallet holds money).
 */
export const isVisible = (c: { partnerStatus: PartnerStatus; accountStatus: AccountStatus; liveServices: number }) =>
  c.partnerStatus === "active" && c.accountStatus === "active" && c.liveServices > 0;

// ---------------------------------------------------------------- wallets

/**
 * The wallet ledger (wallet_tx). Each company has a main wallet and a wallet per category it works in
 * (`category_key`, null = main). Money in is positive, out negative:
 * deposit (+, main: bank transfer, pending until Cleany confirms it) · move (±, between the main wallet and a
 * category: two rows, one out and one in) · order_fee (−, the category's wallet: the agreement's commission
 * when an order arrives) · order_payment (+, main: a partner order paid online through Cleany) · payout (−,
 * main: paid to the company's bank) · refund (± the opposite of the row it refunds, in the same wallet) ·
 * adjustment (±, by Cleany, with a reason).
 */
export const WALLET_KINDS = ["deposit", "move", "order_fee", "order_payment", "payout", "refund", "adjustment", "promotion"] as const;
export type WalletKind = (typeof WALLET_KINDS)[number];
export const WALLET_METHODS = ["bank_transfer", "card", "online", "wallet", "admin"] as const;
export const WALLET_STATUSES = ["pending", "successful", "failed", "refunded"] as const;
export type WalletStatus = (typeof WALLET_STATUSES)[number];
/** The rows that count in the balance (a refunded row still counts; its refund row cancels it) */
export const COUNTED_WALLET_STATUSES: WalletStatus[] = ["successful", "refunded"];
