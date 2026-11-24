import { z } from "zod";
import type { Queryable } from "./db";
import { AppError } from "./errors";
import { SHOP_SEES } from "./shop";

// Reports: bookings, revenue, payments, order fees, wallets, companies and Cleany Shop over a period (Qatar time), with
// the period before it for comparison and a timeline by day (up to two months) or by month. Cleany's team reads every
// company's (Dashboard API GET /reports, optionally one company); a company reads its own (Companies API GET /reports),
// without the shop and the other companies.
//
// What counts where:
// - Bookings received: requests made in the period (created_at); their status today.
// - Revenue: bookings completed in the period (completed_at), at their total (VAT included).
// - Payments: payments recorded in the period that went through (charges, cancellation fees, refunds), by method.
// - Order fees: what the companies' category wallets paid Cleany for orders in the period, less the fees refunded.
// - Wallets: deposits (bank transfers confirmed), order payments (online payments credited), payouts, adjustments.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_REPORT_DAYS = 400;

export const reportQuery = z.object({
  from: z.preprocess(blank, z.string().regex(DAY).optional()),
  to: z.preprocess(blank, z.string().regex(DAY).optional()),
  category: z.preprocess(blank, z.string().trim().max(60).optional()),
  companyId: z.preprocess(blank, z.string().uuid().optional()),
});
export type ReportQuery = z.infer<typeof reportQuery>;

const qatarToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Qatar" });
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** The period asked for (this month so far by default), the one before it of the same length, and the timeline's step */
export function reportPeriod(query: Pick<ReportQuery, "from" | "to">) {
  const today = qatarToday();
  const to = query.to ?? today;
  const from = query.from ?? `${to.slice(0, 7)}-01`;
  if (from > to) throw new AppError("INVALID_PERIOD", "The start is after the end");
  const days = daysBetween(from, to) + 1;
  if (days > MAX_REPORT_DAYS) throw new AppError("PERIOD_TOO_LONG", `Choose ${MAX_REPORT_DAYS} days or fewer`);
  return { from, to, days, previous: { from: addDays(from, -days), to: addDays(from, -1) }, step: days <= 62 ? ("day" as const) : ("month" as const) };
}

const num = (v: unknown) => Math.round(Number(v ?? 0) * 100) / 100;
const int = (v: unknown) => Number(v ?? 0);

/** SQL: a timestamp column within [$1, $2] as Qatar days */
const within = (col: string) => `${col} >= ($1::date::timestamp AT TIME ZONE 'Asia/Qatar') AND ${col} < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Qatar')`;
/** SQL: Qatar day / month of a timestamp */
const bucket = (col: string, step: "day" | "month") => `to_char(${col} AT TIME ZONE 'Asia/Qatar', '${step === "day" ? "YYYY-MM-DD" : "YYYY-MM"}')`;

interface Scope {
  companyId: string | null;
  category: string | null;
}
/** SQL filters on a booking (alias b) for the company and the category ($3, $4) */
const bookingScope = `($3::uuid IS NULL OR b.company_id = $3) AND ($4::text IS NULL OR b.category_key = $4)`;
/** SQL filters on a wallet row (alias w): the company ($3), and for order fees the category ($4) */
const walletScope = `($3::uuid IS NULL OR w.company_id = $3)`;

async function rows<T>(q: Queryable, sql: string, params: unknown[]) {
  return (await q.query(sql, params)).rows as T[];
}

