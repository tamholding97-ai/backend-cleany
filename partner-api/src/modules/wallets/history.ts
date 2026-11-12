import { historyQuery, walletHistory, walletReceipt, walletReceiptHtml } from "@cleany/server/wallet-history";
import { db } from "@/lib/db";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";

// The company's wallet history (its Wallet page and the Team app): every row, month by month with the money in and
// out, filters, and a printable receipt for each successful row. Owners and managers alike (reading only).

// GET /api/v1/wallets/history?month=YYYY-MM&kind&wallet=main|<category>&status&page&pageSize
//   -> { months: [{ month, in, out, count }], items, total, page, pageSize, pages }
export const historyRoute = route(async ({ req, user }) => ok(await walletHistory(db, user.companyId, parseQuery(req, historyQuery))), {
  empty: { months: [], items: [], total: 0, page: 1, pageSize: 20, pages: 1 },
});

// GET /api/v1/wallets/history/:id/receipt -> the printable receipt (HTML, English and Arabic)
export const receiptRoute = route<{ id: string }>(async ({ params, user }) => {
  const r = await walletReceipt(db, user.companyId, params.id);
  return new Response(walletReceiptHtml(r), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } });
});
