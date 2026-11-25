import { PARTNER_KIT, type Bilingual, type Lang } from "./kits";
import { formatMoney } from "./money";
import type { PartnerStatus } from "./statuses";

// The partner program, from a company's application to an active partner (BUILD-PLAN.md: Partners), for the
// Companies API (the company's side) and the Dashboard API (Cleany's team) alike:
//  - which step can follow which (PARTNER_MOVES), and who waits for whom;
//  - what an application and a profile still need (their gaps);
//  - the Cleany Partnership Agreement's text with the company's values, IBAN and SWIFT checks;
//  - what the company reads in its bell and its email at each step (companyNotice), and what Cleany's team
//    is emailed when a company does something (teamNotice).

// ---------------------------------------------------------------- the timeline

/** Everything that goes in a company's timeline (company_events.kind) */
export const COMPANY_EVENT_KINDS = [
  // the application
  "applied",
  "reapplied",
  "review_started",
  "info_requested",
  "info_replied",
  "approved",
  "declined",
  "document_added",
  "document_removed",
  // the agreement
  "agreement_sent",
  "agreement_signed",
  "agreement_review_started",
  "agreement_corrections",
  "agreement_verified",
  // the profile
  "profile_sent",
  "profile_published",
  "profile_returned",
  "changes_sent",
  "changes_published",
  "changes_returned",
  // the account
  "activated",
  "suspended",
  "reinstated",
  "terms_changed",
  "categories_changed",
  // money
  "deposit_sent",
  "deposit_confirmed",
  "deposit_rejected",
  // Cleany Mart delivery 8: Cleany's team paid the company its card money (a payout)
  "payout_sent",
  // logins
  "user_invited",
  // Cleany's team's own notes (never shown to the company)
  "note",
  // Cleany's side: a company it invited to apply, or added itself; its contact email changed
  "invited",
  "added_by_cleany",
  "email_change_requested",
  "email_change_cancelled",
  "contact_email_changed",
  // Cleany Mart step 6: a shop added for the company by Cleany's team
  "shop_added",
  // Cleany Mart delivery 7: documents that expire (@cleany/rules/documents): a renewal sent, approved or turned down; a
  // document's date added or corrected
  "document_renewal_sent",
  "document_renewed",
  "document_renewal_rejected",
  "document_date_set",
  // After delivery 8: the trade licence's number added or corrected
  "document_number_set",
] as const;
export type CompanyEventKind = (typeof COMPANY_EVENT_KINDS)[number];

// ---------------------------------------------------------------- moving an application along

/**
 * The steps of the partner program and the statuses each can start from. The company submits, replies, signs and
 * sends its profile; Cleany's team does the rest. A move from any other status is refused (WRONG_STEP).
 */
export const PARTNER_MOVES = {
  // the company
  submit: { from: ["draft", "declined"], to: "submitted" },
  reply: { from: ["info_required"], to: "under_review" },
  sign: { from: ["contract_sent", "corrections_required"], to: "contract_submitted" },
  startProfile: { from: ["contract_verified"], to: "profile_creation" },
  sendProfile: { from: ["contract_verified", "profile_creation"], to: "profile_review" },
  // Cleany's team
  startReview: { from: ["submitted"], to: "under_review" },
  requestInfo: { from: ["submitted", "under_review"], to: "info_required" },
  approve: { from: ["submitted", "under_review", "info_required"], to: "approved" },
  decline: {
    from: ["submitted", "under_review", "info_required", "approved", "contract_sent", "contract_submitted", "contract_review", "corrections_required"],
    to: "declined",
  },
  sendAgreement: { from: ["approved", "contract_sent", "corrections_required"], to: "contract_sent" },
  startVerification: { from: ["contract_submitted"], to: "contract_review" },
  verify: { from: ["contract_submitted", "contract_review"], to: "contract_verified" },
  corrections: { from: ["contract_submitted", "contract_review"], to: "corrections_required" },
  publishProfile: { from: ["profile_review"], to: "active" },
  returnProfile: { from: ["profile_review"], to: "profile_creation" },
} as const satisfies Record<string, { from: readonly PartnerStatus[]; to: PartnerStatus }>;
export type PartnerMove = keyof typeof PARTNER_MOVES;

export const canMove = (move: PartnerMove, status: PartnerStatus) => (PARTNER_MOVES[move].from as readonly PartnerStatus[]).includes(status);

/** Applications waiting for Cleany's team (to review, approve, send or verify the agreement) */
export const WAITING_FOR_CLEANY: readonly PartnerStatus[] = ["submitted", "under_review", "approved", "contract_submitted", "contract_review"];
/** Applications waiting for the company (information, its signature, corrections) */
export const WAITING_FOR_COMPANY: readonly PartnerStatus[] = ["info_required", "contract_sent", "corrections_required"];
/** The application stage (Partners -> Applications): sent, and not yet past a verified agreement */
export const APPLICATION_STAGE: readonly PartnerStatus[] = [...WAITING_FOR_CLEANY, ...WAITING_FOR_COMPANY, "declined"];
/** Past the application: the agreement is verified (Partners -> Companies) */
export const COMPANY_STAGE: readonly PartnerStatus[] = ["contract_verified", "profile_creation", "profile_review", "active"];

/** The company can change its application and its documents: before sending it, when asked, or to apply again */
export const applicationEditable = (s: PartnerStatus) => s === "draft" || s === "info_required" || s === "declined";

/**
 * Logins come with the approval. Before it, a company has none: it applies, and answers Cleany's questions, on
 * the website (cleany.qa/partner) or in the Team app, with its email confirmed by a code. Approving it makes its
 * owner's login (an emailed link to set the password); its logins sign in from then on, unless it is declined.
 */
