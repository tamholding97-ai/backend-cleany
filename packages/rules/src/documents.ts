// Documents that expire (Cleany Mart, delivery 7, part 2; docs/mart/README.md "Documents that expire"), shared by the
// three APIs, the reminder job and the dashboards. Pure: no database, no clock of its own (the caller passes `today`,
// Qatar's day as YYYY-MM-DD).
//
// A company's CR certificate and trade licence carry the last day they're valid (decided 23 November). 30 and 7 days
// before and on that day the company is reminded (its bell and an email to its owners); from the next day the document
// shows "Expired" and Cleany's team decides what to do: nothing changes in the app by itself. The company sends the
// renewed one from its dashboard (Documents & agreement), with its new date; the one in force stays until Cleany's team
// approves the new one (rejected, the company reads why and sends it again). The drivers' licences are reminded the
// same way, to the company; a driver whose licence has expired can't be given deliveries or return pickups.

import type { Bilingual, Lang } from "./kits";
import { formatDay, type CompanyNotice } from "./partners";
import { addDays } from "./team";

// ---------------------------------------------------------------- which documents

/** The documents that expire: the CR certificate and the trade licence */
export const EXPIRING_DOCUMENTS = ["cr", "trade"] as const;
export type ExpiringDocument = (typeof EXPIRING_DOCUMENTS)[number];
export const documentExpires = (kind: string): kind is ExpiringDocument => (EXPIRING_DOCUMENTS as readonly string[]).includes(kind);

/**
 * After delivery 8: the trade licence's number, kept with its file like its date (optional). The CR certificate's
 * number is the company's CR number. Up to 40 letters, digits, spaces and - / . as the licence shows it.
 */
export const documentHasNumber = (kind: string) => kind === "trade";
export const LICENCE_NUMBER = /^[\p{L}\p{N}][\p{L}\p{N} ./-]{0,39}$/u;

/** A renewal's file (attachments.purpose), kept apart from the document in force (doc_cr, doc_trade) until it's approved */
export const renewalPurpose = (kind: ExpiringDocument) => `renew_${kind}`;
export const RENEWAL_PURPOSES = EXPIRING_DOCUMENTS.map(renewalPurpose);

/** As the notices name them, in a sentence */
export const DOCUMENT_TEXT: Record<ExpiringDocument, Bilingual> = {
  cr: { en: "CR certificate", ar: "شهادة السجل التجاري" },
  trade: { en: "trade licence", ar: "الرخصة التجارية" },
};

/**
 * company_documents.status: approved (the document in force, or one a renewal replaced) · pending (a renewal waiting
 * for Cleany's team) · rejected (a renewal the team turned down: review_note says why) · replaced (a renewal the company
 * sent again before the review)
 */
export const DOCUMENT_STATUSES = ["approved", "pending", "rejected", "replaced"] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

// ---------------------------------------------------------------- the date

/** "Expiring" from this many days before the last valid day */
export const EXPIRING_DAYS = 30;
/** The reminders: 30 and 7 days before, and on the day (the last valid day) */
export const REMIND_DAYS = [30, 7, 0] as const;
export type RemindStage = (typeof REMIND_DAYS)[number];
/** How far ahead an expiry date can be */
export const EXPIRY_MAX_YEARS = 10;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (day: string) => {
  const at = DAY.test(day) ? Date.parse(`${day}T00:00:00Z`) : Number.NaN;
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === day;
};

