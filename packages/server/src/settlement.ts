import type { Queryable } from "./db";

// Cleany Mart's card money (delivery 8, part 2). Cleany receives a card order's money; once a partner shop's card order
// is delivered, its total goes into the company's main wallet (an order payment), payable after the company's payout
// days (its terms, settlement_days) counted from delivery; the date stays on the row, so a later change of terms
// doesn't move it. A return refunded to the card comes back out of it (a refund of that payment). In the wallet's
// balance from delivery, the money can pay Cleany's order fees too. What can be paid out now: the card money past its
// date, less its returns and the payouts so far, and never more than the main wallet holds (fees paid from it stay
// paid). Cleany's own shop keeps its own money. Cleany pays the card gateway's fee: the shop gets the whole amount.

/** A wallet row's reference (TX-2026-00041), as in ./shop */
const TX_REF = `'TX-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('wallet_tx_ref_seq')::text, 5, '0')`;
const round = (v: number) => Math.round(v * 100) / 100;

/**
 * A card order just delivered (inside its transaction): a partner shop's goes into its company's main wallet, payable
 * after the company's payout days. Returns the wallet row's id (null: not a partner shop's paid card order, or done).
 */
export async function creditCardSale(tx: Queryable, orderId: string) {
  const { rows } = await tx.query<{ ref: string; total: string; company_id: string | null; kind: string | null; days: number | null }>(
    `SELECT o.ref, o.total, s.company_id, co.kind, co.settlement_days AS days
       FROM shop_orders o JOIN shop_stores s ON s.key = o.store_key LEFT JOIN companies co ON co.id = s.company_id
      WHERE o.id = $1 AND o.status = 'delivered' AND o.pay_method = 'online' AND o.payment_status = 'paid'`,
    [orderId],
  );
  const o = rows[0];
  if (!o || !o.company_id || o.kind !== "partner" || !(Number(o.total) > 0)) return null;
  const { rows: made } = await tx.query<{ id: string }>(
    `INSERT INTO wallet_tx (company_id, ref, kind, method, amount, status, shop_order_id, order_total, note, payable_at, created_by_type)
     SELECT $1, ${TX_REF}, 'order_payment', 'online', $2, 'successful', $3, $2, $4, o.delivered_at + make_interval(days => $5), 'system'
       FROM shop_orders o
      WHERE o.id = $3 AND NOT EXISTS (SELECT 1 FROM wallet_tx t WHERE t.shop_order_id = $3 AND t.kind = 'order_payment' AND t.status = 'successful')
     RETURNING id`,
    [o.company_id, Number(o.total), orderId, "Paid by card online", o.days ?? 14],
  );
  return made[0]?.id ?? null;
}

/**
 * A return of a card order refunded to the card (inside its transaction): its amount comes back out of the shop's main
 * wallet (a refund of the order's payment). null: the order's money never went to a shop's wallet.
 */
export async function debitCardReturn(tx: Queryable, v: { orderId: string; returnId: string; amount: number; note: string }) {
  if (!(v.amount > 0)) return null;
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO wallet_tx (company_id, ref, kind, method, amount, status, shop_order_id, shop_return_id, refund_of, note, created_by_type)
     SELECT p.company_id, ${TX_REF}, 'refund', 'online', $2, 'successful', p.shop_order_id, $3, p.id, $4, 'system'
       FROM wallet_tx p
      WHERE p.shop_order_id = $1 AND p.kind = 'order_payment' AND p.status = 'successful'
        AND NOT EXISTS (SELECT 1 FROM wallet_tx r WHERE r.shop_return_id = $3 AND r.refund_of = p.id AND r.status = 'successful')
     RETURNING id`,
    [v.orderId, -round(v.amount), v.returnId, v.note],
  );
  return rows[0]?.id ?? null;
}

export interface CardSettlement {
  /** What Cleany can pay out now: `due` less the payouts so far, at most the main wallet's balance */
  payableNow: number;
  /** The card money past its payout date, less its returns (before payouts) */
  due: number;
  /** The card money not payable yet, less its returns, and the next day some becomes payable */
  coming: number;
  nextAt: string | null;
  /** Paid out to the company so far */
  paidOut: number;
  /** The orders paid by card that went into the wallet */
  orders: number;
}

/**
 * A company's card money from its shop (null: none yet). Payouts are the company's (step 2b): when the cleaning
 * bookings' card payments come, their order payments join `due` here.
 */
export async function cardSettlement(q: Queryable, companyId: string, now = new Date()): Promise<CardSettlement | null> {
  const { rows } = await q.query<{ orders: number; due: string; coming: string; next_at: Date | null; paid_out: string; balance: string }>(
    `WITH pay AS (
       SELECT p.payable_at,
              p.amount + COALESCE((SELECT sum(r.amount) FROM wallet_tx r WHERE r.refund_of = p.id AND r.status = 'successful'), 0) AS net
         FROM wallet_tx p
        WHERE p.company_id = $1 AND p.kind = 'order_payment' AND p.shop_order_id IS NOT NULL AND p.status = 'successful')
     SELECT (SELECT count(*) FROM pay)::int AS orders,
            (SELECT COALESCE(sum(net), 0) FROM pay WHERE payable_at <= $2) AS due,
            (SELECT COALESCE(sum(net), 0) FROM pay WHERE payable_at > $2) AS coming,
            (SELECT min(payable_at) FROM pay WHERE payable_at > $2 AND net > 0) AS next_at,
            (SELECT COALESCE(-sum(amount), 0) FROM wallet_tx WHERE company_id = $1 AND kind = 'payout' AND status = 'successful') AS paid_out,
            (SELECT COALESCE(balance, 0) FROM company_wallets WHERE company_id = $1 AND category_key IS NULL) AS balance`,
    [companyId, now],
  );
  const r = rows[0];
  if (!r || (!r.orders && !Number(r.paid_out))) return null;
  const due = round(Number(r.due));
  const paidOut = round(Number(r.paid_out));
  return {
    payableNow: Math.max(0, round(Math.min(Number(r.balance ?? 0), due - paidOut))),
    due,
    coming: round(Number(r.coming)),
    nextAt: r.next_at?.toISOString() ?? null,
    paidOut,
    orders: r.orders,
  };
}
