import { SERVICE_JOINS, SERVICE_SHOWS, SERVICE_WAITING } from "@cleany/rules/catalog";
import { PARTNER_KIT } from "@cleany/rules/kits";
import { toNumber } from "@cleany/rules/money";
import {
  agreementDocument,
  agreementUpdate,
  applicantGaps,
  canMove,
  documentKind,
  formatIban,
  partnerStatusInfo,
  profileGaps,
  type AgreementDocument,
  type ProfileFields,
} from "@cleany/rules/partners";
import { activationChecklist, isVisible } from "@cleany/rules/statuses";
import { documentExpires } from "@cleany/rules/documents";
import { agreementParts } from "@cleany/server/agreement-parts";
import { cardSettlement } from "@cleany/server/settlement";
import { documentDates, documentNumbers, expiringDocuments, expiryOf, todayInQatar } from "@cleany/server/documents";
import { db, queryOne, queryRows, type Queryable } from "@/lib/db";
import { mediaUrl } from "@/lib/storage";
import { areaNames, categoryNames, loadCompany, type CompanyRow } from "./common";

// A partner company as Cleany's team sees it (Partners -> Applications and Companies share the page): where it
// stands, its application and documents, its agreement, its profile with what waits for review, its services,
// wallets, logins and the steps the team can take now.

interface FileRow {
  id: string;
  owner_type: string;
  owner_id: string;
  purpose: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  storage: string;
  storage_key: string;
  variants: Record<string, { key: string }>;
  company_user_id: string | null;
  uploaded_by_name: string | null;
  created_at: Date;
}

const FILE_SELECT = `
  SELECT a.id, a.owner_type, a.owner_id, a.purpose, a.original_name, a.mime_type, a.size_bytes, a.width, a.height, a.storage, a.storage_key,
         a.variants, a.company_user_id, COALESCE(u.name, tu.name) AS uploaded_by_name, a.created_at
    FROM attachments a LEFT JOIN company_users u ON u.id = a.company_user_id LEFT JOIN users tu ON tu.id = a.created_by`;

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function presentPicture(row: FileRow | null | undefined) {
  if (!row) return null;
  const url = (name: string) => (row.variants[name] ? mediaUrl(row.variants[name].key) : null);
  return { id: row.id, small: url("small"), medium: url("medium"), large: url("large"), width: row.width, height: row.height };
}

/** A private file: opened through GET /api/v1/files/:id */
export const presentFile = (row: FileRow) => ({
  id: row.id,
  name: row.original_name,
  mimeType: row.mime_type,
  sizeBytes: row.size_bytes,
  uploadedBy: row.uploaded_by_name,
  createdAt: iso(row.created_at),
});

export async function companyPictures(companyId: string, q?: Queryable) {
  const rows = await queryRows<FileRow>(
    `${FILE_SELECT} WHERE a.owner_type = 'company' AND a.owner_id = $1 AND a.status = 'active' AND a.purpose IN ('logo', 'cover', 'logo_pending', 'cover_pending')`,
    [companyId],
    q,
  );
  const by = (p: string) => rows.find((r) => r.purpose === p) ?? null;
  return { logo: by("logo"), cover: by("cover"), logoPending: by("logo_pending"), coverPending: by("cover_pending") };
}

/** Each company's logo (small), for the lists */
export async function logosOf(companyIds: string[]) {
  if (!companyIds.length) return new Map<string, string | null>();
  const rows = await queryRows<FileRow>(`${FILE_SELECT} WHERE a.owner_type = 'company' AND a.owner_id = ANY($1::uuid[]) AND a.status = 'active' AND a.purpose = 'logo'`, [companyIds]);
  return new Map(rows.map((r) => [r.owner_id, presentPicture(r)?.small ?? null]));
}

export const liveProfile = (c: CompanyRow): ProfileFields => ({
  nameEn: c.name_en,
  nameAr: c.name_ar,
  taglineEn: c.tagline_en,
  taglineAr: c.tagline_ar,
  aboutEn: c.about_en,
  aboutAr: c.about_ar,
  color: c.color,
  areas: c.areas,
  hours: c.hours ?? {},
  emergency: c.emergency,
  website: c.website,
});

