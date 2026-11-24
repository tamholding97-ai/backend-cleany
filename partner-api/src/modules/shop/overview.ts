import { licenceState, roleCan, type CompanyArea } from "@cleany/rules/company-roles";
import { daysLeft } from "@cleany/rules/documents";
import { expiringDocuments, todayInQatar } from "@cleany/server/documents";
import { storeReadiness } from "@cleany/server/mart";
import { RETURN_COMPANY_SQL } from "@cleany/server/returns";
import { cardSettlement } from "@cleany/server/settlement";
import { CLEANY_COMPANY_SQL, NO_PHOTO_SQL, ORDER_COMPANY_SQL, SHOP_LATE_SQL, SHOP_SEES, storeLive } from "@cleany/server/shop";
import { shopReportNumbers } from "@cleany/server/shop-reports";
import type { AuthUser } from "@/modules/auth/auth.types";
import { db, queryOne, queryRows } from "@/lib/db";
import { ok } from "@/lib/response";
import { route } from "@/middleware/route";

// The shop's overview on the company's home (Cleany Mart, after delivery 8): what needs the shop now, today's and this
// month's numbers, the card money Cleany owes it, its stock, and what to look at (a shop not in the app, documents and
// drivers' licences running out). Every login of a company that runs a shop reads it ("shopView"); each part comes only
// to the roles that open it (null otherwise), and a login kept to some branches counts those branches' orders, returns
// and drivers. The numbers are counted as in Shop reports (@cleany/server/shop-reports).

const branchScope = (user: AuthUser) => (user.branchIds.length ? user.branchIds : null);

/** Orders and returns waiting for the shop: new orders, ready ones without a driver, failed deliveries back, returns */
async function needsOf(user: AuthUser) {
  const [o, r] = await Promise.all([
    queryOne<{ new: number; no_driver: number; failed: number; out: number; late: number; no_photo: number }>(
      `SELECT count(*) FILTER (WHERE o.status = 'placed')::int AS new,
              count(*) FILTER (WHERE ${WAITING} AND o.failed_at IS NULL AND o.delivery_type <> 'visit')::int AS no_driver,
              count(*) FILTER (WHERE ${WAITING} AND o.failed_at IS NOT NULL)::int AS failed,
              count(*) FILTER (WHERE o.status = 'out_for_delivery' OR (o.status = 'packed' AND o.picked_up_at IS NOT NULL))::int AS out,
              count(*) FILTER (WHERE ${SHOP_LATE_SQL})::int AS late,
              count(*) FILTER (WHERE ${NO_PHOTO_SQL} = 'pending')::int AS no_photo
         FROM shop_orders o JOIN shop_stores ss ON ss.key = o.store_key
        WHERE ${ORDER_COMPANY_SQL} = $1 AND ${SHOP_SEES} AND ($2::uuid[] IS NULL OR o.branch_id = ANY($2))
          AND o.status IN ('placed', 'confirmed', 'packed', 'out_for_delivery')`,
      [user.companyId, branchScope(user)],
    ),
    queryOne<{ decide: number; collect: number; cleany: number }>(
      `SELECT count(*) FILTER (WHERE r.status = 'requested')::int AS decide,
              count(*) FILTER (WHERE r.status = 'accepted' AND r.staff_id IS NULL)::int AS collect,
              count(*) FILTER (WHERE r.status = 'escalated')::int AS cleany
         FROM shop_returns r JOIN shop_orders o ON o.id = r.order_id JOIN shop_stores ss ON ss.key = o.store_key
        WHERE ${RETURN_COMPANY_SQL} = $1 AND ($2::uuid[] IS NULL OR o.branch_id = ANY($2)) AND r.status IN ('requested', 'accepted', 'escalated')`,
      [user.companyId, branchScope(user)],
    ),
  ]);
  return {
    /**
     * New: to accept or reject · noDriver: ready for pickup with no driver · failed: back at the shop after a failed
     * delivery · out: on the way · late: running late (10 minutes past the latest time the customer was given) ·
     * noPhoto: a driver asks to deliver without the photo (approve or refuse)
     */
    orders: { new: o?.new ?? 0, noDriver: o?.no_driver ?? 0, failed: o?.failed ?? 0, out: o?.out ?? 0, late: o?.late ?? 0, noPhoto: o?.no_photo ?? 0 },
    /** decide: to accept or reject · collect: accepted, with no driver yet · withCleany: the customer took it to Cleany */
    returns: { decide: r?.decide ?? 0, collect: r?.collect ?? 0, withCleany: r?.cleany ?? 0 },
  };
}
/** Ready for pickup (or back after a failed delivery), not picked up, with no driver */
const WAITING = "(o.status = 'packed' AND o.picked_up_at IS NULL AND o.staff_id IS NULL AND o.driver_id IS NULL)";

/** Its products as Products & stock counts them (its own shops: Cleany's shop's are kept in Cleany's dashboard) */
async function stockOf(user: AuthUser) {
  const r = await queryOne<{ low: number; out: number; waiting: number; turned_down: number }>(
    `SELECT count(*) FILTER (WHERE p.stock > 0 AND p.stock <= p.low_stock)::int AS low,
            count(*) FILTER (WHERE p.stock = 0)::int AS out,
            count(*) FILTER (WHERE p.review_status = 'pending' AND NOT p.cleany_hidden)::int AS waiting,
            count(*) FILTER (WHERE p.review_status = 'rejected' OR p.cleany_hidden)::int AS turned_down
       FROM shop_products p JOIN shop_stores st ON st.key = p.store_key
      WHERE p.deleted_at IS NULL AND st.company_id = $1 AND st.deleted_at IS NULL`,
    [user.companyId],
  );
  /** low: at or under its low-stock line · out: none left · waiting: for Cleany's review · turnedDown: not approved, or hidden by Cleany */
  return { low: r?.low ?? 0, out: r?.out ?? 0, waiting: r?.waiting ?? 0, turnedDown: r?.turned_down ?? 0 };
}

