import { publicRoute } from "@/middleware/route";
import { db } from "@/lib/db";
import { fail, ok } from "@/lib/response";

// GET /api/v1/health  -> for load balancers and uptime checks
export const check = publicRoute(async () => {
  try {
    await db.query("SELECT 1");
    return ok({ status: "ok", database: "ok" });
  } catch (error) {
    console.error("[health] database check failed", error);
    return fail("DATABASE_UNAVAILABLE", "Database unavailable", 500);
  }
});
