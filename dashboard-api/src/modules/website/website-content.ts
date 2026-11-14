import { z } from "zod";
import {
  countChanges,
  readWebsiteChanges,
  sectionOf,
  SECTION_KEYS,
  WEBSITE_DEFAULTS,
  websiteProblem,
  type WebsiteChanges,
} from "@cleany/rules/website-content";
import { audit } from "@/lib/audit";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { picturesFor } from "@/modules/attachments/attachments.service";

// Website -> Website content (website.manage): the team edits cleany.qa's texts (English and Arabic), the services'
// titles and descriptions, the contact details, the social links and the partner logos as a draft
// (platform_settings 'website_draft'), and Publish makes the draft live (a row in website_publishes; the website reads
// the newest through the App API, GET /api/v1/website/content, within a minute). Only what differs from the approved
// design is kept (packages/rules/src/website-content.ts); an earlier publish can be brought back into the draft.

interface PublishRow {
  id: string;
  changes: unknown;
  note: string;
  published_by: string | null;
  published_at: Date;
}

const latestPublish = () =>
  queryOne<PublishRow>(
    `SELECT p.id, p.changes, p.note, u.name AS published_by, p.published_at FROM website_publishes p LEFT JOIN users u ON u.id = p.published_by
      ORDER BY p.published_at DESC, p.id DESC LIMIT 1`,
  );

/** Partner logos uploaded here get their current address (the logo's file) */
async function withLogoUrls(changes: WebsiteChanges): Promise<WebsiteChanges> {
  const ids = (changes.partners ?? []).map((p) => p.logoId).filter((x): x is string => !!x);
  if (!ids.length) return changes;
  const pics = await picturesFor("website_logo", ids);
  return {
    ...changes,
    partners: (changes.partners ?? [])
      .map((p) => {
        if (!p.logoId) return p;
        const logo = pics.get(p.logoId)?.logo;
        const url = logo && !Array.isArray(logo) ? (logo.urls?.medium ?? logo.url) : null;
        return url ? { ...p, img: url } : null;
      })
      .filter((p): p is NonNullable<typeof p> => !!p),
  };
}

const same = (a: WebsiteChanges, b: WebsiteChanges) => JSON.stringify(a) === JSON.stringify(b);

/** The design's texts for the editor: each key with its section, and the services' texts */
const DEFAULTS_VIEW = {
  sections: SECTION_KEYS,
  texts: Object.keys(WEBSITE_DEFAULTS.texts.en).map((key) => ({ key, section: sectionOf(key), en: WEBSITE_DEFAULTS.texts.en[key], ar: WEBSITE_DEFAULTS.texts.ar[key] ?? "" })),
  services: (["c", "a", "m"] as const).flatMap((group) =>
    WEBSITE_DEFAULTS.services[group].map((s) => ({ k: s.k, group, img: s.img, en: { title: s.en.title, text: s.en.text }, ar: { title: s.ar.title, text: s.ar.text } })),
  ),
  contact: WEBSITE_DEFAULTS.contact,
  social: WEBSITE_DEFAULTS.social,
  partners: WEBSITE_DEFAULTS.partners,
};

async function state() {
  const [draftRow, pub] = await Promise.all([
    queryOne<{ value: unknown; updated_at: Date; updated_by: string | null }>(
      `SELECT s.value, s.updated_at, u.name AS updated_by FROM platform_settings s LEFT JOIN users u ON u.id = s.updated_by WHERE s.key = 'website_draft'`,
    ),
    latestPublish(),
  ]);
  const published = readWebsiteChanges(pub?.changes ?? null);
  const draft = draftRow ? readWebsiteChanges(draftRow.value) : published;
  return {
    defaults: DEFAULTS_VIEW,
    draft,
    draftChanges: countChanges(draft),
    draftSavedAt: draftRow?.updated_at.toISOString() ?? null,
    draftSavedBy: draftRow?.updated_by ?? null,
    published: pub ? { id: Number(pub.id), changes: published, publishedAt: pub.published_at.toISOString(), publishedBy: pub.published_by, note: pub.note } : null,
    /** The draft differs from what's live */
    unpublished: !same(draft, published),
  };
}

// GET /api/v1/website-content -> { defaults, draft, draftChanges, draftSavedAt, draftSavedBy, published, unpublished }
export const getRoute = route(async () => ok(await state()), { permission: "website.manage" });

