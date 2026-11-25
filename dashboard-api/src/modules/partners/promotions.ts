import { z } from "zod";
import { PROMOTION_LEVELS, readPromotionPrices } from "@cleany/rules/listing";
import { cancelPromotion, companyPromotions, givePromotion, presentPromotion, promotionPrices } from "@cleany/server/promotions";
import { audit } from "@/lib/audit";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";

// Paid promotion (25 November 2026), Cleany's side: the prices companies pay (Partners -> Promotions), every promotion
// (who bought what, running, to come, past), and on a company's page its own, with a free one to give or one to cancel.
// The listing Cleany's team sets by hand (PUT /companies/:id/listing) stays; the app shows the higher of the two.

const UUID = /^[0-9a-f-]{36}$/i;
const companyId = (id: string) => {
  if (!UUID.test(id)) throw new AppError("COMPANY_NOT_FOUND", "This company doesn't exist");
  return id;
};

const priceField = z.number().min(0).max(100_000);
const pricesBody = z.object({
  featured: z.object({ week: priceField, month: priceField }),
  premium: z.object({ week: priceField, month: priceField }),
});

// GET /api/v1/promotions/prices -> { featured: { week, month }, premium: { week, month } } (QAR)
export const getPricesRoute = route(async () => ok(await promotionPrices(db)), { permission: "companies.view" });

// PUT /api/v1/promotions/prices { featured: { week, month }, premium: { week, month } } -> the prices (the next purchases pay them)
export const putPricesRoute = route(
  async ({ req, user }) => {
    const b = await parseBody(req, pricesBody);
    const before = await promotionPrices(db);
    const prices = readPromotionPrices(b);
    await queryOne(
      `INSERT INTO platform_settings (key, value, updated_by) VALUES ('promotions', $1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by`,
      [JSON.stringify(prices), user.id],
    );
    await audit(req, user.id, {
      action: "promotion.prices",
      entityType: "settings",
      entityId: "promotions",
      summary: `Featured ${prices.featured.week}/${prices.featured.month}, Premium ${prices.premium.week}/${prices.premium.month}`,
      changes: Object.fromEntries(
        (["featured", "premium"] as const).flatMap((l) => (["week", "month"] as const).map((p) => [`${l}.${p}`, [before[l][p], prices[l][p]]])),
      ),
    });
    return ok(prices);
  },
  { permission: "companies.manage" },
);

const listQuery = z.object({
  /** running (now) · upcoming · past (ended or cancelled) · all */
  status: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["running", "upcoming", "past", "all"]).default("running")),
});

// GET /api/v1/promotions?status=running|upcoming|past|all -> { items: [{ …promotion, company: { id, nameEn, nameAr } }], totals }
export const listRoute = route(
  async ({ req }) => {
    const q = parseQuery(req, listQuery);
    const where = {
      running: "p.cancelled_at IS NULL AND p.starts_at <= now() AND p.ends_at > now()",
      upcoming: "p.cancelled_at IS NULL AND p.starts_at > now()",
      past: "(p.cancelled_at IS NOT NULL OR p.ends_at <= now())",
      all: "true",
    }[q.status];
    const rows = await queryRows<Parameters<typeof presentPromotion>[0] & { name_en: string; name_ar: string }>(
      `SELECT p.id, p.ref, p.company_id, p.level, p.period, p.days, p.starts_at, p.ends_at, p.price, p.source, p.note, p.created_at, p.cancelled_at,
              p.cancel_reason, c.name_en, c.name_ar
         FROM company_promotions p JOIN companies c ON c.id = p.company_id
        WHERE ${where} ORDER BY ${q.status === "upcoming" ? "p.starts_at" : "p.starts_at DESC"}, p.created_at DESC LIMIT 300`,
    );
    const totals = await queryOne<{ running: number; upcoming: number; paid30: string }>(
      `SELECT count(*) FILTER (WHERE cancelled_at IS NULL AND starts_at <= now() AND ends_at > now())::int AS running,
              count(*) FILTER (WHERE cancelled_at IS NULL AND starts_at > now())::int AS upcoming,
              COALESCE(sum(price) FILTER (WHERE cancelled_at IS NULL AND created_at > now() - interval '30 days'), 0) AS paid30
         FROM company_promotions`,
    );
    return ok({
      items: rows.map((r) => ({ ...presentPromotion(r), company: { id: r.company_id, nameEn: r.name_en, nameAr: r.name_ar } })),
      /** Running now, to come, and what companies paid for promotions in the last 30 days (QAR) */
      totals: { running: totals?.running ?? 0, upcoming: totals?.upcoming ?? 0, paid30: Number(totals?.paid30 ?? 0) },
    });
  },
  { permission: "companies.view" },
);

// GET /api/v1/companies/:id/promotions -> { listing, cleanyListing, prices, periods, wallet, canBuy, current, past }
export const companyRoute = route<{ id: string }>(async ({ params }) => ok(await companyPromotions(db, companyId(params.id))), { permission: "companies.view" });

const giveBody = z.object({
  level: z.enum(PROMOTION_LEVELS),
  days: z.number().int().min(1).max(366),
  note: z.string().trim().max(500).default(""),
});

// POST /api/v1/companies/:id/promotions { level, days, note? } -> 201 the promotion: free, from now (or when the
// company's last one of the same level ends) · CLEANY_LISTING (Cleany's own company: set its listing instead)
export const giveRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, giveBody);
    const promotion = await withTransaction((q) => givePromotion(q, companyId(params.id), b, user.id));
    await audit(req, user.id, {
      action: "promotion.give",
      entityType: "company",
      entityId: params.id,
      summary: `${promotion.ref}: ${promotion.level}, ${promotion.days} days (free)`,
      facts: { level: promotion.level, days: promotion.days, startsAt: promotion.startsAt, endsAt: promotion.endsAt, note: b.note },
    });
    return created(promotion);
  },
  { permission: "companies.manage" },
);

const cancelBody = z.object({ reason: z.string().trim().max(500).default("") });

// POST /api/v1/companies/:id/promotions/:promotionId/cancel { reason? } -> { promotion, refunded } (a paid one not started yet:
// its price back to the main wallet) · PROMOTION_NOT_FOUND · PROMOTION_OVER
export const cancelRoute = route<{ id: string; promotionId: string }>(
  async ({ req, params, user }) => {
    const b = await parseBody(req, cancelBody);
    if (!UUID.test(params.promotionId)) throw new AppError("PROMOTION_NOT_FOUND", "This promotion doesn't exist");
    const out = await withTransaction((q) => cancelPromotion(q, companyId(params.id), params.promotionId, b.reason, user.id));
    await audit(req, user.id, {
      action: "promotion.cancel",
      entityType: "company",
      entityId: params.id,
      summary: `${out.promotion.ref} cancelled${out.refunded ? `, QAR ${out.refunded} back to the wallet` : ""}`,
      facts: { reason: b.reason, refunded: out.refunded },
    });
    return ok(out);
  },
  { permission: "companies.manage" },
);

