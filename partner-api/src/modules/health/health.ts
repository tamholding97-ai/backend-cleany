import { db } from "@/lib/db";
import { ok } from "@/lib/response";
import { publicRoute } from "@/middleware/route";

// GET /api/v1/health -> { status, database } (for uptime checks)
export const healthRoute = publicRoute(async () => {
  const started = performance.now();
  await db.query("SELECT 1");
  return ok({ status: "ok", database: "ok", databaseMs: Math.round(performance.now() - started) });
});
