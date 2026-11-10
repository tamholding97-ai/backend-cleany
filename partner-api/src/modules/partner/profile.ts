import { z } from "zod";
import { SERVICE_JOINS, SERVICE_SHOWS, SERVICE_WAITING } from "@cleany/rules/catalog";
import { PARTNER_KIT } from "@cleany/rules/kits";
import { canMove, pendingProfile, profileEditable, profileGaps, type ProfileFields } from "@cleany/rules/partners";
import { queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import type { AuthUser } from "@/modules/auth/auth.types";
import { normalizePhone, toIso } from "@/utils/validation";
import { hoursSchema } from "./application";
import { addEvent } from "./events";
import { areaNames, assertKnown, assertPartner, categoryNames, loadCompany, type CompanyRow } from "./company";
import { ATTACHMENT_COLUMNS, formFile, presentPicture, readForm, removeCurrent, savePicture, type AttachmentRow } from "./files";
import { emailTeam, later } from "./notify";

// The company's public profile (Company profile): its name, tagline and about in English and Arabic, logo,
// cover, colour, areas, hours and emergency call-outs, as customers see it in the app. It can be built once the
// agreement is verified and is sent to Cleany's team, who publish it. Once published, changes (and new pictures)
// wait for Cleany while customers keep seeing the published profile; the company sends them when it's ready, or
// discards them. The contact person (for Cleany, not shown to customers) changes at once.

const PICTURE_PURPOSES = ["logo", "cover"] as const;
type PicturePurpose = (typeof PICTURE_PURPOSES)[number];

const liveProfile = (c: CompanyRow): ProfileFields => ({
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

const isPublished = (c: CompanyRow) => c.profile_status === "published" || c.profile_status === "changes_in_review";

async function pictures(companyId: string, q?: Queryable) {
  const rows = await queryRows<AttachmentRow>(
    `SELECT ${ATTACHMENT_COLUMNS} FROM attachments
      WHERE owner_type = 'company' AND owner_id = $1 AND status = 'active' AND purpose IN ('logo', 'cover', 'logo_pending', 'cover_pending')`,
    [companyId],
    q,
  );
  const by = (p: string) => rows.find((r) => r.purpose === p) ?? null;
  return { logo: by("logo"), cover: by("cover"), logoPending: by("logo_pending"), coverPending: by("cover_pending") };
}

async function serviceCounts(companyId: string, q?: Queryable) {
  const row = await queryOne<{ offered: number; live: number; waiting: number }>(
    `SELECT count(*)::int AS offered,
            count(*) FILTER (WHERE ${SERVICE_SHOWS})::int AS live,
            count(*) FILTER (WHERE ${SERVICE_WAITING})::int AS waiting
       FROM company_services s ${SERVICE_JOINS}
      WHERE s.company_id = $1 AND s.deleted_at IS NULL`,
    [companyId],
    q,
  );
  return row ?? { offered: 0, live: 0, waiting: 0 };
}

/** The pending changes and pictures of a published profile, or null when nothing waits */
function pendingOf(c: CompanyRow, pics: Awaited<ReturnType<typeof pictures>>) {
  const fields = Object.keys(c.profile_changes ?? {});
  if (!fields.length && !pics.logoPending && !pics.coverPending) return null;
  return { fields, logo: Boolean(pics.logoPending), cover: Boolean(pics.coverPending) };
}

async function loadProfile(user: AuthUser) {
  const c = await loadCompany(user.companyId);
  const [pics, counts, categories, areas] = await Promise.all([pictures(c.id), serviceCounts(c.id), categoryNames(c.categories), areaNames(c.areas)]);
  const published = isPublished(c);
  const live = liveProfile(c);
  // What the company edits: the published profile with its changes on top
  const profile: ProfileFields = { ...live, ...((c.profile_changes ?? {}) as Partial<ProfileFields>) };
  const pending = published ? pendingOf(c, pics) : null;
  const gaps = profileGaps(profile, {
    logo: Boolean(pics.logoPending ?? pics.logo),
    categories: c.categories.length,
    services: counts.offered,
    contactName: c.contact_name,
    contactPhone: c.contact_phone,
  });
  const editable = c.kind === "partner" && profileEditable(c.partner_status);
  return {
    partnerStatus: c.partner_status,
    /** draft · in_review (sent, never published) · published · changes_in_review */
    status: c.profile_status,
    /** It can be changed (once the agreement is verified) */
    editable,
    published,
    profile,
    /** The published profile, while changes wait */
    live: pending ? live : null,
    /** What waits for Cleany on a published profile: the fields, and new pictures */
    pending,
    pictures: {
      logo: presentPicture(pics.logo),
      cover: presentPicture(pics.cover),
      logoPending: presentPicture(pics.logoPending),
      coverPending: presentPicture(pics.coverPending),
    },
    /** The contact person for Cleany (not shown to customers) */
    contact: { name: c.contact_name, title: c.contact_title, phone: c.contact_phone, email: c.contact_email },
    /** The categories it works in (Cleany's team changes them) */
    categories,
    areaNames: areas,
    services: counts,
    /** The team's message when it sent the profile (or its changes) back */
    note: c.profile_note,
    sentAt: toIso(c.profile_sent_at),
    reviewedAt: toIso(c.profile_reviewed_at),
    publishedAt: toIso(c.published_at),
    /** What's still missing before it can be sent: name, about, logo, categories, services, areas, hours, contact */
    gaps,
    canSubmit:
      editable &&
      gaps.length === 0 &&
      (published ? c.profile_status === "published" && pending !== null : canMove("sendProfile", c.partner_status) && c.profile_status === "draft"),
    options: {
      days: PARTNER_KIT.days.map((o) => ({ key: o.k, en: o.en, ar: o.ar })),
      emergency: PARTNER_KIT.emergency.map((o) => ({ key: o.k, en: o.en, ar: o.ar })),
    },
  };
}

// GET /api/v1/profile -> { status, editable, published, profile, live, pending, pictures, contact, categories, services, note, gaps, canSubmit… }
export const getRoute = route(async ({ user }) => ok(await loadProfile(user)));

// ---------------------------------------------------------------- changing it

const text = (max: number) => z.string().trim().max(max);
const saveBody = z
  .object({
    nameEn: text(120),
    nameAr: text(120),
    taglineEn: text(160),
    taglineAr: text(160),
    aboutEn: text(2000),
    aboutAr: text(2000),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #3E7C6B")
      .transform((v) => v.toUpperCase())
      .nullable(),
    areas: z.array(text(60).min(1)).max(60),
    hours: hoursSchema.required(),
    emergency: z.enum(PARTNER_KIT.emergency.map((o) => o.k) as [string, ...string[]]).nullable(),
    website: z.union([z.literal(""), z.string().trim().max(200).regex(/^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/\S*)?$/i, "Invalid website")]),
    // The contact person for Cleany (changes at once)
    contactName: text(100),
    contactTitle: text(80),
    contactPhone: z
      .string()
      .trim()
      .max(30)
      .transform(normalizePhone)
      .refine((v) => v === "" || /^\+?\d{7,15}$/.test(v), "Invalid phone number"),
    contactEmail: z.union([z.literal(""), z.string().trim().toLowerCase().max(200).email("Invalid email address")]),
  })
  .partial()
  .refine((b) => Object.values(b).some((v) => v !== undefined), "Nothing to change");

const PROFILE_COLUMNS: Record<string, string> = {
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
const CONTACT_COLUMNS: Record<string, string> = { contactName: "contact_name", contactTitle: "contact_title", contactPhone: "contact_phone", contactEmail: "contact_email" };

async function editableCompany(user: AuthUser, tx: Queryable) {
  const c = await loadCompany(user.companyId, tx, true);
  assertPartner(c);
  if (!profileEditable(c.partner_status)) throw new AppError("PROFILE_NOT_YET", "You can build your profile once your agreement is verified");
  return c;
}

/**
 * After a change: a profile in review goes to Cleany again (the newer version), a published profile whose
 * changes are all gone is simply published again, and the profile is started (contract_verified -> profile_creation).
 */
async function afterChange(tx: Queryable, c: CompanyRow) {
  const fresh = await loadCompany(c.id, tx);
  const pics = await pictures(c.id, tx);
  const waiting = isPublished(fresh) ? pendingOf(fresh, pics) : null;
  if (fresh.profile_status === "in_review" || (fresh.profile_status === "changes_in_review" && waiting)) {
    await tx.query(`UPDATE companies SET profile_sent_at = now() WHERE id = $1`, [c.id]);
  } else if (fresh.profile_status === "changes_in_review" && !waiting) {
    await tx.query(`UPDATE companies SET profile_status = 'published', profile_sent_at = NULL WHERE id = $1`, [c.id]);
  }
  if (canMove("startProfile", fresh.partner_status)) {
    await tx.query(`UPDATE companies SET partner_status = 'profile_creation', partner_status_at = now() WHERE id = $1`, [c.id]);
  }
}

// PUT /api/v1/profile { nameEn?, nameAr?, taglineEn?, taglineAr?, aboutEn?, aboutAr?, color?, areas?, hours?, emergency?, website?,
//   contactName?, contactTitle?, contactPhone?, contactEmail? } -> the profile
export const saveRoute = route(async ({ req, user }) => {
  const body = await parseBody(req, saveBody);
  await withTransaction(async (tx) => {
    const c = await editableCompany(user, tx);
    if (body.areas) await assertKnown("service_areas", body.areas, tx);
    const sets: string[] = [];
    const values: unknown[] = [c.id];
    const set = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };
    for (const [k, column] of Object.entries(CONTACT_COLUMNS)) if (body[k as keyof typeof body] !== undefined) set(column, body[k as keyof typeof body]);

    const change = Object.fromEntries(Object.keys(PROFILE_COLUMNS).filter((k) => body[k as keyof typeof body] !== undefined).map((k) => [k, body[k as keyof typeof body]])) as Partial<ProfileFields>;
    if (change.areas) change.areas = [...new Set(change.areas)];
    if (Object.keys(change).length) {
      if (isPublished(c)) {
        // Customers keep seeing the published profile: the change waits
        const waiting = pendingProfile(liveProfile(c), c.profile_changes as Partial<ProfileFields> | null, change);
        set("profile_changes", waiting ? JSON.stringify(waiting) : null);
      } else {
        for (const [k, v] of Object.entries(change)) set(PROFILE_COLUMNS[k], k === "hours" ? JSON.stringify(v) : v);
      }
    }
    if (sets.length) await tx.query(`UPDATE companies SET ${sets.join(", ")} WHERE id = $1`, values);
    await afterChange(tx, c);
  });
  return ok(await loadProfile(user));
});

const purposeOf = (value: string): PicturePurpose => {
  if (!(PICTURE_PURPOSES as readonly string[]).includes(value)) throw new AppError("PICTURE_NOT_FOUND", "Pictures: logo or cover");
  return value as PicturePurpose;
};

// POST /api/v1/profile/pictures/:purpose (logo · cover; multipart: file) -> the profile. On a published profile the new
// picture waits for Cleany (logo_pending / cover_pending) while customers keep seeing the current one.
export const uploadPictureRoute = route<{ purpose: string }>(async ({ req, params, user }) => {
  const purpose = purposeOf(params.purpose);
  const form = await readForm(req);
  const file = formFile(form);
  const body = Buffer.from(await file.arrayBuffer());
  await withTransaction(async (tx) => {
    const c = await editableCompany(user, tx);
    const target = isPublished(c) ? `${purpose}_pending` : purpose;
    await removeCurrent(tx, "company", c.id, target);
    await savePicture(tx, body, { ownerType: "company", ownerId: c.id, purpose: target, originalName: file.name, user }, "companies");
    await afterChange(tx, c);
  });
  return ok(await loadProfile(user));
});

// DELETE /api/v1/profile/pictures/:purpose -> the profile. A picture waiting for Cleany is dropped; otherwise the picture
// itself is removed (a published profile keeps its logo: replace it instead).
export const removePictureRoute = route<{ purpose: string }>(async ({ params, user }) => {
  const purpose = purposeOf(params.purpose);
  await withTransaction(async (tx) => {
    const c = await editableCompany(user, tx);
    const pics = await pictures(c.id, tx);
    const pending = purpose === "logo" ? pics.logoPending : pics.coverPending;
    const current = purpose === "logo" ? pics.logo : pics.cover;
    if (pending) await removeCurrent(tx, "company", c.id, `${purpose}_pending`);
    else if (!current) throw new AppError("PICTURE_NOT_FOUND", "There's no picture to remove");
    else if (isPublished(c) && purpose === "logo") throw new AppError("LOGO_REQUIRED", "A published profile keeps its logo: upload a new one to replace it");
    else await removeCurrent(tx, "company", c.id, purpose);
    await afterChange(tx, c);
  });
  return ok(await loadProfile(user));
});

// POST /api/v1/profile/submit -> the profile, sent to Cleany's team: a new profile for review, or a published one's changes
export const submitRoute = route(async ({ user }) => {
  const out = await withTransaction(async (tx) => {
    const c = await editableCompany(user, tx);
    const view = await loadProfile(user);
    if (view.gaps.length) throw new AppError("PROFILE_INCOMPLETE", `Still missing: ${view.gaps.join(", ")}`);
    if (!view.published) {
      if (c.profile_status !== "draft" || !canMove("sendProfile", c.partner_status)) throw new AppError("ALREADY_SENT", "Your profile is already with Cleany's team");
      await tx.query(
        `UPDATE companies SET profile_status = 'in_review', profile_sent_at = now(), profile_note = NULL, partner_status = 'profile_review', partner_status_at = now()
          WHERE id = $1`,
        [c.id],
      );
      await addEvent(tx, user, { companyId: c.id, kind: "profile_sent" });
      return { c, kind: "profile_sent" as const };
    }
    if (c.profile_status === "changes_in_review") throw new AppError("ALREADY_SENT", "Your changes are already with Cleany's team");
    if (!view.pending) throw new AppError("NOTHING_TO_SEND", "Change something in your profile first");
    await tx.query(`UPDATE companies SET profile_status = 'changes_in_review', profile_sent_at = now(), profile_note = NULL WHERE id = $1`, [c.id]);
    await addEvent(tx, user, { companyId: c.id, kind: "changes_sent", data: { fields: view.pending.fields, logo: view.pending.logo, cover: view.pending.cover } });
    return { c, kind: "changes_sent" as const };
  });
  later(() => emailTeam(out.kind, { companyId: out.c.id, company: out.c.name_en || out.c.legal_name, ref: out.c.ref }));
  return ok(await loadProfile(user));
});

// POST /api/v1/profile/discard -> the profile: a published profile's waiting changes and pictures are dropped
export const discardRoute = route(async ({ user }) => {
  await withTransaction(async (tx) => {
    const c = await editableCompany(user, tx);
    if (!isPublished(c) || !pendingOf(c, await pictures(c.id, tx))) throw new AppError("NOTHING_TO_DISCARD", "No changes are waiting");
    await tx.query(`UPDATE companies SET profile_changes = NULL, profile_status = 'published', profile_sent_at = NULL WHERE id = $1`, [c.id]);
    await removeCurrent(tx, "company", c.id, "logo_pending");
    await removeCurrent(tx, "company", c.id, "cover_pending");
  });
  return ok(await loadProfile(user));
});
