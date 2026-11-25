import { z } from "zod";
import { SERVICE_JOINS, SERVICE_SHOWS } from "@cleany/rules/catalog";
import { PROMOTION_LEVELS, PROMOTION_PERIODS } from "@cleany/rules/listing";
import { buyPromotion, companyPromotions } from "@cleany/server/promotions";
import { db, queryOne, withTransaction } from "@/lib/db";
import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";

// Paid promotion (25 November 2026): the company's Promotion page. It buys Featured or Premium for a week or a month,
// paid from its main wallet, and shows above the others in the app (the company and its services) until it ends, by
// itself. Seeing it: the logins that see the wallet; buying: the ones that spend its money (middleware/areas.ts).

// GET /api/v1/promotion -> { listing, cleanyListing, prices, periods, wallet, canBuy, live, current, past }
export const getRoute = route(async ({ user }) => {
  const [page, live] = await Promise.all([
    companyPromotions(db, user.companyId),
    queryOne<{ live: boolean }>(`SELECT EXISTS (SELECT 1 FROM company_services s ${SERVICE_JOINS} WHERE s.company_id = $1 AND ${SERVICE_SHOWS}) AS live`, [user.companyId]),
  ]);
  /** Customers can find it in the app now (a promotion only shows what's live) */
  return ok({ ...page, live: Boolean(live?.live) });
});

export const buyBody = z.object({
  level: z.enum(PROMOTION_LEVELS),
  period: z.enum(Object.keys(PROMOTION_PERIODS) as ["week", "month"]),
});

// POST /api/v1/promotion { level: featured | premium, period: week | month } -> 201 the promotion (paid from the main
// wallet; it starts now, or when the company's last one of the same level ends) · WALLET_TOO_LOW · CLEANY_LISTING
export const buyRoute = route(async ({ req, user }) => {
  const body = await parseBody(req, buyBody);
  // Its record: the wallet's history (a row of kind promotion, with its ref), and the promotion itself
  return created(await withTransaction((q) => buyPromotion(q, user.companyId, body, user.id)));
});
