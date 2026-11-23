import { randomUUID } from "node:crypto";
import { z } from "zod";
import { SERVICE_JOINS, SERVICE_SHOWS } from "@cleany/rules/catalog";
import { toNumber } from "@cleany/rules/money";
import { COMPANY_STAGE, WAITING_FOR_CLEANY, canMove, companyNotice, type ProfileFields } from "@cleany/rules/partners";
import { activationChecklist, isVisible, type AccountStatus, type PartnerStatus } from "@cleany/rules/statuses";
import { audit } from "@/lib/audit";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { addEvent, bilingual, categoryNames, companyLabel, later, loadCompany, noticeCompany, requireAny } from "./common";
import { companyPictures, loadDetail, logosOf } from "./detail";

// Partners -> Companies: the partner companies whose agreement is verified. Their page (shared with
// Applications): the activation checklist and Activate, Suspend, Reinstate; the profile to publish (a new one, or
// a published one's changes); the terms (the order fee and payout days); the categories it works in; services,
// wallets, logins and the timeline, with the team's own notes.

const VIEW = ["applications.view", "companies.view"];

// GET /api/v1/companies/:id -> the company page (applications.view or companies.view)
export const detailRoute = route<{ id: string }>(async ({ params, user }) => {
  requireAny(user, VIEW);
  return ok(await loadDetail(params.id));
});

// ---------------------------------------------------------------- the list

const TABS = ["ready", "profiles", "active", "waiting", "suspended", "all"] as const;
const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const listQuery = z.object({
  tab: z.enum(TABS).default("all"),
  q: z.string().trim().max(100).optional(),
  /** A category it works in · an area it serves */
  category: z.preprocess(blank, z.string().trim().max(60).optional()),
  area: z.preprocess(blank, z.string().trim().max(60).optional()),
  /** name (the default) · newest (joined) · activated (latest first) · balance (lowest first) */
  sort: z.preprocess(blank, z.enum(["name", "newest", "activated", "balance"]).default("name")),
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(10_000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(50)),
});

interface ListRow {
  id: string;
  ref: string;
  legal_name: string;
  name_en: string;
  name_ar: string;
  partner_status: PartnerStatus;
  account_status: AccountStatus;
  profile_status: string;
  profile_sent_at: Date | null;
  activated_at: Date | null;
  categories: string[];
  commission_pct: string;
  wallet_balance: string;
  created_at: Date;
  live_services: number;
  pending_transfers: number;
}

