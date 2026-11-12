import { adjustmentBody, adjustWallet, historyQuery, walletHistory, walletReceipt, walletReceiptHtml } from "@cleany/server/wallet-history";
import { audit } from "@/lib/audit";
import { db, queryOne, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";

// Partners -> a company -> Wallet: the company's whole ledger, month by month (wallets.view), each successful row's
// receipt, and adjustments by Cleany's team (wallets.manage): a credit or a debit to its main wallet or a category's,
// with the reason, told to the company and kept in the audit log. The shared code: packages/server/src/wallet-history.ts.

async function companyId(id: string) {
  const c = /^[0-9a-f-]{36}$/i.test(id) ? await queryOne<{ id: string; ref: string }>(`SELECT id, ref FROM companies WHERE id = $1 AND deleted_at IS NULL`, [id]) : null;
  if (!c) throw new AppError("COMPANY_NOT_FOUND", "This company doesn't exist");
  return c;
}

// GET /api/v1/companies/:id/wallet/history?month&kind&wallet&status&page&pageSize -> { months, items, total, page, pageSize, pages }
export const historyRoute = route<{ id: string }>(async ({ req, params }) => ok(await walletHistory(db, (await companyId(params.id)).id, parseQuery(req, historyQuery))), {
  permission: "wallets.view",
});

// GET /api/v1/companies/:id/wallet/history/:txId/receipt -> the printable receipt (HTML)
export const receiptRoute = route<{ id: string; txId: string }>(
  async ({ params }) => {
    const r = await walletReceipt(db, (await companyId(params.id)).id, params.txId);
    return new Response(walletReceiptHtml(r), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } });
  },
  { permission: "wallets.view" },
);

// POST /api/v1/companies/:id/wallet/adjustments { amount (+ credit, − debit), category? (empty: the main wallet), reason } -> 201 { id, ref }
export const adjustRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, adjustmentBody);
    const c = await companyId(params.id);
    const tx = await withTransaction((q) => adjustWallet(q, c.id, user.id, body));
    await audit(req, user.id, {
      action: "wallet.adjustment",
      entityType: "company",
      entityId: c.id,
      summary: `${c.ref} ${tx.ref}: ${body.amount > 0 ? "+" : ""}${body.amount.toFixed(2)} ${body.category ?? "main"} (${body.reason})`,
    });
    return created(tx);
  },
  { permission: "wallets.manage" },
);