export const BEFORE_APPROVAL: readonly PartnerStatus[] = ["draft", "submitted", "under_review", "info_required"];
export const canSignIn = (s: PartnerStatus) => !BEFORE_APPROVAL.includes(s) && s !== "declined";
/** Where the website's application (without a login) applies: before the approval, and declined (to apply again) */
export const isApplying = (s: PartnerStatus) => BEFORE_APPROVAL.includes(s) || s === "declined";
/** The company's profile can be edited once its agreement is verified */
export const profileEditable = (s: PartnerStatus) => (COMPANY_STAGE as readonly string[]).includes(s);

// ---------------------------------------------------------------- the application

export interface Hours {
  /** the partner kit's days: sun_thu · sat_thu · all_week */
  days?: string;
  /** "08:00" */
  from?: string;
  to?: string;
}

export interface ApplicationFields {
  legalName: string;
  nameEn: string;
  nameAr: string;
  crNumber: string;
  companyType: string | null;
  address: string;
  city: string;
  website: string;
  contactName: string;
  contactTitle: string;
  contactPhone: string;
  contactEmail: string;
  /** The contact person's residence permit (QID) number: 11 digits, optional */
  contactQid: string;
  /** service_categories.key */
  categories: string[];
  servicesOther: string;
  /** service_areas.key */
  areas: string[];
  employees: string | null;
  hours: Hours;
  emergency: string | null;
}

/**
 * What the application asks for, in the form's order. Optional here: the CR number and the QID (checked when given; an applicant must give the QID: applicantGaps),
 * contactTitle, website, nameAr, servicesOther, and every document.
 */
export const APPLICATION_REQUIRED = [
  "legalName",
  "nameEn",
  "companyType",
  "address",
  "city",
  "contactName",
  "contactPhone",
  "contactEmail",
  "categories",
  "areas",
  "employees",
  "hours",
  "emergency",
] as const;
/** A required field that is empty, or an optional one given in the wrong form (crNumber, contactQid), or (an applicant) a required document */
export type ApplicationGap = (typeof APPLICATION_REQUIRED)[number] | "crNumber" | "contactQid" | `doc_${string}`;

/** A Qatari CR number: digits, with a branch after a slash (123456/1) */
export const CR_NUMBER = /^[0-9]{3,12}(\/[0-9]{1,4})?$/;
/** A Qatari residence permit (QID) number: 11 digits */
export const QID = /^[0-9]{11}$/;
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export const hoursComplete = (h: Hours | null | undefined) =>
  Boolean(h?.days && PARTNER_KIT.days.some((d) => d.k === h.days) && h.from && h.to && TIME.test(h.from) && TIME.test(h.to) && h.from < h.to);

/** What an application still needs before it can be sent: its required fields, and the optional ones in their form */
export function applicationGaps(a: ApplicationFields): ApplicationGap[] {
  const gaps: ApplicationGap[] = [];
  for (const field of APPLICATION_REQUIRED) {
    const value = a[field];
    const missing =
      field === "hours" ? !hoursComplete(a.hours) : Array.isArray(value) ? value.length === 0 : value === null || value === undefined || String(value).trim() === "";
    if (missing) gaps.push(field);
  }
  const cr = (a.crNumber ?? "").trim();
  if (cr && !CR_NUMBER.test(cr)) gaps.push("crNumber");
  const qid = (a.contactQid ?? "").trim();
  if (qid && !QID.test(qid)) gaps.push("contactQid");
  return gaps;
}

/**
 * What an application from the website still needs before it's sent (or a reply to Cleany's request): the gaps above,
 * plus the contact's QID and the documents the partner kit marks required (the CR certificate and the trade licence),
 * as doc_cr / doc_trade. `documents`: the kinds uploaded. Cleany's team adding a company itself keeps applicationGaps.
 */
export function applicantGaps(a: ApplicationFields, documents: string[]): ApplicationGap[] {
  const gaps = applicationGaps(a);
  if (!(a.contactQid ?? "").trim()) gaps.push("contactQid");
  const have = new Set(documents);
  for (const d of PARTNER_KIT.doc_kinds) if (d.required && !have.has(d.k)) gaps.push(`doc_${d.k}`);
  return gaps;
}

/** The documents a company sends (the partner kit's doc_kinds), as attachment purposes: doc_cr, doc_license… */
export const DOCUMENT_KINDS = PARTNER_KIT.doc_kinds.map((d) => d.k);
export const documentPurpose = (kind: string) => `doc_${kind}`;
export const documentKind = (purpose: string) => purpose.replace(/^doc_/, "");
export const DOCUMENT_LIMITS = { maxMb: PARTNER_KIT.upload.max_mb, maxFiles: PARTNER_KIT.upload.max_files, types: PARTNER_KIT.upload.types };

// ---------------------------------------------------------------- the profile

/** What customers see of a company, reviewed by Cleany (pictures too: the logo and the cover) */
export const PROFILE_FIELDS = ["nameEn", "nameAr", "taglineEn", "taglineAr", "aboutEn", "aboutAr", "color", "areas", "hours", "emergency", "website"] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

export interface ProfileFields {
  nameEn: string;
  nameAr: string;
  taglineEn: string;
  taglineAr: string;
  aboutEn: string;
  aboutAr: string;
  /** "#3E7C6B" */
  color: string | null;
  areas: string[];
  hours: Hours;
  emergency: string | null;
  website: string;
}

const sameValue = (a: unknown, b: unknown) => {
  const norm = (v: unknown) => (Array.isArray(v) ? [...v].sort() : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort()) : (v ?? null));
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
};

/**
 * A published profile changed: what now waits for Cleany. The change joins what was already waiting; a field back
 * to its published value no longer waits. null: nothing waits.
 */
