import { shopEmailPage } from "@cleany/rules/shop-emails";
import {
  SHOP_EMAIL_LOGINS_SQL,
  SHOP_EMAIL_PENDING_SQL,
  SHOP_EMAIL_SKIP_SQL,
  shopEmailMail,
  shopEmailRecipients,
  type ShopEmailLoginRow,
  type ShopEmailNoticeRow,
} from "@cleany/server/shop-emails";
import { db, queryRows } from "@/lib/db";
import { sendMail } from "@/lib/mailer";
import { dashboardPage } from "@/modules/partners/common";

// Cleany Mart, after delivery 8: the job "shop-emails" (every minute, and at once when a company's notice comes: the
// jobs' listener). Each shop notice waiting (new order, cancelled, running late, complaint, new return, low stock) goes
// by email to its company's logins whose role covers it (@cleany/rules/shop-emails), then is marked: sent · none
// (nobody to email) · failed (no email went: mail not set up, or every one failed). The other notices are marked
// skipped. Never throws for one notice.

export async function emailShopNotices() {
  await db.query(SHOP_EMAIL_SKIP_SQL);
  const notices = await queryRows<ShopEmailNoticeRow>(SHOP_EMAIL_PENDING_SQL);
  const summary = { notices: notices.length, emails: 0, none: 0, failed: 0 };
  if (!notices.length) return summary;
  const logins = await queryRows<ShopEmailLoginRow>(SHOP_EMAIL_LOGINS_SQL, [[...new Set(notices.map((n) => n.company_id))]]);
  for (const n of notices) {
    let status: "sent" | "none" | "failed" = "none";
    try {
      const to = shopEmailRecipients(n, logins);
      if (to.length) {
        const results = await Promise.all(to.map((u) => sendMail(shopEmailMail(n, u, dashboardPage(u.lang === "ar" ? "ar" : "en", shopEmailPage(n.kind, n.data ?? {}))))));
        const sent = results.filter((r) => r.sent).length;
        summary.emails += sent;
        status = sent > 0 ? "sent" : "failed";
      }
    } catch (error) {
      console.error(`[shop-emails] notice ${n.id}:`, (error as Error).message);
      status = "failed";
    }
    if (status === "none") summary.none++;
    if (status === "failed") summary.failed++;
    await db.query(`UPDATE company_notices SET email_status = $2 WHERE id = $1`, [n.id, status]);
  }
  return summary;
}