// GET /api/v1/companies?tab=ready|profiles|active|waiting|suspended|all&q&category&area&sort=name|newest|activated|balance&page&pageSize
//   -> { companies, counts, total, page, pageSize, pages }
export const listRoute = route(
  async ({ req }) => {
    const { tab, q, category, area, sort, page, pageSize } = parseQuery(req, listQuery);
    const like = q ? `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const [rows, settings] = await Promise.all([
      queryRows<ListRow>(
        `SELECT co.id, co.ref, co.legal_name, co.name_en, co.name_ar, co.partner_status, co.account_status, co.profile_status, co.profile_sent_at,
                co.activated_at, co.categories, co.commission_pct, co.wallet_balance, co.created_at,
                (SELECT count(*)::int FROM company_services s ${SERVICE_JOINS} WHERE s.company_id = co.id AND ${SERVICE_SHOWS}) AS live_services,
                (SELECT count(*)::int FROM wallet_tx t WHERE t.company_id = co.id AND t.kind = 'deposit' AND t.status = 'pending') AS pending_transfers
           FROM companies co
          WHERE co.kind = 'partner' AND co.deleted_at IS NULL AND co.partner_status = ANY($1::text[])
            AND ($2::text IS NULL OR co.name_en ILIKE $2 OR co.name_ar ILIKE $2 OR co.legal_name ILIKE $2 OR co.ref ILIKE $2 OR co.cr_number ILIKE $2 OR co.contact_email ILIKE $2)
            AND ($3::text IS NULL OR $3 = ANY(co.categories)) AND ($4::text IS NULL OR $4 = ANY(co.areas))
          ORDER BY co.name_en, co.ref`,
        [COMPANY_STAGE, like, category ?? null, area ?? null],
      ),
      queryOne<{ activation_amount: number | null }>(`SELECT (value->>'activation_amount')::numeric AS activation_amount FROM platform_settings WHERE key = 'wallet'`, []),
    ]);
    const activationAmount = Number(settings?.activation_amount ?? 500);
    const logos = await logosOf(rows.map((r) => r.id));
    const all = rows.map((r) => {
      const balance = toNumber(r.wallet_balance) ?? 0;
      const checklist = activationChecklist({ partnerStatus: r.partner_status, accountStatus: r.account_status, activatedAt: r.activated_at, balance, activationAmount });
      return {
        id: r.id,
        ref: r.ref,
        legalName: r.legal_name,
        nameEn: r.name_en,
        nameAr: r.name_ar,
        logo: logos.get(r.id) ?? null,
        partnerStatus: r.partner_status,
        accountStatus: r.account_status,
        profileStatus: r.profile_status,
        profileSentAt: r.profile_sent_at?.toISOString() ?? null,
        categories: r.categories.length,
        commissionPct: toNumber(r.commission_pct),
        balance,
        liveServices: r.live_services,
        pendingTransfers: r.pending_transfers,
        ready: checklist.ready,
        needed: checklist.needed,
        visible: isVisible({ partnerStatus: r.partner_status, accountStatus: r.account_status, liveServices: r.live_services }),
        activatedAt: r.activated_at?.toISOString() ?? null,
        createdAt: r.created_at.toISOString(),
      };
    });
    const inTab = {
      ready: (c: (typeof all)[number]) => c.ready,
      profiles: (c: (typeof all)[number]) => c.profileStatus === "in_review" || c.profileStatus === "changes_in_review",
      active: (c: (typeof all)[number]) => c.accountStatus === "active",
      waiting: (c: (typeof all)[number]) => c.accountStatus === "pending" && !c.ready,
      suspended: (c: (typeof all)[number]) => c.accountStatus === "suspended",
      all: () => true,
    };
    const sorted = all.filter(inTab[tab]);
    if (sort === "newest") sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (sort === "activated") sorted.sort((a, b) => (b.activatedAt ?? "").localeCompare(a.activatedAt ?? ""));
    if (sort === "balance") sorted.sort((a, b) => a.balance - b.balance);
    return ok({
      companies: sorted.slice((page - 1) * pageSize, page * pageSize),
      total: sorted.length,
      page,
      pageSize,
      pages: Math.max(1, Math.ceil(sorted.length / pageSize)),
      counts: Object.fromEntries(TABS.map((t) => [t, all.filter(inTab[t]).length])) as Record<(typeof TABS)[number], number>,
    });
  },
  { permission: "companies.view" },
);

// GET /api/v1/partners/counts -> { applications, companies, transfers, documents }: the menu's badges (what waits for the
// team; documents: the renewals to review, delivery 7)
export const countsRoute = route(async () => {
  const row = await queryOne<{ applications: number; profiles: number; transfers: number; documents: number }>(
    `SELECT (SELECT count(*)::int FROM companies WHERE kind = 'partner' AND deleted_at IS NULL AND partner_status = ANY($1::text[])) AS applications,
            (SELECT count(*)::int FROM companies WHERE kind = 'partner' AND deleted_at IS NULL AND profile_status IN ('in_review', 'changes_in_review')) AS profiles,
            (SELECT count(*)::int FROM wallet_tx t JOIN companies c ON c.id = t.company_id WHERE t.kind = 'deposit' AND t.status = 'pending' AND c.deleted_at IS NULL) AS transfers,
            (SELECT count(*)::int FROM company_documents d JOIN attachments a ON a.id = d.attachment_id AND a.status = 'active'
               JOIN companies c ON c.id = d.company_id AND c.deleted_at IS NULL WHERE d.status = 'pending') AS documents`,
    [WAITING_FOR_CLEANY],
  );
  // Ready to activate: documents, agreement and the activation amount in place, not yet activated
  const ready = await queryOne<{ n: number }>(
    `SELECT count(*)::int AS n FROM companies
      WHERE kind = 'partner' AND deleted_at IS NULL AND account_status = 'pending' AND partner_status = ANY($1::text[])
        AND wallet_balance >= COALESCE((SELECT (value->>'activation_amount')::numeric FROM platform_settings WHERE key = 'wallet'), 500)`,
    [COMPANY_STAGE],
  );
  return ok({ applications: row?.applications ?? 0, companies: (row?.profiles ?? 0) + (ready?.n ?? 0), transfers: row?.transfers ?? 0, documents: row?.documents ?? 0 });
}, {});

// ---------------------------------------------------------------- the timeline and the team's notes

interface EventRow {
  id: string;
  kind: string;
  actor_type: string;
  actor_name: string;
  message: string | null;
  data: Record<string, unknown>;
  internal: boolean;
  created_at: Date;
}

// GET /api/v1/companies/:id/timeline -> { events } (newest first, the team's notes included)
export const timelineRoute = route<{ id: string }>(async ({ params, user }) => {
  requireAny(user, VIEW);
  const c = await loadCompany(params.id);
  const rows = await queryRows<EventRow>(
    `SELECT id, kind, actor_type, actor_name, message, data, internal, created_at FROM company_events WHERE company_id = $1 ORDER BY created_at DESC, id LIMIT 300`,
    [c.id],
  );
  return ok({
    events: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      actor: { type: r.actor_type, name: r.actor_name },
      message: r.message,
      data: r.data,
      /** A note only Cleany's team sees */
      internal: r.internal,
      createdAt: r.created_at.toISOString(),
    })),
  });
});

const noteBody = z.object({ text: z.string().trim().min(1, "Write the note").max(2000) });

// POST /api/v1/companies/:id/notes { text } -> { ok }: a note for Cleany's team only
export const noteRoute = route<{ id: string }>(async ({ req, params, user }) => {
  requireAny(user, ["applications.manage", "companies.manage"]);
  const body = await parseBody(req, noteBody);
  const c = await loadCompany(params.id);
  await addEvent(db, user, { companyId: c.id, kind: "note", message: body.text, internal: true });
  return ok({ ok: true });
});

// ---------------------------------------------------------------- the profile

const reviewBody = z.object({
  /** The sentAt the reviewer saw: if the company changed its profile since, REVIEW_CHANGED */
  sentAt: z.string().datetime({ offset: true }).nullable().optional(),
});
const returnBody = reviewBody.extend({ message: z.string().trim().min(1, "Tell the company what to change").max(1000) });

const PROFILE_COLUMNS: Record<keyof ProfileFields, string> = {
  nameEn: "name_en",
  nameAr: "name_ar",
  taglineEn: "tagline_en",
  taglineAr: "tagline_ar",
  aboutEn: "about_en",
  aboutAr: "about_ar",
  color: "color",
  areas: "areas",
  hours: "hours",
  emergency: "emergency",
  website: "website",
};

function assertSame(seen: string | null | undefined, sentAt: Date | null) {
  if (seen && sentAt && new Date(seen).getTime() !== sentAt.getTime()) {
    throw new AppError("REVIEW_CHANGED", "The company changed its profile since you opened it: look at it again");
  }
}

// POST /api/v1/companies/:id/profile/publish { sentAt? } -> the company: a new profile is published (the company becomes an
//   active partner), or a published profile's changes and new pictures go live
export const publishProfileRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, reviewBody);
    const out = await withTransaction(async (tx) => {
      const c = await loadCompany(params.id, tx, true);
      assertSame(body.sentAt, c.profile_sent_at);
      if (c.profile_status === "in_review") {
        if (!canMove("publishProfile", c.partner_status)) throw new AppError("WRONG_STEP", "This profile isn't waiting to be published");
        await tx.query(
          `UPDATE companies SET profile_status = 'published', published_at = now(), profile_note = NULL, profile_sent_at = NULL, profile_reviewed_by = $2,
                  profile_reviewed_at = now(), partner_status = 'active', partner_status_at = now()
            WHERE id = $1`,
          [c.id, user.id],
        );
        await addEvent(tx, user, { companyId: c.id, kind: "profile_published" });
        return { c, kind: "profile_published", email: await noticeCompany(tx, c.id, companyNotice("profile_published")) };
      }
      if (c.profile_status !== "changes_in_review") throw new AppError("NOTHING_TO_REVIEW", "This profile has nothing waiting: someone may have decided it already");
      const changes = (c.profile_changes ?? {}) as Partial<ProfileFields>;
      const sets: string[] = [];
      const values: unknown[] = [c.id, user.id];
      for (const [k, v] of Object.entries(changes)) {
        const column = PROFILE_COLUMNS[k as keyof ProfileFields];
        if (!column) continue;
        values.push(k === "hours" ? JSON.stringify(v) : v);
        sets.push(`${column} = $${values.length}`);
      }
      await tx.query(
        `UPDATE companies SET ${[...sets, "profile_changes = NULL", "profile_status = 'published'", "profile_note = NULL", "profile_sent_at = NULL", "profile_reviewed_by = $2", "profile_reviewed_at = now()"].join(", ")}
          WHERE id = $1`,
        values,
      );
      // New pictures replace the published ones
      const pics = await companyPictures(c.id, tx);
      for (const purpose of ["logo", "cover"] as const) {
        const waiting = purpose === "logo" ? pics.logoPending : pics.coverPending;
        if (!waiting) continue;
        await tx.query(`UPDATE attachments SET status = 'removed', removed_at = now(), removed_by = $3 WHERE owner_type = 'company' AND owner_id = $1 AND purpose = $2 AND status = 'active'`, [
          c.id,
          purpose,
          user.id,
        ]);
        await tx.query(`UPDATE attachments SET purpose = $2 WHERE id = $1`, [waiting.id, purpose]);
      }
      await addEvent(tx, user, { companyId: c.id, kind: "changes_published", data: { fields: Object.keys(changes), logo: Boolean(pics.logoPending), cover: Boolean(pics.coverPending) } });
      return { c, kind: "changes_published", email: await noticeCompany(tx, c.id, companyNotice("changes_published")) };
    });
    later(out.email);
    await audit(req, user.id, { action: out.kind === "profile_published" ? "profile.publish" : "profile.publish_changes", entityType: "company", entityId: params.id, summary: companyLabel(out.c) });
    return ok(await loadDetail(params.id));
  },
  { permission: "companies.manage" },
);

// POST /api/v1/companies/:id/profile/return { message, sentAt? } -> the company: the profile (or its changes) goes back to it
//   with the team's message; a published profile's changes are kept for the company to fix
export const returnProfileRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, returnBody);
    const out = await withTransaction(async (tx) => {
      const c = await loadCompany(params.id, tx, true);
      assertSame(body.sentAt, c.profile_sent_at);
      if (c.profile_status === "in_review") {
        await tx.query(
          `UPDATE companies SET profile_status = 'draft', profile_note = $2, profile_sent_at = NULL, profile_reviewed_by = $3, profile_reviewed_at = now(),
                  partner_status = CASE WHEN partner_status = 'profile_review' THEN 'profile_creation' ELSE partner_status END, partner_status_at = now()
            WHERE id = $1`,
          [c.id, body.message, user.id],
        );
        await addEvent(tx, user, { companyId: c.id, kind: "profile_returned", message: body.message });
        return { c, kind: "profile_returned", email: await noticeCompany(tx, c.id, companyNotice("profile_returned", { message: body.message })) };
      }
      if (c.profile_status !== "changes_in_review") throw new AppError("NOTHING_TO_REVIEW", "This profile has nothing waiting: someone may have decided it already");
      await tx.query(`UPDATE companies SET profile_status = 'published', profile_note = $2, profile_sent_at = NULL, profile_reviewed_by = $3, profile_reviewed_at = now() WHERE id = $1`, [
        c.id,
        body.message,
        user.id,
      ]);
      await addEvent(tx, user, { companyId: c.id, kind: "changes_returned", message: body.message });
      return { c, kind: "changes_returned", email: await noticeCompany(tx, c.id, companyNotice("changes_returned", { message: body.message })) };
    });
    later(out.email);
    await audit(req, user.id, { action: out.kind === "profile_returned" ? "profile.return" : "profile.return_changes", entityType: "company", entityId: params.id, summary: companyLabel(out.c) });
    return ok(await loadDetail(params.id));
  },
  { permission: "companies.manage" },
);

// ---------------------------------------------------------------- the account

// POST /api/v1/companies/:id/activate -> the company: active (refused unless documents, agreement and funds are in place)
export const activateRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const out = await withTransaction(async (tx) => {
      const c = await loadCompany(params.id, tx, true);
      const settings = await queryOne<{ activation_amount: number | null }>(`SELECT (value->>'activation_amount')::numeric AS activation_amount FROM platform_settings WHERE key = 'wallet'`, [], tx);
      const checklist = activationChecklist({
        partnerStatus: c.partner_status,
        accountStatus: c.account_status,
        activatedAt: c.activated_at,
        balance: toNumber(c.wallet_balance) ?? 0,
        activationAmount: Number(settings?.activation_amount ?? 500),
      });
      if (c.account_status === "suspended") throw new AppError("COMPANY_SUSPENDED", "This company is suspended: reinstate it instead");
      if (c.account_status === "active") throw new AppError("ALREADY_ACTIVE", "This company is already active");
      if (!checklist.ready) throw new AppError("NOT_READY", "Not yet: the documents, the agreement and the activation amount must all be in place");
      await tx.query(`UPDATE companies SET account_status = 'active', activated_at = now(), activated_by = $2 WHERE id = $1`, [c.id, user.id]);
      await addEvent(tx, user, { companyId: c.id, kind: "activated" });
      return { c, email: await noticeCompany(tx, c.id, companyNotice("activated")) };
    });
    later(out.email);
    await audit(req, user.id, { action: "company.activate", entityType: "company", entityId: params.id, summary: companyLabel(out.c) });
    return ok(await loadDetail(params.id));
  },
  { permission: "companies.manage" },
);

const suspendBody = z.object({ reason: z.string().trim().min(1, "Give the reason").max(500) });

// POST /api/v1/companies/:id/suspend { reason } -> the company: suspended (hidden from customers; its logins still work)
export const suspendRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, suspendBody);
    const out = await withTransaction(async (tx) => {
      const c = await loadCompany(params.id, tx, true);
      if (c.account_status === "suspended") throw new AppError("ALREADY_SUSPENDED", "This company is already suspended");
      await tx.query(`UPDATE companies SET account_status = 'suspended', suspended_at = now(), suspended_by = $2, suspend_reason = $3 WHERE id = $1`, [c.id, user.id, body.reason]);
      await addEvent(tx, user, { companyId: c.id, kind: "suspended", message: body.reason });
      return { c, email: await noticeCompany(tx, c.id, companyNotice("suspended", { message: body.reason })) };
    });
    later(out.email);
    await audit(req, user.id, { action: "company.suspend", entityType: "company", entityId: params.id, summary: `${companyLabel(out.c)}: ${body.reason}` });
    return ok(await loadDetail(params.id));
  },
  { permission: "companies.manage" },
);

// POST /api/v1/companies/:id/reinstate -> the company: active again (or back to waiting for activation if it never was)
export const reinstateRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const out = await withTransaction(async (tx) => {
      const c = await loadCompany(params.id, tx, true);
      if (c.account_status !== "suspended") throw new AppError("NOT_SUSPENDED", "This company isn't suspended");
      const active = Boolean(c.activated_at);
      await tx.query(`UPDATE companies SET account_status = $2, suspended_at = NULL, suspended_by = NULL, suspend_reason = NULL WHERE id = $1`, [c.id, active ? "active" : "pending"]);
      await addEvent(tx, user, { companyId: c.id, kind: "reinstated", data: { active } });
      return { c, email: await noticeCompany(tx, c.id, companyNotice("reinstated", { active })) };
    });
    later(out.email);
    await audit(req, user.id, { action: "company.reinstate", entityType: "company", entityId: params.id, summary: companyLabel(out.c) });
    return ok(await loadDetail(params.id));
  },
  { permission: "companies.manage" },
);

const termsBody = z.object({
  commissionPct: z.coerce.number().min(0).max(100).multipleOf(0.01),
  settlementDays: z.coerce.number().int().min(0).max(365),
  reason: z.string().trim().min(1, "Give the reason (the company reads it)").max(500),
});

// PUT /api/v1/companies/:id/terms { commissionPct, settlementDays, reason } -> the company: its order fee and payout days change
//   (once its agreement is verified; the company is told why)
export const termsRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, termsBody);
    const out = await withTransaction(async (tx) => {
      const c = await loadCompany(params.id, tx, true);
      if (!COMPANY_STAGE.includes(c.partner_status)) throw new AppError("TERMS_NOT_YET", "The terms are set when the agreement is sent: change them there");
      const before = { commissionPct: toNumber(c.commission_pct), settlementDays: c.settlement_days };
      await tx.query(`UPDATE companies SET commission_pct = $2, settlement_days = $3 WHERE id = $1`, [c.id, body.commissionPct, body.settlementDays]);
      await addEvent(tx, user, { companyId: c.id, kind: "terms_changed", message: body.reason, data: { before, after: { commissionPct: body.commissionPct, settlementDays: body.settlementDays } } });
      return { c, before, email: await noticeCompany(tx, c.id, companyNotice("terms_changed", { commissionPct: body.commissionPct, settlementDays: body.settlementDays, message: body.reason })) };
    });
    later(out.email);
    await audit(req, user.id, {
      action: "company.terms",
      entityType: "company",
      entityId: params.id,
      summary: companyLabel(out.c),
      changes: { commissionPct: [out.before.commissionPct, body.commissionPct], settlementDays: [out.before.settlementDays, body.settlementDays] },
    });
    return ok(await loadDetail(params.id));
  },
  { permission: "companies.manage" },
);

const categoriesBody = z.object({
  categories: z.array(z.string().trim().min(1).max(60)).max(20),
  message: z.string().trim().max(500).optional(),
});

// PUT /api/v1/companies/:id/categories { categories, message? } -> the company: the categories it works in. A category taken
//   away gives its wallet's money back to the main wallet (its services stop showing).
export const categoriesRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, categoriesBody);
    const keys = [...new Set(body.categories)];
    const out = await withTransaction(async (tx) => {
      const c = await loadCompany(params.id, tx, true);
      const known = await queryRows<{ key: string }>(`SELECT key FROM service_categories WHERE key = ANY($1::text[])`, [keys], tx);
      if (known.length !== keys.length) throw new AppError("CATEGORY_NOT_FOUND", "This category isn't in the catalogue");
      const removed = c.categories.filter((k) => !keys.includes(k));
      const added = keys.filter((k) => !c.categories.includes(k));
      if (!removed.length && !added.length) throw new AppError("NOTHING_TO_CHANGE", "These are already the company's categories");
      // Money in a category it no longer works in goes back to the main wallet
      for (const key of removed) {
        const w = await queryOne<{ balance: string }>(`SELECT balance FROM company_wallets WHERE company_id = $1 AND category_key = $2`, [c.id, key], tx);
        const amount = Number(w?.balance ?? 0);
        if (amount <= 0) continue;
        const moveId = randomUUID();
        const main = Number((await queryOne<{ balance: string }>(`SELECT balance FROM company_wallets WHERE company_id = $1 AND category_key IS NULL`, [c.id], tx))?.balance ?? 0);
        const insert = (categoryKey: string | null, value: number, after: number) =>
          tx.query(
            `INSERT INTO wallet_tx (company_id, ref, kind, method, amount, status, category_key, move_id, note, balance_after, created_by_type, created_by)
             VALUES ($1, 'TX-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('wallet_tx_ref_seq')::text, 5, '0'),
                     'move', 'admin', $2, 'successful', $3, $4, 'Category removed by Cleany', $5, 'admin', $6)`,
            [c.id, value, categoryKey, moveId, after, user.id],
          );
        await insert(key, -amount, 0);
        await insert(null, amount, Math.round((main + amount) * 100) / 100);
      }
      await tx.query(`UPDATE companies SET categories = $2 WHERE id = $1`, [c.id, keys]);
      await addEvent(tx, user, { companyId: c.id, kind: "categories_changed", message: body.message || null, data: { added, removed } });
      const names = await categoryNames(keys, tx);
      return { c, added, removed, email: await noticeCompany(tx, c.id, companyNotice("categories_changed", { categories: names.map(bilingual), message: body.message || null })) };
    });
    later(out.email);
    await audit(req, user.id, { action: "company.categories", entityType: "company", entityId: params.id, summary: `${companyLabel(out.c)}: +${out.added.join(", ") || "–"} −${out.removed.join(", ") || "–"}` });
    return ok(await loadDetail(params.id));
  },
  { permission: "companies.manage" },
);

