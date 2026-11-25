import { PROMOTION_PERIODS, readPromotionPrices, type PromotionLevel, type PromotionPeriod } from "@cleany/rules/listing";
import { AppError } from "./errors";
import type { Queryable } from "./db";
import { TX_REF } from "./shop";

// Paid promotion (25 November 2026): a company buys Featured or Premium for a week or a month, paid from its main wallet,
// and shows above the others in the app (its company and its services) until it ends, by itself (@cleany/rules/listing
// listingSql: nothing to switch off). A new one of the same level starts when the last one ends. Cleany's team sets the
// prices (platform_settings 'promotions'), gives one for free, or cancels one (a paid one not started yet is refunded).

interface PromotionRow {
  id: string;
  ref: string;
  company_id: string;
  level: PromotionLevel;
  period: "week" | "month" | "days";
  days: number;
  starts_at: Date;
  ends_at: Date;
  price: string;
  source: "purchase" | "cleany";
  note: string;
  created_at: Date;
  cancelled_at: Date | null;
  cancel_reason: string | null;
}

const COLUMNS = `id, ref, company_id, level, period, days, starts_at, ends_at, price, source, note, created_at, cancelled_at, cancel_reason`;

/** The prices Cleany's team set (QAR; the defaults until then) */
export async function promotionPrices(q: Queryable) {
  const { rows } = await q.query<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'promotions'`);
  return readPromotionPrices(rows[0]?.value);
}

export function presentPromotion(r: PromotionRow, now = new Date()) {
  const status = r.cancelled_at ? "cancelled" : r.ends_at <= now ? "ended" : r.starts_at <= now ? "running" : "upcoming";
  return {
    id: r.id,
    ref: r.ref,
    level: r.level,
    /** week · month (bought) · days (given by Cleany's team) */
    period: r.period,
    days: r.days,
    startsAt: r.starts_at.toISOString(),
    endsAt: r.ends_at.toISOString(),
    /** What the wallet paid (0: given by Cleany's team) */
    price: Number(r.price),
    /** purchase (the company bought it) · cleany (given by Cleany's team) */
    source: r.source,
    note: r.note,
    /** upcoming · running · ended · cancelled */
    status: status as "upcoming" | "running" | "ended" | "cancelled",
    createdAt: r.created_at.toISOString(),
    cancelledAt: r.cancelled_at ? r.cancelled_at.toISOString() : null,
    cancelReason: r.cancel_reason,
  };
}

/**
 * A company's promotion page: the listing the app shows now (the higher of Cleany's own setting and a promotion
 * running), the prices, the promotions running or to come, and the last ones (up to 50)
 */
export async function companyPromotions(q: Queryable, companyId: string) {
  const [company, list, prices, main] = await Promise.all([
    q.query<{ kind: string; listing: string; shown: string }>(
      `SELECT c.kind, c.listing,
              (CASE WHEN c.listing = 'premium' OR EXISTS (SELECT 1 FROM company_promotions p WHERE p.company_id = c.id AND p.level = 'premium' AND p.cancelled_at IS NULL AND p.starts_at <= now() AND p.ends_at > now()) THEN 'premium'
                    WHEN c.listing = 'featured' OR EXISTS (SELECT 1 FROM company_promotions p WHERE p.company_id = c.id AND p.level = 'featured' AND p.cancelled_at IS NULL AND p.starts_at <= now() AND p.ends_at > now()) THEN 'featured'
                    ELSE 'standard' END) AS shown
         FROM companies c WHERE c.id = $1 AND c.deleted_at IS NULL`,
      [companyId],
    ),
    q.query<PromotionRow>(`SELECT ${COLUMNS} FROM company_promotions WHERE company_id = $1 ORDER BY starts_at DESC, created_at DESC LIMIT 50`, [companyId]),
    promotionPrices(q),
    q.query<{ balance: string }>(`SELECT balance FROM company_wallets WHERE company_id = $1 AND category_key IS NULL`, [companyId]),
  ]);
  const c = company.rows[0];
  if (!c) throw new AppError("COMPANY_NOT_FOUND", "This company doesn't exist");
  const all = list.rows.map((r) => presentPromotion(r));
  return {
    /** The listing customers see now: standard · featured · premium */
    listing: c.shown,
    /** The one Cleany's team set by hand (it stays when a promotion ends) */
    cleanyListing: c.listing,
    prices,
    periods: PROMOTION_PERIODS,
    /** The main wallet's balance: what a promotion is paid from */
    wallet: Number(main.rows[0]?.balance ?? 0),
    /** Only a partner company buys one (Cleany's own company: its listing is Cleany's team's to set) */
    canBuy: c.kind === "partner",
    current: all.filter((p) => p.status === "running" || p.status === "upcoming").reverse(),
    past: all.filter((p) => p.status === "ended" || p.status === "cancelled"),
  };
}

/** When a new one of this level starts: when the last one of the same level ends, or now */
async function nextStart(q: Queryable, companyId: string, level: PromotionLevel) {
  const { rows } = await q.query<{ at: Date | null }>(
    `SELECT max(ends_at) AS at FROM company_promotions WHERE company_id = $1 AND level = $2 AND cancelled_at IS NULL AND ends_at > now()`,
    [companyId, level],
  );
  return rows[0]?.at ?? new Date();
}

const newRef = async (q: Queryable) =>
  (await q.query<{ ref: string }>(`SELECT 'PR-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('company_promotion_seq')::text, 4, '0') AS ref`)).rows[0].ref;

const LEVEL_NAME: Record<PromotionLevel, string> = { featured: "Featured", premium: "Premium" };

/**
 * The company buys one (in a transaction): its price from the main wallet (WALLET_TOO_LOW when it holds less), starting
 * now or when its last one of the same level ends · CLEANY_LISTING (Cleany's own company)
 */
export async function buyPromotion(q: Queryable, companyId: string, input: { level: PromotionLevel; period: PromotionPeriod }, userId: string) {
  // One change to the company's wallets at a time
  const company = await q.query<{ kind: string }>(`SELECT kind FROM companies WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [companyId]);
  if (!company.rows[0]) throw new AppError("COMPANY_NOT_FOUND", "This company doesn't exist");
  if (company.rows[0].kind !== "partner") throw new AppError("CLEANY_LISTING", "Cleany's own listing is set by Cleany's team");
  const price = (await promotionPrices(q))[input.level][input.period];
  const main = await q.query<{ balance: string }>(`SELECT balance FROM company_wallets WHERE company_id = $1 AND category_key IS NULL`, [companyId]);
  const balance = Number(main.rows[0]?.balance ?? 0);
  if (balance < price) throw new AppError("WALLET_TOO_LOW", `Your main wallet holds QAR ${balance.toFixed(2)}: this promotion costs QAR ${price.toFixed(2)}. Add funds first.`);
  const days = PROMOTION_PERIODS[input.period];
  const starts = await nextStart(q, companyId, input.level);
  const ref = await newRef(q);
  let txId: string | null = null;
  if (price > 0) {
    const tx = await q.query<{ id: string }>(
      `INSERT INTO wallet_tx (company_id, ref, kind, method, amount, status, note, created_by_type, created_by)
       VALUES ($1, ${TX_REF}, 'promotion', 'wallet', $2, 'successful', $3, 'company_user', $4) RETURNING id`,
      [companyId, -price, `Promotion · ${LEVEL_NAME[input.level]}, ${days} days · ${ref}`, userId],
    );
    txId = tx.rows[0].id;
  }
  const { rows } = await q.query<PromotionRow>(
    `INSERT INTO company_promotions (ref, company_id, level, period, days, starts_at, ends_at, price, source, wallet_tx_id, created_by_type, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $6::timestamptz + make_interval(days => $5), $7, $8, $9, 'company_user', $10)
     RETURNING ${COLUMNS}`,
    // Free (a price of 0 set by Cleany's team): kept as given by Cleany, nothing to pay
    [ref, companyId, input.level, input.period, days, starts, price, txId ? "purchase" : "cleany", txId, userId],
  );
  return presentPromotion(rows[0]);
}

/** Cleany's team gives one, free, from now (or after the last one of the same level) for `days` */
export async function givePromotion(q: Queryable, companyId: string, input: { level: PromotionLevel; days: number; note: string }, userId: string) {
  const company = await q.query<{ kind: string }>(`SELECT kind FROM companies WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [companyId]);
  if (!company.rows[0]) throw new AppError("COMPANY_NOT_FOUND", "This company doesn't exist");
  if (company.rows[0].kind !== "partner") throw new AppError("CLEANY_LISTING", "Set Cleany's own listing on its page instead");
  const starts = await nextStart(q, companyId, input.level);
  const { rows } = await q.query<PromotionRow>(
    `INSERT INTO company_promotions (ref, company_id, level, period, days, starts_at, ends_at, price, source, note, created_by_type, created_by)
     VALUES ($1, $2, $3, 'days', $4, $5, $5::timestamptz + make_interval(days => $4), 0, 'cleany', $6, 'admin', $7)
     RETURNING ${COLUMNS}`,
    [await newRef(q), companyId, input.level, input.days, starts, input.note, userId],
  );
  return presentPromotion(rows[0]);
}

/**
 * Cleany's team cancels one (running or to come): it stops at once. A paid one that hasn't started yet goes back to the
 * main wallet in full; once it has started, nothing is given back here (an adjustment in the wallet if Cleany decides)
 * · PROMOTION_NOT_FOUND · PROMOTION_OVER (ended or cancelled already)
 */
export async function cancelPromotion(q: Queryable, companyId: string, id: string, reason: string, userId: string) {
  await q.query(`SELECT 1 FROM companies WHERE id = $1 FOR UPDATE`, [companyId]);
  const { rows } = await q.query<PromotionRow & { wallet_tx_id: string | null }>(
    `SELECT ${COLUMNS}, wallet_tx_id FROM company_promotions WHERE id = $1 AND company_id = $2 FOR UPDATE`,
    [id, companyId],
  );
  const p = rows[0];
  if (!p) throw new AppError("PROMOTION_NOT_FOUND", "This promotion doesn't exist");
  if (p.cancelled_at || p.ends_at <= new Date()) throw new AppError("PROMOTION_OVER", "This promotion has ended already");
  const notStarted = p.starts_at > new Date();
  let refunded = 0;
  if (notStarted && p.wallet_tx_id && Number(p.price) > 0) {
    await q.query(
      `INSERT INTO wallet_tx (company_id, ref, kind, method, amount, status, refund_of, note, created_by_type, created_by)
       VALUES ($1, ${TX_REF}, 'refund', 'wallet', $2, 'successful', $3, $4, 'admin', $5)`,
      [companyId, Number(p.price), p.wallet_tx_id, `Promotion cancelled · ${p.ref}`, userId],
    );
    refunded = Number(p.price);
  }
  const done = await q.query<PromotionRow>(
    `UPDATE company_promotions SET cancelled_at = now(), cancelled_by = $2, cancel_reason = $3 WHERE id = $1 RETURNING ${COLUMNS}`,
    [id, userId, reason || null],
  );
  return { promotion: presentPromotion(done.rows[0]), refunded };
}