interface AgreementRow {
  id: string;
  version: number;
  status: "sent" | "signed" | "corrections" | "verified" | "void";
  commission_pct: string;
  settlement_days: number;
  notice_days: number;
  term_months: number;
  start_date: string;
  message: string | null;
  sent_at: Date;
  sent_by_name: string | null;
  signatory_name: string | null;
  signatory_title: string | null;
  legal_name: string | null;
  cr_number: string | null;
  address: string | null;
  bank_name: string | null;
  account_name: string | null;
  iban: string | null;
  swift: string | null;
  document: AgreementDocument | null;
  document_hash: string | null;
  signed_at: Date | null;
  signed_by_name: string | null;
  signed_ip: string | null;
  review_started_at: Date | null;
  corrections_note: string | null;
  corrections_at: Date | null;
  verified_at: Date | null;
  verified_by_name: string | null;
}

export const AGREEMENT_SELECT = `
  SELECT g.id, g.version, g.status, g.commission_pct, g.settlement_days, g.notice_days, g.term_months, to_char(g.start_date, 'YYYY-MM-DD') AS start_date,
         g.message, g.sent_at, s.name AS sent_by_name, g.signatory_name, g.signatory_title, g.legal_name, g.cr_number, g.address, g.bank_name,
         g.account_name, g.iban, g.swift, g.document, g.document_hash, g.signed_at, cu.name AS signed_by_name, g.signed_ip, g.review_started_at,
         g.corrections_note, g.corrections_at, g.verified_at, v.name AS verified_by_name
    FROM company_agreements g
    LEFT JOIN users s ON s.id = g.sent_by
    LEFT JOIN users v ON v.id = g.verified_by
    LEFT JOIN company_users cu ON cu.id = g.signed_by`;

const termsOf = (g: AgreementRow) => ({
  commissionPct: toNumber(g.commission_pct) ?? 0,
  settlementDays: g.settlement_days,
  noticeDays: g.notice_days,
  termMonths: g.term_months,
  startDate: g.start_date,
});

