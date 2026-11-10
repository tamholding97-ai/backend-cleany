import { noticeBody, teamNotice, type CompanyNotice } from "@cleany/rules/partners";
import { bilingualMail, type MailLang } from "@cleany/server/mail-layout";
import { env } from "@/config/env";
import { queryOne, queryRows, type Queryable } from "@/lib/db";
import { sendMail } from "@/lib/mailer";

// Telling people: the company (its bell, and an email to its owners in their language) and Cleany's team (an
// email to the partner settings' notify list, when a company applies, replies, signs or sends something).
// Emails go out after the change is saved: call the function these return once the transaction has committed.

const link = (lang: MailLang, path: string) => `${env().DASHBOARD_URL.replace(/\/$/, "")}/${lang}${path}`;

/** The company's notice in its bell (inside the transaction), and the emails to send once it is saved */
export async function noticeCompany(q: Queryable, companyId: string, notice: CompanyNotice, data: Record<string, unknown> = {}) {
  await q.query(
    `INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [companyId, notice.kind, notice.title.en, notice.title.ar, noticeBody(notice, "en"), noticeBody(notice, "ar"), JSON.stringify(data)],
  );
  return () => emailCompany(companyId, notice);
}

/** The company's owners (its contact email when it has no login yet), each in their own language */
async function emailCompany(companyId: string, notice: CompanyNotice) {
  const owners = await queryRows<{ email: string; lang: MailLang }>(
    `SELECT email, lang FROM company_users WHERE company_id = $1 AND role = 'owner' AND status = 'active'`,
    [companyId],
  );
  let to = owners;
  if (!to.length) {
    const c = await queryOne<{ contact_email: string; lang: MailLang }>(`SELECT contact_email, lang FROM companies WHERE id = $1`, [companyId]);
    to = c?.contact_email ? [{ email: c.contact_email, lang: c.lang }] : [];
  }
  await Promise.all(
    to.map((r) =>
      sendMail(
        bilingualMail(
          `${notice.title.en} · ${notice.title.ar}`,
          r.email,
          {
            en: { title: notice.title.en, lines: [notice.body.en], quote: notice.message ?? undefined, link: { href: link("en", notice.link.path), label: notice.link.label.en } },
            ar: { title: notice.title.ar, lines: [notice.body.ar], quote: notice.message ?? undefined, link: { href: link("ar", notice.link.path), label: notice.link.label.ar } },
          },
          r.lang,
        ),
      ),
    ),
  );
}

/** Emails Cleany's team (Partners -> Applications -> Settings: who is told) about something a company did */
export async function emailTeam(kind: string, values: Parameters<typeof teamNotice>[1]) {
  const settings = await queryOne<{ value: { notify_emails?: string[] } }>(`SELECT value FROM platform_settings WHERE key = 'partners'`, []);
  const emails = (settings?.value.notify_emails ?? []).filter(Boolean);
  if (!emails.length) return;
  const n = teamNotice(kind, values);
  await Promise.all(
    emails.map((to) =>
      sendMail(
        bilingualMail(
          n.subject,
          to,
          {
            en: { title: n.title.en, lines: [n.body.en], quote: n.message ?? undefined, link: { href: link("en", n.link.path), label: n.link.label.en } },
            ar: { title: n.title.ar, lines: [n.body.ar], quote: n.message ?? undefined, link: { href: link("ar", n.link.path), label: n.link.label.ar } },
          },
          "en",
        ),
      ),
    ),
  );
}

/** Runs the emails without holding up the answer (sendMail never throws; a failure is logged) */
export const later = (...jobs: Array<(() => Promise<unknown>) | null | undefined>) => {
  for (const job of jobs) if (job) void job().catch((error) => console.error("[partner-api] email", error));
};