/** The headline numbers for one period */
async function totals(q: Queryable, from: string, to: string, s: Scope) {
  const p = [from, to, s.companyId, s.category];
  const [b, rev, pay, fees, wal] = await Promise.all([
    rows<Record<string, string>>(
      q,
      `SELECT count(*) AS received,
              count(*) FILTER (WHERE b.status = 'completed') AS completed,
              count(*) FILTER (WHERE b.status = 'cancelled') AS cancelled,
              count(*) FILTER (WHERE b.status = 'unable') AS unable,
              count(*) FILTER (WHERE b.status NOT IN ('completed', 'cancelled', 'unable')) AS open,
              count(DISTINCT b.member_id) AS customers
         FROM bookings b WHERE ${within("b.created_at")} AND ${bookingScope}`,
      p,
    ),
    rows<Record<string, string>>(
      q,
      `SELECT count(*) AS jobs, COALESCE(sum(b.total), 0) AS revenue, COALESCE(sum(b.vat_amount), 0) AS vat,
              COALESCE(sum(b.discount_amount), 0) AS discounts,
              COALESCE(sum(b.total) FILTER (WHERE c.kind = 'cleany'), 0) AS cleany_revenue,
              COALESCE(sum(b.total) FILTER (WHERE c.kind <> 'cleany'), 0) AS partner_revenue
         FROM bookings b JOIN companies c ON c.id = b.company_id
        WHERE b.status = 'completed' AND ${within("b.completed_at")} AND ${bookingScope}`,
      p,
    ),
    rows<Record<string, string>>(
      q,
      `SELECT COALESCE(sum(bp.amount) FILTER (WHERE bp.kind = 'charge'), 0) AS charges,
              COALESCE(sum(bp.amount) FILTER (WHERE bp.kind = 'cancellation_fee'), 0) AS cancellation_fees,
              COALESCE(sum(bp.amount) FILTER (WHERE bp.kind = 'refund'), 0) AS refunds
         FROM booking_payments bp JOIN bookings b ON b.id = bp.booking_id
        WHERE bp.status = 'succeeded' AND ${within("bp.created_at")} AND ${bookingScope}`,
      p,
    ),
    rows<Record<string, string>>(
      q,
      `SELECT COALESCE(-sum(w.amount) FILTER (WHERE w.kind = 'order_fee'), 0) AS fees,
              COALESCE(sum(w.amount) FILTER (WHERE w.kind = 'refund' AND o.kind = 'order_fee'), 0) AS fee_refunds
         FROM wallet_tx w LEFT JOIN wallet_tx o ON o.id = w.refund_of
        WHERE w.status = 'successful' AND w.kind IN ('order_fee', 'refund') AND ${within("w.created_at")} AND ${walletScope}
          AND ($4::text IS NULL OR COALESCE(w.category_key, o.category_key) = $4)`,
      p,
    ),
    rows<Record<string, string>>(
      q,
      `SELECT COALESCE(sum(w.amount) FILTER (WHERE w.kind = 'deposit'), 0) AS deposits,
              COALESCE(sum(w.amount) FILTER (WHERE w.kind = 'order_payment'), 0) AS order_payments,
              COALESCE(-sum(w.amount) FILTER (WHERE w.kind = 'payout'), 0) AS payouts,
              COALESCE(sum(w.amount) FILTER (WHERE w.kind = 'adjustment'), 0) AS adjustments
         FROM wallet_tx w WHERE w.status = 'successful' AND ${within("w.created_at")} AND ${walletScope}`,
      p.slice(0, 3),
    ),
  ]);
  const B = b[0];
  const received = int(B.received);
  const completed = int(B.completed);
  return {
    bookings: { received, completed, cancelled: int(B.cancelled), unable: int(B.unable), open: int(B.open), customers: int(B.customers) },
    /** Of the requests made in the period, the share done (of those decided: done, cancelled or unable) */
    completionRate: completed + int(B.cancelled) + int(B.unable) ? Math.round((completed / (completed + int(B.cancelled) + int(B.unable))) * 1000) / 10 : null,
    revenue: {
      jobs: int(rev[0].jobs),
      total: num(rev[0].revenue),
      average: int(rev[0].jobs) ? num(Number(rev[0].revenue) / int(rev[0].jobs)) : 0,
      vat: num(rev[0].vat),
      discounts: num(rev[0].discounts),
      cleany: num(rev[0].cleany_revenue),
      partners: num(rev[0].partner_revenue),
    },
    payments: { charges: num(pay[0].charges), cancellationFees: num(pay[0].cancellation_fees), refunds: num(pay[0].refunds) },
    orderFees: { charged: num(fees[0].fees), refunded: num(fees[0].fee_refunds), net: num(Number(fees[0].fees) - Number(fees[0].fee_refunds)) },
    wallets: { deposits: num(wal[0].deposits), orderPayments: num(wal[0].order_payments), payouts: num(wal[0].payouts), adjustments: num(wal[0].adjustments) },
  };
}