/** Everything the company page shows */
export async function loadDetail(companyId: string) {
  const c = await loadCompany(companyId);
  const [docs, pics, agreements, services, wallets, logins, settings, categories, areas, requests, parts, shops, cards] = await Promise.all([
    queryRows<FileRow>(`${FILE_SELECT} WHERE a.owner_type = 'company' AND a.owner_id = $1 AND a.status = 'active' AND a.purpose LIKE 'doc\\_%' ORDER BY a.created_at`, [c.id]),
    companyPictures(c.id),
    queryRows<AgreementRow>(`${AGREEMENT_SELECT} WHERE g.company_id = $1 ORDER BY g.sent_at DESC`, [c.id]),
    queryRows<{ id: string; category_key: string; name_en: string; name_ar: string; price_type: string; price: string | null; is_active: boolean; review_status: string; live: boolean; waiting: boolean }>(
      `SELECT s.id, s.category_key, s.name_en, s.name_ar, s.price_type, s.price, s.is_active, s.review_status, ${SERVICE_SHOWS} AS live, ${SERVICE_WAITING} AS waiting
         FROM company_services s ${SERVICE_JOINS}
        WHERE s.company_id = $1 AND s.deleted_at IS NULL ORDER BY c.sort_order, s.sort_order, s.created_at`,
      [c.id],
    ),
    queryRows<{ category_key: string | null; balance: string }>(`SELECT category_key, balance FROM company_wallets WHERE company_id = $1`, [c.id]),
    queryRows<{ id: string; email: string; name: string; role: string; status: string; last_active_at: Date | null; last_login_at: Date | null; created_at: Date }>(
      `SELECT id, email, name, role, status, last_active_at, last_login_at, created_at FROM company_users WHERE company_id = $1 AND status <> 'removed' ORDER BY role DESC, created_at`,
      [c.id],
    ),
    queryOne<{ activation_amount: number | null; pending: number }>(
      `SELECT (SELECT (value->>'activation_amount')::numeric FROM platform_settings WHERE key = 'wallet') AS activation_amount,
              (SELECT count(*)::int FROM wallet_tx WHERE company_id = $1 AND kind = 'deposit' AND status = 'pending') AS pending`,
      [c.id],
    ),
    categoryNames(c.categories),
    areaNames(c.areas),
    queryRows<{ kind: string; message: string | null; created_at: Date }>(
      `SELECT DISTINCT ON (kind) kind, message, created_at FROM company_events
        WHERE company_id = $1 AND kind IN ('info_requested', 'info_replied', 'declined') ORDER BY kind, created_at DESC`,
      [c.id],
    ),
    agreementParts(db, c.id),
    queryRows<{ key: string; name_en: string; name_ar: string; status: string; commission_pct: string }>(
      `SELECT key, name_en, name_ar, status, commission_pct FROM shop_stores WHERE company_id = $1 AND deleted_at IS NULL ORDER BY sort_order, name_en`,
      [c.id],
    ),
    cardSettlement(db, c.id),
  ]);

  // A change of contact email waiting for the new address to confirm it
  const emailChange = await queryOne<{ new_email: string; reason: string | null; created_at: Date; expires_at: Date; requested_by_name: string | null }>(
    `SELECT ch.new_email, ch.reason, ch.created_at, ch.expires_at, u.name AS requested_by_name
       FROM company_email_changes ch LEFT JOIN users u ON u.id = ch.requested_by
      WHERE ch.company_id = $1 AND ch.confirmed_at IS NULL AND ch.cancelled_at IS NULL`,
    [c.id],
  );

  const balance = toNumber(c.wallet_balance) ?? 0;
  const checklist = activationChecklist({
    partnerStatus: c.partner_status,
    accountStatus: c.account_status,
    activatedAt: c.activated_at,
    balance,
    activationAmount: Number(settings?.activation_amount ?? 500),
  });
  const liveServices = services.filter((s) => s.live).length;
  const applicationFields = {
    legalName: c.legal_name,
    nameEn: c.name_en,
    nameAr: c.name_ar,
    crNumber: c.cr_number ?? "",
    companyType: c.company_type,
    address: c.address,
    city: c.city,
    website: c.website,
    contactName: c.contact_name,
    contactTitle: c.contact_title,
    contactPhone: c.contact_phone,
    contactEmail: c.contact_email,
    contactQid: c.contact_qid ?? "",
    categories: c.categories,
    servicesOther: c.services_other,
    areas: c.areas,
    employees: c.employees,
    hours: c.hours ?? {},
    emergency: c.emergency,
  };
  // Delivery 7: the CR certificate's and the trade licence's dates, and their renewals
  const today = todayInQatar();
  const [dates, numbers, expiring] = await Promise.all([documentDates(db, docs.map((d) => d.id)), documentNumbers(db, docs.map((d) => d.id)), expiringDocuments(db, c.id, today)]);
  const documents = docs.map((d) => {
    const kind = documentKind(d.purpose);
    return {
      ...presentFile(d),
      kind,
      ...(documentExpires(kind) ? expiryOf(dates.get(d.id) ?? null, today) : { expiresOn: null, expiry: null, daysLeft: null }),
      // After delivery 8: the trade licence's number (null: not given, or another kind)
      number: numbers.get(d.id) ?? null,
    };
  });

  // The agreement in progress, else the one in force
  const current = agreements.find((g) => ["sent", "signed", "corrections"].includes(g.status)) ?? agreements.find((g) => g.status === "verified") ?? null;
  const inForce = agreements.find((g) => g.status === "verified") ?? null;
  const annexInForce = Boolean(inForce?.document?.annex);
  const signature = current
    ? await queryOne<FileRow>(`${FILE_SELECT} WHERE a.owner_type = 'company_agreement' AND a.owner_id = $1 AND a.purpose = 'signature' AND a.status = 'active'`, [current.id])
    : null;
  const document =
    current?.document ??
    (current
      ? agreementDocument({
          terms: termsOf(current),
          party: { legalName: current.legal_name ?? c.legal_name, crNumber: current.cr_number ?? c.cr_number ?? "", address: current.address ?? c.address },
          services: parts.services,
          areas: parts.areas,
          // Mart step 6: what the company would sign now (the annex is only ever in a signed copy)
          shops: current.status === "verified" ? [] : parts.shops,
          date: (current.signed_at ?? new Date()).toLocaleDateString("en-CA", { timeZone: "Asia/Qatar" }),
        })
      : null);
  const update = agreementUpdate(c.partner_status);

  const published = c.profile_status === "published" || c.profile_status === "changes_in_review";
  const pendingFields = Object.keys(c.profile_changes ?? {});
  const pending = published && (pendingFields.length || pics.logoPending || pics.coverPending) ? { changes: c.profile_changes ?? {}, logo: presentPicture(pics.logoPending), cover: presentPicture(pics.coverPending) } : null;
  const profile = { ...liveProfile(c), ...((c.profile_changes ?? {}) as Partial<ProfileFields>) };
  const request = (kind: string) => {
    const r = requests.find((x) => x.kind === kind);
    return r ? { message: r.message, at: iso(r.created_at) } : null;
  };
  const kitStatus = PARTNER_KIT.statuses[c.partner_status];
  const s = c.partner_status;
  const signed = current?.status === "signed";

  return {
    company: {
      id: c.id,
      ref: c.ref,
      legalName: c.legal_name,
      nameEn: c.name_en,
      nameAr: c.name_ar,
      partnerStatus: s,
      partnerStatusAt: iso(c.partner_status_at),
      accountStatus: c.account_status,
      activatedAt: iso(c.activated_at),
      activatedBy: c.activated_by_name,
      suspendedAt: iso(c.suspended_at),
      suspendReason: c.suspend_reason,
      commissionPct: toNumber(c.commission_pct),
      settlementDays: c.settlement_days,
      profileStatus: c.profile_status,
      publishedAt: iso(c.published_at),
      source: c.source,
      lang: c.lang,
      createdAt: iso(c.created_at),
      appliedAt: iso(c.applied_at),
      submittedAt: iso(c.submitted_at),
      /** The Partner terms' version accepted when sending (null: none: sent before them, or added by Cleany's team) */
      termsVersion: c.partner_terms_version,
      logo: presentPicture(pics.logo)?.small ?? null,
      color: c.color,
      /** Cleaning services (Mart step 6: false for a company that only runs a shop: no services profile) */
      offersServices: c.offers_services,
    },
    /** The partner kit's stage (1–10, 0 when declined) and what the company reads about it */
    stage: kitStatus?.stage ?? 0,
    info: partnerStatusInfo(s, c.offers_services),
    /** Its shops on Cleany Mart (Mart step 6) */
    shops: shops.map((x) => ({ key: x.key, nameEn: x.name_en, nameAr: x.name_ar, status: x.status, commissionPct: Number(x.commission_pct) })),
    /**
     * The Cleany Mart annex: in force (its verified agreement has it), needed (it runs a shop and it isn't: its shops
     * can't be made active before), draft (its wording waits for Cleany's approval)
     */
    annex: { inForce: annexInForce, needed: shops.some((x) => x.status !== "closed") && !annexInForce, draft: Boolean(PARTNER_KIT.mart_annex.draft) },
    checklist,
    /** Customers can find it in the app now */
    visible: isVisible({ partnerStatus: s, accountStatus: c.account_status, liveServices }),
    /** Delivery 7: the CR certificate and the trade licence: the one in force (with its date) and the renewal sent (to review) */
    expiring,
    application: {
      fields: applicationFields,
      documents,
      /** What the application still lacks (as the website checks it: the QID, the CR certificate and the trade licence too) */
      gaps: applicantGaps(applicationFields, documents.map((d) => d.kind)),
      /** The latest request for information, the company's latest reply, and why it was declined */
      request: request("info_requested"),
      reply: request("info_replied"),
      declined: s === "declined" ? request("declined") : null,
    },
    categories,
    areas,
    agreement: current
      ? {
          id: current.id,
          status: current.status,
          version: current.version,
          terms: termsOf(current),
          message: current.message,
          sentAt: iso(current.sent_at),
          sentBy: current.sent_by_name,
          details: {
            signatoryName: current.signatory_name,
            signatoryTitle: current.signatory_title,
            legalName: current.legal_name,
            crNumber: current.cr_number,
            address: current.address,
            bankName: current.bank_name,
            accountName: current.account_name,
            iban: current.iban ? formatIban(current.iban) : null,
            swift: current.swift,
          },
          document,
          /** SHA-256 of the text, details and signature as signed */
          documentHash: current.document_hash,
          signedAt: iso(current.signed_at),
          signedBy: current.signed_by_name,
          signedIp: current.signed_ip,
          signature: signature ? { id: signature.id } : null,
          reviewStartedAt: iso(current.review_started_at),
          corrections: current.corrections_note ? { note: current.corrections_note, at: iso(current.corrections_at) } : null,
          verifiedAt: iso(current.verified_at),
          verifiedBy: current.verified_by_name,
          /** An updated agreement for a company whose agreement is in force (Mart step 6: the one in force stays until this one is verified) */
          update: update && current.status !== "verified",
        }
      : null,
    agreementHistory: agreements
      .filter((g) => g !== current)
      .map((g) => ({ id: g.id, status: g.status, terms: termsOf(g), sentAt: iso(g.sent_at), signedAt: iso(g.signed_at), verifiedAt: iso(g.verified_at) })),
    profile: {
      status: c.profile_status,
      /** What customers see (once published) */
      live: liveProfile(c),
      /** What waits for review on a published profile: the changed fields' new values, and new pictures */
      pending,
      pictures: { logo: presentPicture(pics.logo), cover: presentPicture(pics.cover) },
      note: c.profile_note,
      sentAt: iso(c.profile_sent_at),
      reviewedAt: iso(c.profile_reviewed_at),
      gaps: profileGaps(profile, {
        logo: Boolean(pics.logoPending ?? pics.logo),
        categories: c.categories.length,
        services: services.length,
        contactName: c.contact_name,
        contactPhone: c.contact_phone,
      }),
    },
    services: {
      offered: services.length,
      live: liveServices,
      waiting: services.filter((x) => x.waiting).length,
      list: services.map((x) => ({
        id: x.id,
        categoryKey: x.category_key,
        nameEn: x.name_en,
        nameAr: x.name_ar,
        priceType: x.price_type,
        price: toNumber(x.price),
        isActive: x.is_active,
        reviewStatus: x.review_status,
        live: x.live,
        waiting: x.waiting,
      })),
    },
    wallets: {
      total: balance,
      main: Number(wallets.find((w) => w.category_key === null)?.balance ?? 0),
      categories: categories.map((cat) => ({ ...cat, balance: Number(wallets.find((w) => w.category_key === cat.key)?.balance ?? 0) })),
      /** Money in categories the company no longer works in */
      other: wallets.filter((w) => w.category_key && !c.categories.includes(w.category_key) && Number(w.balance) !== 0).map((w) => ({ key: w.category_key!, balance: Number(w.balance) })),
      pendingTransfers: settings?.pending ?? 0,
      /** Mart delivery 8, part 2: its shop's card money (null: none yet): payable now, due, coming and when, paid out */
      cards,
    },
    logins: logins.map((u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, status: u.status, lastActiveAt: iso(u.last_active_at ?? u.last_login_at), createdAt: iso(u.created_at) })),
    /** A new contact email waiting for its confirmation (the link went to it) */
    emailChange: emailChange
      ? {
          email: emailChange.new_email,
          reason: emailChange.reason,
          requestedAt: iso(emailChange.created_at),
          requestedBy: emailChange.requested_by_name,
          expiresAt: iso(emailChange.expires_at),
          expired: emailChange.expires_at <= new Date(),
        }
      : null,
    /** Invited by Cleany (Partners -> Companies -> Add company) and not applied yet */
    invited: s === "draft" && c.source === "dashboard",
    /** The steps open now (the page also checks the signed-in admin's permissions) */
    can: {
      startReview: canMove("startReview", s),
      requestInfo: canMove("requestInfo", s),
      approve: canMove("approve", s),
      decline: canMove("decline", s),
      sendAgreement: canMove("sendAgreement", s),
      startVerification: (canMove("startVerification", s) || (update && !current?.review_started_at)) && signed,
      verify: (canMove("verify", s) || update) && signed,
      corrections: (canMove("corrections", s) || update) && signed,
      /** Mart step 6: send an updated agreement (the Cleany Mart annex, new terms) to a company whose agreement is in force */
      sendUpdate: update && !signed,
      publishProfile: c.profile_status === "in_review",
      returnProfile: c.profile_status === "in_review",
      publishChanges: c.profile_status === "changes_in_review",
      returnChanges: c.profile_status === "changes_in_review",
      activate: checklist.ready && c.account_status === "pending",
      suspend: c.account_status !== "suspended" && (c.account_status === "active" || ["contract_verified", "profile_creation", "profile_review", "active"].includes(s)),
      reinstate: c.account_status === "suspended",
      changeTerms: ["contract_verified", "profile_creation", "profile_review", "active"].includes(s),
    },
  };
}

export type CompanyDetail = Awaited<ReturnType<typeof loadDetail>>;
