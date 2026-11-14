import { z } from "zod";
import { COMPANY_BADGES, LANGUAGE_KEYS, LISTING_LEVELS } from "@cleany/rules/listing";
import { audit } from "@/lib/audit";
import { queryOne } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";

// How a company shows in the customer app, set by Cleany's team (a partner's or Cleany's own): its badges, the
// languages its team speaks, its listing level (featured and premium show first), a promotion line on its card and
// the point of its cover photo kept in view when it's cropped.

interface ListingRow {
  id: string;
  kind: string;
  name_en: string;
  badges: string[];
  languages: string[];
  listing: string;
  promo_en: string;
  promo_ar: string;
  cover_position: string;
}

const present = (r: ListingRow) => ({
  companyId: r.id,
  kind: r.kind,
  badges: r.badges,
  languages: r.languages,
  /** standard · featured · premium */
  listing: r.listing,
  promoEn: r.promo_en,
  promoAr: r.promo_ar,
  /** CSS object-position, "50% 40%" */
  coverPosition: r.cover_position,
});

async function find(id: string) {
  const r = /^[0-9a-f-]{36}$/i.test(id)
    ? await queryOne<ListingRow>(
        `SELECT id, kind, name_en, badges, languages, listing, promo_en, promo_ar, cover_position FROM companies WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      )
    : null;
  if (!r) throw new AppError("COMPANY_NOT_FOUND", "Company not found");
  return r;
}

// GET /api/v1/companies/:id/listing -> { badges, languages, listing, promoEn, promoAr, coverPosition }
export const getListingRoute = route<{ id: string }>(async ({ params }) => ok(present(await find(params.id))), { permission: "companies.view" });

const listingBody = z.object({
  badges: z.array(z.enum(COMPANY_BADGES)).max(COMPANY_BADGES.length).transform((l) => [...new Set(l)]),
  languages: z
    .array(z.string().refine((k) => LANGUAGE_KEYS.includes(k), "A language from the list"))
    .max(12)
    .transform((l) => [...new Set(l)]),
  listing: z.enum(LISTING_LEVELS),
  promoEn: z.string().trim().max(80).default(""),
  promoAr: z.string().trim().max(80).default(""),
  coverPosition: z.string().trim().regex(/^(100|[1-9]?\d)% (100|[1-9]?\d)%$/, "Like 50% 40%").default("50% 50%"),
});

// PUT /api/v1/companies/:id/listing { badges, languages, listing, promoEn?, promoAr?, coverPosition? } -> the listing
export const putListingRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, listingBody);
    const before = await find(params.id);
    await queryOne(`UPDATE companies SET badges = $2, languages = $3, listing = $4, promo_en = $5, promo_ar = $6, cover_position = $7 WHERE id = $1`, [
      before.id,
      b.badges,
      b.languages,
      b.listing,
      b.promoEn,
      b.promoAr,
      b.coverPosition,
    ]);
    await audit(req, user.id, {
      action: "company.listing",
      entityType: "company",
      entityId: before.id,
      summary: `${before.name_en}: ${b.listing}${b.badges.length ? `, ${b.badges.join(" ")}` : ""}`,
      changes: { listing: [before.listing, b.listing], badges: [before.badges.join(" "), b.badges.join(" ")], languages: [before.languages.join(" "), b.languages.join(" ")] },
    });
    return ok(present(await find(before.id)));
  },
  { permission: "companies.manage" },
);