export function pendingProfile(live: ProfileFields, waiting: Partial<ProfileFields> | null, change: Partial<ProfileFields>): Partial<ProfileFields> | null {
  const next: Partial<ProfileFields> = { ...(waiting ?? {}), ...change };
  const out: Record<string, unknown> = {};
  for (const k of PROFILE_FIELDS) {
    if (next[k] !== undefined && !sameValue(next[k], live[k])) out[k] = next[k];
  }
  return Object.keys(out).length ? (out as Partial<ProfileFields>) : null;
}

export type ProfileGap = "name" | "about" | "logo" | "categories" | "services" | "areas" | "hours" | "contact";

/**
 * What a profile still needs before it is sent for review (the Team app's gaps): its name and about in both
 * languages, a logo, the categories it works in, at least one service, its areas, its hours, and a contact
 * person for Cleany.
 */
export function profileGaps(p: ProfileFields, extra: { logo: boolean; categories: number; services: number; contactName: string; contactPhone: string }): ProfileGap[] {
  const gaps: ProfileGap[] = [];
  if (!p.nameEn.trim() || !p.nameAr.trim()) gaps.push("name");
  if (!p.aboutEn.trim() || !p.aboutAr.trim()) gaps.push("about");
  if (!extra.logo) gaps.push("logo");
  if (extra.categories === 0) gaps.push("categories");
  if (extra.services === 0) gaps.push("services");
  if (p.areas.length === 0) gaps.push("areas");
  if (!hoursComplete(p.hours)) gaps.push("hours");
  if (!extra.contactName.trim() || !extra.contactPhone.trim()) gaps.push("contact");
  return gaps;
}

// ---------------------------------------------------------------- the agreement

export interface AgreementTerms {
  commissionPct: number;
  /** payout days after an online payment (the kit's payment_days) */
  settlementDays: number;
  noticeDays: number;
  termMonths: number;
  /** "2026-11-17" */
  startDate: string;
}

export interface AgreementParty {
  legalName: string;
  crNumber: string;
  address: string;
}

export interface AgreementAnnex {
  version: number;
  /** Its wording waits for Cleany's approval (the dashboard says so to Cleany's team) */
  draft: boolean;
  title: Bilingual;
  intro: Bilingual;
  clauses: Array<{ h: Bilingual; p: Bilingual }>;
}

export interface AgreementDocument {
  version: number;
  title: Bilingual;
  parties: Bilingual;
  clauses: Array<{ h: Bilingual; p: Bilingual }>;
  signNote: Bilingual;
  /** Cleany Facility Services W.L.L.'s name and address */
  cleany: Bilingual;
  /** Cleany Mart step 6: the Cleany Mart annex, for a company that runs a shop (absent: none) */
  annex?: AgreementAnnex | null;
}

/** A shop in the Cleany Mart annex: its name and Cleany's fee on its products */
export interface AgreementShop {
  name: Bilingual;
  commissionPct: number;
}

/** The default terms (the `fees` setting, from the partner kit's terms_default) */
export const DEFAULT_TERMS = {
  commissionPct: PARTNER_KIT.terms_default.commission_pct,
  settlementDays: PARTNER_KIT.terms_default.payment_days,
  noticeDays: PARTNER_KIT.terms_default.notice_days,
  termMonths: PARTNER_KIT.terms_default.term_months,
};

/** "17 November 2026" · "17 نوفمبر 2026" (Latin digits, as the dashboard writes them) */
export function formatDay(day: string, lang: Lang) {
  const [y, m, d] = day.slice(0, 10).split("-").map(Number);
  const date = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-u-nu-latn" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}

const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (all, key: string) => values[key] ?? all);
const list = (items: Bilingual[], lang: Lang) => items.map((i) => (lang === "ar" ? i.ar || i.en : i.en)).join(lang === "ar" ? "، " : ", ");
const pct = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value);

/**
 * The Cleany Partnership Agreement (the partner kit's contract) with the company's values filled in, in English and
 * Arabic. `date` is the day it is signed (or, before that, today). Missing details show as a dotted line.
 * Cleany Mart step 6: `services` null for a company that only runs a shop (the services' clauses are left out and the
 * shop's purpose comes first); `shops` (its shops, with Cleany's fee for each) adds the Cleany Mart annex.
 */
export function agreementDocument(input: {
  terms: AgreementTerms;
  party: AgreementParty;
  services: Bilingual[] | null;
  areas: Bilingual[];
  date: string;
  shops?: AgreementShop[] | null;
}): AgreementDocument {
  const k = PARTNER_KIT.contract;
  const blank = "…………";
  const values = (lang: Lang): Record<string, string> => ({
    date: formatDay(input.date, lang),
    cleany: lang === "ar" ? PARTNER_KIT.cleany_party.ar : PARTNER_KIT.cleany_party.en,
    company: input.party.legalName.trim() || blank,
    cr: input.party.crNumber.trim() || blank,
    address: input.party.address.trim() || blank,
    services: list(input.services ?? [], lang) || blank,
    shops: (input.shops ?? []).map((s) => `${lang === "ar" ? s.name.ar || s.name.en : s.name.en} (${pct(s.commissionPct)}%)`).join(lang === "ar" ? "، " : ", ") || blank,
    areas: list(input.areas, lang) || blank,
    commission: pct(input.terms.commissionPct),
    payment_days: String(input.terms.settlementDays),
    start_date: formatDay(input.terms.startDate, lang),
    term_months: String(input.terms.termMonths),
    notice_days: String(input.terms.noticeDays),
  });
  const en = values("en");
  const ar = values("ar");
  const both = (b: { en: string; ar: string }) => ({ en: fill(b.en, en), ar: fill(b.ar, ar) });
  const all = k.clauses as Array<{ h: Bilingual; p: Bilingual; services?: boolean }>;
  // A company that only runs a shop: no services' clauses, the shop's purpose first
  const clauses = input.services === null ? [k.shop_purpose, ...all.filter((c) => !c.services)] : all;
  const m = PARTNER_KIT.mart_annex;
  const annex: AgreementAnnex | null = input.shops?.length
    ? { version: m.version, draft: m.draft, title: { ...m.title }, intro: both(m.intro), clauses: m.clauses.map((c) => ({ h: { ...c.h }, p: both(c.p) })) }
    : null;
  return {
    version: k.version,
    title: { ...k.title },
    parties: both(k.parties),
    clauses: clauses.map((c) => ({ h: { ...c.h }, p: both(c.p) })),
    signNote: { ...(k.sign_note as Bilingual) },
    cleany: { ...PARTNER_KIT.cleany_party },
    ...(annex ? { annex } : {}),
  };
}