/** Days from today to the last valid day: 0 on the day, negative once it has passed */
export const daysLeft = (expiresOn: string, today: string) => Math.round((Date.parse(`${expiresOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);

export type ExpiryState = "missing" | "expired" | "expiring" | "valid";

/** missing (no date yet) · expired (the day has passed) · expiring (within 30 days, the day itself included) · valid */
export function expiryState(expiresOn: string | null | undefined, today: string): ExpiryState {
  if (!expiresOn) return "missing";
  if (expiresOn < today) return "expired";
  return expiresOn <= addDays(today, EXPIRING_DAYS) ? "expiring" : "valid";
}

/**
 * The reminder due for a date: 30 (within 30 days), 7 (within 7) or 0 (on the day, or after it when the reminder came
 * late: a date added once it had passed); null when it's more than 30 days away. The job sends each stage once a date.
 */
export function reminderStage(expiresOn: string, today: string): RemindStage | null {
  const d = daysLeft(expiresOn, today);
  if (d > 30) return null;
  if (d > 7) return 30;
  return d > 0 ? 7 : 0;
}

/**
 * Why an expiry date can't be kept, or null. A renewal's date (the company sends the renewed document) is after today;
 * Cleany's team can record any date from 2000 (an old document's, one that has already expired). At most 10 years ahead.
 */
export function expiryProblem(day: string, today: string, who: "company" | "cleany") {
  if (!realDay(day)) return "EXPIRY_INVALID" as const;
  if (day > addDays(today, EXPIRY_MAX_YEARS * 366)) return "EXPIRY_TOO_FAR" as const;
  if (who === "company" ? day <= today : day < "2000-01-01") return "EXPIRY_PAST" as const;
  return null;
}

// ---------------------------------------------------------------- Partners -> Documents (Cleany's team)

/** review: renewals to review · expiring: within 30 days · expired · missing: no date yet (the documents in force) */
export const DOCUMENT_TABS = ["review", "expiring", "expired", "missing"] as const;
export type DocumentTab = (typeof DOCUMENT_TABS)[number];

// ---------------------------------------------------------------- what the company is told

const both = (en: string, ar: string): Bilingual => ({ en, ar });
const DOCUMENTS_PAGE = { path: "/company/documents", label: both("Open your documents", "فتح المستندات") };
const TEAM_PAGE = { path: "/company/team", label: both("Open your team", "فتح الفريق") };

/** "in 12 days" · "بعد 12 يومًا" (1: tomorrow) */
function inDays(d: number, lang: Lang) {
  if (lang === "en") return d === 1 ? "tomorrow" : `in ${d} days`;
  if (d === 1) return "غدًا";
  if (d === 2) return "بعد يومين";
  return d <= 10 ? `بعد ${d} أيام` : `بعد ${d} يومًا`;
}

export type DocumentNoticeKind = "document_expiring" | "document_expired" | "document_renewed" | "document_rejected";

/**
 * A document's notices: document_expiring (30 and 7 days before, and on the day) · document_expired (the reminder came
 * after the day: its date was added late) · document_renewed (Cleany approved the renewal) · document_rejected (it
 * didn't: `message` says why)
 */
export function documentNotice(kind: DocumentNoticeKind, v: { document: ExpiringDocument; expiresOn: string; today?: string; message?: string | null }): CompanyNotice {
  const doc = DOCUMENT_TEXT[v.document];
  const date = (lang: Lang) => formatDay(v.expiresOn, lang);
  const renew = both(
    "Send the renewed one, with its new expiry date, from Documents & agreement in your Cleany dashboard: Cleany's team reviews it, and the one you have stays in force until then.",
    "أرسل النسخة المجدّدة مع تاريخ انتهائها الجديد من صفحة المستندات والاتفاقية في لوحة تحكم كليني: يراجعها فريق كليني، وتبقى نسختك الحالية سارية حتى ذلك الحين.",
  );
  switch (kind) {
    case "document_expiring": {
      const d = Math.max(0, daysLeft(v.expiresOn, v.today ?? v.expiresOn));
      return {
        kind,
        title: d === 0 ? both(`Your ${doc.en} expires today`, `تنتهي صلاحية ${doc.ar} اليوم`) : both(`Your ${doc.en} expires ${inDays(d, "en")}`, `تنتهي صلاحية ${doc.ar} ${inDays(d, "ar")}`),
        body: both(`It's valid until ${date("en")}. ${renew.en}`, `صالحة حتى ${date("ar")}. ${renew.ar}`),
        link: DOCUMENTS_PAGE,
      };
    }
    case "document_expired":
      return {
        kind,
        title: both(`Your ${doc.en} has expired`, `انتهت صلاحية ${doc.ar}`),
        body: both(
          `It was valid until ${date("en")}. Send the renewed one, with its new expiry date, from Documents & agreement in your Cleany dashboard: Cleany's team reviews it.`,
          `كانت صالحة حتى ${date("ar")}. أرسل النسخة المجدّدة مع تاريخ انتهائها الجديد من صفحة المستندات والاتفاقية في لوحة تحكم كليني: يراجعها فريق كليني.`,
        ),
        link: DOCUMENTS_PAGE,
      };
    case "document_renewed":
      return {
        kind,
        title: both(`Your new ${doc.en} is approved`, `تمت الموافقة على ${doc.ar} الجديدة`),
        body: both(`Cleany's team approved the ${doc.en} you sent. It's valid until ${date("en")}.`, `وافق فريق كليني على ${doc.ar} التي أرسلتها، وهي صالحة حتى ${date("ar")}.`),
        link: DOCUMENTS_PAGE,
      };
    case "document_rejected":
      return {
        kind,
        title: both(`Your new ${doc.en} wasn't approved`, `لم تتم الموافقة على ${doc.ar} الجديدة`),
        body: both(
          `Cleany's team couldn't approve the ${doc.en} you sent. Read why, then send it again from Documents & agreement: the one you have stays in force until then.`,
          `لم يتمكن فريق كليني من الموافقة على ${doc.ar} التي أرسلتها. اقرأ السبب، ثم أرسلها مجددًا من صفحة المستندات والاتفاقية: تبقى نسختك الحالية سارية حتى ذلك الحين.`,
        ),
        message: v.message ?? null,
        link: DOCUMENTS_PAGE,
      };
  }
}

