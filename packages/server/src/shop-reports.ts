import { z } from "zod";
import {
  CARD_NOTE,
  REPORT_FILE_MAX_ORDERS,
  REPORT_METHOD_TEXT,
  REPORT_METHODS,
  REPORT_STATUS_GROUPS,
  reportStatusGroup,
  SHOP_REPORT_DEFINITIONS,
  SHOP_REPORT_MEASURES,
  statusesOf,
  type ReportMethod,
  type ReportStatusGroup,
  type ShopReportMeasure,
} from "@cleany/rules/shop-reports";
import { addDays } from "@cleany/rules/team";
import type { Queryable } from "./db";
import { AppError } from "./errors";
import { reportPeriod } from "./reports";
import { CLEANY_COMPANY_SQL, SHOP_SEES } from "./shop";

// The shop's reports (Cleany Mart, delivery 7, part 3), shared by the Companies API (a shop's company: its shops) and
// the Dashboard API (Cleany's team: every shop or one). Over a period of Qatar days, against the one before: the orders
// placed (by their status today), the sales of the orders delivered (gross, the offers' discounts, the returns refunded,
// net), delivery fees, the money collected and still owed, Cleany's fees, what the shop keeps; by day or month; by
// payment method, product, category, branch and driver; the products low on stock; and every order. What each number
// means: @cleany/rules/shop-reports (SHOP_REPORT_DEFINITIONS), shown on the page and in the files.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const shopReportQuery = z.object({
  /** YYYY-MM-DD, Qatar days (this month so far by default) */
  from: z.preprocess(blank, z.string().regex(DAY).optional()),
  to: z.preprocess(blank, z.string().regex(DAY).optional()),
  /** One shop (its key) */
  store: z.preprocess(blank, z.string().trim().toLowerCase().max(40).optional()),
  /** One branch */
  branch: z.preprocess(blank, z.string().uuid().optional()),
  /** cash · card_on_delivery · online */
  method: z.preprocess(blank, z.enum(REPORT_METHODS).optional()),
  /** One driver (a team member of the shop's company) */
  driver: z.preprocess(blank, z.string().uuid().optional()),
});
export type ShopReportQuery = z.infer<typeof shopReportQuery>;

export const shopReportOrdersQuery = shopReportQuery.extend({
  /** new · accepted · ready · out · delivered · cancelled */
  status: z.preprocess(blank, z.enum(REPORT_STATUS_GROUPS).optional()),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(20)),
});
export type ShopReportOrdersQuery = z.infer<typeof shopReportOrdersQuery>;

export const shopReportFileQuery = shopReportQuery.extend({
  format: z.enum(["xlsx", "pdf"]),
  /** The file's language (the request's by default) */
  lang: z.preprocess(blank, z.enum(["en", "ar"]).optional()),
});

/** Whose shops: a company's (its shops' keys) or every shop (null: Cleany's team) */
export interface ShopReportScope {
  stores: string[] | null;
}

const num = (v: unknown) => Math.round(Number(v ?? 0) * 100) / 100;
const int = (v: unknown) => Number(v ?? 0);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** SQL: a timestamp within the period [$1, $2] as Qatar days */
const within = (col: string) => `(${col} >= ($1::date::timestamp AT TIME ZONE 'Asia/Qatar') AND ${col} < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Qatar'))`;
/** SQL: a timestamp's Qatar day or month */
const bucket = (col: string, step: "day" | "month") => `to_char(${col} AT TIME ZONE 'Asia/Qatar', '${step === "day" ? "YYYY-MM-DD" : "YYYY-MM"}')`;
/**
 * SQL: an order (alias o) within the filters: $3 its shops (null: every one), $4 its branch, $5 how it was paid, $6 its
 * driver (`driver`: the column that names the driver, e.g. the order's, or whoever recorded a failed delivery)
 */
const ORDER_FILTERS = (driver = "o.staff_id") =>
  `($3::text[] IS NULL OR o.store_key = ANY($3::text[])) AND ($4::uuid IS NULL OR o.branch_id = $4::uuid) ` +
  `AND ($5::text IS NULL OR o.pay_method = $5::text) AND ($6::uuid IS NULL OR ${driver} = $6::uuid) ` +
  // Mart delivery 8: never an order waiting for (or cancelled before) its card payment
  `AND ${SHOP_SEES}`;

/**
 * SQL: a refunded return (alias r, its order o) that brought the whole order back: with the ones refunded before it, all
 * of the order's products (its delivery fee comes back with it)
 */
const WHOLE = `((SELECT COALESCE(sum(x.items_amount), 0) FROM shop_returns x WHERE x.order_id = r.order_id AND x.status = 'refunded' AND (x.refunded_at, x.id) <= (r.refunded_at, r.id)) >= o.subtotal)`;

async function rows<T>(q: Queryable, text: string, values: unknown[]) {
  return (await q.query(text, values)).rows as T[];
}