/**
 * Cleany Mart step 6: past its onboarding, a company can be sent an updated agreement (new terms, the Cleany Mart
 * annex once it runs a shop): it keeps working under the one in force until the new one is verified, and its status
 * doesn't move while it signs and Cleany checks it.
 */
export const AGREEMENT_UPDATE_FROM: readonly PartnerStatus[] = ["contract_verified", "profile_creation", "profile_review", "active"];
export const agreementUpdate = (s: PartnerStatus) => AGREEMENT_UPDATE_FROM.includes(s);
/** Where a company's onboarding goes once its agreement is verified: its services profile next, or (only a shop) done */
export const afterAgreement = (offersServices: boolean): PartnerStatus => (offersServices ? "contract_verified" : "active");

/**
 * What the company reads about where it stands (the partner kit's statuses). A company that only runs a shop (Mart
 * step 6) has no services profile: once its agreement is verified, its shop comes next.
 */
export function partnerStatusInfo(status: PartnerStatus, offersServices = true): Bilingual | null {
  if (!offersServices && status === "active") {
    return {
      en: "Your agreement is verified. Your shop shows in the Cleany app once it's ready (a branch, products in stock and its logo) and Cleany has activated your company.",
      ar: "تم التحقق من اتفاقيتك. يظهر متجرك في تطبيق كليني عندما يصبح جاهزًا (فرع ومنتجات متوفرة وشعاره) وبعد أن تفعّل كليني شركتك.",
    };
  }
  const s = PARTNER_KIT.statuses[status];
  return s ? { en: s.info_en, ar: s.info_ar } : null;
}

export const AGREEMENT_VERSION = PARTNER_KIT.contract.version;

/** "qa58 dohb 0000…" -> "QA58DOHB0000…" */
export const normalizeIban = (value: string) => value.replace(/[\s-]+/g, "").toUpperCase();

/** A Qatari IBAN: QA, 2 check digits, the bank's 4 letters and 21 letters or digits, with a correct checksum */
export function isQatarIban(value: string) {
  const iban = normalizeIban(value);
  if (!/^QA[0-9]{2}[A-Z]{4}[A-Z0-9]{21}$/.test(iban)) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const ch of moved) {
    const n = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const digit of n) rest = (rest * 10 + Number(digit)) % 97;
  }
  return rest === 1;
}

/** "QA58 DOHB 0000 1234 5678 90AB CDEF G" */
export const formatIban = (value: string) => normalizeIban(value).replace(/(.{4})/g, "$1 ").trim();

/** A SWIFT / BIC code: 8 or 11 letters and digits (QNBAQAQA, QNBAQAQAXXX) */
export const isSwift = (value: string) => /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(value.trim().toUpperCase());

// ---------------------------------------------------------------- bank transfers into the wallet

export interface WalletSettings {
  activationAmount: number;
  minDeposit: number;
  maxPendingTransfers: number;
  methods: string[];
  /** Cleany's bank account, shown to companies for their transfers */
  bank: { bank: string; name: string; iban: string; swift: string };
}

/** The most a single transfer can add */
export const MAX_DEPOSIT = 100_000;

/** Why a bank transfer can't be sent (the Companies API answers these codes), or null */
export function depositProblem(amount: number, settings: Pick<WalletSettings, "minDeposit" | "maxPendingTransfers">, pending: number) {
  if (!Number.isFinite(amount) || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) return "AMOUNT_INVALID" as const;
  if (amount < settings.minDeposit) return "BELOW_MINIMUM" as const;
  if (amount > MAX_DEPOSIT) return "ABOVE_MAXIMUM" as const;
  if (pending >= settings.maxPendingTransfers) return "TOO_MANY_PENDING" as const;
  return null;
}

// ---------------------------------------------------------------- what the company is told

/** The wallet's notices (transfers, funds, adjustments, low balance, order fees): the dashboard's, never the Team
 *  app's (it has no wallet; decided 15 November) */
export const WALLET_NOTICE_KINDS = ["transfer_received", "funds_added", "transfer_rejected", "wallet_adjustment", "low_balance", "order_charged", "order_fee", "fee_refunded", "payout_sent"];

export interface CompanyNotice {
  /** company_notices.kind */
  kind: string;
  title: Bilingual;
  body: Bilingual;
  /** A message from Cleany's team, as it was written (shown quoted) */
  message?: string | null;
  /**
   * The page the email's button opens: a company page of the dashboard (/company/…), or with `site: "website"` a
   * page of the website (before the approval the company has no login: its application is on cleany.qa/partner)
   */
  link: { path: string; label: Bilingual; site?: "website" };
}

const GETTING_STARTED = { path: "/company/getting-started", label: { en: "Open Getting started", ar: "فتح صفحة البدء" } };
const APPLICATION = { path: "/partner", site: "website" as const, label: { en: "Open your application", ar: "فتح طلبك" } };
const REPLY = { path: "/partner", site: "website" as const, label: { en: "Reply to Cleany", ar: "الرد على كليني" } };
/** The owner's first login: the sender adds the link's token (?token=…) */
const SET_PASSWORD = { path: "/company/accept-invite", label: { en: "Set my password", ar: "تعيين كلمة المرور" } };
const DOCUMENTS = { path: "/company/documents", label: { en: "Open the agreement", ar: "فتح الاتفاقية" } };
const PROFILE = { path: "/company/profile", label: { en: "Open your profile", ar: "فتح ملف الشركة" } };
const WALLET = { path: "/company/wallet", label: { en: "Open your wallet", ar: "فتح المحفظة" } };
const OVERVIEW = { path: "/company", label: { en: "Open your dashboard", ar: "فتح لوحة التحكم" } };

