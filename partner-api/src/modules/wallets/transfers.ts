import { z } from "zod";
import { roleCan } from "@cleany/rules/company-roles";
import { companyNotice, depositProblem, MAX_DEPOSIT, type WalletSettings } from "@cleany/rules/partners";
import type { PartnerStatus } from "@cleany/rules/statuses";
import { queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { route } from "@/middleware/route";
import type { AuthUser } from "@/modules/auth/auth.types";
import { addEvent } from "@/modules/partner/events";
import { ATTACHMENT_COLUMNS, formFile, presentFile, readForm, savePrivateFile, type AttachmentRow } from "@/modules/partner/files";
import { emailTeam, later, noticeCompany } from "@/modules/partner/notify";
import { toIso } from "@/utils/validation";

// Adding funds by bank transfer (the Team app's "Add funds"; Getting started and the Wallet in the dashboard): the
// company transfers money to Cleany's bank account, then sends the amount, the bank's reference and a photo or PDF
// of the slip. It waits (pending) until someone at Cleany confirms it against the bank account, and then lands in
// the main wallet (or is rejected with a reason). The owner sends transfers; managers see them. Card and online
// payments need a payment gateway, which isn't connected yet.

type Settings = WalletSettings & { lowBalance: number };

export async function walletSettings(q?: Queryable): Promise<Settings> {
  const row = await queryOne<{ value: Record<string, unknown> }>(`SELECT value FROM platform_settings WHERE key = 'wallet'`, [], q);
  const v = row?.value ?? {};
  const bank = (v.bank ?? {}) as Record<string, string>;
  return {
    activationAmount: Number(v.activation_amount ?? 500),
    minDeposit: Number(v.min_deposit ?? 100),
    maxPendingTransfers: Number(v.max_pending_transfers ?? 3),
    lowBalance: Number(v.low_balance ?? 100),
    methods: Array.isArray(v.methods) ? (v.methods as string[]) : ["bank_transfer"],
    bank: { bank: bank.bank ?? "", name: bank.name ?? "", iban: bank.iban ?? "", swift: bank.swift ?? "" },
  };
}

/** Transfers are open once the application is approved (the activation amount is the step after the agreement) */
const OPEN_FROM: PartnerStatus[] = [
  "approved",
  "contract_sent",
  "contract_submitted",
  "contract_review",
  "corrections_required",
  "contract_verified",
  "profile_creation",
  "profile_review",
  "active",
];

interface TransferRow {
  id: string;
  ref: string;
  amount: string;
  status: "pending" | "successful" | "failed" | "refunded";
  reference: string | null;
  note: string | null;
  reason: string | null;
  created_at: Date;
  decided_at: Date | null;
}

async function companyState(user: AuthUser, q?: Queryable) {
  const c = await queryOne<{ kind: string; partner_status: PartnerStatus; account_status: string }>(
    `SELECT kind, partner_status, account_status FROM companies WHERE id = $1`,
    [user.companyId],
    q,
  );
  const pending = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM wallet_tx WHERE company_id = $1 AND kind = 'deposit' AND status = 'pending'`, [user.companyId], q);
  return { c: c!, pending: pending?.n ?? 0 };
}

/** Why the company can't send a transfer now, or null */
function cantSend(user: AuthUser, c: { kind: string; partner_status: PartnerStatus; account_status: string }, pending: number, s: Settings) {
  if (c.kind === "cleany") return "WALLET_NOT_NEEDED" as const;
  if (!OPEN_FROM.includes(c.partner_status)) return "DEPOSITS_NOT_YET" as const;
  if (c.account_status === "suspended") return "COMPANY_SUSPENDED" as const;
  if (!s.methods.includes("bank_transfer")) return "METHOD_UNAVAILABLE" as const;
  if (pending >= s.maxPendingTransfers) return "TOO_MANY_PENDING" as const;
  if (!roleCan(user.role, "money")) return "NOT_ALLOWED" as const;
  return null;
}

async function loadTransfers(user: AuthUser) {
  const settings = await walletSettings();
  const { c, pending } = await companyState(user);
  const rows = await queryRows<TransferRow>(
    `SELECT id, ref, amount, status, reference, note, reason, created_at, decided_at FROM wallet_tx
      WHERE company_id = $1 AND kind = 'deposit' ORDER BY created_at DESC LIMIT 50`,
    [user.companyId],
  );
  const slips = rows.length
    ? await queryRows<AttachmentRow>(
        `SELECT ${ATTACHMENT_COLUMNS} FROM attachments WHERE owner_type = 'wallet_tx' AND purpose = 'proof' AND status = 'active' AND owner_id = ANY($1::uuid[])`,
        [rows.map((r) => r.id)],
      )
    : [];
  const reason = cantSend(user, c, pending, settings);
  return {
    settings: {
      activationAmount: settings.activationAmount,
      minDeposit: settings.minDeposit,
      maxDeposit: MAX_DEPOSIT,
      maxPending: settings.maxPendingTransfers,
      methods: settings.methods,
      /** Cleany's bank account for the transfers */
      bank: settings.bank,
    },
    canSend: reason === null,
    /** Why not: DEPOSITS_NOT_YET (before the application is approved) · COMPANY_SUSPENDED · TOO_MANY_PENDING · NOT_ALLOWED (a role without the wallet's money)… */
    cantSend: reason,
    pending,
    transfers: rows.map((r) => {
      const slip = slips.find((s) => s.owner_id === r.id);
      return {
        id: r.id,
        ref: r.ref,
        amount: Number(r.amount),
        /** pending (Cleany checks it) · successful (in the wallet) · failed (rejected: `reason` says why) · refunded */
        status: r.status,
        reference: r.reference,
        note: r.note,
        reason: r.reason,
        createdAt: toIso(r.created_at),
        decidedAt: toIso(r.decided_at),
        /** The slip (GET /api/v1/files/:id) */
        slip: slip ? presentFile(slip) : null,
      };
    }),
  };
}

// GET /api/v1/wallets/transfers -> { settings: { activationAmount, minDeposit, maxDeposit, maxPending, methods, bank }, canSend, cantSend, pending, transfers }
export const listRoute = route(async ({ user }) => ok(await loadTransfers(user)));

const transferBody = z.object({
  amount: z.coerce.number().positive("Enter the amount").max(MAX_DEPOSIT),
  reference: z.string().trim().max(100).default(""),
  note: z.string().trim().max(500).default(""),
});

const PROBLEMS = {
  AMOUNT_INVALID: "Enter the amount in riyals, to two decimals at most",
  BELOW_MINIMUM: "That's below the smallest amount you can add",
  ABOVE_MAXIMUM: "That's more than one transfer can add",
  TOO_MANY_PENDING: "Wait until Cleany has checked your transfers before sending another",
} as const;

// POST /api/v1/wallets/transfers (the owner; multipart: amount, reference, note?, slip: a photo or PDF of the transfer)
//   -> 201 { transfer, transfers… }: pending until Cleany confirms it. The bank's reference or the slip is required.
export const createRoute = route(
  async ({ req, user }) => {
    const form = await readForm(req);
    const parsed = transferBody.safeParse({ amount: form.get("amount") ?? undefined, reference: form.get("reference") ?? undefined, note: form.get("note") ?? undefined });
    if (!parsed.success) throw parsed.error;
    const input = parsed.data;
    const slipFile = form.get("slip") instanceof File && (form.get("slip") as File).size > 0 ? formFile(form, "slip") : null;
    if (!input.reference && !slipFile) throw new AppError("REFERENCE_REQUIRED", "Enter the bank's reference or attach the slip");
    const slip = slipFile ? { name: slipFile.name, body: Buffer.from(await slipFile.arrayBuffer()) } : null;

    const out = await withTransaction(async (tx) => {
      await tx.query(`SELECT id FROM companies WHERE id = $1 FOR UPDATE`, [user.companyId]);
      const settings = await walletSettings(tx);
      const { c, pending } = await companyState(user, tx);
      const reason = cantSend(user, c, pending, settings);
      if (reason === "TOO_MANY_PENDING") throw new AppError(reason, PROBLEMS.TOO_MANY_PENDING);
      if (reason === "DEPOSITS_NOT_YET") throw new AppError(reason, "You can add funds once your application is approved");
      if (reason === "COMPANY_SUSPENDED") throw new AppError(reason, "Your company account is suspended: contact Cleany");
      if (reason === "METHOD_UNAVAILABLE") throw new AppError(reason, "Bank transfers aren't available right now");
      if (reason) throw new AppError(reason, "You can't add funds");
      const problem = depositProblem(input.amount, settings, pending);
      if (problem) throw new AppError(problem, PROBLEMS[problem]);
      const tx1 = await queryOne<{ id: string; ref: string }>(
        `INSERT INTO wallet_tx (company_id, ref, kind, method, amount, status, reference, note, created_by_type, created_by)
         VALUES ($1, 'TX-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('wallet_tx_ref_seq')::text, 5, '0'),
                 'deposit', 'bank_transfer', $2, 'pending', $3, $4, 'company_user', $5)
         RETURNING id, ref`,
        [user.companyId, input.amount, input.reference || null, input.note || null, user.id],
        tx,
      );
      if (slip) {
        await savePrivateFile(tx, slip, { ownerType: "wallet_tx", ownerId: tx1!.id, purpose: "proof", originalName: slip.name, user }, `companies/${user.companyId}/transfers`);
      }
      await addEvent(tx, user, { companyId: user.companyId, kind: "deposit_sent", data: { transferId: tx1!.id, ref: tx1!.ref, amount: input.amount } });
      const email = await noticeCompany(tx, user.companyId, companyNotice("transfer_received", { amount: input.amount, reference: input.reference || tx1!.ref }), { ref: tx1!.ref });
      const company = await queryOne<{ id: string; ref: string; name_en: string; legal_name: string }>(`SELECT id, ref, name_en, legal_name FROM companies WHERE id = $1`, [user.companyId], tx);
      return { transfer: tx1!, email, company: company! };
    });
    later(out.email, () =>
      emailTeam("deposit_sent", { companyId: out.company.id, company: out.company.name_en || out.company.legal_name, ref: out.company.ref, amount: input.amount, reference: input.reference || out.transfer.ref }),
    );
    const view = await loadTransfers(user);
    return created({ transfer: view.transfers.find((t) => t.id === out.transfer.id), ...view });
  },
  // Mart step 5: the wallet's money is the owner's and the accounts role's (middleware/areas.ts: money)
  {},
);