/** The report: totals against the period before, a timeline, and the breakdowns. `forCompany`: a company's own (no shop, no other companies) */
export async function buildReport(q: Queryable, query: ReportQuery, opts: { forCompany?: string } = {}) {
  const period = reportPeriod(query);
  const scope: Scope = { companyId: opts.forCompany ?? query.companyId ?? null, category: query.category ?? null };
  const p = [period.from, period.to, scope.companyId, scope.category];
  const step = period.step;

  const [current, previous, timeline, byStatus, byCategory, bySource, byArea, byMethod, outstanding, cancellations, companies, shop] = await Promise.all([
    totals(q, period.from, period.to, scope),
    totals(q, period.previous.from, period.previous.to, scope),
    rows<{ k: string; received: string; completed: string; revenue: string; fees: string }>(
      q,
      `WITH keys AS (
         SELECT ${step === "day" ? "to_char(d, 'YYYY-MM-DD')" : "to_char(d, 'YYYY-MM')"} AS k
           FROM generate_series($1::date, $2::date, interval '1 ${step}') d
          ${step === "month" ? "UNION SELECT to_char($2::date, 'YYYY-MM')" : ""}
       ),
       r AS (SELECT ${bucket("b.created_at", step)} AS k, count(*) AS n FROM bookings b WHERE ${within("b.created_at")} AND ${bookingScope} GROUP BY 1),
       c AS (SELECT ${bucket("b.completed_at", step)} AS k, count(*) AS n, sum(b.total) AS revenue FROM bookings b
              WHERE b.status = 'completed' AND ${within("b.completed_at")} AND ${bookingScope} GROUP BY 1),
       f AS (SELECT ${bucket("w.created_at", step)} AS k,
                    sum(-w.amount) AS fees
               FROM wallet_tx w LEFT JOIN wallet_tx o ON o.id = w.refund_of
              WHERE w.status = 'successful' AND (w.kind = 'order_fee' OR (w.kind = 'refund' AND o.kind = 'order_fee'))
                AND ${within("w.created_at")} AND ${walletScope} AND ($4::text IS NULL OR COALESCE(w.category_key, o.category_key) = $4) GROUP BY 1)
       SELECT keys.k, COALESCE(r.n, 0) AS received, COALESCE(c.n, 0) AS completed, COALESCE(c.revenue, 0) AS revenue, COALESCE(f.fees, 0) AS fees
         FROM (SELECT DISTINCT k FROM keys) keys LEFT JOIN r USING (k) LEFT JOIN c USING (k) LEFT JOIN f USING (k) ORDER BY keys.k`,
      p,
    ),
    rows<{ key: string; n: string }>(q, `SELECT b.status AS key, count(*) AS n FROM bookings b WHERE ${within("b.created_at")} AND ${bookingScope} GROUP BY 1 ORDER BY 2 DESC`, p),
    rows<{ key: string; name_en: string; name_ar: string; received: string; completed: string; revenue: string }>(
      q,
      `SELECT b.category_key AS key, MAX(sc.name_en) AS name_en, MAX(sc.name_ar) AS name_ar, count(*) AS received,
              count(*) FILTER (WHERE b.status = 'completed') AS completed, COALESCE(sum(b.total) FILTER (WHERE b.status = 'completed'), 0) AS revenue
         FROM bookings b LEFT JOIN service_categories sc ON sc.key = b.category_key
        WHERE ${within("b.created_at")} AND ${bookingScope} GROUP BY 1 ORDER BY 4 DESC, 1`,
      p,
    ),
    rows<{ key: string; n: string }>(q, `SELECT b.source AS key, count(*) AS n FROM bookings b WHERE ${within("b.created_at")} AND ${bookingScope} GROUP BY 1 ORDER BY 2 DESC`, p),
    rows<{ key: string; name_en: string | null; name_ar: string | null; n: string }>(
      q,
      `SELECT COALESCE(b.area_key, '') AS key, MAX(a.name_en) AS name_en, MAX(a.name_ar) AS name_ar, count(*) AS n
         FROM bookings b LEFT JOIN service_areas a ON a.key = b.area_key
        WHERE ${within("b.created_at")} AND ${bookingScope} GROUP BY 1 ORDER BY 4 DESC LIMIT 12`,
      p,
    ),
    rows<{ key: string; n: string; amount: string }>(
      q,
      `SELECT bp.method AS key, count(*) AS n, COALESCE(sum(bp.amount), 0) AS amount
         FROM booking_payments bp JOIN bookings b ON b.id = bp.booking_id
        WHERE bp.status = 'succeeded' AND bp.kind <> 'refund' AND ${within("bp.created_at")} AND ${bookingScope} GROUP BY 1 ORDER BY 3 DESC`,
      p,
    ),
    // Done but not paid yet (any time: what's owed now), in this scope
    rows<{ n: string; amount: string }>(
      q,
      `SELECT count(*) AS n, COALESCE(sum(b.total), 0) AS amount FROM bookings b
        WHERE b.status = 'completed' AND b.payment_status IN ('due', 'outstanding') AND ($1::uuid IS NULL OR b.company_id = $1) AND ($2::text IS NULL OR b.category_key = $2)`,
      [scope.companyId, scope.category],
    ),
    rows<{ key: string; n: string; fees: string }>(
      q,
      `SELECT cr.status AS key, count(*) AS n, COALESCE(sum(cr.fee_amount) FILTER (WHERE cr.status = 'accepted'), 0) AS fees
         FROM cancellation_requests cr JOIN bookings b ON b.id = cr.booking_id
        WHERE ${within("cr.created_at")} AND ${bookingScope} GROUP BY 1 ORDER BY 2 DESC`,
      p,
    ),
    // Each company (Cleany's team only, without a company chosen)
    scope.companyId
      ? Promise.resolve(null)
      : rows<Record<string, string>>(
          q,
          `WITH b AS (
             SELECT b.company_id, count(*) AS received, count(*) FILTER (WHERE b.status = 'completed') AS completed,
                    count(*) FILTER (WHERE b.status IN ('cancelled', 'unable')) AS lost
               FROM bookings b WHERE ${within("b.created_at")} AND ($3::text IS NULL OR b.category_key = $3) GROUP BY 1),
           r AS (
             SELECT b.company_id, count(*) AS jobs, sum(b.total) AS revenue FROM bookings b
              WHERE b.status = 'completed' AND ${within("b.completed_at")} AND ($3::text IS NULL OR b.category_key = $3) GROUP BY 1),
           f AS (
             SELECT w.company_id, sum(-w.amount) AS fees FROM wallet_tx w LEFT JOIN wallet_tx o ON o.id = w.refund_of
              WHERE w.status = 'successful' AND (w.kind = 'order_fee' OR (w.kind = 'refund' AND o.kind = 'order_fee')) AND ${within("w.created_at")}
                AND ($3::text IS NULL OR COALESCE(w.category_key, o.category_key) = $3) GROUP BY 1),
           v AS (SELECT company_id, round(avg(rating), 2) AS rating, count(*) AS reviews FROM reviews WHERE status = 'published' AND ${within("created_at")} GROUP BY 1),
           wl AS (SELECT company_id, sum(balance) AS balance FROM company_wallets GROUP BY 1)
           SELECT c.id, c.kind, c.name_en, c.name_ar, c.account_status,
                  COALESCE(b.received, 0) AS received, COALESCE(b.completed, 0) AS completed, COALESCE(b.lost, 0) AS lost,
                  COALESCE(r.revenue, 0) AS revenue, COALESCE(f.fees, 0) AS fees, v.rating, COALESCE(v.reviews, 0) AS reviews,
                  COALESCE(wl.balance, 0) + COALESCE(c.wallet_balance, 0) AS balance
             FROM companies c LEFT JOIN b ON b.company_id = c.id LEFT JOIN r ON r.company_id = c.id LEFT JOIN f ON f.company_id = c.id
             LEFT JOIN v ON v.company_id = c.id LEFT JOIN wl ON wl.company_id = c.id
            WHERE c.deleted_at IS NULL AND (c.kind = 'cleany' OR c.partner_status = 'active' OR b.received IS NOT NULL)
            ORDER BY (c.kind = 'cleany') DESC, COALESCE(r.revenue, 0) DESC, COALESCE(b.received, 0) DESC, c.name_en`,
          [period.from, period.to, scope.category],
        ),
    // Cleany Shop (Cleany's team only)
    opts.forCompany ? Promise.resolve(null) : shopReport(q, period.from, period.to, period.previous),
  ]);

  const label = (r: { name_en: string | null; name_ar: string | null }) => ({ nameEn: r.name_en ?? "", nameAr: r.name_ar ?? "" });
  return {
    period: { from: period.from, to: period.to, days: period.days, step, previous: period.previous },
    scope: { companyId: scope.companyId, category: scope.category },
    current,
    previous,
    timeline: timeline.map((t) => ({ key: t.k, received: int(t.received), completed: int(t.completed), revenue: num(t.revenue), fees: num(t.fees) })),
    bookings: {
      byStatus: byStatus.map((r) => ({ key: r.key, count: int(r.n) })),
      byCategory: byCategory.map((r) => ({ key: r.key, ...label(r), received: int(r.received), completed: int(r.completed), revenue: num(r.revenue) })),
      bySource: bySource.map((r) => ({ key: r.key, count: int(r.n) })),
      byArea: byArea.map((r) => ({ key: r.key, ...label(r), count: int(r.n) })),
    },
    payments: {
      byMethod: byMethod.map((r) => ({ key: r.key, count: int(r.n), amount: num(r.amount) })),
      outstanding: { count: int(outstanding[0]?.n), amount: num(outstanding[0]?.amount) },
    },
    cancellations: cancellations.map((r) => ({ key: r.key, count: int(r.n), fees: num(r.fees) })),
    companies:
      companies?.map((c) => ({
        id: c.id,
        kind: c.kind,
        nameEn: c.name_en,
        nameAr: c.name_ar,
        accountStatus: c.account_status,
        received: int(c.received),
        completed: int(c.completed),
        lost: int(c.lost),
        revenue: num(c.revenue),
        fees: num(c.fees),
        rating: c.rating === null ? null : Number(c.rating),
        reviews: int(c.reviews),
        balance: num(c.balance),
      })) ?? null,
    shop,
  };
}

