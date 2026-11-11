import { createHash } from "node:crypto";
import { z } from "zod";
import { companyNotice, isApplying } from "@cleany/rules/partners";
import type { PartnerStatus } from "@cleany/rules/statuses";
import { isUniqueViolation, queryOne, withTransaction } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { hitRateLimit } from "@/lib/rate-limit";
import { ok } from "@/lib/response";
import { parseBody, publicRoute } from "@/middleware/route";
import { emailNotice, later, noticeCompany } from "./notify";

// A company's contact email, changed by Cleany's team (the Dashboard API asks: POST /api/v1/companies/:id/contact-email)
// and confirmed here by the new address, from the emailed link (the dashboard's /company/confirm-email page). Only
// then does it change: the company's contact email, and its logins that had the old one (the owner made from the
// contact person). The old address is told; the company sees it in its bell and timeline.

const confirmBody = z.object({ token: z.string().trim().min(20).max(200) });

const emailInUse = () => new AppError("EMAIL_IN_USE", "This email is already used by another company on Cleany");

// POST /api/v1/auth/confirm-email { token } -> { email, company, applying } (BAD_LINK: used, replaced, cancelled or too old)
export const confirmEmailRoute = publicRoute(async ({ req, ip }) => {
  if (hitRateLimit(`confirm-email:ip:${ip}`, 30, 15 * 60_000)) throw Errors.tooManyAttempts();
  const { token } = await parseBody(req, confirmBody);
  const hash = createHash("sha256").update(token).digest("hex");

  let out;
  try {
    out = await withTransaction(async (tx) => {
      const ch = await queryOne<{
        id: string;
        company_id: string;
        new_email: string;
        expires_at: Date;
        confirmed_at: Date | null;
        cancelled_at: Date | null;
        contact_email: string;
        partner_status: PartnerStatus;
        name: string;
        lang: "en" | "ar";
      }>(
        `SELECT ch.id, ch.company_id, ch.new_email, ch.expires_at, ch.confirmed_at, ch.cancelled_at, c.contact_email, c.partner_status,
                COALESCE(NULLIF(c.name_en, ''), c.legal_name) AS name, c.lang
           FROM company_email_changes ch
           JOIN companies c ON c.id = ch.company_id AND c.deleted_at IS NULL
          WHERE ch.token_hash = $1
          FOR UPDATE OF ch, c`,
        [hash],
        tx,
      );
      if (!ch || ch.confirmed_at || ch.cancelled_at || ch.expires_at <= new Date()) throw Errors.badLink();
      const next = ch.new_email.toLowerCase();
      const old = ch.contact_email;
      // Taken meanwhile by another company (its contact, or one of its logins)
      const taken = await queryOne(
        `SELECT 1 FROM companies WHERE lower(contact_email) = $1 AND id <> $2 AND deleted_at IS NULL
         UNION ALL
         SELECT 1 FROM company_users WHERE lower(email) = $1 AND company_id <> $2 AND status <> 'removed'
         LIMIT 1`,
        [next, ch.company_id],
        tx,
      );
      if (taken) throw emailInUse();

      await tx.query(`UPDATE companies SET contact_email = $2 WHERE id = $1`, [ch.company_id, next]);
      // The logins that had the old address (the owner made from the contact person) sign in with the new one
      const logins = old
        ? await tx.query(`UPDATE company_users SET email = $3 WHERE company_id = $1 AND lower(email) = lower($2) AND status <> 'removed'`, [ch.company_id, old, next])
        : { rowCount: 0 };
      await tx.query(`UPDATE company_email_changes SET confirmed_at = now() WHERE id = $1`, [ch.id]);
      await tx.query(
        `INSERT INTO company_events (company_id, kind, actor_type, actor_id, actor_name, data) VALUES ($1, 'contact_email_changed', 'company_user', NULL, $2, $3)`,
        [ch.company_id, next.slice(0, 120), JSON.stringify({ from: old, to: next, logins: logins.rowCount ?? 0 })],
      );
      const applying = isApplying(ch.partner_status);
      const email = await noticeCompany(tx, ch.company_id, companyNotice("contact_email_changed", { email: next, applying }));
      return { email, old, next, lang: ch.lang, applying, name: ch.name };
    });
  } catch (error) {
    // Another login of the same company already has the new address
    if (isUniqueViolation(error)) throw emailInUse();
    throw error;
  }
  const { old, next, lang } = out;
  later(out.email, old ? () => emailNotice(old, lang, companyNotice("email_changed_old", { email: next })) : null);
  return ok({ email: next, company: out.name, applying: out.applying });
});
