import { companyNotice, noticeBody, teamNotice, type CompanyNotice } from "@cleany/rules/partners";
import { OWNER_LINK_DAYS, type OwnerLink } from "@cleany/server/company-owner";
import { bilingualMail, type MailLang } from "@cleany/server/mail-layout";
import type { MailAttachment } from "@cleany/server/mailer";
import { env } from "@/config/env";
import { queryOne, queryRows, type Queryable } from "@/lib/db";
import { sendMail } from "@/lib/mailer";

// Telling people: the company (its bell, and an email to its owners in their language) and Cleany's team (an
// email to the partner settings' notify list, when a company applies, replies, signs or sends something).
// Emails go out after the change is saved: call the function these return once the transaction has committed.

const link = (lang: MailLang, path: string) => `${env().DASHBOARD_URL.replace(/\/$/, "")}/${lang}${path}`;
/** The email's button: a dashboard page, or the website's (the application, before the company has a login) */
const noticeLink = (lang: MailLang, l: CompanyNotice["link"]) =>
  l.site === "website" ? `${env().WEBSITE_URL.replace(/\/$/, "")}/${lang}${l.path}` : link(lang, l.path);

/**
 * The company's notice in its bell (inside the transaction), and the emails to send once it is saved; `attach`
 * makes the files they carry then (a file that can't be made is left out: the email still goes)
 */
export async function noticeCompany(q: Queryable, companyId: string, notice: CompanyNotice, data: Record<string, unknown> = {}, attach?: () => Promise<MailAttachment[]>) {
  await q.query(
    `INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [companyId, notice.kind, notice.title.en, notice.title.ar, noticeBody(notice, "en"), noticeBody(notice, "ar"), JSON.stringify(data)],
  );
  return () => emailCompany(companyId, notice, attach);
}

/** The company's owners (its contact email before it has a login), each in their own language */
async function emailCompany(companyId: string, notice: CompanyNotice, attach?: () => Promise<MailAttachment[]>) {
  const owners = await queryRows<{ email: string; lang: MailLang }>(
    `SELECT email, lang FROM company_users WHERE company_id = $1 AND role = 'owner' AND status = 'active'`,
    [companyId],
  );
  let to = owners;
  if (!to.length) {
    const c = await queryOne<{ contact_email: string; lang: MailLang }>(`SELECT contact_email, lang FROM companies WHERE id = $1`, [companyId]);
    to = c?.contact_email ? [{ email: c.contact_email, lang: c.lang }] : [];
  }
  if (!to.length) return;
  const attachments = attach
    ? await attach().catch((error) => {
        console.error("[partner-api] attachment", error);
        return [];
      })
    : [];
  await Promise.all(
    to.map((r) =>
      sendMail({
        ...bilingualMail(
          `${notice.title.en} · ${notice.title.ar}`,
          r.email,
          {
            en: { title: notice.title.en, lines: [notice.body.en], quote: notice.message ?? undefined, link: { href: noticeLink("en", notice.link), label: notice.link.label.en } },
            ar: { title: notice.title.ar, lines: [notice.body.ar], quote: notice.message ?? undefined, link: { href: noticeLink("ar", notice.link), label: notice.link.label.ar } },
          },
          r.lang,
        ),
        attachments,
      }),
    ),
  );
}

/** A notice emailed to one address only (not the company's owners, not its bell): an old address, a new one to confirm */
export async function emailNotice(to: string, lang: MailLang, notice: CompanyNotice, href?: (lang: MailLang) => string) {
  const part = (l: MailLang) => ({
    title: notice.title[l],
    lines: [notice.body[l]],
    quote: notice.message ?? undefined,
    link: { href: href ? href(l) : noticeLink(l, notice.link), label: notice.link.label[l] },
  });
  await sendMail(bilingualMail(`${notice.title.en} · ${notice.title.ar}`, to, { en: part("en"), ar: part("ar") }, lang));
}

/** The link that sets the owner's password (the dashboard's accept-invite page) */
export const welcomeLink = (owner: OwnerLink, lang: MailLang) => `${link(lang, companyNotice("welcome").link.path)}?token=${encodeURIComponent(owner.token)}`;

/** Cleany approved the company: the welcome email, with the link to set its owner's password */
export async function emailWelcome(owner: OwnerLink, message: string | null = null) {
  const n = companyNotice("welcome", { message, days: OWNER_LINK_DAYS });
  const part = (lang: MailLang) => ({ title: n.title[lang], lines: [n.body[lang]], quote: message ?? undefined, link: { href: welcomeLink(owner, lang), label: n.link.label[lang] } });
  await sendMail(bilingualMail(`${n.title.en} · ${n.title.ar}`, owner.email, { en: part("en"), ar: part("ar") }, owner.lang));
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
