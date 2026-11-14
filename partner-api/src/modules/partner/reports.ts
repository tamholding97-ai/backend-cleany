import { buildReport, reportQuery } from "@cleany/server/reports";
import { db } from "@/lib/db";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";

// The company's Reports (owner and managers): its own bookings, revenue, payments, order fees and wallet over a period,
// against the period before (packages/server/src/reports.ts; the same numbers Cleany's team sees for this company).

// GET /api/v1/reports?from=YYYY-MM-DD&to=YYYY-MM-DD&category -> the report (companies and shop: null)
export const reportRoute = route(async ({ req, user }) => {
  const q = parseQuery(req, reportQuery.omit({ companyId: true }));
  return ok(await buildReport(db, q, { forCompany: user.companyId }));
});