export type LicenceNoticeKind = "driver_licence_expiring" | "driver_licence_expired";

/** A driver's licence: driver_licence_expiring (30 and 7 days before, and on the day) · driver_licence_expired (late) */
export function licenceNotice(kind: LicenceNoticeKind, v: { name: string; nameAr?: string | null; expiresOn: string; today?: string }): CompanyNotice {
  const nameAr = v.nameAr || v.name;
  const date = (lang: Lang) => formatDay(v.expiresOn, lang);
  if (kind === "driver_licence_expired") {
    return {
      kind,
      title: both(`${v.name}'s driving licence has expired`, `انتهت رخصة قيادة ${nameAr}`),
      body: both(
        `It was valid until ${date("en")}. ${v.name} can't be given deliveries or return pickups until you update the licence in Team.`,
        `كانت صالحة حتى ${date("ar")}. لا يمكن إسناد توصيلات أو استلام مرتجعات إلى ${nameAr} حتى تحدّث الرخصة في صفحة الفريق.`,
      ),
      link: TEAM_PAGE,
    };
  }
  const d = Math.max(0, daysLeft(v.expiresOn, v.today ?? v.expiresOn));
  return {
    kind,
    title:
      d === 0
        ? both(`${v.name}'s driving licence expires today`, `تنتهي رخصة قيادة ${nameAr} اليوم`)
        : both(`${v.name}'s driving licence expires ${inDays(d, "en")}`, `تنتهي رخصة قيادة ${nameAr} ${inDays(d, "ar")}`),
    body: both(
      `It's valid until ${date("en")}. Once it's renewed, update it in Team: from the day after, ${v.name} can't be given deliveries or return pickups with this one.`,
      `صالحة حتى ${date("ar")}. حدّثها في صفحة الفريق بعد تجديدها: من اليوم التالي لا يمكن إسناد توصيلات أو استلام مرتجعات إلى ${nameAr} بهذه الرخصة.`,
    ),
    link: TEAM_PAGE,
  };
}

// ---------------------------------------------------------------- drivers

/** A driver can't be given deliveries or return pickups once its licence has expired (no date given: not checked) */
export const LICENCE_BLOCK_CODE = "LICENCE_EXPIRED";
export const licenceBlocks = (s: { is_driver: boolean; licence_expiry: string | null }, today: string) => Boolean(s.is_driver && s.licence_expiry && s.licence_expiry < today);
