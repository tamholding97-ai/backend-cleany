import { SHOP_EMAIL_FOOT, SHOP_EMAIL_KINDS, shopEmailButton, shopEmailKinds, type ShopEmailKind } from "@cleany/rules/shop-emails";
import type { MailLang } from "./mail-layout";
import { escapeHtml, type Mail } from "./mailer";

// Cleany Mart, after delivery 8: a shop company's notices by email (@cleany/rules/shop-emails says which and to whom).
// The Dashboard API's job "shop-emails" reads the notices waiting (`company_notices.email_status` null), picks each
// one's logins here and sends them this email, in the login's language only (the other company emails are in both).

/** Marks what isn't emailed: the other kinds, and notices over 6 hours old (the jobs were off) */
export const SHOP_EMAIL_SKIP_SQL = `UPDATE company_notices SET email_status = 'skipped'
  WHERE email_status IS NULL AND (NOT (kind = ANY('{${SHOP_EMAIL_KINDS.join(",")}}'::text[])) OR created_at < now() - interval '6 hours')`;

/** The notices to email, oldest first, with their branch (an order's, or the stock change's) and their company's kind */
export const SHOP_EMAIL_PENDING_SQL = `SELECT n.id, n.company_id, n.kind, n.title_en, n.title_ar, n.body_en, n.body_ar, n.data, c.kind AS company_kind,
       COALESCE(o.branch_id, CASE WHEN n.data->>'branchId' ~* '^[0-9a-f-]{36}$' THEN (n.data->>'branchId')::uuid END) AS branch_id
  FROM company_notices n
  JOIN companies c ON c.id = n.company_id
  LEFT JOIN shop_orders o ON o.id = CASE WHEN n.data->>'shopOrderId' ~* '^[0-9a-f-]{36}$' THEN (n.data->>'shopOrderId')::uuid END
 WHERE n.email_status IS NULL
 ORDER BY n.created_at LIMIT 300`;

/** Every active login of these companies, with what it turned off */
export const SHOP_EMAIL_LOGINS_SQL = `SELECT id, company_id, email, lang, role, branch_ids, email_off FROM company_users WHERE company_id = ANY($1::uuid[]) AND status = 'active'`;

export interface ShopEmailNoticeRow {
  id: string;
  company_id: string;
  kind: ShopEmailKind;
  title_en: string;
  title_ar: string;
  body_en: string;
  body_ar: string;
  data: Record<string, unknown> | null;
  company_kind: "cleany" | "partner";
  branch_id: string | null;
}

export interface ShopEmailLoginRow {
  id: string;
  company_id: string;
  email: string;
  lang: MailLang;
  role: string;
  branch_ids: string[];
  email_off: string[];
}

/**
 * Who gets a notice by email: its company's logins whose role covers the kind and who didn't turn it off; a login kept
 * to some branches only for its branches (the order's branch, or the branch whose stock change made a product low).
 */
export function shopEmailRecipients(n: ShopEmailNoticeRow, logins: ShopEmailLoginRow[]) {
  return logins.filter(
    (u) =>
      u.company_id === n.company_id &&
      shopEmailKinds(u.role, { shop: true, partner: n.company_kind === "partner" }).includes(n.kind) &&
      !(u.email_off ?? []).includes(n.kind) &&
      (!u.branch_ids?.length || (n.branch_id !== null && u.branch_ids.includes(n.branch_id))),
  );
}

/** The email for one login: the notice's title and words, a button to its page (`href`, in the login's language) */
export function shopEmailMail(n: ShopEmailNoticeRow, to: { email: string; lang: MailLang }, href: string): Mail {
  const lang = to.lang === "ar" ? "ar" : "en";
  const title = lang === "ar" ? n.title_ar : n.title_en;
  const body = lang === "ar" ? n.body_ar : n.body_en;
  const button = shopEmailButton(n.kind)[lang];
  const foot = SHOP_EMAIL_FOOT[lang];
  const ref = typeof n.data?.ref === "string" ? n.data.ref : null;
  const dir = lang === "ar" ? "rtl" : "ltr";
  const html = `<!doctype html>
<html lang="${lang}" dir="${dir}"><body style="margin:0;padding:24px;background:#F1EBE1;font-family:Arial,Helvetica,sans-serif;color:#1E1914">
  <div style="max-width:540px;margin:0 auto;background:#FFFDF9;border-radius:16px;padding:28px;border-top:4px solid #C9A86A">
    <div dir="${dir}" lang="${lang}" style="text-align:${lang === "ar" ? "right" : "left"}">
      <p style="margin:0 0 18px;font-size:13px;${lang === "ar" ? "" : "letter-spacing:.12em;text-transform:uppercase;"}color:#80612F">${lang === "ar" ? "كليني" : "Cleany"}</p>
      <h1 style="margin:0 0 12px;font-size:20px;color:#1E1914">${escapeHtml(title)}</h1>
      <p style="margin:0 0 10px;line-height:1.6">${escapeHtml(body)}</p>
      <p style="margin:18px 0;text-align:center"><a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#C9A86A;color:#1E1914;font-weight:bold;text-decoration:none">${escapeHtml(button)}</a></p>
      <p style="margin:0;color:#5A4F45;font-size:13px;line-height:1.6">${escapeHtml(foot)}</p>
    </div>
  </div>
</body></html>`;
  return {
    to: to.email,
    subject: `${title} · ${ref ?? body}`,
    html,
    text: [title, "", body, "", `${button}: ${href}`, "", foot].join("\n"),
  };
}