/** Its shops that aren't in the app: being set up (what's missing), suspended or closed (why), or out with the company */
async function shopAlerts(user: AuthUser) {
  const rows = await queryRows<{ key: string; name_en: string; name_ar: string; status: string; status_reason: string | null; live: boolean }>(
    `SELECT s.key, s.name_en, s.name_ar, s.status, s.status_reason, ${storeLive("s")} AS live FROM shop_stores s
      WHERE s.deleted_at IS NULL AND COALESCE(s.company_id, ${CLEANY_COMPANY_SQL}) = $1 AND NOT ${storeLive("s")}
      ORDER BY s.sort_order, s.name_en`,
    [user.companyId],
  );
  return Promise.all(
    rows.map(async (s) => ({
      key: s.key,
      nameEn: s.name_en,
      nameAr: s.name_ar || s.name_en,
      /** setup · active (out of the app with its company) · suspended · closed */
      status: s.status,
      reason: s.status_reason || null,
      /** Being set up: what it still needs (company · branch · products · logo · annex) */
      missing: s.status === "setup" ? (await storeReadiness(db, s.key)).missing : [],
    })),
  );
}

/** The CR certificate and trade licence: expired, running out (30 days), without a date, or a renewal turned down */
async function documentAlerts(user: AuthUser, today: string) {
  const entries = await expiringDocuments(db, user.companyId, today);
  return entries
    .filter((e) => e.current && (e.current.expiry !== "valid" || e.renewal?.status === "rejected"))
    .map((e) => ({
      /** cr · trade */
      kind: e.kind,
      /** expired · expiring · missing (no date yet) · valid (its renewal was turned down) */
      expiry: e.current!.expiry,
      expiresOn: e.current!.expiresOn,
      daysLeft: e.current!.daysLeft,
      /** The renewal sent: pending (with Cleany's team) or rejected (with why) */
      renewal: e.renewal ? { status: e.renewal.status, note: e.renewal.note } : null,
    }));
}

/** Drivers whose licence has expired or ends within 30 days (a login kept to some branches: those branches' drivers) */
async function licenceAlerts(user: AuthUser, today: string) {
  const rows = await queryRows<{ id: string; name: string; name_ar: string | null; licence_expiry: string }>(
    `SELECT id, name, name_ar, to_char(licence_expiry, 'YYYY-MM-DD') AS licence_expiry FROM company_staff
      WHERE company_id = $1 AND status = 'active' AND is_driver AND licence_expiry IS NOT NULL AND licence_expiry <= $2::date + 30
        AND ($3::uuid[] IS NULL OR cardinality(driver_branch_ids) = 0 OR driver_branch_ids && $3::uuid[])
      ORDER BY licence_expiry, name`,
    [user.companyId, today, branchScope(user)],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    nameAr: r.name_ar || null,
    licenceExpiry: r.licence_expiry,
    /** expired · expiring */
    licence: licenceState(r.licence_expiry, today),
    daysLeft: daysLeft(r.licence_expiry, today),
  }));
}

// GET /api/v1/shop/overview -> { today, needs, stock, numbers, cards, alerts: { shops, documents, drivers } }: the
//   shop's overview for the company's home. A part the login's role doesn't open is null: needs (shop orders), stock
//   (products and stock), numbers and cards (reports; the wallet), documents (the company's own), drivers (drivers).
export const overviewRoute = route(
  async ({ user }) => {
    const can = (...areas: CompanyArea[]) => areas.some((a) => roleCan(user.role, a));
    const today = todayInQatar();
    const partner = user.companyKind === "partner";
    const stores = await queryRows<{ key: string }>(
      `SELECT s.key FROM shop_stores s WHERE s.deleted_at IS NULL AND COALESCE(s.company_id, ${CLEANY_COMPANY_SQL}) = $1`,
      [user.companyId],
    );
    const [needs, stock, numbers, cards, shops, documents, drivers] = await Promise.all([
      can("shopOrders") ? needsOf(user) : null,
      partner && can("catalogue", "stock") ? stockOf(user) : null,
      can("reports") ? shopReportNumbers(db, { stores: stores.map((s) => s.key) }, today) : null,
      partner && can("walletView") ? cardSettlement(db, user.companyId) : null,
      shopAlerts(user),
      partner && can("company") ? documentAlerts(user, today) : null,
      can("drivers") ? licenceAlerts(user, today) : null,
    ]);
    return ok({
      /** Qatar's day the numbers count to */
      today,
      needs,
      stock,
      numbers,
      /** The card money Cleany owes the company, as on its Wallet page (null: none, or not for this login) */
      cards: cards ? { payableNow: cards.payableNow, coming: cards.coming, nextAt: cards.nextAt } : null,
      alerts: { shops, documents, drivers },
    });
  },
  { shopOnly: true, empty: null },
);
