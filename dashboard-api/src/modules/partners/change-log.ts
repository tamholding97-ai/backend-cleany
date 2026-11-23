import { changeLogQuery, readChangeLog } from "@cleany/server/change-log";
import { db, queryOne } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";

// A company's change log on its page (Cleany Mart, delivery 7, part 4): every entry about the company, newest first:
// its own logins' and team members' changes on its shop side (products, prices, stock, categories, branches, the
// shop's profile and delivery settings, logins and roles, team members and drivers) and Cleany's team's changes to it,
// with each field before and after (packages/server/src/change-log.ts).

// GET /api/v1/companies/:id/change-log?q&area&by&store&from&to&page&pageSize -> { items, total, page, pageSize, pages, people }
export const changeLogRoute = route<{ id: string }>(
  async ({ req, params }) => {
    const q = parseQuery(req, changeLogQuery);
    const c = /^[0-9a-f-]{36}$/i.test(params.id) ? await queryOne<{ id: string }>(`SELECT id FROM companies WHERE id = $1`, [params.id]) : null;
    if (!c) throw new AppError("COMPANY_NOT_FOUND", "This company doesn't exist");
    return ok(await readChangeLog(db, c.id, q, "team"));
  },
  { permission: "companies.view" },
);