async function saveDraft(changes: WebsiteChanges, userId: string) {
  await queryOne(
    `INSERT INTO platform_settings (key, value, updated_by) VALUES ('website_draft', $1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by`,
    [JSON.stringify(changes), userId],
  );
}

const saveBody = z.object({ changes: z.record(z.unknown()) });

// PUT /api/v1/website-content { changes } -> the state (the draft saved; nothing changes on the website until Publish)
export const saveRoute = route(
  async ({ req, user }) => {
    const body = await parseBody(req, saveBody);
    const changes = await withLogoUrls(readWebsiteChanges(body.changes));
    const problem = websiteProblem(changes);
    if (problem) throw new AppError(problem.code, `Check ${problem.field}`);
    await saveDraft(changes, user.id);
    return ok(await state());
  },
  { permission: "website.manage" },
);

const publishBody = z.object({ note: z.string().trim().max(200).default("") });

// POST /api/v1/website-content/publish { note? } -> the state (NOTHING_TO_PUBLISH: the draft is what's live)
export const publishRoute = route(
  async ({ req, user }) => {
    const body = await parseBody(req, publishBody);
    const s = await state();
    if (!s.unpublished && s.published) throw new AppError("NOTHING_TO_PUBLISH", "The website already shows this draft");
    const changes = await withLogoUrls(s.draft);
    const problem = websiteProblem(changes);
    if (problem) throw new AppError(problem.code, `Check ${problem.field}`);
    const row = await queryOne<{ id: string }>(`INSERT INTO website_publishes (changes, note, published_by) VALUES ($1, $2, $3) RETURNING id`, [
      JSON.stringify(changes),
      body.note,
      user.id,
    ]);
    await saveDraft(changes, user.id);
    await audit(req, user.id, {
      action: "website.publish",
      entityType: "settings",
      entityId: null,
      summary: `Website published (#${row?.id}): ${countChanges(changes)} changes from the design${body.note ? ` — ${body.note}` : ""}`,
    });
    return ok(await state());
  },
  { permission: "website.manage" },
);

// POST /api/v1/website-content/discard -> the state (the draft back to what's live)
export const discardRoute = route(
  async ({ user }) => {
    const pub = await latestPublish();
    await saveDraft(readWebsiteChanges(pub?.changes ?? null), user.id);
    return ok(await state());
  },
  { permission: "website.manage" },
);

// GET /api/v1/website-content/history -> { items: [{ id, publishedAt, publishedBy, note, changes (count) }] } (the last 30)
export const historyRoute = route(
  async () => {
    const rows = await queryRows<PublishRow>(
      `SELECT p.id, p.changes, p.note, u.name AS published_by, p.published_at FROM website_publishes p LEFT JOIN users u ON u.id = p.published_by
        ORDER BY p.published_at DESC, p.id DESC LIMIT 30`,
    );
    return ok({
      items: rows.map((r, i) => ({
        id: Number(r.id),
        publishedAt: r.published_at.toISOString(),
        publishedBy: r.published_by,
        note: r.note,
        changes: countChanges(readWebsiteChanges(r.changes)),
        live: i === 0,
      })),
    });
  },
  { permission: "website.manage" },
);

// POST /api/v1/website-content/history/:id/restore -> the state (that publish's content becomes the draft; Publish to make it live)
export const restoreRoute = route<{ id: string }>(
  async ({ params, user }) => {
    const row = /^\d{1,12}$/.test(params.id) ? await queryOne<{ changes: unknown }>(`SELECT changes FROM website_publishes WHERE id = $1`, [params.id]) : null;
    if (!row) throw new AppError("PUBLISH_NOT_FOUND", "This version doesn't exist");
    await saveDraft(readWebsiteChanges(row.changes), user.id);
    return ok(await state());
  },
  { permission: "website.manage" },
);

const logoBody = z.object({ name: z.string().trim().max(80).default("") });

// POST /api/v1/website-logos { name } -> 201 { id }: then upload its picture (POST /api/v1/attachments, ownerType website_logo, purpose logo)
export const createLogoRoute = route(
  async ({ req, user }) => {
    const body = await parseBody(req, logoBody);
    const row = await queryOne<{ id: string }>(`INSERT INTO website_logos (name, created_by) VALUES ($1, $2) RETURNING id`, [body.name, user.id]);
    return created({ id: row!.id });
  },
  { permission: "website.manage" },
);
