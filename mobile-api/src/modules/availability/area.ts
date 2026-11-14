import { queryOne } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { authenticate } from "@/middleware/auth.middleware";

// The customer's area for the availability and the estimate: given as `area`, or one of their saved addresses
// (`addressId`, signed in). A company that doesn't work there answers AREA_NOT_SERVED before the booking form's end.

/** The company works in the customer's area (given, or a saved address's), else AREA_NOT_SERVED */
export async function checkArea(req: Request, companyAreas: string[], area?: string, addressId?: string) {
  let key = area ?? null;
  if (addressId) {
    const member = await authenticate(req as never);
    const a = await queryOne<{ area_key: string | null }>(`SELECT area_key FROM customer_addresses WHERE id = $1 AND member_id = $2 AND deleted_at IS NULL`, [addressId, member.id]);
    if (!a) throw new AppError("ADDRESS_NOT_FOUND", "This address doesn't exist");
    key = a.area_key;
  }
  if (!key) return;
  if (!(await queryOne(`SELECT 1 FROM service_areas WHERE key = $1 AND is_active`, [key]))) throw new AppError("AREA_NOT_FOUND", "Choose one of the areas Cleany serves");
  if (!companyAreas.includes(key)) throw new AppError("AREA_NOT_SERVED", "This company doesn't work in this area");
}