/**
 * Cleany Shop over the period: orders placed, delivered (sales and delivery fees), cancelled; the best sellers. An
 * order paid by card online counts once it's paid: one never paid (cancelled after its 15 minutes) isn't an order.
 */
async function shopReport(q: Queryable, from: string, to: string, previous: { from: string; to: string }) {
  const one = async (a: string, b: string) => {
    const [r] = await rows<Record<string, string>>(
      q,
      `SELECT (SELECT count(*) FROM shop_orders o WHERE ${within("o.created_at")} AND ${SHOP_SEES}) AS placed,
              (SELECT count(*) FROM shop_orders o WHERE o.status = 'cancelled' AND ${within("o.cancelled_at")} AND ${SHOP_SEES}) AS cancelled,
              (SELECT count(*) FROM shop_orders o WHERE o.status = 'delivered' AND ${within("o.delivered_at")}) AS delivered,
              (SELECT COALESCE(sum(o.total), 0) FROM shop_orders o WHERE o.status = 'delivered' AND ${within("o.delivered_at")}) AS sales,
              (SELECT COALESCE(sum(o.fee), 0) FROM shop_orders o WHERE o.status = 'delivered' AND ${within("o.delivered_at")}) AS fees`,
      [a, b],
    );
    return { placed: int(r.placed), delivered: int(r.delivered), cancelled: int(r.cancelled), sales: num(r.sales), deliveryFees: num(r.fees) };
  };
  const [current, before, top] = await Promise.all([
    one(from, to),
    one(previous.from, previous.to),
    rows<{ product_id: string; name_en: string; name_ar: string; qty: string; sales: string }>(
      q,
      `SELECT i.product_id, MAX(i.name_en) AS name_en, MAX(i.name_ar) AS name_ar, sum(i.qty) AS qty, sum(i.total) AS sales
         FROM shop_order_items i JOIN shop_orders o ON o.id = i.order_id
        WHERE o.status = 'delivered' AND ${within("o.delivered_at")} GROUP BY 1 ORDER BY 4 DESC, 5 DESC LIMIT 10`,
      [from, to],
    ),
  ]);
  return { current, previous: before, top: top.map((t) => ({ id: t.product_id, nameEn: t.name_en, nameAr: t.name_ar, qty: int(t.qty), sales: num(t.sales) })) };
}
