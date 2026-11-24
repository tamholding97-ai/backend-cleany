import { randomUUID } from "node:crypto";
import { z } from "zod";
import { roleCan } from "@cleany/rules/company-roles";
import { categoryOpen } from "@cleany/rules/catalog";
import { cardSettlement } from "@cleany/server/settlement";
import { db, queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import type { AuthUser } from "@/modules/auth/auth.types";

// The company's wallets: the main wallet, where money arrives (bank transfers Cleany confirms), and one wallet
// per category the company works in. Money is moved from the main wallet to a category; a category is open
// (its services show in the app) while its wallet holds money, and each order's fee comes from it. Cleany's own
// company needs no wallet. Every change to a company's wallets locks the company's row first, so two moves (or
// a move and an order fee) never spend the same money.

interface WalletRow {
  category_key: string | null;
  balance: string;
}

async function loadWallets(user: AuthUser, q?: Queryable) {
  const company = await queryOne<{ kind: "cleany" | "partner"; categories: string[]; wallet_balance: string }>(
    `SELECT kind, categories, wallet_balance FROM companies WHERE id = $1`,
    [user.companyId],
    q,
  );
  if (!company) throw new AppError("TOKEN_INVALID", "Sign in again", 401);
  const [wallets, categories, pending, cards] = await Promise.all([
    queryRows<WalletRow>(`SELECT category_key, balance FROM company_wallets WHERE company_id = $1`, [user.companyId], q),
    queryRows<{ key: string; name_en: string; name_ar: string; is_active: boolean }>(
      // The company's categories, and any other one still holding its money
      `SELECT c.key, c.name_en, c.name_ar, c.is_active FROM service_categories c
       WHERE c.key = ANY($2::text[])
          OR EXISTS (SELECT 1 FROM company_wallets w WHERE w.company_id = $1 AND w.category_key = c.key AND w.balance <> 0)
       ORDER BY c.sort_order, c.key`,
      [user.companyId, company.categories],
      q,
    ),
    queryOne<{ count: number; amount: string | null }>(
      `SELECT count(*)::int AS count, sum(amount) AS amount FROM wallet_tx WHERE company_id = $1 AND kind = 'deposit' AND status = 'pending'`,
      [user.companyId],
      q,
    ),
    company.kind === "partner" ? cardSettlement(q ?? db, user.companyId) : null,
  ]);
  const balance = (key: string | null) => Number(wallets.find((w) => w.category_key === key)?.balance ?? 0);
  return {
    /** false for Cleany's own company: its categories are always open */
    needed: company.kind !== "cleany",
    /** Main + every category */
    total: Number(company.wallet_balance),
    main: { balance: balance(null) },
    categories: categories.map((c) => ({
      key: c.key,
      nameEn: c.name_en,
      nameAr: c.name_ar,
      /** Switched on in Cleany's catalogue */
      isActive: c.is_active,
      /** One of the categories the company works in (money can be moved into it) */
      yours: company.categories.includes(c.key),
      balance: balance(c.key),
      open: categoryOpen({ companyKind: company.kind, categoryBalance: balance(c.key) }),
    })),
    /** Bank transfers waiting for Cleany to confirm them (not in any balance yet) */
    pendingDeposits: { count: pending?.count ?? 0, amount: Number(pending?.amount ?? 0) },
    /**
     * Mart delivery 8, part 2: the shop's card sales in the main wallet (null: none yet): `payableNow` (Cleany can pay it
     * out now), `due`, `coming` (not payable yet) and `nextAt` (the next day some becomes payable), `paidOut`, `orders`
     */
    cards,
    /** The owner and the accounts role move money (Mart step 5) */
    canMove: company.kind !== "cleany" && roleCan(user.role, "money"),
  };
}

// GET /api/v1/wallets -> { needed, total, main: { balance }, categories: [{ key, …, balance, open }], pendingDeposits, canMove }
export const listRoute = route(async ({ user }) => ok(await loadWallets(user)), { empty: null });

const wallet = z.string().trim().min(1).max(60);
const moveBody = z
  .object({
    /** "main" or a category's key */
    from: wallet,
    to: wallet,
    amount: z.coerce.number().min(0.01, "At least QAR 0.01").max(1_000_000).multipleOf(0.01),
    note: z.string().trim().max(200).optional(),
  })
  .refine((b) => b.from !== b.to, { message: "Choose two different wallets", path: ["to"] });

const keyOf = (w: string) => (w === "main" ? null : w);

// POST /api/v1/wallets/move { from: "main" | category, to: "main" | category, amount, note? } (the owner)
//   -> { move: { id, refs, amount }, wallets }: two rows in the ledger (out of one wallet, into the other)
export const moveRoute = route(
  async ({ req, user }) => {
    const input = await parseBody(req, moveBody);
    if (user.companyKind === "cleany") throw new AppError("WALLET_NOT_NEEDED", "Cleany's categories are always open: there is no money to move");
    const from = keyOf(input.from);
    const to = keyOf(input.to);
    const move = await withTransaction(async (tx) => {
      const company = await queryOne<{ categories: string[] }>(`SELECT categories FROM companies WHERE id = $1 FOR UPDATE`, [user.companyId], tx);
      const known = await queryRows<{ key: string }>(`SELECT key FROM service_categories WHERE key = ANY($1::text[])`, [[from, to].filter(Boolean)], tx);
      for (const k of [from, to]) if (k !== null && !known.some((c) => c.key === k)) throw new AppError("CATEGORY_NOT_FOUND", "This category doesn't exist");
      if (to !== null && !company!.categories.includes(to)) throw new AppError("CATEGORY_NOT_YOURS", "Your company doesn't work in this category");
      const balanceOf = async (k: string | null) =>
        Number(
          (await queryOne<{ balance: string }>(`SELECT balance FROM company_wallets WHERE company_id = $1 AND category_key IS NOT DISTINCT FROM $2`, [user.companyId, k], tx))?.balance ?? 0,
        );
      const [fromBalance, toBalance] = [await balanceOf(from), await balanceOf(to)];
      if (fromBalance < input.amount) throw new AppError("NOT_ENOUGH_MONEY", "There isn't that much money in this wallet");
      const moveId = randomUUID();
      const round = (v: number) => Math.round(v * 100) / 100;
      // Out of one wallet, then into the other (the trigger keeps company_wallets and the company's total)
      const insert = (categoryKey: string | null, amount: number, balanceAfter: number) =>
        queryOne<{ ref: string }>(
          `INSERT INTO wallet_tx (company_id, ref, kind, method, amount, status, category_key, move_id, note, balance_after, created_by_type, created_by)
           VALUES ($1, 'TX-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('wallet_tx_ref_seq')::text, 5, '0'),
                   'move', 'wallet', $2, 'successful', $3, $4, $5, $6, 'company_user', $7)
           RETURNING ref`,
          [user.companyId, amount, categoryKey, moveId, input.note || null, balanceAfter, user.id],
          tx,
        );
      const out = await insert(from, -input.amount, round(fromBalance - input.amount));
      const into = await insert(to, input.amount, round(toBalance + input.amount));
      const rows = [out!, into!];
      return { id: moveId, amount: input.amount, from: input.from, to: input.to, refs: rows.map((r) => r.ref) };
    });
    return ok({ move, wallets: await loadWallets(user) });
  },
  // Mart step 5: the wallet's money is the owner's and the accounts role's (middleware/areas.ts: money)
  {},
);
