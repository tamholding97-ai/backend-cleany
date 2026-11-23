import { deliveryLabel, PAY_WINDOW_MINUTES } from "@cleany/rules/shop";
import type { Queryable } from "./db";
import { AppError } from "./errors";
import { cancelShopOrder, noticeShopCompany, noticeShopCustomer } from "./shop";

export { queueRefund, SHOP_SEES } from "./shop";

// Card payments for Cleany Mart's orders (delivery 8 part 1; docs/mart/README.md "Card payments"), shared by the APIs:
// a gateway connector (a payment page, a refund) and the steps around it: a payment page for an order waiting to be
// paid, a payment's result (the order goes to its shop once paid), refunds to the card (a cancelled order, a return)
// and unpaid orders cancelled after PAY_WINDOW_MINUTES. Until Cleany chooses the gateway: the stand-in connector
// (PAYMENTS=test, test servers only), whose page is the App API's own (Pay, Fail, Let it expire). PAYMENTS=off (the
// default): no card payments (ONLINE_PAYMENT_OFF).

export const PAYMENTS_MODES = ["off", "test"] as const;
export type PaymentsMode = (typeof PAYMENTS_MODES)[number];

export interface PaymentGateway {
  /** Its name, kept on each payment */
  name: string;
  /** A payment page for an order's amount (`returnUrl`: where the customer goes back to the app) */
  createPage(v: { paymentId: string; orderRef: string; amount: number; returnUrl: string | null }): Promise<{ sessionId: string; url: string }>;
  /** Gives back part or all of a payment taken: the refund's reference at the gateway */
  refund(v: { refundId: string; paymentRef: string | null; amount: number }): Promise<{ ref: string }>;
  /** Its notice of a payment's result (its webhook), checked as the gateway says: null when it isn't one */
  readNotice?(v: { headers: Headers; body: string }): Promise<{ sessionId: string; status: "paid" | "failed"; ref: string | null; failure?: string | null } | null>;
}

/** The stand-in: its page is the App API's (`pageUrl`); its refunds are done at once */
export function testGateway(pageUrl: (paymentId: string, returnUrl: string | null) => string = () => ""): PaymentGateway {
  return {
    name: "test",
    async createPage({ paymentId, returnUrl }) {
      return { sessionId: `test-${paymentId}`, url: pageUrl(paymentId, returnUrl) };
    },
    async refund({ refundId }) {
      return { ref: `test-refund-${refundId.slice(0, 8)}` };
    },
  };
}

/** The connector for the API's PAYMENTS setting (null: off) */
export const paymentsGateway = (mode: PaymentsMode, pageUrl?: (paymentId: string, returnUrl: string | null) => string): PaymentGateway | null =>
  mode === "test" ? testGateway(pageUrl) : null;

// ---------------------------------------------------------------- paying

interface OrderToPay {
  id: string;
  ref: string;
  member_id: string;
  status: string;
  payment_status: string;
  total: string;
  pay_by: Date | null;
}

/**
 * A new payment for an order waiting for its card payment (inside a transaction; the page is made after it): the
 * earlier pages stop counting. SHOP_ORDER_NOT_FOUND · NOT_PENDING (paid, or not paid by card) · PAY_EXPIRED (past
 * its 15 minutes, or cancelled)
 */
export async function newPayment(tx: Queryable, orderId: string, provider: string, memberId: string | null = null, now = new Date()) {
  const { rows } = await tx.query<OrderToPay>(
    `SELECT id, ref, member_id, status, payment_status, total, pay_by FROM shop_orders WHERE id = $1 ${memberId ? "AND member_id = $2" : ""} FOR UPDATE`,
    memberId ? [orderId, memberId] : [orderId],
  );
  const o = rows[0];
  if (!o) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  if (o.payment_status !== "pending") throw new AppError(o.payment_status === "void" ? "PAY_EXPIRED" : "NOT_PENDING", o.payment_status === "void" ? "This order wasn't paid in time and was cancelled" : "This order isn't waiting for a payment");
  if (o.status === "cancelled" || (o.pay_by && o.pay_by <= now)) throw new AppError("PAY_EXPIRED", "The time to pay for this order has passed");
  await tx.query(`UPDATE shop_payments SET status = 'cancelled' WHERE order_id = $1 AND status = 'pending'`, [o.id]);
  const { rows: made } = await tx.query<{ id: string }>(`INSERT INTO shop_payments (order_id, provider, amount) VALUES ($1, $2, $3) RETURNING id`, [o.id, provider, o.total]);
  return { id: made[0].id, orderId: o.id, ref: o.ref, amount: Number(o.total), payBy: o.pay_by };
}

