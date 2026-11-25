import { z } from "zod";
import type { Queryable } from "./db";
import { AppError } from "./errors";

// A company's wallet ledger as people read it: the rows (deposits, moves between its wallets, order fees and their
// refunds, order payments, payouts, adjustments), month by month with what came in and went out, and a receipt
// for each successful row. The company reads its own (the Companies API: its Wallet page); Cleany's team reads any
// company's (the Dashboard API: Partners -> a company -> Wallet) and makes adjustments.

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
export const TX_KINDS = ["deposit", "move", "order_fee", "order_payment", "payout", "refund", "adjustment", "promotion"] as const;

export const historyQuery = z.object({
  /** YYYY-MM: one month (Qatar time) */
  month: z.preprocess(blank, z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional()),
  kind: z.preprocess(blank, z.enum(TX_KINDS).optional()),
  /** A category's wallet, or "main" */
  wallet: z.preprocess(blank, z.string().trim().max(60).optional()),
  status: z.preprocess(blank, z.enum(["pending", "successful", "failed", "refunded"]).optional()),
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(20)),
});

interface TxRow {
  id: string;
  ref: string;
  kind: string;
  method: string;
  amount: string;
  status: string;
  category_key: string | null;
  category_en: string | null;
  category_ar: string | null;
  booking_id: string | null;
  booking_ref: string | null;
  shop_order_id: string | null;
  shop_order_ref: string | null;
  order_total: string | null;
  pct: string | null;
  reference: string | null;
  note: string | null;
  reason: string | null;
  refund_of_ref: string | null;
  payable_at: Date | null;
  paid_on: string | null;
  created_by_type: string;
  created_at: Date;
  decided_at: Date | null;
}

const SELECT = `SELECT t.id, t.ref, t.kind, t.method, t.amount, t.status, t.category_key, c.name_en AS category_en, c.name_ar AS category_ar,
                       t.booking_id, b.ref AS booking_ref, t.shop_order_id, so.ref AS shop_order_ref, t.order_total, t.pct, t.reference, t.note, t.reason, o.ref AS refund_of_ref,
                       t.payable_at, to_char(t.paid_on, 'YYYY-MM-DD') AS paid_on, t.created_by_type, t.created_at, t.decided_at
                  FROM wallet_tx t
                  LEFT JOIN service_categories c ON c.key = t.category_key
                  LEFT JOIN bookings b ON b.id = t.booking_id
                  LEFT JOIN shop_orders so ON so.id = t.shop_order_id
                  LEFT JOIN wallet_tx o ON o.id = t.refund_of`;

const present = (r: TxRow) => ({
  id: r.id,
  ref: r.ref,
  kind: r.kind,
  method: r.method,
  amount: Number(r.amount),
  status: r.status,
  /** null: the main wallet */
  wallet: r.category_key ? { key: r.category_key, nameEn: r.category_en, nameAr: r.category_ar } : null,
  booking: r.booking_id ? { id: r.booking_id, ref: r.booking_ref, total: r.order_total === null ? null : Number(r.order_total), pct: r.pct === null ? null : Number(r.pct) } : null,
  /** A shop order's fee (C170): the order, its products' total and the share */
  shopOrder: r.shop_order_id ? { id: r.shop_order_id, ref: r.shop_order_ref, total: r.order_total === null ? null : Number(r.order_total), pct: r.pct === null ? null : Number(r.pct) } : null,
  reference: r.reference,
  note: r.note,
  reason: r.reason,
  refundOf: r.refund_of_ref,
  /** A shop's card sale (Mart delivery 8): when Cleany can pay it out (null: other rows) */
  payableAt: r.payable_at?.toISOString() ?? null,
  /** A payout (Mart delivery 8): the day Cleany's bank transfer was made */
  paidOn: r.paid_on,
  by: r.created_by_type,
  createdAt: r.created_at.toISOString(),
  decidedAt: r.decided_at?.toISOString() ?? null,
  /** A receipt can be printed */
  receipt: r.status === "successful",
});

const MONTH = `to_char(t.created_at AT TIME ZONE 'Asia/Qatar', 'YYYY-MM')`;

