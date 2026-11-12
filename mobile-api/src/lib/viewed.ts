import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { authenticate } from "@/middleware/auth.middleware";

/**
 * Something the customer opened (a company's page, a category, a shop product), for Search's Recently viewed: the
 * signed-in customer's, or a guest's by X-Device-Id. Never fails the request.
 */
export async function noteViewed(req: NextRequest, deviceId: string | null, kind: "company" | "category" | "product", ref: string) {
  try {
    const member = req.headers.get("authorization") ? await authenticate(req) : null;
    if (!member && !deviceId) return;
    await db.query(
      member
        ? `INSERT INTO recently_viewed (member_id, kind, ref) VALUES ($1, $2, $3) ON CONFLICT (member_id, kind, ref) WHERE member_id IS NOT NULL DO UPDATE SET viewed_at = now()`
        : `INSERT INTO recently_viewed (device_id, kind, ref) VALUES ($1, $2, $3) ON CONFLICT (device_id, kind, ref) WHERE member_id IS NULL DO UPDATE SET viewed_at = now()`,
      [member?.id ?? deviceId, kind, ref],
    );
  } catch (error) {
    console.error("[mobile-api] recently viewed", error);
  }
}
