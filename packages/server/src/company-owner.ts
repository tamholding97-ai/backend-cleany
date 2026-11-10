import { createHash, randomBytes } from "node:crypto";
import type { Queryable } from "./db";

// A partner company's first login comes with Cleany's approval (BUILD-PLAN.md: Partners): its owner, made from
// the application's contact person, invited without a password. The emailed link (company_user_tokens, kind
// invite) sets the password on the dashboard's accept-invite page. The Dashboard API calls this when the team
// approves; the Companies API when the company asks the website for the link again.

/** How long the link to set the password works */
export const OWNER_LINK_DAYS = 7;

export interface OwnerLink {
  email: string;
  lang: "en" | "ar";
  /** For the link: /{lang}/company/accept-invite?token=… (only its hash is stored) */
  token: string;
}

/**
 * The owner's login waiting for its password (made from the contact person when missing), with a new link: the
 * earlier links stop. Null when the owner has a password already, or the company has no contact email.
 * A contact email that already has a login at another company throws Postgres' unique violation.
 */
export async function ownerSetupLink(q: Queryable, companyId: string): Promise<OwnerLink | null> {
  const company = (
    await q.query<{ contact_email: string; contact_name: string; contact_phone: string; lang: "en" | "ar" }>(
      `SELECT contact_email, contact_name, contact_phone, lang FROM companies WHERE id = $1`,
      [companyId],
    )
  ).rows[0];
  if (!company?.contact_email) return null;

  let owner = (
    await q.query<{ id: string; email: string; lang: "en" | "ar"; status: string }>(
      `SELECT id, email, lang, status FROM company_users
        WHERE company_id = $1 AND role = 'owner' AND status IN ('invited', 'active')
        ORDER BY (status = 'active') DESC, (lower(email) = lower($2)) DESC, created_at
        LIMIT 1`,
      [companyId, company.contact_email],
    )
  ).rows[0];
  if (owner?.status === "active") return null;
  if (!owner) {
    owner = (
      await q.query<{ id: string; email: string; lang: "en" | "ar"; status: string }>(
        `INSERT INTO company_users (company_id, email, name, phone, role, status, lang)
         VALUES ($1, lower($2), $3, $4, 'owner', 'invited', $5)
         RETURNING id, email, lang, status`,
        [companyId, company.contact_email, (company.contact_name ?? "").slice(0, 100), company.contact_phone || null, company.lang],
      )
    ).rows[0];
  }

  const token = randomBytes(32).toString("base64url");
  await q.query(
    `UPDATE company_user_tokens SET superseded_at = now()
      WHERE company_user_id = $1 AND kind = 'invite' AND used_at IS NULL AND superseded_at IS NULL`,
    [owner.id],
  );
  await q.query(
    `INSERT INTO company_user_tokens (company_user_id, kind, token_hash, expires_at)
     VALUES ($1, 'invite', $2, now() + make_interval(days => $3))`,
    [owner.id, createHash("sha256").update(token).digest("hex"), OWNER_LINK_DAYS],
  );
  return { email: owner.email, lang: owner.lang, token };
}
