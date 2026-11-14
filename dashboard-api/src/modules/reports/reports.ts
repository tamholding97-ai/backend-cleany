import { z } from "zod";
import { buildReport, reportQuery } from "@cleany/server/reports";
import { csvResponse } from "@/lib/csv";
import { db } from "@/lib/db";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";

// Reports (reports.view): bookings, revenue, payments, order fees, wallets, each company and Cleany Shop over a period,
// against the period before (packages/server/src/reports.ts). ?format=csv&table=… downloads one of its tables.

const query = reportQuery.extend({
  format: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["json", "csv"]).default("json")),
  table: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["timeline", "categories", "companies", "payments"]).default("timeline")),
});

// GET /api/v1/reports?from=YYYY-MM-DD&to=YYYY-MM-DD&companyId&category(&format=csv&table=timeline|categories|companies|payments)
export const reportRoute = route(
  async ({ req }) => {
    const q = parseQuery(req, query);
    const r = await buildReport(db, q);
    if (q.format === "json") return ok(r);
    const name = `cleany-report-${q.table}-${r.period.from}-to-${r.period.to}`;
    if (q.table === "categories")
      return csvResponse(name, ["Category", "Name", "Received", "Completed", "Revenue (QAR)"], r.bookings.byCategory.map((c) => [c.key, c.nameEn, c.received, c.completed, c.revenue]));
    if (q.table === "companies")
      return csvResponse(
        name,
        ["Company", "Kind", "Account", "Received", "Completed", "Cancelled or unable", "Revenue (QAR)", "Order fees (QAR)", "Rating", "Reviews", "Wallet balance (QAR)"],
        (r.companies ?? []).map((c) => [c.nameEn, c.kind, c.accountStatus, c.received, c.completed, c.lost, c.revenue, c.fees, c.rating, c.reviews, c.balance]),
      );
    if (q.table === "payments") return csvResponse(name, ["Method", "Payments", "Amount (QAR)"], r.payments.byMethod.map((m) => [m.key, m.count, m.amount]));
    return csvResponse(name, [r.period.step === "day" ? "Day" : "Month", "Bookings received", "Completed", "Revenue (QAR)", "Order fees (QAR)"], r.timeline.map((t) => [t.key, t.received, t.completed, t.revenue, t.fees]));
  },
  { permission: "reports.view" },
);