type NoticeValues = {
  message?: string | null;
  company?: Bilingual;
  amount?: number;
  balance?: number;
  reference?: string | null;
  commissionPct?: number;
  settlementDays?: number;
  categories?: Bilingual[];
  /** reinstated: back to active (it was activated before) or to waiting for activation */
  active?: boolean;
  /** welcome: how many days the link to set the password works; email_confirm: the link's */
  days?: number;
  /** invited: the email the invitation went to (filled in on the partner page); contact_email_changed: the new one */
  email?: string;
  /** contact_email_changed: the company is still applying (no login yet: its application is on the website) */
  applying?: boolean;
};

/** What the company reads in its bell and its email at each step, in English and Arabic */
export function companyNotice(kind: string, v: NoticeValues = {}): CompanyNotice {
  const money = (lang: Lang) => formatMoney(v.amount ?? 0, lang);
  const ref = v.reference ? ` · ${v.reference}` : "";
  const message = v.message ?? null;
  switch (kind) {
    case "applied":
      return {
        kind,
        title: { en: "Application received", ar: "استلمنا طلبك" },
        body: {
          en: "Thank you for applying to become a Cleany partner. Our partnerships team will review your application and email you at each step.",
          ar: "شكرًا لتقديمك طلب الانضمام إلى شركاء كليني. سيراجع فريق الشراكات طلبك، وسنراسلك عند كل خطوة.",
        },
        link: APPLICATION,
      };
    case "info_requested":
      return {
        kind,
        title: { en: "We need a little more information", ar: "نحتاج إلى بعض المعلومات الإضافية" },
        body: {
          en: "Read the message from Cleany's partnerships team, then reply on Cleany's website: open your application and confirm your email with the code we send you.",
          ar: "اقرأ رسالة فريق الشراكات في كليني، ثم أرسل ردّك على موقع كليني: افتح طلبك وأكّد بريدك الإلكتروني بالرمز الذي نرسله إليك.",
        },
        message,
        link: REPLY,
      };
    case "apply_reminder":
      // An application started on the website a day ago and not sent (emailed once; not in the bell)
      return {
        kind,
        title: { en: "Your Cleany application is waiting", ar: "طلبك في كليني بانتظارك" },
        body: {
          en: "You started an application to become a Cleany partner but haven't sent it yet. Your answers are saved: open your application, confirm your email with the code we send you, and finish it.",
          ar: "بدأت طلب الانضمام إلى شركاء كليني لكنك لم ترسله بعد. إجاباتك محفوظة: افتح طلبك، وأكّد بريدك الإلكتروني بالرمز الذي نرسله إليك، ثم أكمله.",
        },
        link: { ...APPLICATION, label: { en: "Finish my application", ar: "إكمال طلبي" } },
      };
    case "welcome": {
      // The approval's email when the company has no login yet (its bell keeps "approved")
      const days = v.days ?? 7;
      return {
        kind,
        title: { en: "Welcome to Cleany: your application is approved", ar: "مرحبًا بك في كليني: تمت الموافقة على طلبك" },
        body: {
          en: `Set your password to sign in to your Cleany dashboard, where you'll sign the Cleany Partnership Agreement (we'll send it to you shortly) and set up your company. The link works for ${days} days: if it runs out, ask for a new one from your application on Cleany's website.`,
          ar: `عيّن كلمة المرور لتسجيل الدخول إلى لوحة تحكم كليني، حيث ستوقّع اتفاقية الشراكة مع كليني (سنرسلها إليك قريبًا) وتُعدّ ملف شركتك. يعمل الرابط لمدة ${days} أيام، وإذا انتهت صلاحيته يمكنك طلب رابط جديد من طلبك على موقع كليني.`,
        },
        message,
        link: SET_PASSWORD,
      };
    }
    case "approved":
      return {
        kind,
        title: { en: "Your application is approved", ar: "تمت الموافقة على طلبك" },
        body: {
          en: "Your documents are approved. We're preparing your Cleany Partnership Agreement and will send it to you shortly.",
          ar: "تمت الموافقة على مستنداتك، ونعمل على إعداد اتفاقية الشراكة مع كليني وسنرسلها إليك قريبًا.",
        },
        message,
        link: GETTING_STARTED,
      };
    case "declined":
      return {
        kind,
        title: { en: "Your application wasn't approved", ar: "لم تتم الموافقة على طلبك" },
        body: {
          en: "We're unable to approve your application at this time. You can update it and apply again on Cleany's website.",
          ar: "نعتذر، لم نتمكن من الموافقة على طلبك في الوقت الحالي. يمكنك تحديثه والتقديم من جديد على موقع كليني.",
        },
        message,
        link: APPLICATION,
      };
    case "agreement_sent":
      return {
        kind,
        title: { en: "Your agreement is ready to sign", ar: "اتفاقيتك جاهزة للتوقيع" },
        body: {
          en: "Read the Cleany Partnership Agreement, fill in your details and sign it online, from Documents & agreement.",
          ar: "اقرأ اتفاقية شراكة كليني، وأكمل بياناتك، ووقّعها إلكترونيًا من صفحة المستندات والاتفاقية.",
        },
        message,
        link: DOCUMENTS,
      };
    case "agreement_corrections":
      return {
        kind,
        title: { en: "Your agreement needs a correction", ar: "اتفاقيتك تحتاج إلى تصحيح" },
        body: {
          en: "Some details in your agreement need to be corrected. Read the message from our team, update the details and sign again.",
          ar: "تحتاج بعض بيانات الاتفاقية إلى تصحيح. اقرأ رسالة فريقنا، ثم حدّث البيانات ووقّع من جديد.",
        },
        message,
        link: DOCUMENTS,
      };
    case "agreement_update":
      return {
        kind,
        title: { en: "An updated agreement to sign", ar: "اتفاقية محدّثة بانتظار توقيعك" },
        body: {
          en: "Cleany sent you an updated Cleany Partnership Agreement. Read it and sign it online, from Documents & agreement; the one in force stays until Cleany verifies the new one.",
          ar: "أرسلت لك كليني نسخة محدّثة من اتفاقية شراكة كليني. اقرأها ووقّعها إلكترونيًا من صفحة المستندات والاتفاقية، وتبقى الاتفاقية السارية معمولًا بها حتى تتحقق كليني من الجديدة.",
        },
        message,
        link: DOCUMENTS,
      };
    case "agreement_update_verified":
      return {
        kind,
        title: { en: "Your updated agreement is in force", ar: "اتفاقيتك المحدّثة سارية الآن" },
        body: {
          en: "Cleany verified your updated agreement: it replaces the one before. Your copy, countersigned by Cleany, is in Documents & agreement.",
          ar: "تحققت كليني من اتفاقيتك المحدّثة، وهي تحل محل السابقة. نسختك الموقّعة من كليني متاحة في صفحة المستندات والاتفاقية.",
        },
        link: DOCUMENTS,
      };
    case "agreement_verified_shop":
      return {
        kind,
        title: { en: "Your agreement is verified", ar: "تم التحقق من اتفاقيتك" },
        body: {
          en: "Welcome on board! For each order you accept, Cleany's fee for your shop is taken from your wallet. Your copy, countersigned by Cleany, is in Documents & agreement. Next: add the activation amount to your wallet and get your shop ready (a branch, products in stock and its logo); Cleany then activates you.",
          ar: "أهلًا بك شريكًا في كليني! عن كل طلب تقبله تُخصم عمولة كليني الخاصة بمتجرك من محفظتك. نسختك الموقّعة من كليني متاحة في صفحة المستندات والاتفاقية. الخطوة التالية: أضف مبلغ التفعيل إلى محفظتك وجهّز متجرك (فرع ومنتجات متوفرة وشعاره)، ثم تفعّل كليني حسابك.",
        },
        link: GETTING_STARTED,
      };
    case "shop_added":
      return {
        kind,
        title: { en: "Your shop is on Cleany Mart", ar: "متجرك على كليني مارت" },
        body: {
          en: `Cleany added your shop${v.company ? ` ${v.company.en}` : ""} to Cleany Mart. Add its branches, products and logo from Shop; Cleany makes it live once it's ready.`,
          ar: `أضافت كليني متجرك${v.company ? ` ${v.company.ar || v.company.en}` : ""} إلى كليني مارت. أضف فروعه ومنتجاته وشعاره من صفحة المتجر، وتنشره كليني عند اكتماله.`,
        },
        message,
        link: { path: "/company/shop", label: { en: "Open your shop", ar: "فتح المتجر" } },
      };
    case "agreement_verified":
      return {
        kind,
        title: { en: "Your agreement is verified", ar: "تم التحقق من اتفاقيتك" },
        body: {
          en: `Welcome on board! Each order a customer books with you takes ${pct(v.commissionPct ?? 0)}% of its value from your wallet. Your copy, countersigned by Cleany, is in Documents & agreement. Next, complete your company profile and send it for review.`,
          ar: `أهلًا بك شريكًا في كليني! يُخصم من محفظتك ${pct(v.commissionPct ?? 0)}% من قيمة كل طلب يحجزه عميل معك. نسختك الموقّعة من كليني متاحة في صفحة المستندات والاتفاقية. الخطوة التالية: أكمل ملف شركتك وأرسله للمراجعة.`,
        },
        link: PROFILE,
      };
    case "agreement_signed":
      // The company signed: its copy (a PDF) goes with the email
      return {
        kind,
        title: { en: "Thank you for signing your agreement", ar: "شكرًا لتوقيعك الاتفاقية" },
        body: {
          en: "Cleany's partnerships team will check your agreement and email you. A copy of what you signed is attached to this email, and you can download it any time from Documents & agreement.",
          ar: "سيراجع فريق الشراكات في كليني اتفاقيتك ويراسلك. نسخة مما وقّعته مرفقة بهذا البريد، ويمكنك تنزيلها في أي وقت من صفحة المستندات والاتفاقية.",
        },
        link: DOCUMENTS,
      };
    case "invited": {
      // Cleany invites a company to apply (Partners -> Companies -> Add company): emailed, not in a bell
      const q = v.email ? `?email=${encodeURIComponent(v.email)}` : "";
      return {
        kind,
        title: { en: "Cleany invites you to become a partner", ar: "تدعوك كليني للانضمام إلى شركائها" },
        body: {
          en: "Cleany's partnerships team invites your company to join Cleany and receive customers' bookings through the Cleany app. Open the application, confirm your email with the code we send you, and fill it in: your answers are saved as you go.",
          ar: "يدعو فريق الشراكات في كليني شركتك للانضمام إلى كليني واستقبال حجوزات العملاء عبر تطبيق كليني. افتح الطلب، وأكّد بريدك الإلكتروني بالرمز الذي نرسله إليك، ثم أكمله: تُحفظ إجاباتك أولًا بأول.",
        },
        message,
        link: { path: `/partner${q}`, site: "website", label: { en: "Open the application", ar: "فتح الطلب" } },
      };
    }
    case "email_confirm":
      // Sent to the new address Cleany's team gave: the change happens when it is confirmed (not in a bell)
      return {
        kind,
        title: { en: "Confirm your company's new email", ar: "أكّد البريد الإلكتروني الجديد لشركتك" },
        body: {
          en: `Cleany's team is changing your company's contact email to this address. Confirm it to finish: until then nothing changes. The link works for ${v.days ?? 3} days.`,
          ar: `يغيّر فريق كليني البريد الإلكتروني لشركتك إلى هذا العنوان. أكّده لإتمام التغيير، ولن يتغيّر شيء قبل ذلك. يعمل الرابط لمدة ${v.days ?? 3} أيام.`,
        },
        message,
        link: { path: "/company/confirm-email", label: { en: "Confirm this email", ar: "تأكيد هذا البريد" } },
      };
    case "contact_email_changed":
      return {
        kind,
        title: { en: "Your contact email changed", ar: "تغيّر البريد الإلكتروني لشركتك" },
        body: v.applying
          ? {
              en: `Your company's contact email is now ${v.email ?? ""}. Use it to open your application on Cleany's website.`,
              ar: `أصبح البريد الإلكتروني لشركتك ${v.email ?? ""}. استخدمه لفتح طلبك على موقع كليني.`,
            }
          : {
              en: `Your company's contact email is now ${v.email ?? ""}. If it was your login's email, sign in with the new one from now on.`,
              ar: `أصبح البريد الإلكتروني لشركتك ${v.email ?? ""}. إذا كان بريد تسجيل دخولك، فسجّل الدخول بالبريد الجديد من الآن.`,
            },
        link: v.applying ? APPLICATION : OVERVIEW,
      };
    case "email_changed_old":
      // Sent to the address that was replaced (not in a bell)
      return {
        kind,
        title: { en: "Your company's email on Cleany was changed", ar: "تم تغيير البريد الإلكتروني لشركتك في كليني" },
        body: {
          en: `Your company's contact email on Cleany is now ${v.email ?? ""}, and this address no longer opens its account. If you didn't expect this, reply to this email or contact Cleany's partnerships team.`,
          ar: `أصبح البريد الإلكتروني لشركتك في كليني ${v.email ?? ""}، ولم يعد هذا العنوان يفتح حسابها. إذا لم تكن تتوقع ذلك، فردّ على هذا البريد أو تواصل مع فريق الشراكات في كليني.`,
        },
        link: OVERVIEW,
      };
    case "profile_published":
      return {
        kind,
        title: { en: "Your profile is published", ar: "تم نشر ملف شركتك" },
        body: {
          en: "Cleany published your company profile. Customers find you in the app while your account is active and your categories' wallets have money.",
          ar: "نشرت كليني ملف شركتك. يجدك العملاء في التطبيق ما دام حسابك مفعّلًا وفي محافظ فئاتك رصيد.",
        },
        link: PROFILE,
      };
    case "profile_returned":
      return {
        kind,
        title: { en: "Your profile needs a few changes", ar: "ملف شركتك يحتاج إلى بعض التعديلات" },
        body: { en: "Update your company profile and send it again.", ar: "حدّث ملف شركتك وأرسله من جديد." },
        message,
        link: PROFILE,
      };
    case "changes_published":
      return {
        kind,
        title: { en: "Your profile changes are live", ar: "تعديلات ملفك متاحة الآن" },
        body: { en: "Customers now see the new version of your company profile.", ar: "يرى العملاء الآن النسخة الجديدة من ملف شركتك." },
        link: PROFILE,
      };
    case "changes_returned":
      return {
        kind,
        title: { en: "Your profile changes weren't approved", ar: "لم تتم الموافقة على تعديلات ملفك" },
        body: {
          en: "Customers still see your published profile. Your changes are kept: update them and send them again.",
          ar: "يبقى ملفك المنشور ظاهرًا للعملاء. احتفظنا بتعديلاتك: حدّثها وأرسلها من جديد.",
        },
        message,
        link: PROFILE,
      };
    case "activated":
      return {
        kind,
        title: { en: "Your company is active", ar: "تم تفعيل شركتك" },
        body: {
          en: "Cleany activated your company account. Your services show in the app while their category's wallet has money.",
          ar: "فعّلت كليني حساب شركتك. تظهر خدماتك في التطبيق ما دام في محفظة فئتها رصيد.",
        },
        link: OVERVIEW,
      };
    case "suspended":
      return {
        kind,
        title: { en: "Your company account is suspended", ar: "تم إيقاف حساب شركتك" },
        body: {
          en: "Customers can't see or book your services for now. Contact Cleany's partnerships team if you have a question.",
          ar: "لا يمكن للعملاء رؤية خدماتك أو حجزها حاليًا. تواصل مع فريق الشراكات في كليني إن كان لديك سؤال.",
        },
        message,
        link: OVERVIEW,
      };
    case "reinstated":
      return {
        kind,
        title: { en: "Your company account is reinstated", ar: "تمت إعادة تفعيل حساب شركتك" },
        body: v.active
          ? { en: "Your company account is active again.", ar: "أصبح حساب شركتك مفعّلًا من جديد." }
          : { en: "Your company account is back to waiting for activation.", ar: "عاد حساب شركتك إلى انتظار التفعيل." },
        link: OVERVIEW,
      };
    case "transfer_received":
      return {
        kind,
        title: { en: "Transfer received for checking", ar: "استلمنا التحويل للمراجعة" },
        body: {
          en: `${money("en")}${ref}. We'll add it to your wallet once it reaches our account.`,
          ar: `${money("ar")}${ref}. سنضيفه إلى محفظتك عند وصوله إلى حسابنا.`,
        },
        link: WALLET,
      };
    case "funds_added":
      return {
        kind,
        title: { en: "Funds added to your wallet", ar: "تمت إضافة الرصيد إلى محفظتك" },
        body: {
          en: `${money("en")}${ref} is in your main wallet. Your balance is ${formatMoney(v.balance ?? 0, "en")}.`,
          ar: `أُضيف ${money("ar")}${ref} إلى محفظتك الرئيسية. رصيدك الآن ${formatMoney(v.balance ?? 0, "ar")}.`,
        },
        link: WALLET,
      };
    case "payout_sent":
      return {
        kind,
        title: { en: "Cleany sent you a payout", ar: "أرسلت كليني إليك دفعة" },
        body: {
          en: `${money("en")}${ref} was sent to your bank account: your shop's card sales. It's in your wallet's history.`,
          ar: `أُرسل ${money("ar")}${ref} إلى حسابك البنكي: من مبيعات متجرك بالبطاقة. تجده في سجل محفظتك.`,
        },
        link: WALLET,
      };
    case "transfer_rejected":
      return {
        kind,
        title: { en: "Transfer not confirmed", ar: "لم نتمكن من تأكيد التحويل" },
        body: { en: `We couldn't confirm your transfer of ${money("en")}${ref}.`, ar: `لم نتمكن من تأكيد تحويلك بقيمة ${money("ar")}${ref}.` },
        message,
        link: WALLET,
      };
    case "terms_changed":
      return {
        kind,
        title: { en: "Your agreement's terms changed", ar: "تغيّرت شروط اتفاقيتك" },
        body: {
          en: `Each order now takes ${pct(v.commissionPct ?? 0)}% of its value from your wallet, and online payments are paid out after ${v.settlementDays ?? 0} days.`,
          ar: `يُخصم الآن ${pct(v.commissionPct ?? 0)}% من قيمة كل طلب من محفظتك، وتُحوَّل المدفوعات الإلكترونية إليك بعد ${v.settlementDays ?? 0} يومًا.`,
        },
        message,
        link: DOCUMENTS,
      };
    case "categories_changed":
      return {
        kind,
        title: { en: "Your categories changed", ar: "تغيّرت فئات خدماتك" },
        body: {
          en: `You now work in: ${list(v.categories ?? [], "en") || "no category"}.`,
          ar: `فئاتك الآن: ${list(v.categories ?? [], "ar") || "لا توجد فئة"}.`,
        },
        message,
        link: { path: "/company/services", label: { en: "Open Services & prices", ar: "فتح الخدمات والأسعار" } },
      };
    default:
      throw new Error(`No company notice for ${kind}`);
  }
}