/** The payment's page, once the gateway made it */
export async function savePaymentPage(q: Queryable, paymentId: string, page: { sessionId: string; url: string }) {
  await q.query(`UPDATE shop_payments SET session_id = $2, url = $3 WHERE id = $1`, [paymentId, page.sessionId, page.url]);
}

/** An order's current payment page (null: none waiting) */
export async function currentPaymentPage(q: Queryable, orderId: string) {
  const { rows } = await q.query<{ id: string; url: string | null }>(`SELECT id, url FROM shop_payments WHERE order_id = $1 AND status = 'pending' ORDER BY created_at DESC LIMIT 1`, [orderId]);
  return rows[0] ?? null;
}

/**
 * A payment's result from the gateway (inside a transaction; sent twice: as it was). Paid: the order is paid and goes
 * to its shop (the customer's "Order placed" and the shop's "New order" notices are sent now). Paid after the order
 * was cancelled (its time passed): the money goes back at once (a late_payment refund). Paid on an older page of an
 * order paid already: that payment goes back at once too (a duplicate refund). Failed: the order keeps waiting, the
 * customer can try again. `id` (ours) or the gateway's `sessionId`.
 */
export async function paymentResult(
  tx: Queryable,
  v: { id?: string; provider: string; sessionId?: string; status: "paid" | "failed"; ref?: string | null; failure?: string | null },
) {
  const { rows } = await tx.query<{ id: string; order_id: string; status: string; amount: string }>(
    v.id
      ? `SELECT id, order_id, status, amount FROM shop_payments WHERE id = $1 AND provider = $2 FOR UPDATE`
      : `SELECT id, order_id, status, amount FROM shop_payments WHERE session_id = $1 AND provider = $2 FOR UPDATE`,
    [v.id ?? v.sessionId, v.provider],
  );
  const p = rows[0];
  if (!p) throw new AppError("PAYMENT_NOT_FOUND", "This payment doesn't exist");
  if (p.status === "paid" || p.status === "failed") return { paymentId: p.id, orderId: p.order_id, status: p.status, refundId: null as string | null };
  if (v.status === "failed") {
    await tx.query(`UPDATE shop_payments SET status = 'failed', failed_at = now(), failure = $2 WHERE id = $1`, [p.id, v.failure?.slice(0, 500) ?? null]);
    return { paymentId: p.id, orderId: p.order_id, status: "failed", refundId: null as string | null };
  }
  // Another page of the order was paid already (an older page paid too): this payment goes straight back
  const { rows: paid } = await tx.query(`SELECT 1 FROM shop_payments WHERE order_id = $1 AND status = 'paid'`, [p.order_id]);
  const ref = v.ref?.slice(0, 200) ?? null;
  if (paid.length) {
    // Its notice sent twice: given back once
    const { rows: back } = await tx.query(`SELECT 1 FROM shop_refunds WHERE payment_id = $1 AND reason = 'duplicate'`, [p.id]);
    if (back.length) return { paymentId: p.id, orderId: p.order_id, status: "duplicate", refundId: null as string | null };
    await tx.query(`UPDATE shop_payments SET status = 'cancelled', provider_ref = $2 WHERE id = $1`, [p.id, ref]);
    const { rows: refund } = await tx.query<{ id: string }>(
      `INSERT INTO shop_refunds (payment_id, order_id, amount, reason) VALUES ($1, $2, $3, 'duplicate') RETURNING id`,
      [p.id, p.order_id, p.amount],
    );
    return { paymentId: p.id, orderId: p.order_id, status: "duplicate", refundId: refund[0].id };
  }
  await tx.query(`UPDATE shop_payments SET status = 'paid', paid_at = now(), provider_ref = $2 WHERE id = $1`, [p.id, ref]);
  // Its other pages stop counting
  await tx.query(`UPDATE shop_payments SET status = 'cancelled' WHERE order_id = $1 AND status = 'pending'`, [p.order_id]);
  const { rows: orders } = await tx.query<{ id: string; ref: string; member_id: string; status: string; payment_status: string; delivery_type: string; delivery_day: string; delivery_slot: string | null; booking_id: string | null; eta_min: number | null; eta_max: number | null }>(
    `SELECT id, ref, member_id, status, payment_status, delivery_type, to_char(delivery_day, 'YYYY-MM-DD') AS delivery_day, delivery_slot, booking_id, eta_min, eta_max
       FROM shop_orders WHERE id = $1 FOR UPDATE`,
    [p.order_id],
  );
  const o = orders[0];
  if (o.payment_status !== "pending" || o.status === "cancelled") {
    // Paid too late (cancelled meanwhile): the money goes straight back
    const { rows: refund } = await tx.query<{ id: string }>(
      `INSERT INTO shop_refunds (payment_id, order_id, amount, reason) VALUES ($1, $2, $3, 'late_payment') RETURNING id`,
      [p.id, o.id, p.amount],
    );
    return { paymentId: p.id, orderId: o.id, status: "paid", refundId: refund[0].id };
  }
  await tx.query(`UPDATE shop_orders SET payment_status = 'paid', paid_at = now() WHERE id = $1`, [o.id]);
  await tx.query(`INSERT INTO shop_order_events (order_id, kind, status, actor_type, actor_id) VALUES ($1, 'payment', 'paid', 'customer', $2)`, [o.id, o.member_id]);
  // Now the shop sees it, and the customer reads "Order placed"
  await noticeShopCustomer(
    tx,
    o.member_id,
    "shop_placed",
    { ref: o.ref, when: deliveryLabel(o.delivery_type, o.delivery_day, o.delivery_slot, { min: o.eta_min, max: o.eta_max }), visit: !!o.booking_id },
    o.id,
  );
  await noticeShopCompany(tx, "shop_new", { id: o.id, ref: o.ref });
  return { paymentId: p.id, orderId: o.id, status: "paid", refundId: null as string | null };
}

