import { z } from "zod";
import { SHOP_EMAIL_AREA, SHOP_EMAIL_KINDS, SHOP_EMAIL_TEXT, shopEmailKinds } from "@cleany/rules/shop-emails";
import { companyStores } from "@cleany/server/shop";
import { db, queryOne } from "@/lib/db";
import { Errors } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import type { AuthUser } from "@/modules/auth/auth.types";

// Cleany Mart, after delivery 8: Email notices. The shop notices this login also gets by email, the ones its role covers
// (@cleany/rules/shop-emails: new orders, cancellations, orders running late, complaints and new returns for the shop
// orders' logins; low stock for products and stock; a login kept to some branches: those branches'), each on or off. The
// bell and the Team app always get every notice. Every login may read and change its own (no change log: its own choice).

export const emailsBody = z.object({
  /** The notice kind: shop_new · shop_cancelled · shop_late · shop_complaint · shop_return_new · shop_low_stock */
  key: z.enum(SHOP_EMAIL_KINDS),
  enabled: z.boolean(),
});

/** The login's kinds, each on or off, with the address they go to */
async function emailsOf(user: AuthUser, lang: "en" | "ar") {
  const [row, stores] = await Promise.all([
    queryOne<{ email: string; email_off: string[] }>(`SELECT email, email_off FROM company_users WHERE id = $1`, [user.id]),
    companyStores(db, user.companyId),
  ]);
  const off = row?.email_off ?? [];
  return {
    /** Where they go: the login's email */
    email: row?.email ?? user.email,
    items: shopEmailKinds(user.role, { shop: stores.length > 0, partner: user.companyKind === "partner" }).map((key) => ({
      key,
      /** The role area it comes with: shopOrders · stock */
      area: SHOP_EMAIL_AREA[key],
      title: SHOP_EMAIL_TEXT[key].title[lang],
      description: SHOP_EMAIL_TEXT[key].text[lang],
      enabled: !off.includes(key),
    })),
  };
}

// GET /api/v1/me/emails -> { email, items: [{ key, area, title, description, enabled }] } (none: the role gets none)
export const emailsRoute = route(async ({ user, locale }) => ok(await emailsOf(user, locale === "ar" ? "ar" : "en")), { empty: { email: null, items: [] } });

// PATCH /api/v1/me/emails { key, enabled } -> as GET · NOT_ALLOWED (a kind the login's role doesn't get)
export const updateEmailsRoute = route(async ({ req, user, locale }) => {
  const body = await parseBody(req, emailsBody);
  const lang = locale === "ar" ? "ar" : "en";
  const mine = await emailsOf(user, lang);
  if (!mine.items.some((i) => i.key === body.key)) throw Errors.notAllowed();
  await db.query(
    body.enabled
      ? `UPDATE company_users SET email_off = array_remove(email_off, $2), updated_at = now() WHERE id = $1`
      : `UPDATE company_users SET email_off = array_append(array_remove(email_off, $2), $2), updated_at = now() WHERE id = $1`,
    [user.id, body.key],
  );
  return ok(await emailsOf(user, lang));
});