/** One page of the company's ledger (newest first), with each month's money in and out (successful rows; moves are inside the wallet) */
export async function walletHistory(q: Queryable, companyId: string, query: z.infer<typeof historyQuery>) {
  const where = `t.company_id = $1 AND ($2::text IS NULL OR ${MONTH} = $2) AND ($3::text IS NULL OR t.kind = $3)
     AND ($4::text IS NULL OR ($4 = 'main' AND t.category_key IS NULL) OR t.category_key = $4) AND ($5::text IS NULL OR t.status = $5)`;
  const values = [companyId, query.month ?? null, query.kind ?? null, query.wallet ?? null, query.status ?? null];
  const [rows, count, months] = await Promise.all([
    q.query<TxRow>(`${SELECT} WHERE ${where} ORDER BY t.created_at DESC, t.ref DESC LIMIT $6 OFFSET $7`, [...values, query.pageSize, (query.page - 1) * query.pageSize]),
    q.query<{ n: string }>(`SELECT count(*) AS n FROM wallet_tx t WHERE ${where}`, values),
    q.query<{ month: string; money_in: string; money_out: string; n: string }>(
      `SELECT ${MONTH} AS month,
              COALESCE(sum(t.amount) FILTER (WHERE t.amount > 0 AND t.kind <> 'move'), 0) AS money_in,
              COALESCE(-sum(t.amount) FILTER (WHERE t.amount < 0 AND t.kind <> 'move'), 0) AS money_out,
              count(*) AS n
         FROM wallet_tx t WHERE t.company_id = $1 AND t.status IN ('successful', 'refunded')
        GROUP BY 1 ORDER BY 1 DESC LIMIT 24`,
      [companyId],
    ),
  ]);
  const total = Number(count.rows[0]?.n ?? 0);
  return {
    months: months.rows.map((m) => ({ month: m.month, in: Number(m.money_in), out: Number(m.money_out), count: Number(m.n) })),
    items: rows.rows.map(present),
    total,
    page: query.page,
    pageSize: query.pageSize,
    pages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

/** One successful row as its receipt shows it, with the company */
export async function walletReceipt(q: Queryable, companyId: string, txId: string) {
  const r = /^[0-9a-f-]{36}$/i.test(txId) ? (await q.query<TxRow>(`${SELECT} WHERE t.id = $1 AND t.company_id = $2`, [txId, companyId])).rows[0] : null;
  if (!r) throw new AppError("TX_NOT_FOUND", "This transaction doesn't exist");
  if (r.status !== "successful") throw new AppError("NO_RECEIPT", "Only a successful transaction has a receipt");
  const c = (
    await q.query<{ name_en: string; name_ar: string; cr_number: string | null; ref: string }>(
      `SELECT COALESCE(NULLIF(name_en, ''), legal_name) AS name_en, name_ar, cr_number, ref FROM companies WHERE id = $1`,
      [companyId],
    )
  ).rows[0];
  return { tx: present(r), company: { nameEn: c.name_en, nameAr: c.name_ar || c.name_en, crNumber: c.cr_number, ref: c.ref } };
}

const LABEL: Record<string, [string, string]> = {
  deposit: ["Funds added", "إضافة رصيد"],
  move: ["Moved between wallets", "تحويل بين المحافظ"],
  order_fee: ["Order fee", "رسوم الطلب"],
  order_payment: ["Order payment", "دفعة طلب"],
  payout: ["Payout", "صرف"],
  refund: ["Refund", "استرداد"],
  adjustment: ["Adjustment", "تسوية"],
};
const METHOD: Record<string, [string, string]> = {
  bank_transfer: ["Bank transfer", "تحويل بنكي"],
  card: ["Card", "بطاقة"],
  online: ["Online", "عبر الإنترنت"],
  wallet: ["Wallet", "المحفظة"],
  admin: ["By Cleany", "من كليني"],
};

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** The printable receipt (English with Arabic beside it): print or save as PDF from the browser */
export function walletReceiptHtml(r: Awaited<ReturnType<typeof walletReceipt>>) {
  const t = r.tx;
  const money = (v: number) => `QAR ${Math.abs(v).toFixed(2)}`;
  const date = new Date(t.decidedAt ?? t.createdAt).toLocaleString("en-GB", { timeZone: "Asia/Qatar", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  const [en, ar] = LABEL[t.kind] ?? [t.kind, t.kind];
  const [men, mar] = METHOD[t.method] ?? [t.method, t.method];
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Qatar", day: "numeric", month: "short", year: "numeric" });
  const row = (label: string, labelAr: string, value: string) => `<tr><td>${esc(label)} <span class="ar">${esc(labelAr)}</span></td><td class="v">${esc(value)}</td></tr>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Receipt ${esc(t.ref)} · Cleany</title>
<style>
  body { margin: 0; background: #f6f4ef; color: #1c2233; font: 14px/1.5 Arial, "Noto Sans Arabic", sans-serif; }
  main { max-width: 640px; margin: 24px auto; background: #fff; border: 1px solid #e5e7eb; border-radius: 14px; padding: 28px; }
  header { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid #b08d57; padding-bottom: 14px; margin-bottom: 14px; }
  h1 { margin: 0; font-size: 22px; } .ar { color: #6b7280; font-size: 12.5px; } .muted { color: #6b7280; }
  table { width: 100%; border-collapse: collapse; } td { padding: 8px 0; border-bottom: 1px solid #e5e7eb; vertical-align: top; } .v { text-align: right; }
  .amount td { font-weight: 700; font-size: 17px; border-bottom: 2px solid #1c2233; }
  footer { margin-top: 18px; font-size: 12px; color: #6b7280; }
  @media print { body { background: #fff; } main { border: 0; margin: 0; } }
  @media (max-width: 520px) { main { margin: 0; border-radius: 0; padding: 18px; } }
</style></head>
<body><main>
<header>
  <div><h1>Receipt <span class="ar">إيصال</span></h1><div class="muted">${esc(t.ref)} · ${esc(date)}</div></div>
  <div style="text-align:right"><strong>Cleany</strong><div class="muted">cleany.qa</div></div>
</header>
<table>
  ${row("Company", "الشركة", `${r.company.nameEn} (${r.company.ref})`)}
  ${r.company.crNumber ? row("CR number", "السجل التجاري", r.company.crNumber) : ""}
  ${row("Type", "النوع", `${en} · ${ar}`)}
  ${row("Method", "الطريقة", `${men} · ${mar}`)}
  ${row("Wallet", "المحفظة", t.wallet ? `${t.wallet.nameEn}` : "Main wallet")}
  ${t.booking ? row("Order", "الطلب", `${t.booking.ref}${t.booking.total !== null ? ` · QAR ${t.booking.total.toFixed(2)}${t.booking.pct !== null ? ` × ${t.booking.pct}%` : ""}` : ""}`) : ""}
  ${t.shopOrder ? row("Shop order", "طلب المتجر", `${t.shopOrder.ref}${t.shopOrder.total !== null ? ` · QAR ${t.shopOrder.total.toFixed(2)}${t.shopOrder.pct !== null ? ` × ${t.shopOrder.pct}%` : ""}` : ""}`) : ""}
  ${t.payableAt ? row("Payable from", "مستحق من", day(t.payableAt)) : ""}
  ${t.paidOn ? row("Paid on", "تاريخ الدفع", day(`${t.paidOn}T12:00:00+03:00`)) : ""}
  ${t.reference ? row("Bank reference", "مرجع البنك", t.reference) : ""}
  ${t.refundOf ? row("Refund of", "استرداد لـ", t.refundOf) : ""}
  ${t.reason ? row("Reason", "السبب", t.reason) : ""}
  ${t.note ? row("Note", "ملاحظة", t.note) : ""}
  <tr class="amount"><td>${t.amount >= 0 ? "Credited" : "Debited"} <span class="ar">${t.amount >= 0 ? "إضافة" : "خصم"}</span></td><td class="v">${t.amount >= 0 ? "+" : "−"} ${esc(money(t.amount))}</td></tr>
</table>
<footer>Cleany partner wallet · محفظة شريك كليني</footer>
</main></body></html>`;
}

export const adjustmentBody = z.object({
  /** + adds to the wallet, − takes from it */
  amount: z.number().refine((v) => v !== 0 && Math.abs(v) <= 100_000 && Math.round(v * 100) === v * 100, "A non-zero amount with at most 2 decimals"),
  /** A category's wallet, or empty for the main wallet */
  category: z.preprocess(blank, z.string().trim().max(60).optional()),
  reason: z.string().trim().min(3).max(500),
});

/** Cleany's team credits or debits a company's wallet (main or a category's), with the reason; the company is told */
export async function adjustWallet(q: Queryable, companyId: string, adminId: string, body: z.infer<typeof adjustmentBody>) {
  const c = (await q.query<{ kind: string; categories: string[] }>(`SELECT kind, categories FROM companies WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [companyId])).rows[0];
  if (!c) throw new AppError("COMPANY_NOT_FOUND", "This company doesn't exist");
  if (c.kind === "cleany") throw new AppError("NO_WALLET", "Cleany's own company has no wallet");
  if (body.category) {
    const known = await q.query(`SELECT 1 FROM service_categories WHERE key = $1`, [body.category]);
    if (!known.rows.length) throw new AppError("CATEGORY_NOT_FOUND", "This category doesn't exist");
  }
  const { rows } = await q.query<{ id: string; ref: string }>(
    `INSERT INTO wallet_tx (company_id, ref, kind, method, amount, status, category_key, reason, created_by_type, created_by, decided_by, decided_at)
     VALUES ($1, 'TX-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('wallet_tx_ref_seq')::text, 5, '0'),
             'adjustment', 'admin', $2, 'successful', $3, $4, 'admin', $5, $5, now())
     RETURNING id, ref`,
    [companyId, body.amount, body.category ?? null, body.reason, adminId],
  );
  const up = body.amount > 0;
  const amount = `QAR ${Math.abs(body.amount).toFixed(2)}`;
  await q.query(`INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, 'wallet_adjustment', $2, $3, $4, $5, $6)`, [
    companyId,
    up ? "Wallet credited" : "Wallet debited",
    up ? "إضافة إلى المحفظة" : "خصم من المحفظة",
    `${rows[0].ref}: Cleany ${up ? "added" : "took"} ${amount}. ${body.reason}`.slice(0, 1000),
    `${rows[0].ref}: ${up ? "أضافت" : "خصمت"} كليني ${amount}. ${body.reason}`.slice(0, 1000),
    JSON.stringify({ txId: rows[0].id }),
  ]);
  return rows[0];
}

/**
 * The background job: a partner's category wallet below the low-balance amount gets a notice in the company's bell,
 * once every 3 days while it stays low (its services hide when it reaches nothing)
 */
export async function lowBalanceNotices(q: Queryable) {
  const { rows } = await q.query<{ company_id: string; category_key: string; balance: string; name_en: string; name_ar: string; low: string }>(
    `WITH s AS (SELECT COALESCE((value->>'low_balance')::numeric, 100) AS low FROM platform_settings WHERE key = 'wallet')
     SELECT w.company_id, w.category_key, w.balance, c.name_en, c.name_ar, (SELECT low FROM s) AS low
       FROM company_wallets w
       JOIN companies co ON co.id = w.company_id AND co.kind = 'partner' AND co.deleted_at IS NULL AND co.partner_status = 'active' AND co.account_status = 'active'
       JOIN service_categories c ON c.key = w.category_key
      WHERE w.category_key IS NOT NULL AND w.category_key = ANY (co.categories)
        AND w.balance < COALESCE((SELECT low FROM s), 100)
        AND NOT EXISTS (SELECT 1 FROM company_notices n WHERE n.company_id = w.company_id AND n.kind = 'low_balance'
                         AND n.data->>'category' = w.category_key AND n.created_at > now() - interval '3 days')
      LIMIT 500`,
  );
  for (const r of rows) {
    const bal = `QAR ${Number(r.balance).toFixed(2)}`;
    await q.query(`INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, 'low_balance', $2, $3, $4, $5, $6)`, [
      r.company_id,
      `Low balance: ${r.name_en}`,
      `رصيد منخفض: ${r.name_ar || r.name_en}`,
      `Your ${r.name_en} wallet has ${bal}. Move money to it to keep taking orders: its services hide when it's empty.`,
      `محفظة ${r.name_ar || r.name_en} فيها ${bal}. حوّل إليها رصيدًا لتستمر في استقبال الطلبات: تختفي خدماتها عندما تفرغ.`,
      JSON.stringify({ category: r.category_key, balance: Number(r.balance) }),
    ]);
  }
  return { notified: rows.length };
}