// ---------------------------------------------------------------- refunds to the card

/**
 * Sends refunds to the gateway (`ids`, or every one waiting: pending, or failed fewer than 10 times): done, with the
 * gateway's reference, or failed with why (tried again by the job). Never throws.
 */
export async function runRefunds(q: Queryable, gateway: PaymentGateway | null, ids: Array<string | null | undefined> | null = null) {
  if (!gateway) return { done: 0, failed: 0 };
  const wanted = ids?.filter((x): x is string => Boolean(x)) ?? null;
  if (wanted && !wanted.length) return { done: 0, failed: 0 };
  const { rows } = await q.query<{ id: string; amount: string; provider_ref: string | null; provider: string }>(
    `SELECT r.id, r.amount, p.provider_ref, p.provider FROM shop_refunds r JOIN shop_payments p ON p.id = r.payment_id
      WHERE r.status <> 'done' AND r.attempts < 10 ${wanted ? "AND r.id = ANY($1::uuid[])" : ""} ORDER BY r.created_at LIMIT 100`,
    wanted ? [wanted] : [],
  );
  let done = 0;
  let failed = 0;
  for (const r of rows) {
    if (r.provider !== gateway.name) continue;
    try {
      const res = await gateway.refund({ refundId: r.id, paymentRef: r.provider_ref, amount: Number(r.amount) });
      await q.query(`UPDATE shop_refunds SET status = 'done', provider_ref = $2, done_at = now(), attempts = attempts + 1, last_error = NULL WHERE id = $1`, [r.id, res.ref.slice(0, 200)]);
      done++;
    } catch (error) {
      await q.query(`UPDATE shop_refunds SET status = 'failed', attempts = attempts + 1, last_error = $2 WHERE id = $1`, [r.id, String((error as Error).message ?? error).slice(0, 500)]);
      failed++;
    }
  }
  return { done, failed };
}

