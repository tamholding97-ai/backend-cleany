import { z } from "zod";
import {
  afterAgreement,
  AGREEMENT_VERSION,
  agreementUpdate,
  APPLICATION_STAGE,
  canMove,
  companyNotice,
  WAITING_FOR_CLEANY,
  WAITING_FOR_COMPANY,
  type PartnerMove,
} from "@cleany/rules/partners";
import type { PartnerStatus } from "@cleany/rules/statuses";
import { ownerSetupLink } from "@cleany/server/company-owner";
import { agreementAttachment } from "@/lib/agreement-pdf";
import { audit } from "@/lib/audit";
import { isUniqueViolation, queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import type { AuthUser } from "@/modules/auth/auth.types";
import { addEvent, companyLabel, emailWelcome, later, loadCompany, noticeCompany, wrongStep, type CompanyRow } from "./common";
import { loadDetail, logosOf } from "./detail";

// Partners -> Applications: companies that applied, until their agreement is verified. The team reviews the
// application and its documents, asks for more information, approves or declines; then sends the Cleany
// Partnership Agreement with that company's terms, and verifies it once the company has signed it (or asks for
// corrections). Every step goes in the company's timeline, and the company is told in its bell and by email.

const TABS = {
  /** Something for Cleany's team to do: review, approve, send or verify the agreement */
  waiting: WAITING_FOR_CLEANY,
  /** Waiting for the company: information, its signature, corrections */
  company: WAITING_FOR_COMPANY,
  declined: ["declined"],
  all: APPLICATION_STAGE,
} as const satisfies Record<string, readonly PartnerStatus[]>;

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const listQuery = z.object({
  tab: z.enum(["waiting", "company", "declined", "all"]).default("waiting"),
  q: z.string().trim().max(100).optional(),
  /** A category the company applied for */
  category: z.preprocess(blank, z.string().trim().max(60).optional()),
  /** waiting (longest waiting first; the default) · newest · oldest · name */
  sort: z.preprocess(blank, z.enum(["waiting", "newest", "oldest", "name"]).default("waiting")),
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(10_000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(50)),
});
const APP_SORT = {
  waiting: "c.partner_status_at NULLS LAST, c.submitted_at, c.created_at",
  newest: "COALESCE(c.submitted_at, c.applied_at, c.created_at) DESC",
  oldest: "COALESCE(c.submitted_at, c.applied_at, c.created_at)",
  name: "COALESCE(NULLIF(c.name_en, ''), c.legal_name)",
} as const;

interface ListRow {
  id: string;
  ref: string;
  legal_name: string;
  name_en: string;
  name_ar: string;
  partner_status: PartnerStatus;
  partner_status_at: Date | null;
  submitted_at: Date | null;
  applied_at: Date | null;
  categories: string[];
  city: string;
  contact_name: string;
  contact_email: string;
  documents: number;
  source: string;
}

/** Invited by Cleany (Add company) and not applied yet: waiting for the company */
const INVITED = `(c.partner_status = 'draft' AND c.source = 'dashboard')`;

const SEARCH = `($2::text IS NULL OR c.name_en ILIKE $2 OR c.name_ar ILIKE $2 OR c.legal_name ILIKE $2 OR c.ref ILIKE $2 OR c.cr_number ILIKE $2 OR c.contact_email ILIKE $2 OR c.contact_name ILIKE $2)`;

// GET /api/v1/applications?tab=waiting|company|declined|all&q&category&sort=waiting|newest|oldest|name&page&pageSize
//   -> { applications, counts, total, page, pageSize, pages }
export const listRoute = route(
  async ({ req }) => {
    const { tab, q, category, sort, page, pageSize } = parseQuery(req, listQuery);
    const like = q ? `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const rows = await queryRows<ListRow & { full_count: number }>(
      `SELECT count(*) OVER ()::int AS full_count, c.id, c.ref, c.legal_name, c.name_en, c.name_ar, c.partner_status, c.partner_status_at, c.submitted_at, c.applied_at, c.categories, c.city,
              c.contact_name, c.contact_email, c.source,
              (SELECT count(*)::int FROM attachments a WHERE a.owner_type = 'company' AND a.owner_id = c.id AND a.status = 'active' AND a.purpose LIKE 'doc\\_%') AS documents
         FROM companies c
        WHERE c.kind = 'partner' AND c.deleted_at IS NULL AND ${SEARCH}
          AND (c.partner_status = ANY($1::text[]) OR ($3 AND ${INVITED})) AND ($4::text IS NULL OR $4 = ANY(c.categories))
        ORDER BY ${APP_SORT[sort]}, c.ref
        LIMIT $5 OFFSET $6`,
      [TABS[tab], like, tab === "company" || tab === "all", category ?? null, pageSize, (page - 1) * pageSize],
    );
    const counts = await queryOne<{ waiting: number; company: number; declined: number; all: number }>(
      `SELECT count(*) FILTER (WHERE partner_status = ANY($1::text[]))::int AS waiting,
              count(*) FILTER (WHERE partner_status = ANY($2::text[]) OR ${INVITED})::int AS company,
              count(*) FILTER (WHERE partner_status = 'declined')::int AS declined,
              count(*) FILTER (WHERE partner_status = ANY($3::text[]) OR ${INVITED})::int AS all
         FROM companies c WHERE kind = 'partner' AND deleted_at IS NULL`,
      [TABS.waiting, TABS.company, TABS.all],
    );
    const logos = await logosOf(rows.map((r) => r.id));
    return ok({
      applications: rows.map((r) => ({
        id: r.id,
        ref: r.ref,
        legalName: r.legal_name,
        nameEn: r.name_en,
        nameAr: r.name_ar,
        partnerStatus: r.partner_status,
        partnerStatusAt: r.partner_status_at?.toISOString() ?? null,
        submittedAt: r.submitted_at?.toISOString() ?? null,
        appliedAt: r.applied_at?.toISOString() ?? null,
        categories: r.categories,
        city: r.city,
        contactName: r.contact_name,
        contactEmail: r.contact_email,
        documents: r.documents,
        source: r.source,
        logo: logos.get(r.id) ?? null,
        /** cleany: the team's turn · company: the company's */
        waitingFor: WAITING_FOR_CLEANY.includes(r.partner_status) ? "cleany" : WAITING_FOR_COMPANY.includes(r.partner_status) || r.partner_status === "draft" ? "company" : null,
        /** Invited by Cleany, not applied yet */
        invited: r.partner_status === "draft" && r.source === "dashboard",
      })),
      counts: counts ?? { waiting: 0, company: 0, declined: 0, all: 0 },
      total: rows[0]?.full_count ?? 0,
      page,
      pageSize,
      pages: Math.max(1, Math.ceil((rows[0]?.full_count ?? 0) / pageSize)),
    });
  },
  { permission: "applications.view" },
);

// ---------------------------------------------------------------- the team's steps

/** The agreement steps Cleany's team takes again for a company whose agreement is already in force (an update) */
const UPDATE_MOVES: readonly PartnerMove[] = ["sendAgreement", "startVerification", "verify", "corrections"];

/**
 * Mart step 6: a company past its agreement (its services profile next, or active) gets an updated agreement (the
 * Cleany Mart annex for a shop added later, new terms). Its status stays; where the updated agreement stands decides
 * the step: send (again) unless it's signed and waiting for the team; check, verify or send back a signed one.
 */
async function updateAllows(move: PartnerMove, companyId: string, tx: Queryable) {
  const g = await queryOne<{ status: string; review_started_at: Date | null }>(
    `SELECT status, review_started_at FROM company_agreements WHERE company_id = $1 AND status IN ('sent', 'signed', 'corrections')`,
    [companyId],
    tx,
  );
  if (move === "sendAgreement") return g?.status !== "signed";
  if (move === "startVerification") return g?.status === "signed" && !g.review_started_at;
  return g?.status === "signed";
}

/**
 * One step: check it can be taken from where the company stands, change it, write the timeline, tell the company.
 * `update`: an agreement step for a company whose agreement is already in force (its status stays).
 */
async function step(
  companyId: string,
  move: PartnerMove,
  fn: (c: CompanyRow, tx: Queryable, update: boolean) => Promise<(() => Promise<unknown>) | null | void>,
) {
  const email = await withTransaction(async (tx) => {
    const c = await loadCompany(companyId, tx, true);
    const update = UPDATE_MOVES.includes(move) && agreementUpdate(c.partner_status);
    if (update ? !(await updateAllows(move, c.id, tx)) : !canMove(move, c.partner_status)) throw wrongStep();
    return (await fn(c, tx, update)) ?? null;
  });
  later(email);
}

const setStatus = (tx: Queryable, id: string, status: PartnerStatus) => tx.query(`UPDATE companies SET partner_status = $2, partner_status_at = now() WHERE id = $1`, [id, status]);

const message = (min: number) => z.string().trim().min(min, "Write the message").max(2000);
const requestBody = z.object({ message: message(1) });
const optionalMessage = z.object({ message: z.string().trim().max(2000).optional() });

/** Answer with the company page, as the team sees it after the step */
const answer = async (companyId: string) => ok(await loadDetail(companyId));

// POST /api/v1/companies/:id/review -> the company: its application is being reviewed (submitted -> under_review)
export const startReviewRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    let label = "";
    await step(params.id, "startReview", async (c, tx) => {
      label = companyLabel(c);
      await setStatus(tx, c.id, "under_review");
      await addEvent(tx, user, { companyId: c.id, kind: "review_started" });
    });
    await audit(req, user.id, { action: "application.review", entityType: "company", entityId: params.id, summary: label });
    return answer(params.id);
  },
  { permission: "applications.manage" },
);

// POST /api/v1/companies/:id/request-info { message } -> the company: asked for more information (it replies on the
// website's partner page: it has no login before the approval)
export const requestInfoRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, requestBody);
    let label = "";
    await step(params.id, "requestInfo", async (c, tx) => {
      label = companyLabel(c);
      await setStatus(tx, c.id, "info_required");
      await addEvent(tx, user, { companyId: c.id, kind: "info_requested", message: body.message });
      return noticeCompany(tx, c.id, companyNotice("info_requested", { message: body.message }));
    });
    await audit(req, user.id, { action: "application.request_info", entityType: "company", entityId: params.id, summary: label });
    return answer(params.id);
  },
  { permission: "applications.manage" },
);

// POST /api/v1/companies/:id/approve { message? } -> the company: approved (its documents too); the agreement comes next.
// Its first login comes with it: the owner, from the contact person, gets the welcome email with a link to set the
// password (a company that had logins, approved again, gets the usual email).
export const approveRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, optionalMessage);
    const message = body.message || null;
    let label = "";
    try {
      await step(params.id, "approve", async (c, tx) => {
        label = companyLabel(c);
        await setStatus(tx, c.id, "approved");
        await addEvent(tx, user, { companyId: c.id, kind: "approved", message });
        const owner = await ownerSetupLink(tx, c.id);
        // The bell says "approved"; the email is the welcome when the owner's password is still to set
        const email = await noticeCompany(tx, c.id, companyNotice("approved", { message }), {}, { email: !owner });
        return owner ? () => emailWelcome(owner, message) : email;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppError("CONTACT_HAS_LOGIN", "The company's contact email already has a login at another company: it can't be this company's login too");
      }
      throw error;
    }
    await audit(req, user.id, { action: "application.approve", entityType: "company", entityId: params.id, summary: label });
    return answer(params.id);
  },
  { permission: "applications.manage" },
);

// POST /api/v1/companies/:id/decline { message? } -> the company: declined (it can change its application and apply again)
export const declineRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, optionalMessage);
    let label = "";
    await step(params.id, "decline", async (c, tx) => {
      label = companyLabel(c);
      await setStatus(tx, c.id, "declined");
      // An agreement still in progress no longer stands
      await tx.query(`UPDATE company_agreements SET status = 'void' WHERE company_id = $1 AND status IN ('sent', 'signed', 'corrections')`, [c.id]);
      await addEvent(tx, user, { companyId: c.id, kind: "declined", message: body.message || null });
      return noticeCompany(tx, c.id, companyNotice("declined", { message: body.message || null }));
    });
    await audit(req, user.id, { action: "application.decline", entityType: "company", entityId: params.id, summary: label });
    return answer(params.id);
  },
  { permission: "applications.manage" },
);

// ---------------------------------------------------------------- the agreement

const termsBody = z.object({
  commissionPct: z.coerce.number().min(0).max(100).multipleOf(0.01),
  settlementDays: z.coerce.number().int().min(0).max(365),
  noticeDays: z.coerce.number().int().min(0).max(365),
  termMonths: z.coerce.number().int().min(1).max(120),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
  message: z.string().trim().max(1000).optional(),
});

// POST /api/v1/companies/:id/agreement { commissionPct, settlementDays, noticeDays, termMonths, startDate, message? }
//   -> the company: the Cleany Partnership Agreement is sent with these terms (an unsigned or corrected one is replaced).
//   Mart step 6: to a company whose agreement is in force, an updated one (with the Cleany Mart annex when it runs a
//   shop); its status stays and the one in force stays until the team verifies the new one (agreement_update).
export const sendAgreementRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, termsBody);
    if (Number.isNaN(Date.parse(`${body.startDate}T00:00:00Z`))) throw new AppError("VALIDATION_ERROR", "startDate: not a date");
    let label = "";
    let updated = false;
    await step(params.id, "sendAgreement", async (c, tx, update) => {
      label = companyLabel(c);
      updated = update;
      await tx.query(`UPDATE company_agreements SET status = 'void' WHERE company_id = $1 AND status IN ('sent', 'signed', 'corrections')`, [c.id]);
      await tx.query(
        `INSERT INTO company_agreements (company_id, version, status, commission_pct, settlement_days, notice_days, term_months, start_date, message, sent_by)
         VALUES ($1, $2, 'sent', $3, $4, $5, $6, $7, $8, $9)`,
        [c.id, AGREEMENT_VERSION, body.commissionPct, body.settlementDays, body.noticeDays, body.termMonths, body.startDate, body.message || null, user.id],
      );
      if (!update) await setStatus(tx, c.id, "contract_sent");
      await addEvent(tx, user, {
        companyId: c.id,
        kind: "agreement_sent",
        message: body.message || null,
        data: {
          commissionPct: body.commissionPct,
          settlementDays: body.settlementDays,
          noticeDays: body.noticeDays,
          termMonths: body.termMonths,
          startDate: body.startDate,
          ...(update ? { update: true } : {}),
        },
      });
      return noticeCompany(tx, c.id, companyNotice(update ? "agreement_update" : "agreement_sent", { message: body.message || null }));
    });
    await audit(req, user.id, {
      action: updated ? "agreement.send_update" : "agreement.send",
      entityType: "company",
      entityId: params.id,
      summary: `${label}: ${body.commissionPct}% · ${body.settlementDays} days · from ${body.startDate}`,
    });
    return answer(params.id);
  },
  { permission: "applications.manage" },
);

/** The signed agreement waiting for the team */
async function signedAgreement(companyId: string, tx: Queryable) {
  const g = await queryOne<{ id: string; commission_pct: string; settlement_days: number }>(
    `SELECT id, commission_pct, settlement_days FROM company_agreements WHERE company_id = $1 AND status = 'signed' FOR UPDATE`,
    [companyId],
    tx,
  );
  if (!g) throw new AppError("AGREEMENT_NOT_FOUND", "There's no signed agreement to check");
  return g;
}

// POST /api/v1/companies/:id/agreement/review -> the company: the signed agreement is being checked
export const startVerificationRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    let label = "";
    await step(params.id, "startVerification", async (c, tx, update) => {
      label = companyLabel(c);
      const g = await signedAgreement(c.id, tx);
      await tx.query(`UPDATE company_agreements SET review_started_at = now() WHERE id = $1`, [g.id]);
      if (!update) await setStatus(tx, c.id, "contract_review");
      await addEvent(tx, user, { companyId: c.id, kind: "agreement_review_started", ...(update ? { data: { update: true } } : {}) });
    });
    await audit(req, user.id, { action: "agreement.review", entityType: "company", entityId: params.id, summary: label });
    return answer(params.id);
  },
  { permission: "applications.manage" },
);

const verifyBody = z.object({
  /** The three checks: the details match the CR, the bank details are the company's, the signature is there */
  checks: z.object({ details: z.literal(true), bank: z.literal(true), signature: z.literal(true) }, { errorMap: () => ({ message: "Tick the three checks first" }) }),
});

// POST /api/v1/companies/:id/agreement/verify { checks: { details, bank, signature } } -> the company: the agreement is in force,
//   its commission and payout days become the company's order fee and payouts. Its services profile comes next; a
//   company that only runs a shop (Mart step 6) is done with its onboarding (active; Cleany activates it once its
//   wallet is funded). An updated agreement replaces the one before (the company's status stays).
export const verifyRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    await parseBody(req, verifyBody, { checks: "CHECKS_REQUIRED" });
    let label = "";
    let terms = { commissionPct: 0, settlementDays: 0 };
    await step(params.id, "verify", async (c, tx, update) => {
      label = companyLabel(c);
      const g = await signedAgreement(c.id, tx);
      terms = { commissionPct: Number(g.commission_pct), settlementDays: g.settlement_days };
      await tx.query(`UPDATE company_agreements SET status = 'verified', verified_by = $2, verified_at = now() WHERE id = $1`, [g.id, user.id]);
      // An agreement verified earlier no longer stands
      await tx.query(`UPDATE company_agreements SET status = 'void' WHERE company_id = $1 AND status = 'verified' AND id <> $2`, [c.id, g.id]);
      if (update) {
        await tx.query(`UPDATE companies SET commission_pct = $2, settlement_days = $3 WHERE id = $1`, [c.id, g.commission_pct, g.settlement_days]);
      } else {
        await tx.query(`UPDATE companies SET partner_status = $4, partner_status_at = now(), commission_pct = $2, settlement_days = $3 WHERE id = $1`, [
          c.id,
          g.commission_pct,
          g.settlement_days,
          afterAgreement(c.offers_services),
        ]);
      }
      await addEvent(tx, user, { companyId: c.id, kind: "agreement_verified", data: { ...terms, ...(update ? { update: true } : {}) } });
      const kind = update ? "agreement_update_verified" : c.offers_services ? "agreement_verified" : "agreement_verified_shop";
      // Its copy, countersigned by Cleany, goes with the email
      return noticeCompany(tx, c.id, companyNotice(kind, { commissionPct: terms.commissionPct }), { agreementId: g.id }, { attach: agreementAttachment(g.id) });
    });
    await audit(req, user.id, { action: "agreement.verify", entityType: "company", entityId: params.id, summary: `${label}: ${terms.commissionPct}% · ${terms.settlementDays} days` });
    return answer(params.id);
  },
  { permission: "applications.manage" },
);

// POST /api/v1/companies/:id/agreement/corrections { message } -> the company: asked to correct its details and sign again
export const correctionsRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, requestBody);
    let label = "";
    await step(params.id, "corrections", async (c, tx, update) => {
      label = companyLabel(c);
      const g = await signedAgreement(c.id, tx);
      await tx.query(`UPDATE company_agreements SET status = 'corrections', corrections_note = $2, corrections_by = $3, corrections_at = now() WHERE id = $1`, [
        g.id,
        body.message,
        user.id,
      ]);
      if (!update) await setStatus(tx, c.id, "corrections_required");
      await addEvent(tx, user, { companyId: c.id, kind: "agreement_corrections", message: body.message, ...(update ? { data: { update: true } } : {}) });
      return noticeCompany(tx, c.id, companyNotice("agreement_corrections", { message: body.message }));
    });
    await audit(req, user.id, { action: "agreement.corrections", entityType: "company", entityId: params.id, summary: label });
    return answer(params.id);
  },
  { permission: "applications.manage" },
);

export type TeamUser = AuthUser;
