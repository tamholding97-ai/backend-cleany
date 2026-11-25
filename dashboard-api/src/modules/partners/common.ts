import type { NextRequest } from "next/server";
import type { Bilingual } from "@cleany/rules/kits";
import { companyNotice, noticeBody, type CompanyEventKind, type CompanyNotice } from "@cleany/rules/partners";
import type { AccountStatus, PartnerStatus } from "@cleany/rules/statuses";
import { OWNER_LINK_DAYS, type OwnerLink } from "@cleany/server/company-owner";
import { bilingualMail, type MailLang } from "@cleany/server/mail-layout";
import type { MailAttachment } from "@cleany/server/mailer";
import { env } from "@/config/env";
import { queryOne, queryRows, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { sendMail } from "@/lib/mailer";
import { hasPermission } from "@/middleware/auth.middleware";
import type { AuthUser } from "@/modules/auth/auth.types";

// What the partner program's pages share (Partners -> Applications, Companies, Wallets): the company as the team
// reads it, its timeline, and telling the company (its bell, and an email to its owners in their language).

export interface CompanyRow {
  id: string;
  kind: "cleany" | "partner";
  ref: string;
  legal_name: string;
  name_en: string;
  name_ar: string;
  tagline_en: string;
  tagline_ar: string;
  about_en: string;
  about_ar: string;
  cr_number: string | null;
  company_type: string | null;
  address: string;
  city: string;
  website: string;
  color: string | null;
  contact_name: string;
  contact_title: string;
  contact_phone: string;
  contact_email: string;
  contact_qid: string | null;
  categories: string[];
  services_other: string;
  areas: string[];
  employees: string | null;
  hours: { days?: string; from?: string; to?: string };
  emergency: string | null;
  partner_status: PartnerStatus;
  partner_status_at: Date | null;
  account_status: AccountStatus;
  activated_at: Date | null;
  activated_by_name: string | null;
  suspended_at: Date | null;
  suspend_reason: string | null;
  commission_pct: string;
  settlement_days: number;
  profile_status: "draft" | "in_review" | "published" | "changes_in_review";
  profile_changes: Record<string, unknown> | null;
  profile_note: string | null;
  profile_sent_at: Date | null;
  profile_reviewed_at: Date | null;
  published_at: Date | null;
  applied_at: Date | null;
  submitted_at: Date | null;
  /** The Partner terms' version accepted when the application was sent (null: before 25 November 2026, or added by Cleany) */
  partner_terms_version: number | null;
  consent_at: Date | null;
  wallet_balance: string;
  lang: "en" | "ar";
  source: string;
  /** Cleany Mart step 6: false for a company that only runs a shop (no services profile; its agreement without the services' clauses) */
  offers_services: boolean;
  created_at: Date;
}

const COLUMNS = `c.id, c.kind, c.ref, c.legal_name, c.name_en, c.name_ar, c.tagline_en, c.tagline_ar, c.about_en, c.about_ar, c.cr_number,
  c.company_type, c.address, c.city, c.website, c.color, c.contact_name, c.contact_title, c.contact_phone, c.contact_email, c.contact_qid, c.categories,
  c.services_other, c.areas, c.employees, c.hours, c.emergency, c.partner_status, c.partner_status_at, c.account_status, c.activated_at,
  a.name AS activated_by_name, c.suspended_at, c.suspend_reason, c.commission_pct, c.settlement_days, c.profile_status, c.profile_changes,
  c.profile_note, c.profile_sent_at, c.profile_reviewed_at, c.published_at, c.applied_at, c.submitted_at, c.consent_at, c.partner_terms_version, c.wallet_balance,
  c.lang, c.source, c.offers_services, c.created_at`;

/** A partner company (locked for the rest of the transaction with `lock`) */
export async function loadCompany(id: string, q?: Queryable, lock = false) {
  const row = /^[0-9a-f-]{36}$/i.test(id)
    ? await queryOne<CompanyRow>(
        `SELECT ${COLUMNS} FROM companies c LEFT JOIN users a ON a.id = c.activated_by
          WHERE c.id = $1 AND c.deleted_at IS NULL AND c.kind = 'partner'${lock ? " FOR UPDATE OF c" : ""}`,
        [id],
        q,
      )
    : null;
  if (!row) throw new AppError("COMPANY_NOT_FOUND", "This company doesn't exist");
  return row;
}

/** The step can't be taken from where the company stands now (someone may have taken it already) */
export const wrongStep = () => new AppError("WRONG_STEP", "This step isn't open for this company now: refresh to see where it stands");

/** The page needs one of these permissions (the company page is shared by Applications and Companies) */
export function requireAny(user: AuthUser, permissions: string[]) {
  if (!permissions.some((p) => hasPermission(user, p))) throw new AppError("PERMISSION_DENIED", "You don't have permission to do this");
}

// ---------------------------------------------------------------- the timeline

export async function addEvent(
  q: Queryable,
  user: AuthUser,
  e: { companyId: string; kind: CompanyEventKind; message?: string | null; data?: Record<string, unknown>; internal?: boolean },
) {
  await q.query(
    `INSERT INTO company_events (company_id, kind, actor_type, actor_id, actor_name, message, data, internal)
     VALUES ($1, $2, 'admin', $3, $4, $5, $6, $7)`,
    [e.companyId, e.kind, user.id, (user.name || user.email).slice(0, 120), e.message ?? null, JSON.stringify(e.data ?? {}), e.internal ?? false],
  );
}

// ---------------------------------------------------------------- telling the company

const dashboardLink = (lang: MailLang, path: string) => `${(env().DASHBOARD_URL ?? env().CORS_ORIGINS[0] ?? "").replace(/\/$/, "")}/${lang}${path}`;
/** A page of the website (before its approval a company has no login: its application is on /{lang}/partner) */
export const websiteLink = (lang: MailLang, path: string) => `${env().WEBSITE_URL.replace(/\/$/, "")}/${lang}${path}`;
const noticeLink = (lang: MailLang, l: CompanyNotice["link"]) => (l.site === "website" ? websiteLink(lang, l.path) : dashboardLink(lang, l.path));

/**
 * The notice in the company's bell (inside the transaction), and the emails to send once it is saved (none with
 * `email: false`, when another email says it). `attach` makes the files they carry then (a file that can't be
 * made is left out: the email still goes).
 */
export async function noticeCompany(
  q: Queryable,
  companyId: string,
  notice: CompanyNotice,
  data: Record<string, unknown> = {},
  options: { email?: boolean; attach?: () => Promise<MailAttachment[]> } = {},
) {
  await q.query(
    `INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [companyId, notice.kind, notice.title.en, notice.title.ar, noticeBody(notice, "en"), noticeBody(notice, "ar"), JSON.stringify(data)],
  );
  return options.email === false ? null : () => emailCompany(companyId, notice, options.attach);
}

/**
 * A notice emailed to one address only (not the company's owners, not its bell): an invitation, a new address to
 * confirm. `href` replaces the notice's link (one with a token).
 */
export async function emailNotice(to: string, lang: MailLang, notice: CompanyNotice, href?: (lang: MailLang) => string) {
  const part = (l: MailLang) => ({
    title: notice.title[l],
    lines: [notice.body[l]],
    quote: notice.message ?? undefined,
    link: { href: href ? href(l) : noticeLink(l, notice.link), label: notice.link.label[l] },
  });
  await sendMail(bilingualMail(`${notice.title.en} · ${notice.title.ar}`, to, { en: part("en"), ar: part("ar") }, lang));
}

/** A dashboard page's address for an email, in the reader's language (/{lang}/company/confirm-email…) */
export const dashboardPage = (lang: MailLang, path: string) => dashboardLink(lang, path);

/** Cleany approved the company: the welcome email, with the link that sets its owner's password */
export async function emailWelcome(owner: OwnerLink, message: string | null) {
  const n = companyNotice("welcome", { message, days: OWNER_LINK_DAYS });
  const part = (lang: MailLang) => ({
    title: n.title[lang],
    lines: [n.body[lang]],
    quote: message ?? undefined,
    link: { href: `${dashboardLink(lang, n.link.path)}?token=${encodeURIComponent(owner.token)}`, label: n.link.label[lang] },
  });
  await sendMail(bilingualMail(`${n.title.en} · ${n.title.ar}`, owner.email, { en: part("en"), ar: part("ar") }, owner.lang));
}

/** The company's owners (its contact email before it has a login), each in their own language */
async function emailCompany(companyId: string, notice: CompanyNotice, attach?: () => Promise<MailAttachment[]>) {
  let to = await queryRows<{ email: string; lang: MailLang }>(
    `SELECT email, lang FROM company_users WHERE company_id = $1 AND role = 'owner' AND status = 'active'`,
    [companyId],
  );
  if (!to.length) {
    const c = await queryOne<{ contact_email: string; lang: MailLang }>(`SELECT contact_email, lang FROM companies WHERE id = $1`, [companyId]);
    to = c?.contact_email ? [{ email: c.contact_email, lang: c.lang }] : [];
  }
  const part = (lang: MailLang) => ({
    title: notice.title[lang],
    lines: [notice.body[lang]],
    quote: notice.message ?? undefined,
    link: { href: noticeLink(lang, notice.link), label: notice.link.label[lang] },
  });
  if (!to.length) return;
  const attachments = attach
    ? await attach().catch((error) => {
        console.error("[api] attachment", error);
        return [];
      })
    : [];
  await Promise.all(to.map((r) => sendMail({ ...bilingualMail(`${notice.title.en} · ${notice.title.ar}`, r.email, { en: part("en"), ar: part("ar") }, r.lang), attachments })));
}

/** Runs the emails without holding up the answer (sendMail never throws; a failure is logged) */
export const later = (...jobs: Array<(() => Promise<unknown>) | null | undefined>) => {
  for (const job of jobs) if (job) void job().catch((error) => console.error("[api] email", error));
};

// ---------------------------------------------------------------- names

export interface Named {
  key: string;
  nameEn: string;
  nameAr: string;
}

export async function categoryNames(keys: string[], q?: Queryable): Promise<Named[]> {
  if (!keys.length) return [];
  const rows = await queryRows<{ key: string; name_en: string; name_ar: string }>(
    `SELECT key, name_en, name_ar FROM service_categories WHERE key = ANY($1::text[]) ORDER BY sort_order, key`,
    [keys],
    q,
  );
  return rows.map((r) => ({ key: r.key, nameEn: r.name_en, nameAr: r.name_ar }));
}

export async function areaNames(keys: string[], q?: Queryable): Promise<Named[]> {
  if (!keys.length) return [];
  const rows = await queryRows<{ key: string; name_en: string; name_ar: string }>(
    `SELECT key, name_en, name_ar FROM service_areas WHERE key = ANY($1::text[]) ORDER BY sort_order, key`,
    [keys],
    q,
  );
  return rows.map((r) => ({ key: r.key, nameEn: r.name_en, nameAr: r.name_ar }));
}

export const bilingual = (n: Named): Bilingual => ({ en: n.nameEn, ar: n.nameAr });

/** The company's name for the audit log and the team's emails */
export const companyLabel = (c: { name_en: string; legal_name: string; ref: string }) => `${c.name_en || c.legal_name || "Company"} (${c.ref})`;

export type Req = NextRequest;