/** An order's card payment and refunds, for its page: null when it isn't paid by card */
export async function orderCardPayment(q: Queryable, orderId: string) {
  const [{ rows: paid }, { rows: refunds }] = await Promise.all([
    q.query<{ provider: string; provider_ref: string | null; amount: string; paid_at: Date }>(
      `SELECT provider, provider_ref, amount, paid_at FROM shop_payments WHERE order_id = $1 AND status = 'paid'`,
      [orderId],
    ),
    q.query<{ id: string; amount: string; reason: string; status: string; provider_ref: string | null; return_id: string | null; created_at: Date; done_at: Date | null }>(
      `SELECT id, amount, reason, status, provider_ref, return_id, created_at, done_at FROM shop_refunds WHERE order_id = $1 ORDER BY created_at`,
      [orderId],
    ),
  ]);
  const p = paid[0];
  if (!p) return null;
  return {
    provider: p.provider,
    ref: p.provider_ref,
    amount: Number(p.amount),
    paidAt: p.paid_at.toISOString(),
    /**
     * The order's money given back to the card so far (done; not a second payment's, `duplicate`), and each refund:
     * pending · done · failed (tried again)
     */
    refunded: Math.round(refunds.filter((r) => r.status === "done" && r.reason !== "duplicate").reduce((s, r) => s + Number(r.amount), 0) * 100) / 100,
    refunds: refunds.map((r) => ({
      id: r.id,
      amount: Number(r.amount),
      reason: r.reason,
      status: r.status,
      ref: r.provider_ref,
      returnId: r.return_id,
      at: (r.done_at ?? r.created_at).toISOString(),
    })),
  };
}

// ---------------------------------------------------------------- unpaid orders

/** The deadline to pay an order placed now */
export const payBy = (now = new Date()) => new Date(now.getTime() + PAY_WINDOW_MINUTES * 60_000);

/**
 * Orders not paid in time (the job "shop-unpaid-orders", every minute; inside a transaction): cancelled, their stock
 * back, the customer told why; their shop never saw them. Returns how many.
 */
export async function cancelUnpaid(tx: Queryable, now = new Date()) {
  const { rows } = await tx.query<{ id: string; ref: string; member_id: string }>(
    // Locked (one being paid right now is skipped: it's paid, or seen at the next run)
    `SELECT id, ref, member_id FROM shop_orders WHERE payment_status = 'pending' AND pay_by <= $1 ORDER BY pay_by LIMIT 200 FOR UPDATE SKIP LOCKED`,
    [now],
  );
  for (const o of rows) {
    await cancelShopOrder(tx, o.id, { type: "system", id: null }, "Not paid by card in time");
    await tx.query(`UPDATE shop_payments SET status = 'cancelled' WHERE order_id = $1 AND status = 'pending'`, [o.id]);
    await noticeShopCustomer(tx, o.member_id, "shop_cancelled", { ref: o.ref, why: { en: `it wasn't paid within ${PAY_WINDOW_MINUTES} minutes`, ar: `لم يُدفع خلال ${PAY_WINDOW_MINUTES} دقيقة` } }, o.id);
  }
  return { cancelled: rows.length };
}

/** Orders paid by card, at once (the customer's lists): the payment's reference, the page while waiting, refunded */
export async function cardPayments(q: Queryable, orderIds: string[]) {
  const out = new Map<string, { ref: string | null; url: string | null; refunded: number }>();
  if (!orderIds.length) return out;
  const { rows } = await q.query<{ id: string; ref: string | null; url: string | null; refunded: string }>(
    `SELECT o.id,
            (SELECT p.provider_ref FROM shop_payments p WHERE p.order_id = o.id AND p.status = 'paid') AS ref,
            (SELECT p.url FROM shop_payments p WHERE p.order_id = o.id AND p.status = 'pending' ORDER BY p.created_at DESC LIMIT 1) AS url,
            (SELECT COALESCE(sum(r.amount), 0) FROM shop_refunds r WHERE r.order_id = o.id AND r.status = 'done' AND r.reason <> 'duplicate') AS refunded
       FROM shop_orders o WHERE o.id = ANY($1::uuid[]) AND o.pay_method = 'online'`,
    [orderIds],
  );
  for (const r of rows) out.set(r.id, { ref: r.ref, url: r.url, refunded: Number(r.refunded) });
  return out;
}