/** The shops the report covers: the scope's (every one: null), or the one asked for (STORE_NOT_FOUND) */
async function storesOf(q: Queryable, store: string | undefined, scope: ShopReportScope) {
  if (!store) return scope.stores;
  if (scope.stores ? !scope.stores.includes(store) : !(await rows(q, `SELECT 1 FROM shop_stores WHERE key = $1`, [store])).length) {
    throw new AppError("STORE_NOT_FOUND", "This shop doesn't exist");
  }
  return [store];
}

// ---------------------------------------------------------------- the totals

interface TotalsRow {
  placed: string;
  s_placed: string;
  s_confirmed: string;
  s_packed: string;
  s_out_for_delivery: string;
  s_delivered: string;
  s_cancelled: string;
  returned_orders: string;
  delivered: string;
  gross: string;
  paid_products: string;
  delivery_fees: string;
  collected: string;
  collected_orders: string;
  owed: string;
  owed_orders: string;
  returns: string;
  whole_returns: string;
  returned_products: string;
  returned_fees: string;
  refunded: string;
  fees_charged: string;
  fees_back: string;
}

async function totals(q: Queryable, args: unknown[]) {
  const [r] = await rows<TotalsRow>(
    q,
    `WITH placed AS (
       SELECT o.status, EXISTS (SELECT 1 FROM shop_returns x WHERE x.order_id = o.id AND x.status = 'refunded') AS returned
         FROM shop_orders o WHERE ${within("o.created_at")} AND ${ORDER_FILTERS()}
     ), delivered AS (
       SELECT o.subtotal, o.fee, o.total, o.payment_status,
              COALESCE((SELECT sum(COALESCE(i.list_price, i.price) * i.qty) FROM shop_order_items i WHERE i.order_id = o.id), o.subtotal) AS gross
         FROM shop_orders o WHERE o.status = 'delivered' AND ${within("o.delivered_at")} AND ${ORDER_FILTERS()}
     ), refunds AS (
       SELECT r.items_amount, r.fee_amount, r.refund_amount, ${WHOLE} AS whole
         FROM shop_returns r JOIN shop_orders o ON o.id = r.order_id
        WHERE r.status = 'refunded' AND ${within("r.refunded_at")} AND ${ORDER_FILTERS()}
     ), fees AS (
       SELECT t.kind, t.amount FROM wallet_tx t JOIN shop_orders o ON o.id = t.shop_order_id
        WHERE t.status = 'successful' AND t.kind IN ('order_fee', 'refund') AND ${within("t.created_at")} AND ${ORDER_FILTERS()}
     )
     SELECT (SELECT count(*) FROM placed) AS placed,
            (SELECT count(*) FROM placed WHERE status = 'placed') AS s_placed,
            (SELECT count(*) FROM placed WHERE status = 'confirmed') AS s_confirmed,
            (SELECT count(*) FROM placed WHERE status = 'packed') AS s_packed,
            (SELECT count(*) FROM placed WHERE status = 'out_for_delivery') AS s_out_for_delivery,
            (SELECT count(*) FROM placed WHERE status = 'delivered') AS s_delivered,
            (SELECT count(*) FROM placed WHERE status = 'cancelled') AS s_cancelled,
            (SELECT count(*) FROM placed WHERE returned) AS returned_orders,
            (SELECT count(*) FROM delivered) AS delivered,
            (SELECT COALESCE(sum(gross), 0) FROM delivered) AS gross,
            (SELECT COALESCE(sum(subtotal), 0) FROM delivered) AS paid_products,
            (SELECT COALESCE(sum(fee), 0) FROM delivered) AS delivery_fees,
            (SELECT COALESCE(sum(total), 0) FROM delivered WHERE payment_status IN ('collected', 'paid')) AS collected,
            (SELECT count(*) FROM delivered WHERE payment_status IN ('collected', 'paid')) AS collected_orders,
            (SELECT COALESCE(sum(total), 0) FROM delivered WHERE payment_status = 'due') AS owed,
            (SELECT count(*) FROM delivered WHERE payment_status = 'due') AS owed_orders,
            (SELECT count(*) FROM refunds) AS returns,
            (SELECT count(*) FROM refunds WHERE whole) AS whole_returns,
            (SELECT COALESCE(sum(items_amount), 0) FROM refunds) AS returned_products,
            (SELECT COALESCE(sum(fee_amount), 0) FROM refunds) AS returned_fees,
            (SELECT COALESCE(sum(refund_amount), 0) FROM refunds) AS refunded,
            (SELECT COALESCE(-sum(amount), 0) FROM fees WHERE kind = 'order_fee') AS fees_charged,
            (SELECT COALESCE(sum(amount), 0) FROM fees WHERE kind = 'refund') AS fees_back`,
    args,
  );
  const gross = num(r.gross);
  const paid = num(r.paid_products);
  const discounts = num(gross - paid);
  const returns = num(r.returned_products);
  const netSales = num(paid - returns);
  const deliveryFees = num(num(r.delivery_fees) - num(r.returned_fees));
  const charged = num(r.fees_charged);
  const back = num(r.fees_back);
  const cleanyFees = num(charged - back);
  const measures: Record<ShopReportMeasure, number> = {
    orders: int(r.placed),
    grossSales: gross,
    discounts,
    returns,
    netSales,
    deliveryFees,
    collected: num(r.collected),
    owed: num(r.owed),
    cleanyFees,
    keeps: num(netSales + deliveryFees - cleanyFees),
  };
  return {
    measures,
    orders: {
      placed: int(r.placed),
      byStatus: {
        new: int(r.s_placed),
        accepted: int(r.s_confirmed),
        ready: int(r.s_packed),
        out: int(r.s_out_for_delivery),
        delivered: int(r.s_delivered),
        cancelled: int(r.s_cancelled),
      } satisfies Record<ReportStatusGroup, number>,
      returned: int(r.returned_orders),
      delivered: int(r.delivered),
      collected: int(r.collected_orders),
      owed: int(r.owed_orders),
    },
    returns: { count: int(r.returns), whole: int(r.whole_returns), partial: int(r.returns) - int(r.whole_returns), products: returns, deliveryFees: num(r.returned_fees), refunded: num(r.refunded) },
    cleany: { charged, back, net: cleanyFees },
  };
}

