import { z } from "zod";
import { WEBSITE_URL } from "@/config/brand";
import type { Locale } from "@/config/constants";
import { cached, ttl } from "@/lib/cache";
import { db, queryRows, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, publicRoute, route } from "@/middleware/route";
import type { ClientInfo } from "@/lib/client-info";

// Terms of use and Privacy policy, edited in the dashboard (Content -> Legal pages). Each edit is a new
// version; the app shows the latest, and asks the member to accept it when it "requires acceptance"
// and they haven't accepted that version (GET /legal/status, POST /legal/accept). Sign-up can accept
// them in the same request (acceptedLegal).

export const LEGAL_KINDS = ["terms", "privacy"] as const;
export type LegalKind = (typeof LEGAL_KINDS)[number];

interface Doc {
  kind: LegalKind;
  version: number;
  title_en: string;
  title_ar: string;
  body_en: string;
  body_ar: string;
  requires_acceptance: boolean;
  published_at: Date;
  changes_en: string;
  changes_ar: string;
}

/** The latest version of each (the same for everyone: cached a few seconds) */
const latest = () =>
  cached("legal:latest", ttl(), () =>
    queryRows<Doc>(
      `SELECT DISTINCT ON (kind) kind, version, title_en, title_ar, body_en, body_ar, requires_acceptance, published_at, changes_en, changes_ar
       FROM legal_documents WHERE kind IN ('terms', 'privacy') ORDER BY kind, version DESC`,
    ),
  );

/** The latest version that needs accepting, per kind: the newest one marked "requires acceptance" */
const latestRequired = () =>
  cached("legal:required", ttl(), () =>
    queryRows<{ kind: LegalKind; version: number; title_en: string; title_ar: string; changes_en: string; changes_ar: string }>(
      `SELECT DISTINCT ON (kind) kind, version, title_en, title_ar, changes_en, changes_ar FROM legal_documents WHERE requires_acceptance AND kind IN ('terms', 'privacy') ORDER BY kind, version DESC`,
    ),
  );

/** The page on the website (the stores' privacy policy link), in the language */
export const legalUrl = (kind: LegalKind, locale: Locale) => `${WEBSITE_URL}/${locale}/${kind}`;

const changesOf = (d: { changes_en: string; changes_ar: string }, locale: Locale) => (locale === "ar" ? d.changes_ar || d.changes_en : d.changes_en) || null;

/**
 * What the member still has to accept: kinds whose required version they haven't accepted (or a later one), with its
 * title, what changed (null when not written) and the page's address.
 */
export async function pendingLegal(memberId: string, locale: Locale = "en") {
  const [required, accepted] = await Promise.all([
    latestRequired(),
    queryRows<{ kind: LegalKind; version: number }>(`SELECT kind, max(version) AS version FROM legal_acceptances WHERE member_id = $1 GROUP BY kind`, [memberId]),
  ]);
  return required
    .filter((r) => (accepted.find((a) => a.kind === r.kind)?.version ?? 0) < r.version)
    .map((r) => ({ kind: r.kind, version: r.version, title: locale === "ar" ? r.title_ar : r.title_en, changes: changesOf(r, locale), url: legalUrl(r.kind, locale) }));
}

/** Refuses versions that aren't the latest (checked before signing up, so no account is made with an old one). */
export async function assertLegalCurrent(versions: Partial<Record<LegalKind, number>> | undefined) {
  if (!versions) return;
  const docs = await latest();
  for (const [kind, version] of Object.entries(versions) as [LegalKind, number][]) {
    const doc = docs.find((d) => d.kind === kind);
    if (!doc || doc.version !== version) throw new AppError("LEGAL_VERSION_OUTDATED", `There's a newer ${kind === "terms" ? "Terms of use" : "Privacy policy"}. Load it again and accept that one.`);
  }
}

/** Records acceptance of the versions given, when each is the latest (an older version is refused). */
export async function acceptLegal(memberId: string, versions: Partial<Record<LegalKind, number>>, client: ClientInfo, ip: string | null, q: Queryable = db) {
  await assertLegalCurrent(versions);
  for (const [kind, version] of Object.entries(versions) as [LegalKind, number][]) {
    await q.query(
      `INSERT INTO legal_acceptances (member_id, kind, version, platform, app_version, ip) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (member_id, kind, version) DO NOTHING`,
      [memberId, kind, version, client.platform, client.appVersion, ip],
    );
  }
}

/** For sign-up bodies: the versions of the Terms / Privacy the member accepted on the sign-up screen */
export const acceptedLegalField = z
  .object({ terms: z.number().int().min(1).optional(), privacy: z.number().int().min(1).optional() })
  .optional();

const present = (d: Doc, locale: Locale) => ({
  kind: d.kind,
  version: d.version,
  title: locale === "ar" ? d.title_ar : d.title_en,
  /** Plain text (paragraphs separated by blank lines; may use simple Markdown) */
  body: locale === "ar" ? d.body_ar : d.body_en,
  requiresAcceptance: d.requires_acceptance,
  publishedAt: d.published_at.toISOString(),
  /** What changed in this version (null: not written) */
  changes: changesOf(d, locale),
  /** The same page on the website (for the stores and a share link) */
  url: legalUrl(d.kind, locale),
});

// GET /api/v1/legal/{terms|privacy}  (public; works in maintenance mode) -> the latest version
export const getRoute = publicRoute<{ kind: string }>(
  async ({ params, locale }) => {
    const doc = (await latest()).find((d) => d.kind === params.kind);
    if (!doc) throw new AppError("LEGAL_NOT_FOUND", "Not found");
    return ok(present(doc, locale));
  },
  { skipVersionCheck: true, skipMaintenance: true },
);

// GET /api/v1/legal/status  (signed in) -> { pending: [{ kind, version, title, changes, url }] }   empty: nothing to accept
export const statusRoute = route(async ({ member, locale }) => ok({ pending: await pendingLegal(member.id, locale) }), { empty: { pending: [] } });

const acceptBody = z.object({
  kind: z.enum(LEGAL_KINDS),
  version: z.number().int().min(1),
});

// POST /api/v1/legal/accept  (signed in) { kind, version } -> { pending }
export const acceptRoute = route(async ({ req, member, client, ip, locale }) => {
  const b = await parseBody(req, acceptBody);
  await acceptLegal(member.id, { [b.kind]: b.version }, client, ip);
  return ok({ pending: await pendingLegal(member.id, locale) });
});
