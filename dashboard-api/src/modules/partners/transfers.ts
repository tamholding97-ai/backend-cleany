import { z } from "zod";
import { companyNotice, isQatarIban, isSwift, normalizeIban } from "@cleany/rules/partners";
import { audit } from "@/lib/audit";
import { queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { addEvent, later, noticeCompany } from "./common";

// Partners -> Wallets: the bank transfers companies send to add funds. Each waits (pending) until someone at Cleany
// checks it against the bank account: Confirm puts it in the company's main wallet, Reject (with the reason the
// company reads) leaves the wallet as it was. The wallet's settings (the activation amount, the smallest
// transfer, Cleany's bank details companies transfer to) are here too. The rest of the wallets (the ledger,
// adjustments, refunds, payouts) comes with the Wallets section.

interface TransferRow {
  id: string;
  ref: string;
  company_id: string;
  company_ref: string;
  company_name_en: string;
  company_name_ar: string;
  amount: string;
  status: "pending" | "successful" | "failed" | "refunded";
  reference: string | null;
  note: string | null;
  reason: string | null;
  created_at: Date;
  created_by_name: string | null;
  decided_at: Date | null;
  decided_by_name: string | null;
  slip_id: string | null;
  slip_name: string | null;
  slip_mime: string | null;
  balance_after: string | null;
}

const SELECT = `
  SELECT t.id, t.ref, t.company_id, c.ref AS company_ref, c.name_en AS company_name_en, c.name_ar AS company_name_ar, t.amount, t.status,
         t.reference, t.note, t.reason, t.created_at, cu.name AS created_by_name, t.decided_at, d.name AS decided_by_name, t.balance_after,
         a.id AS slip_id, a.original_name AS slip_name, a.mime_type AS slip_mime
    FROM wallet_tx t
    JOIN companies c ON c.id = t.company_id
    LEFT JOIN company_users cu ON t.created_by_type = 'company_user' AND cu.id = t.created_by
    LEFT JOIN users d ON d.id = t.decided_by
    LEFT JOIN attachments a ON a.owner_type = 'wallet_tx' AND a.owner_id = t.id AND a.purpose = 'proof' AND a.status = 'active'`;

const present = (r: TransferRow) => ({
  id: r.id,
  ref: r.ref,
  company: { id: r.company_id, ref: r.company_ref, nameEn: r.company_name_en, nameAr: r.company_name_ar },
  amount: Number(r.amount),
  /** pending (to check) · successful (confirmed: in the wallet) · failed (rejected) · refunded */
  status: r.status,
  /** The bank's reference the company gave */
  reference: r.reference,
  note: r.note,
  /** Why it was rejected */
  reason: r.reason,
  createdAt: r.created_at.toISOString(),
  sentBy: r.created_by_name,
  decidedAt: r.decided_at?.toISOString() ?? null,
  decidedBy: r.decided_by_name,
  /** The main wallet's balance after it was confirmed */
  balanceAfter: r.balance_after === null ? null : Number(r.balance_after),
  /** The slip (GET /api/v1/files/:id) */
  slip: r.slip_id ? { id: r.slip_id, name: r.slip_name, mimeType: r.slip_mime } : null,
});

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const listQuery = z.object({
  status: z.enum(["pending", "decided", "all"]).default("pending"),
  companyId: z.string().uuid().optional(),
  /** The transfer's or company's reference, the company's name, the bank reference */
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  /** queue (waiting first, oldest first; the default) · newest · oldest · amount (largest first) */
  sort: z.preprocess(blank, z.enum(["queue", "newest", "oldest", "amount"]).default("queue")),
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(10_000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(50)),
});
const TRANSFER_SORT = {
  queue: "CASE WHEN t.status = 'pending' THEN 0 ELSE 1 END, CASE WHEN t.status = 'pending' THEN t.created_at END, t.decided_at DESC NULLS LAST, t.created_at DESC",
  newest: "t.created_at DESC",
  oldest: "t.created_at",
  amount: "t.amount DESC, t.created_at DESC",
} as const;

// GET /api/v1/transfers?status=pending|decided|all&companyId&q&sort=queue|newest|oldest|amount&page&pageSize
//   -> { transfers, counts: { pending }, total, page, pageSize, pages }
export const listRoute = route(
  async ({ req }) => {
    const { status, companyId, q, sort, page, pageSize } = parseQuery(req, listQuery);
    const like = q ? `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const rows = await queryRows<TransferRow & { full_count: number }>(
      `${SELECT.replace("SELECT t.id,", "SELECT count(*) OVER ()::int AS full_count, t.id,")}
        WHERE t.kind = 'deposit' AND c.deleted_at IS NULL
          AND ($1 = 'all' OR ($1 = 'pending' AND t.status = 'pending') OR ($1 = 'decided' AND t.status <> 'pending'))
          AND ($2::uuid IS NULL OR t.company_id = $2::uuid)
          AND ($3::text IS NULL OR t.ref ILIKE $3 OR c.ref ILIKE $3 OR c.name_en ILIKE $3 OR c.name_ar ILIKE $3 OR t.reference ILIKE $3)
        ORDER BY ${TRANSFER_SORT[sort]}
        LIMIT $4 OFFSET $5`,
      [status, companyId ?? null, like, pageSize, (page - 1) * pageSize],
    );
    const counts = await queryOne<{ pending: number }>(
      `SELECT count(*)::int AS pending FROM wallet_tx t JOIN companies c ON c.id = t.company_id WHERE t.kind = 'deposit' AND t.status = 'pending' AND c.deleted_at IS NULL`,
      [],
    );
    const total = rows[0]?.full_count ?? 0;
    return ok({ transfers: rows.map(present), counts: { pending: counts?.pending ?? 0 }, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) });
  },
  { permission: "wallets.view" },
);

async function decide(id: string, fn: (t: TransferRow) => Promise<void>) {
  if (!z.string().uuid().safeParse(id).success) throw new AppError("TRANSFER_NOT_FOUND", "This transfer doesn't exist");
  const row = await queryOne<TransferRow>(`${SELECT} WHERE t.id = $1 AND t.kind = 'deposit'`, [id]);
  if (!row) throw new AppError("TRANSFER_NOT_FOUND", "This transfer doesn't exist");
  await fn(row);
  return present((await queryOne<TransferRow>(`${SELECT} WHERE t.id = $1`, [id]))!);
}

// POST /api/v1/transfers/:id/confirm -> { transfer }: the money reached Cleany's account; it goes into the company's main wallet
export const confirmRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    let email: (() => Promise<unknown>) | null = null;
    const transfer = await decide(params.id, async (t) => {
      email = await withTransaction(async (tx) => {
        await tx.query(`SELECT id FROM companies WHERE id = $1 FOR UPDATE`, [t.company_id]);
        const locked = await queryOne<{ status: string }>(`SELECT status FROM wallet_tx WHERE id = $1 FOR UPDATE`, [t.id], tx);
        if (locked?.status !== "pending") throw new AppError("ALREADY_DECIDED", "This transfer was already decided");
        await tx.query(`UPDATE wallet_tx SET status = 'successful', decided_by = $2, decided_at = now() WHERE id = $1`, [t.id, user.id]);
        // The trigger has updated the wallets: keep the main wallet's balance after it on the row
        const main = await queryOne<{ balance: string }>(`SELECT balance FROM company_wallets WHERE company_id = $1 AND category_key IS NULL`, [t.company_id], tx);
        const total = await queryOne<{ wallet_balance: string }>(`SELECT wallet_balance FROM companies WHERE id = $1`, [t.company_id], tx);
        await tx.query(`UPDATE wallet_tx SET balance_after = $2 WHERE id = $1`, [t.id, main?.balance ?? 0]);
        await addEvent(tx, user, { companyId: t.company_id, kind: "deposit_confirmed", data: { transferId: t.id, ref: t.ref, amount: Number(t.amount) } });
        return noticeCompany(tx, t.company_id, companyNotice("funds_added", { amount: Number(t.amount), reference: t.reference || t.ref, balance: Number(total?.wallet_balance ?? 0) }), { ref: t.ref });
      });
    });
    later(email);
    await audit(req, user.id, { action: "transfer.confirm", entityType: "wallet_tx", entityId: params.id, summary: `${transfer.company.nameEn} (${transfer.company.ref}): ${transfer.ref} QAR ${transfer.amount}` });
    return ok({ transfer });
  },
  { permission: "wallets.manage" },
);

const rejectBody = z.object({ reason: z.string().trim().min(1, "Tell the company why").max(500) });

// POST /api/v1/transfers/:id/reject { reason } -> { transfer }: not found in the account (the company reads the reason)
export const rejectRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, rejectBody);
    let email: (() => Promise<unknown>) | null = null;
    const transfer = await decide(params.id, async (t) => {
      email = await withTransaction(async (tx) => {
        const locked = await queryOne<{ status: string }>(`SELECT status FROM wallet_tx WHERE id = $1 FOR UPDATE`, [t.id], tx);
        if (locked?.status !== "pending") throw new AppError("ALREADY_DECIDED", "This transfer was already decided");
        await tx.query(`UPDATE wallet_tx SET status = 'failed', reason = $2, decided_by = $3, decided_at = now() WHERE id = $1`, [t.id, body.reason, user.id]);
        await addEvent(tx, user, { companyId: t.company_id, kind: "deposit_rejected", message: body.reason, data: { transferId: t.id, ref: t.ref, amount: Number(t.amount) } });
        return noticeCompany(tx, t.company_id, companyNotice("transfer_rejected", { amount: Number(t.amount), reference: t.reference || t.ref, message: body.reason }), { ref: t.ref });
      });
    });
    later(email);
    await audit(req, user.id, { action: "transfer.reject", entityType: "wallet_tx", entityId: params.id, summary: `${transfer.company.nameEn} (${transfer.company.ref}): ${transfer.ref} (${body.reason})` });
    return ok({ transfer });
  },
  { permission: "wallets.manage" },
);

// ---------------------------------------------------------------- the wallets' settings

interface WalletValue {
  activation_amount?: number;
  min_deposit?: number;
  max_pending_transfers?: number;
  low_balance?: number;
  methods?: string[];
  bank?: { bank?: string; name?: string; iban?: string; swift?: string };
  [key: string]: unknown;
}

const presentSettings = (v: WalletValue) => ({
  /** What a new company adds before Cleany activates it */
  activationAmount: Number(v.activation_amount ?? 500),
  /** The smallest bank transfer a company can send */
  minDeposit: Number(v.min_deposit ?? 100),
  /** Transfers a company can have waiting at once */
  maxPendingTransfers: Number(v.max_pending_transfers ?? 3),
  lowBalance: Number(v.low_balance ?? 100),
  methods: v.methods ?? ["bank_transfer"],
  /** Cleany's bank account, shown to companies for their transfers */
  bank: { bank: v.bank?.bank ?? "", name: v.bank?.name ?? "", iban: v.bank?.iban ?? "", swift: v.bank?.swift ?? "" },
});

async function walletValue() {
  return (await queryOne<{ value: WalletValue }>(`SELECT value FROM platform_settings WHERE key = 'wallet'`, []))?.value ?? {};
}

// GET /api/v1/wallets/settings -> { activationAmount, minDeposit, maxPendingTransfers, lowBalance, methods, bank }
export const getSettingsRoute = route(async () => ok(presentSettings(await walletValue())), { permission: "wallets.view" });

const money = z.coerce.number().min(0).max(100_000).multipleOf(0.01);
const settingsBody = z.object({
  activationAmount: money,
  minDeposit: money.min(1),
  maxPendingTransfers: z.coerce.number().int().min(1).max(20),
  lowBalance: money,
  bank: z.object({
    bank: z.string().trim().max(100),
    name: z.string().trim().max(160),
    iban: z.string().trim().max(40),
    swift: z.string().trim().max(20),
  }),
});

// PUT /api/v1/wallets/settings { activationAmount, minDeposit, maxPendingTransfers, lowBalance, bank: { bank, name, iban, swift } }
export const saveSettingsRoute = route(
  async ({ req, user }) => {
    const body = await parseBody(req, settingsBody);
    const iban = normalizeIban(body.bank.iban);
    if (iban && !isQatarIban(iban)) throw new AppError("IBAN_INVALID", "Check the IBAN: a Qatari IBAN has 29 characters and starts with QA");
    const swift = body.bank.swift.toUpperCase();
    if (swift && !isSwift(swift)) throw new AppError("SWIFT_INVALID", "Check the SWIFT code: 8 or 11 letters and digits");
    const before = await walletValue();
    const value: WalletValue = {
      ...before,
      activation_amount: body.activationAmount,
      min_deposit: body.minDeposit,
      max_pending_transfers: body.maxPendingTransfers,
      low_balance: body.lowBalance,
      bank: { bank: body.bank.bank, name: body.bank.name, iban, swift },
    };
    await queryOne(
      `INSERT INTO platform_settings (key, value, updated_by) VALUES ('wallet', $1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by`,
      [JSON.stringify(value), user.id],
    );
    const a = presentSettings(before);
    const b = presentSettings(value);
    const changes = Object.fromEntries(
      (Object.keys(b) as Array<keyof typeof b>).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => [k, [a[k], b[k]] as [unknown, unknown]]),
    );
    await audit(req, user.id, { action: "wallet_settings.update", entityType: "settings", entityId: null, summary: "Wallet settings", changes: Object.keys(changes).length ? changes : null });
    return ok(b);
  },
  { permission: "wallets.manage" },
);