// ---------------------------------------------------------------- the breakdowns

/** Each day (or month) of the period: orders placed and delivered, sales (products at the price paid), refunds */
async function timeline(q: Queryable, args: unknown[], period: ReturnType<typeof reportPeriod>) {
  const step = period.step;
  const got = await rows<{ key: string; placed: string; delivered: string; sales: string; refunds: string }>(
    q,
    `SELECT key, sum(placed) AS placed, sum(delivered) AS delivered, sum(sales) AS sales, sum(refunds) AS refunds FROM (
       SELECT ${bucket("o.created_at", step)} AS key, 1 AS placed, 0 AS delivered, 0::numeric AS sales, 0::numeric AS refunds
         FROM shop_orders o WHERE ${within("o.created_at")} AND ${ORDER_FILTERS()}
       UNION ALL
       SELECT ${bucket("o.delivered_at", step)}, 0, 1, o.subtotal, 0 FROM shop_orders o WHERE o.status = 'delivered' AND ${within("o.delivered_at")} AND ${ORDER_FILTERS()}
       UNION ALL
       SELECT ${bucket("r.refunded_at", step)}, 0, 0, 0, r.refund_amount FROM shop_returns r JOIN shop_orders o ON o.id = r.order_id
        WHERE r.status = 'refunded' AND ${within("r.refunded_at")} AND ${ORDER_FILTERS()}
     ) x GROUP BY key`,
    args,
  );
  const byKey = new Map(got.map((g) => [g.key, g]));
  const keys: string[] = [];
  const day = new Date(`${period.from}T00:00:00Z`);
  const end = new Date(`${period.to}T00:00:00Z`);
  while (day <= end) {
    const key = step === "day" ? day.toISOString().slice(0, 10) : day.toISOString().slice(0, 7);
    if (keys[keys.length - 1] !== key) keys.push(key);
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return keys.map((key) => {
    const g = byKey.get(key);
    return { key, placed: int(g?.placed), delivered: int(g?.delivered), sales: num(g?.sales), refunds: num(g?.refunds) };
  });
}

/** The orders delivered in the period by how they were paid: how many, their money, collected and still owed */
async function byMethod(q: Queryable, args: unknown[]) {
  const got = await rows<{ method: ReportMethod; orders: string; amount: string; collected: string; owed: string }>(
    q,
    `SELECT o.pay_method AS method, count(*) AS orders, sum(o.total) AS amount,
            COALESCE(sum(o.total) FILTER (WHERE o.payment_status IN ('collected', 'paid')), 0) AS collected,
            COALESCE(sum(o.total) FILTER (WHERE o.payment_status = 'due'), 0) AS owed
       FROM shop_orders o WHERE o.status = 'delivered' AND ${within("o.delivered_at")} AND ${ORDER_FILTERS()}
      GROUP BY o.pay_method`,
    args,
  );
  // Only the methods in use, cash always (card payments show once they're on)
  return REPORT_METHODS.filter((m) => m === "cash" || got.some((g) => g.method === m)).map((m) => {
    const g = got.find((x) => x.method === m);
    return { key: m, label: REPORT_METHOD_TEXT[m], orders: int(g?.orders), amount: num(g?.amount), collected: num(g?.collected), owed: num(g?.owed) };
  });
}

interface ProductRow {
  id: string;
  store_key: string;
  name_en: string;
  name_ar: string;
  size_en: string;
  size_ar: string;
  sku: string | null;
  qty: string;
  sales: string;
  returned_qty: string;
  returned_value: string;
}

/** Every product sold in the period (delivered), with what came back (refunded in the period), the best sellers first */
async function productSales(q: Queryable, args: unknown[]) {
  const got = await rows<ProductRow>(
    q,
    `WITH sold AS (
       SELECT i.product_id, max(o.store_key) AS store_key, max(i.name_en) AS name_en, max(i.name_ar) AS name_ar, max(i.size_en) AS size_en, max(i.size_ar) AS size_ar,
              sum(i.qty) AS qty, sum(i.total) AS sales
         FROM shop_order_items i JOIN shop_orders o ON o.id = i.order_id
        WHERE o.status = 'delivered' AND ${within("o.delivered_at")} AND ${ORDER_FILTERS()}
        GROUP BY i.product_id
     ), back AS (
       SELECT ri.product_id, max(o.store_key) AS store_key, max(ri.name_en) AS name_en, max(ri.name_ar) AS name_ar, max(ri.size_en) AS size_en, max(ri.size_ar) AS size_ar,
              sum(ri.qty) AS qty, sum(ri.total) AS value
         FROM shop_return_items ri JOIN shop_returns r ON r.id = ri.return_id JOIN shop_orders o ON o.id = r.order_id
        WHERE r.status = 'refunded' AND ${within("r.refunded_at")} AND ${ORDER_FILTERS()}
        GROUP BY ri.product_id
     )
     SELECT COALESCE(s.product_id, b.product_id) AS id, COALESCE(s.store_key, b.store_key) AS store_key, COALESCE(s.name_en, b.name_en) AS name_en,
            COALESCE(s.name_ar, b.name_ar) AS name_ar, COALESCE(s.size_en, b.size_en) AS size_en, COALESCE(s.size_ar, b.size_ar) AS size_ar, p.sku,
            COALESCE(s.qty, 0) AS qty, COALESCE(s.sales, 0) AS sales, COALESCE(b.qty, 0) AS returned_qty, COALESCE(b.value, 0) AS returned_value
       FROM sold s FULL JOIN back b ON b.product_id = s.product_id
       LEFT JOIN shop_products p ON p.id = COALESCE(s.product_id, b.product_id)
      ORDER BY 8 DESC, 9 DESC, 3`,
    args,
  );
  return got.map((r) => ({
    id: r.id,
    store: r.store_key,
    nameEn: r.name_en,
    nameAr: r.name_ar || null,
    sizeEn: r.size_en || null,
    sizeAr: r.size_ar || null,
    sku: r.sku || null,
    qty: int(r.qty),
    sales: num(r.sales),
    returnedQty: int(r.returned_qty),
    returnedValue: num(r.returned_value),
  }));
}

/** The shops' products on sale that sold least in the period (none at all first) */
async function fewestSold(q: Queryable, args: unknown[]) {
  const got = await rows<{ id: string; store_key: string; name_en: string; name_ar: string; size_en: string; size_ar: string; sku: string; stock: number; qty: string }>(
    q,
    `SELECT p.id, p.store_key, p.name_en, p.name_ar, p.size_en, p.size_ar, p.sku, p.stock,
            COALESCE((SELECT sum(i.qty) FROM shop_order_items i JOIN shop_orders o ON o.id = i.order_id
                       WHERE i.product_id = p.id AND o.status = 'delivered' AND ${within("o.delivered_at")} AND ${ORDER_FILTERS()}), 0) AS qty
       FROM shop_products p
      WHERE p.deleted_at IS NULL AND p.is_active AND ($3::text[] IS NULL OR p.store_key = ANY($3::text[]))
      ORDER BY 9, p.name_en
      LIMIT 10`,
    args,
  );
  return got.map((r) => ({ id: r.id, store: r.store_key, nameEn: r.name_en, nameAr: r.name_ar || null, sizeEn: r.size_en || null, sizeAr: r.size_ar || null, sku: r.sku || null, stock: r.stock, qty: int(r.qty) }));
}

/** Sales by the products' categories (each shop's own) */
async function categorySales(q: Queryable, args: unknown[]) {
  const got = await rows<{ store_key: string; key: string; name_en: string | null; name_ar: string | null; qty: string; sales: string }>(
    q,
    `SELECT p.store_key, p.category_key AS key, max(c.name_en) AS name_en, max(c.name_ar) AS name_ar, sum(i.qty) AS qty, sum(i.total) AS sales
       FROM shop_order_items i JOIN shop_orders o ON o.id = i.order_id
       JOIN shop_products p ON p.id = i.product_id
       LEFT JOIN shop_categories c ON c.store_key = p.store_key AND c.key = p.category_key
      WHERE o.status = 'delivered' AND ${within("o.delivered_at")} AND ${ORDER_FILTERS()}
      GROUP BY 1, 2 ORDER BY 6 DESC, 5 DESC`,
    args,
  );
  return got.map((r) => ({ store: r.store_key, key: r.key, nameEn: r.name_en ?? r.key, nameAr: r.name_ar || null, qty: int(r.qty), sales: num(r.sales) }));
}

/** Each branch: orders placed, delivered and cancelled in the period, its sales, the time from placed to delivered */
async function branchTotals(q: Queryable, args: unknown[]) {
  const got = await rows<{ id: string | null; store_key: string; name_en: string | null; name_ar: string | null; placed: string; delivered: string; cancelled: string; sales: string; minutes: string | null }>(
    q,
    `SELECT o.branch_id AS id, max(o.store_key) AS store_key, max(b.name_en) AS name_en, max(b.name_ar) AS name_ar,
            count(*) FILTER (WHERE ${within("o.created_at")}) AS placed,
            count(*) FILTER (WHERE o.status = 'delivered' AND ${within("o.delivered_at")}) AS delivered,
            count(*) FILTER (WHERE o.status = 'cancelled' AND ${within("o.cancelled_at")}) AS cancelled,
            COALESCE(sum(o.subtotal) FILTER (WHERE o.status = 'delivered' AND ${within("o.delivered_at")}), 0) AS sales,
            round(avg(EXTRACT(EPOCH FROM (o.delivered_at - o.created_at)) / 60) FILTER (WHERE o.status = 'delivered' AND ${within("o.delivered_at")})) AS minutes
       FROM shop_orders o LEFT JOIN shop_branches b ON b.id = o.branch_id
      WHERE (${within("o.created_at")} OR ${within("o.delivered_at")} OR ${within("o.cancelled_at")}) AND ${ORDER_FILTERS()}
      GROUP BY o.branch_id ORDER BY 8 DESC, 5 DESC`,
    args,
  );
  return got.map((r) => ({
    id: r.id,
    store: r.store_key,
    nameEn: r.name_en,
    nameAr: r.name_ar || null,
    placed: int(r.placed),
    delivered: int(r.delivered),
    cancelled: int(r.cancelled),
    sales: num(r.sales),
    minutes: r.minutes === null ? null : int(r.minutes),
  }));
}

/** Each driver: deliveries and the cash they took for them, deliveries that failed, returns collected and paid back */
async function driverTotals(q: Queryable, args: unknown[]) {
  const got = await rows<{ id: string; name: string; name_ar: string; deliveries: string; cash: string; failed: string; pickups: string; refunds: string }>(
    q,
    `WITH d AS (
       SELECT o.staff_id AS id, count(*) AS n, COALESCE(sum(o.total) FILTER (WHERE o.pay_method = 'cash' AND o.payment_status = 'collected'), 0) AS cash
         FROM shop_orders o WHERE o.status = 'delivered' AND o.staff_id IS NOT NULL AND ${within("o.delivered_at")} AND ${ORDER_FILTERS()}
        GROUP BY 1
     ), f AS (
       SELECT e.actor_id AS id, count(*) AS n FROM shop_order_events e JOIN shop_orders o ON o.id = e.order_id
        WHERE e.kind = 'failed' AND e.actor_type = 'staff' AND e.actor_id IS NOT NULL AND ${within("e.created_at")} AND ${ORDER_FILTERS("e.actor_id")}
        GROUP BY 1
     ), p AS (
       SELECT r.refunded_by AS id, count(*) AS n, sum(r.refund_amount) AS amount FROM shop_returns r JOIN shop_orders o ON o.id = r.order_id
        WHERE r.status = 'refunded' AND r.refunded_by_type = 'staff' AND ${within("r.refunded_at")} AND ${ORDER_FILTERS("r.refunded_by")}
        GROUP BY 1
     )
     SELECT s.id, s.name, s.name_ar, COALESCE(d.n, 0) AS deliveries, COALESCE(d.cash, 0) AS cash, COALESCE(f.n, 0) AS failed,
            COALESCE(p.n, 0) AS pickups, COALESCE(p.amount, 0) AS refunds
       FROM company_staff s LEFT JOIN d ON d.id = s.id LEFT JOIN f ON f.id = s.id LEFT JOIN p ON p.id = s.id
      WHERE d.id IS NOT NULL OR f.id IS NOT NULL OR p.id IS NOT NULL
      ORDER BY 4 DESC, 2`,
    args,
  );
  return got.map((r) => ({ id: r.id, name: r.name, nameAr: r.name_ar || null, deliveries: int(r.deliveries), cash: num(r.cash), failed: int(r.failed), pickups: int(r.pickups), refunds: num(r.refunds) }));
}

/** The products low on stock now (the branch's stock, with a branch) */
async function lowStock(q: Queryable, stores: string[] | null, branch: string | null) {
  const got = await rows<{ id: string; store_key: string; name_en: string; name_ar: string; size_en: string; size_ar: string; sku: string | null; stock: number; low_stock: number }>(
    q,
    `SELECT p.id, p.store_key, p.name_en, p.name_ar, p.size_en, p.size_ar, p.sku,
            CASE WHEN $2::uuid IS NULL THEN p.stock ELSE COALESCE(bs.stock, 0) END AS stock, p.low_stock
       FROM shop_products p LEFT JOIN shop_branch_stock bs ON bs.product_id = p.id AND bs.branch_id = $2::uuid
      WHERE p.deleted_at IS NULL AND p.is_active AND ($1::text[] IS NULL OR p.store_key = ANY($1::text[]))
        AND (CASE WHEN $2::uuid IS NULL THEN p.stock ELSE COALESCE(bs.stock, 0) END) <= p.low_stock
      ORDER BY 8, p.name_en
      LIMIT 100`,
    [stores, branch],
  );
  return got.map((r) => ({ id: r.id, store: r.store_key, nameEn: r.name_en, nameAr: r.name_ar || null, sizeEn: r.size_en || null, sizeAr: r.size_ar || null, sku: r.sku || null, stock: r.stock, lowAt: r.low_stock }));
}

/** Each shop (Cleany's team, every shop): orders placed and delivered, sales, refunds, Cleany's fees */
async function shopTotals(q: Queryable, args: unknown[]) {
  const got = await rows<{ key: string; name_en: string; name_ar: string; placed: string; delivered: string; sales: string; refunds: string; fees: string }>(
    q,
    `SELECT st.key, st.name_en, st.name_ar,
            (SELECT count(*) FROM shop_orders o WHERE o.store_key = st.key AND ${within("o.created_at")} AND ${ORDER_FILTERS()}) AS placed,
            (SELECT count(*) FROM shop_orders o WHERE o.store_key = st.key AND o.status = 'delivered' AND ${within("o.delivered_at")} AND ${ORDER_FILTERS()}) AS delivered,
            (SELECT COALESCE(sum(o.subtotal), 0) FROM shop_orders o WHERE o.store_key = st.key AND o.status = 'delivered' AND ${within("o.delivered_at")} AND ${ORDER_FILTERS()}) AS sales,
            (SELECT COALESCE(sum(r.refund_amount), 0) FROM shop_returns r JOIN shop_orders o ON o.id = r.order_id
              WHERE o.store_key = st.key AND r.status = 'refunded' AND ${within("r.refunded_at")} AND ${ORDER_FILTERS()}) AS refunds,
            (SELECT COALESCE(-sum(t.amount), 0) FROM wallet_tx t JOIN shop_orders o ON o.id = t.shop_order_id
              WHERE o.store_key = st.key AND t.status = 'successful' AND t.kind IN ('order_fee', 'refund') AND ${within("t.created_at")} AND ${ORDER_FILTERS()}) AS fees
       FROM shop_stores st
      WHERE ($3::text[] IS NULL OR st.key = ANY($3::text[]))
        AND (st.deleted_at IS NULL OR EXISTS (SELECT 1 FROM shop_orders o WHERE o.store_key = st.key AND (${within("o.created_at")} OR ${within("o.delivered_at")})))
      ORDER BY 6 DESC, 4 DESC, st.sort_order, st.name_en`,
    args,
  );
  return got.map((r) => ({ key: r.key, nameEn: r.name_en, nameAr: r.name_ar || null, placed: int(r.placed), delivered: int(r.delivered), sales: num(r.sales), refunds: num(r.refunds), cleanyFees: num(r.fees) }));
}

/** The filters' choices: the shops, their branches, the drivers who delivered for them */
async function choices(q: Queryable, scope: ShopReportScope) {
  const [stores, branches, drivers] = await Promise.all([
    rows<{ key: string; name_en: string; name_ar: string }>(
      q,
      `SELECT key, name_en, name_ar FROM shop_stores WHERE deleted_at IS NULL AND ($1::text[] IS NULL OR key = ANY($1::text[])) ORDER BY sort_order, name_en`,
      [scope.stores],
    ),
    rows<{ id: string; store_key: string; name_en: string; name_ar: string }>(
      q,
      `SELECT id, store_key, name_en, name_ar FROM shop_branches WHERE deleted_at IS NULL AND ($1::text[] IS NULL OR store_key = ANY($1::text[])) ORDER BY store_key, is_main DESC, name_en`,
      [scope.stores],
    ),
    rows<{ id: string; name: string; name_ar: string }>(
      q,
      `SELECT s.id, s.name, s.name_ar FROM company_staff s
        WHERE s.status <> 'removed' AND (s.is_driver OR EXISTS (SELECT 1 FROM shop_orders o WHERE o.staff_id = s.id AND ($1::text[] IS NULL OR o.store_key = ANY($1::text[]))))
          AND ($1::text[] IS NULL OR s.company_id IN (SELECT COALESCE(st.company_id, ${CLEANY_COMPANY_SQL}) FROM shop_stores st WHERE st.key = ANY($1::text[])))
        ORDER BY s.name LIMIT 300`,
      [scope.stores],
    ),
  ]);
  return {
    stores: stores.map((s) => ({ key: s.key, nameEn: s.name_en, nameAr: s.name_ar || null })),
    branches: branches.map((b) => ({ id: b.id, store: b.store_key, nameEn: b.name_en, nameAr: b.name_ar || null })),
    drivers: drivers.map((d) => ({ id: d.id, name: d.name, nameAr: d.name_ar || null })),
    methods: REPORT_METHODS.map((m) => ({ key: m, label: REPORT_METHOD_TEXT[m] })),
  };
}

// ---------------------------------------------------------------- the report

/**
 * The report (GET /shop/reports): `period`, `filters`, `options` (the filters' choices), `cards` (each measure now and
 * before), `orders` (placed, by status, returned, delivered, collected, owed), `returns`, `cleany` (the fees charged and
 * given back), `timeline`, `byMethod`, `products { top, fewest }`, `categories`, `branches`, `drivers`, `lowStock`,
 * `shops` (every shop, Cleany's team only), `definitions`. `full`: every product sold (the files), not the top 20.
 */
export async function buildShopReport(q: Queryable, query: ShopReportQuery, scope: ShopReportScope, opts: { full?: boolean; shops?: boolean } = {}) {
  const period = reportPeriod(query);
  const stores = await storesOf(q, query.store, scope);
  const filters = [query.branch ?? null, query.method ?? null, query.driver ?? null];
  const args = [period.from, period.to, stores, ...filters];
  const argsBefore = [period.previous.from, period.previous.to, stores, ...filters];
  const [now, before, days, methods, products, fewest, categories, branches, drivers, low, shops, options] = await Promise.all([
    totals(q, args),
    totals(q, argsBefore),
    timeline(q, args, period),
    byMethod(q, args),
    productSales(q, args),
    fewestSold(q, args),
    categorySales(q, args),
    branchTotals(q, args),
    driverTotals(q, args),
    lowStock(q, stores, query.branch ?? null),
    opts.shops ? shopTotals(q, args) : Promise.resolve(null),
    choices(q, scope),
  ]);
  const cards = Object.fromEntries(SHOP_REPORT_MEASURES.map((m) => [m, { now: now.measures[m], before: before.measures[m] }])) as Record<ShopReportMeasure, { now: number; before: number }>;
  return {
    period,
    filters: { store: query.store ?? null, branch: query.branch ?? null, method: query.method ?? null, driver: query.driver ?? null },
    options,
    cards,
    orders: now.orders,
    returns: now.returns,
    cleany: now.cleany,
    timeline: days,
    byMethod: methods,
    /** Card payments: shown once they're on */
    cardNote: methods.length === 1 ? CARD_NOTE : null,
    products: {
      top: opts.full ? products : products.slice(0, 20),
      fewest,
      returned: products.filter((p) => p.returnedQty > 0).sort((a, b) => b.returnedQty - a.returnedQty || b.returnedValue - a.returnedValue).slice(0, 10),
      count: products.length,
    },
    categories,
    branches,
    drivers,
    lowStock: low,
    shops,
    definitions: SHOP_REPORT_MEASURES.map((m) => ({ key: m, ...SHOP_REPORT_DEFINITIONS[m] })),
  };
}
export type ShopReport = Awaited<ReturnType<typeof buildShopReport>>;

/**
 * The shop's numbers on the company's home (Cleany Mart: the shop's overview), counted as in the report: today and this
 * month so far, each against the period before of the same length (yesterday; the same number of days before the
 * month), and each day of the last 30 days (orders placed and delivered, sales, refunds).
 */
export async function shopReportNumbers(q: Queryable, scope: ShopReportScope, today: string) {
  const day = reportPeriod({ from: today, to: today });
  const month = reportPeriod({ to: today });
  const last30 = reportPeriod({ from: addDays(today, -29), to: today });
  const args = (from: string, to: string) => [from, to, scope.stores, null, null, null];
  const [dayNow, dayBefore, monthNow, monthBefore, days] = await Promise.all([
    totals(q, args(day.from, day.to)),
    totals(q, args(day.previous.from, day.previous.to)),
    totals(q, args(month.from, month.to)),
    totals(q, args(month.previous.from, month.previous.to)),
    timeline(q, args(last30.from, last30.to), last30),
  ]);
  const cards = (now: typeof dayNow, before: typeof dayNow) =>
    Object.fromEntries(SHOP_REPORT_MEASURES.map((m) => [m, { now: now.measures[m], before: before.measures[m] }])) as Record<ShopReportMeasure, { now: number; before: number }>;
  const part = (p: typeof day, now: typeof dayNow, before: typeof dayNow) => ({ from: p.from, to: p.to, previous: p.previous, cards: cards(now, before) });
  return {
    today: part(day, dayNow, dayBefore),
    month: part(month, monthNow, monthBefore),
    /** The last 30 days, by day */
    days,
    definitions: SHOP_REPORT_MEASURES.map((m) => ({ key: m, ...SHOP_REPORT_DEFINITIONS[m] })),
  };
}

// ---------------------------------------------------------------- every order

interface OrderRow {
  id: string;
  ref: string;
  created_at: Date;
  delivered_at: Date | null;
  cancelled_at: Date | null;
  status: string;
  store_key: string;
  store_en: string;
  store_ar: string;
  branch_en: string | null;
  branch_ar: string | null;
  driver: string | null;
  driver_ar: string | null;
  pay_method: ReportMethod;
  payment_status: string;
  items: string;
  subtotal: string;
  fee: string;
  total: string;
  discount: string;
  cleany_fee: string;
  refunded: string;
}

/** The orders placed or delivered in the period (newest first), each with its money: GET /shop/reports/orders and the files */
export async function shopReportOrders(q: Queryable, query: ShopReportQuery & { status?: ReportStatusGroup }, scope: ShopReportScope, limit: number, offset = 0) {
  const period = reportPeriod(query);
  const stores = await storesOf(q, query.store, scope);
  const args = [period.from, period.to, stores, query.branch ?? null, query.method ?? null, query.driver ?? null, query.status ? statusesOf(query.status) : null];
  const where = `(${within("o.created_at")} OR ${within("o.delivered_at")}) AND ${ORDER_FILTERS()} AND ($7::text[] IS NULL OR o.status = ANY($7::text[]))`;
  const [items, count] = await Promise.all([
    rows<OrderRow>(
      q,
      `SELECT o.id, o.ref, o.created_at, o.delivered_at, o.cancelled_at, o.status, o.store_key, st.name_en AS store_en, st.name_ar AS store_ar,
              b.name_en AS branch_en, b.name_ar AS branch_ar, s.name AS driver, s.name_ar AS driver_ar, o.pay_method, o.payment_status,
              (SELECT COALESCE(sum(i.qty), 0) FROM shop_order_items i WHERE i.order_id = o.id) AS items, o.subtotal, o.fee, o.total,
              (SELECT COALESCE(sum(CASE WHEN i.list_price > i.price THEN (i.list_price - i.price) * i.qty ELSE 0 END + i.free_qty * i.price), 0)
                 FROM shop_order_items i WHERE i.order_id = o.id) AS discount,
              (SELECT COALESCE(-sum(t.amount), 0) FROM wallet_tx t WHERE t.shop_order_id = o.id AND t.status = 'successful' AND t.kind IN ('order_fee', 'refund')) AS cleany_fee,
              (SELECT COALESCE(sum(r.refund_amount), 0) FROM shop_returns r WHERE r.order_id = o.id AND r.status = 'refunded') AS refunded
         FROM shop_orders o JOIN shop_stores st ON st.key = o.store_key
         LEFT JOIN shop_branches b ON b.id = o.branch_id LEFT JOIN company_staff s ON s.id = o.staff_id
        WHERE ${where}
        ORDER BY o.created_at DESC
        LIMIT $8 OFFSET $9`,
      [...args, limit, offset],
    ),
    rows<{ n: string }>(q, `SELECT count(*) AS n FROM shop_orders o WHERE ${where}`, args),
  ]);
  return {
    total: int(count[0]?.n),
    items: items.map((o) => ({
      id: o.id,
      ref: o.ref,
      placedAt: iso(o.created_at),
      deliveredAt: iso(o.delivered_at),
      cancelledAt: iso(o.cancelled_at),
      status: o.status,
      group: reportStatusGroup(o.status),
      store: { key: o.store_key, nameEn: o.store_en, nameAr: o.store_ar || null },
      branch: o.branch_en ? { nameEn: o.branch_en, nameAr: o.branch_ar || null } : null,
      driver: o.driver ? { name: o.driver, nameAr: o.driver_ar || null } : null,
      payMethod: o.pay_method,
      paymentStatus: o.payment_status,
      items: int(o.items),
      subtotal: num(o.subtotal),
      discount: num(o.discount),
      deliveryFee: num(o.fee),
      total: num(o.total),
      cleanyFee: num(o.cleany_fee),
      refunded: num(o.refunded),
    })),
  };
}
export type ShopReportOrder = Awaited<ReturnType<typeof shopReportOrders>>["items"][number];

/** The returns refunded in the period (the Excel's Returns sheet) */
export async function shopReportReturns(q: Queryable, query: ShopReportQuery, scope: ShopReportScope) {
  const period = reportPeriod(query);
  const stores = await storesOf(q, query.store, scope);
  const got = await rows<{ ref: string; order_ref: string; refunded_at: Date; reason: string; store_key: string; items_amount: string; fee_amount: string; refund_amount: string; whole: boolean; items: string }>(
    q,
    `SELECT r.ref, o.ref AS order_ref, r.refunded_at, r.reason, o.store_key, r.items_amount, r.fee_amount, r.refund_amount,
            ${WHOLE} AS whole,
            (SELECT COALESCE(sum(ri.qty), 0) FROM shop_return_items ri WHERE ri.return_id = r.id) AS items
       FROM shop_returns r JOIN shop_orders o ON o.id = r.order_id
      WHERE r.status = 'refunded' AND ${within("r.refunded_at")} AND ${ORDER_FILTERS()}
      ORDER BY r.refunded_at DESC
      LIMIT ${REPORT_FILE_MAX_ORDERS}`,
    [period.from, period.to, stores, query.branch ?? null, query.method ?? null, query.driver ?? null],
  );
  return got.map((r) => ({
    ref: r.ref,
    order: r.order_ref,
    refundedAt: iso(r.refunded_at),
    reason: r.reason,
    store: r.store_key,
    items: int(r.items),
    products: num(r.items_amount),
    deliveryFee: num(r.fee_amount),
    refund: num(r.refund_amount),
    whole: r.whole,
  }));
}

/** A file's name: cleany-shop-report-<shop (all: every shop)>-<from>-to-<to>.<ext> */
export const shopReportFilename = (report: Pick<ShopReport, "period" | "filters" | "options">, ext: "xlsx" | "pdf") => {
  const shop = report.filters.store ?? (report.options.stores.length === 1 ? report.options.stores[0].key : "all");
  return `cleany-shop-report-${shop}-${report.period.from}-to-${report.period.to}.${ext}`;
};

