import { changeLogQuery, readChangeLog } from "@cleany/server/change-log";
import { db } from "@/lib/db";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";

// The company's change log (Cleany Mart, delivery 7, part 4; its owner and managers): who changed what on its shop side
// (products, prices, stock, categories, branches, the shop's profile and delivery settings, logins and roles, team
// members and drivers), with each field before and after; Cleany's team's changes to its shops show as "Cleany".
// Order and return steps keep their own timelines. packages/server/src/change-log.ts

// GET /api/v1/change-log?q&area&by&store&from&to&page&pageSize -> { items, total, page, pageSize, pages, people }
export const changeLogRoute = route(async ({ req, user }) => ok(await readChangeLog(db, user.companyId, parseQuery(req, changeLogQuery), "company")), {
  empty: { items: [], total: 0, page: 1, pageSize: 30, pages: 1, people: [] },
});