/** The bell's text: the notice, then the team's message when there is one */
export const noticeBody = (n: CompanyNotice, lang: Lang) => (n.message ? `${n.body[lang]}\n\n${n.message}` : n.body[lang]);

// ---------------------------------------------------------------- what Cleany's team is told

export interface TeamNotice {
  subject: string;
  title: Bilingual;
  body: Bilingual;
  message?: string | null;
  /** The dashboard page it opens (/applications/…, /companies/…, /wallets) */
  link: { path: string; label: Bilingual };
}

/** Emailed to the partner settings' notify list when a company acts */
export function teamNotice(kind: string, v: { companyId: string; company: string; ref: string; message?: string | null; amount?: number; reference?: string | null }): TeamNotice {
  const application = { path: `/applications/${v.companyId}`, label: { en: "Open the application", ar: "فتح الطلب" } };
  const companyPage = { path: `/companies/${v.companyId}`, label: { en: "Open the company", ar: "فتح الشركة" } };
  const who = `${v.company} (${v.ref})`;
  switch (kind) {
    case "applied":
      return {
        subject: `New partner application: ${who}`,
        title: { en: "New partner application", ar: "طلب شراكة جديد" },
        body: { en: `${who} applied to become a Cleany partner.`, ar: `قدّمت ${who} طلب الانضمام إلى شركاء كليني.` },
        link: application,
      };
    case "info_replied":
      return {
        subject: `Reply from ${who}`,
        title: { en: "The company replied", ar: "ردّت الشركة" },
        body: { en: `${who} answered your request for information.`, ar: `ردّت ${who} على طلب المعلومات.` },
        message: v.message,
        link: application,
      };
    case "agreement_signed":
      return {
        subject: `Agreement signed: ${who}`,
        title: { en: "Agreement signed", ar: "تم توقيع الاتفاقية" },
        body: { en: `${who} signed its Cleany Partnership Agreement. Check and verify it.`, ar: `وقّعت ${who} اتفاقية الشراكة مع كليني. راجعها واعتمدها.` },
        link: application,
      };
    case "profile_sent":
      return {
        subject: `Profile to review: ${who}`,
        title: { en: "A profile to review", ar: "ملف شركة للمراجعة" },
        body: { en: `${who} sent its company profile for review.`, ar: `أرسلت ${who} ملف شركتها للمراجعة.` },
        link: companyPage,
      };
    case "changes_sent":
      return {
        subject: `Profile changes to review: ${who}`,
        title: { en: "Profile changes to review", ar: "تعديلات ملف للمراجعة" },
        body: { en: `${who} changed its published profile.`, ar: `عدّلت ${who} ملفها المنشور.` },
        link: companyPage,
      };
    case "deposit_sent":
      return {
        subject: `Bank transfer to check: ${who}`,
        title: { en: "A bank transfer to check", ar: "تحويل بنكي للمراجعة" },
        body: {
          en: `${who} sent ${formatMoney(v.amount ?? 0, "en")}${v.reference ? ` (${v.reference})` : ""}. Confirm it once it reaches the account.`,
          ar: `أرسلت ${who} مبلغ ${formatMoney(v.amount ?? 0, "ar")}${v.reference ? ` (${v.reference})` : ""}. أكّده عند وصوله إلى الحساب.`,
        },
        link: { path: "/wallets", label: { en: "Open Wallets", ar: "فتح المحافظ" } },
      };
    default:
      throw new Error(`No team notice for ${kind}`);
  }
}
