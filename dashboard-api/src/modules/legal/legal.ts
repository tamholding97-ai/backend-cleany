import { z } from "zod";
import { audit } from "@/lib/audit";
import { queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";

// Legal pages (Content -> Legal pages): the Terms of use and the Privacy policy, in English and Arabic.
// Editing publishes a new version (1, 2, 3…; every version is kept). When the new version "requires
// acceptance", app users who accepted an older one are asked to accept it in the app. Partner terms (partner_terms): what a
// company accepts before sending its application on the website; the app never shows them, and `accepted` counts companies.

const KINDS = ["terms", "privacy", "partner_terms"] as const;
type Kind = (typeof KINDS)[number];

interface Row {
  id: string;
  kind: Kind;
  version: number;
  title_en: string;
  title_ar: string;
  body_en: string;
  body_ar: string;
  requires_acceptance: boolean;
  changes_en: string;
  changes_ar: string;
  published_at: Date;
  published_by_name: string | null;
  accepted: number;
}

const present = (r: Row) => ({
  id: r.id,
  kind: r.kind,
  version: r.version,
  titleEn: r.title_en,
  titleAr: r.title_ar,
  bodyEn: r.body_en,
  bodyAr: r.body_ar,
  requiresAcceptance: r.requires_acceptance,
  /** What changed, shown in the app when members are asked to accept it again */
  changesEn: r.changes_en,
  changesAr: r.changes_ar,
  publishedAt: r.published_at.toISOString(),
  publishedBy: r.published_by_name,
  /** App users who accepted this version (Partner terms: companies that sent their application with it) */
  accepted: r.accepted,
});

const SELECT = `
  SELECT d.id, d.kind, d.version, d.title_en, d.title_ar, d.body_en, d.body_ar, d.requires_acceptance, d.changes_en, d.changes_ar, d.published_at, u.name AS published_by_name,
         CASE WHEN d.kind = 'partner_terms' THEN (SELECT count(*)::int FROM companies c WHERE c.partner_terms_version = d.version)
              ELSE (SELECT count(*)::int FROM legal_acceptances a WHERE a.kind = d.kind AND a.version = d.version) END AS accepted
  FROM legal_documents d LEFT JOIN users u ON u.id = d.published_by`;

// GET /api/v1/legal -> { items: [{ kind, current, versions: [{ version, publishedAt, publishedBy, accepted }] }] }
export const listRoute = route(
  async () => {
    const rows = await queryRows<Row>(`${SELECT} ORDER BY d.kind, d.version DESC`);
    return ok({
      items: KINDS.map((kind) => {
        const all = rows.filter((r) => r.kind === kind);
        return {
          kind,
          /** The version the app shows now */
          current: all[0] ? present(all[0]) : null,
          versions: all.map((r) => ({ version: r.version, publishedAt: r.published_at.toISOString(), publishedBy: r.published_by_name, accepted: r.accepted, requiresAcceptance: r.requires_acceptance })),
        };
      }),
    });
  },
  { permission: "support.manage" },
);

const publishBody = z.object({
  titleEn: z.string().trim().min(1).max(120),
  titleAr: z.string().trim().min(1).max(120),
  bodyEn: z.string().trim().min(1).max(100_000),
  bodyAr: z.string().trim().min(1).max(100_000),
  /** Ask app users who accepted an older version to accept this one (default true) */
  requiresAcceptance: z.boolean().default(true),
  /** What changed (a few lines; shown when members are asked to accept again) */
  changesEn: z.string().trim().max(1000).default(""),
  changesAr: z.string().trim().max(1000).default(""),
});

// POST /api/v1/legal/:kind { titleEn, titleAr, bodyEn, bodyAr, requiresAcceptance, changesEn?, changesAr? } -> 201 the new version
export const publishRoute = route<{ kind: string }>(
  async ({ req, params, user }) => {
    if (!KINDS.includes(params.kind as Kind)) throw new AppError("VALIDATION_ERROR", "kind: terms, privacy or partner_terms");
    const b = await parseBody(req, publishBody);
    const row = await withTransaction(async (tx) => {
      // One publisher at a time per kind, so two versions never get the same number
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext('legal:' || $1))`, [params.kind]);
      const next = await queryOne<{ v: number }>(`SELECT COALESCE(max(version), 0) + 1 AS v FROM legal_documents WHERE kind = $1`, [params.kind], tx);
      return queryOne<{ id: string; version: number }>(
        `INSERT INTO legal_documents (kind, version, title_en, title_ar, body_en, body_ar, requires_acceptance, published_by, changes_en, changes_ar)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id, version`,
        [params.kind, next!.v, b.titleEn, b.titleAr, b.bodyEn, b.bodyAr, b.requiresAcceptance, user.id, b.changesEn, b.changesAr],
        tx,
      );
    });
    await audit(req, user.id, { action: "legal.publish", entityType: "legal", entityId: params.kind, summary: `${params.kind} v${row!.version}${b.requiresAcceptance ? "" : " (no new acceptance)"}` });
    return created(present((await queryOne<Row>(`${SELECT} WHERE d.id = $1`, [row!.id]))!));
  },
  { permission: "support.manage" },
);

// GET /api/v1/legal/:kind/:version -> one version, in full
export const versionRoute = route<{ kind: string; version: string }>(
  async ({ params }) => {
    const row = /^\d{1,6}$/.test(params.version) ? await queryOne<Row>(`${SELECT} WHERE d.kind = $1 AND d.version = $2`, [params.kind, Number(params.version)]) : null;
    if (!row) throw new AppError("LEGAL_NOT_FOUND", "This version wasn't found");
    return ok(present(row));
  },
  { permission: "support.manage" },
);
