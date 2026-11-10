import { companyNotice } from "@cleany/rules/partners";
import { bilingualMail, type MailLang } from "@cleany/server/mail-layout";
import { queryRows } from "@/lib/db";
import { sendMail } from "@/lib/mailer";
import { websiteLink } from "./common";

// The apply-reminders job (modules/jobs): an application started on the website's partner page (or in the Team
// app) and left unsent for a day gets one email with the link to finish it. The applicant has no login: the link
// opens the partner page, where the email's code opens the application again.

/** At most this many emails a run (the rest wait for the next hour) */
const PER_RUN = 100;

export async function remindUnfinishedApplications() {
  // Marked first, so a slow mail server never sends one twice
  const due = await queryRows<{ contact_email: string; lang: MailLang }>(
    `UPDATE companies SET apply_reminded_at = now()
      WHERE id IN (SELECT id FROM companies
                    WHERE kind = 'partner' AND partner_status = 'draft' AND deleted_at IS NULL AND apply_reminded_at IS NULL
                      AND contact_email <> '' AND updated_at < now() - interval '24 hours'
                    ORDER BY updated_at
                    LIMIT $1)
      RETURNING contact_email, lang`,
    [PER_RUN],
  );
  const n = companyNotice("apply_reminder");
  const part = (lang: MailLang) => ({ title: n.title[lang], lines: [n.body[lang]], link: { href: websiteLink(lang, n.link.path), label: n.link.label[lang] } });
  for (const r of due) await sendMail(bilingualMail(`${n.title.en} · ${n.title.ar}`, r.contact_email, { en: part("en"), ar: part("ar") }, r.lang));
  return { reminded: due.length };
}
