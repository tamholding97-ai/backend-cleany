import type { NextRequest } from "next/server";
import { z } from "zod";
import { payments } from "@/lib/payments";
import { POPUP_AHEAD, POPUP_EVERY, POPUP_MAX, POPUP_WHEN, POPUP_WHO, readAppHome } from "@cleany/rules/app-home";
import { readBooking } from "@cleany/rules/settings";
import { appValues } from "@cleany/rules/values";
import type { Locale } from "@/config/constants";
import { db, queryOne, queryRows } from "@/lib/db";
import { picturesFor } from "@/lib/media";
import { ok } from "@/lib/response";
import { authenticate } from "@/middleware/auth.middleware";
import { parseQuery, publicRoute, route } from "@/middleware/route";
import { paged, pageQuery } from "@/utils/paging";

// What the dashboard sets for the app (Customer app -> Home & pop-up, Offers & news): the Home's categories and their
// order, the next free times pop-up's rules and the Shop switches; and the offers, news and tips behind the bell.

// GET /api/v1/app/config (public) -> { categories: [{ key, visible }] in Home's order, nextAvailable (with `max`: how many
// free times the pop-up shows), shop, defaults: { category, type } (a new visitor's first choice), options (the
// pop-up's allowed values), values: every list the app shows with its names in the request's language }
export const configRoute = publicRoute(async ({ locale }) => {
  const [cats, saved, types, booking] = await Promise.all([
    queryRows<{ key: string }>(`SELECT key FROM service_categories WHERE is_active ORDER BY sort_order, name_en`),
    queryOne<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'app_home'`),
    queryRows<{ key: string; category_key: string }>(
      `SELECT t.key, c.key AS category_key FROM service_types t JOIN service_categories c ON c.id = t.category_id WHERE t.is_active ORDER BY t.sort_order, t.name_en`,
    ),
    queryOne<{ value: unknown }>(`SELECT value FROM platform_settings WHERE key = 'booking'`),
  ]);
  const home = readAppHome(saved?.value ?? null, cats.map((c) => c.key));
  const first = home.categories.find((c) => c.visible)?.key ?? null;
  const v = appValues();
  const name = <T extends { key: string; en: string; ar: string }>({ en, ar, ...rest }: T) => ({ ...rest, name: pick(en, ar, locale) });
  const windows = readBooking(booking?.value ?? null).windows;
  return ok({
    ...home,
    /** Home's brand line and the welcome screen's title and text, in the request's language (set in the dashboard) */
    texts: Object.fromEntries(Object.entries(home.texts).map(([k, t]) => [k, pick(t.en, t.ar, locale)])),
    defaults: { category: first, type: types.find((t) => t.category_key === first)?.key ?? null },
    options: { when: POPUP_WHEN, who: POPUP_WHO, everyDays: POPUP_EVERY, aheadDays: POPUP_AHEAD, max: POPUP_MAX },
    values: {
      families: v.families.map(name),
      // The times of day with their hours as set in the dashboard (Booking form & rates)
      windows: v.windows.map((w) => ({ ...name(w), ...(windows.find((x) => x.k === w.key) ? { from: windows.find((x) => x.k === w.key)!.from, to: windows.find((x) => x.k === w.key)!.to } : {}) })),
      propertyTypes: v.propertyTypes.map(name),
      customerTypes: v.customerTypes.map(name),
      frequencies: v.frequencies.map(name),
      addressKinds: v.addressKinds.map(name),
      paymentMethods: v.paymentMethods.map(name),
      // Mart delivery 8: online (by card) is available when card payments are on (the stand-in on test servers)
      shopPaymentMethods: v.shopPaymentMethods.map((m) => name(m.key === "online" ? { ...m, available: Boolean(payments()) } : m)),
      cancelReasons: v.cancelReasons.map(name),
      declineReasons: v.declineReasons.map(name),
      reviewTags: v.reviewTags.map(name),
    },
  });
});

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const feedQuery = z.object({ kind: z.preprocess(blank, z.enum(["offer", "news", "tip"]).optional()), ...pageQuery });

const LIVE = `u.status = 'published' AND u.deleted_at IS NULL AND u.starts_at <= now() AND (u.ends_at IS NULL OR u.ends_at > now())`;
const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);
const memberIfSignedIn = async (req: NextRequest) => (req.headers.get("authorization") ? authenticate(req) : null);

// GET /api/v1/updates?kind=offer|news|tip&page&pageSize (public; signed in: which are new)
//   -> { unseen, items: [{ id, kind, title, body, photo, link, button, companyId, pinned, startsAt, endsAt, isNew }], total, page, pageSize, pages }
export const feedRoute = publicRoute(
  async ({ req, locale }) => {
    const q = parseQuery(req, feedQuery);
    const member = await memberIfSignedIn(req);
    const seen = member ? (await queryOne<{ updates_seen_at: Date | null }>(`SELECT updates_seen_at FROM members WHERE id = $1`, [member.id]))?.updates_seen_at ?? null : null;
    const [rows, count, unseen] = await Promise.all([
      queryRows<{
        id: string;
        kind: string;
        title_en: string;
        title_ar: string;
        body_en: string;
        body_ar: string;
        link_kind: string;
        link_value: string | null;
        button_en: string;
        button_ar: string;
        company_id: string | null;
        pinned: boolean;
        starts_at: Date;
        ends_at: Date | null;
      }>(
        `SELECT u.id, u.kind, u.title_en, u.title_ar, u.body_en, u.body_ar, u.link_kind, u.link_value, u.button_en, u.button_ar,
                (SELECT c.id FROM companies c WHERE c.id = u.company_id AND c.deleted_at IS NULL) AS company_id, u.pinned, u.starts_at, u.ends_at
           FROM app_updates u WHERE ${LIVE} AND ($1::text IS NULL OR u.kind = $1)
          ORDER BY u.pinned DESC, u.starts_at DESC LIMIT $2 OFFSET $3`,
        [q.kind ?? null, q.pageSize, (q.page - 1) * q.pageSize],
      ),
      queryOne<{ n: string }>(`SELECT count(*) AS n FROM app_updates u WHERE ${LIVE} AND ($1::text IS NULL OR u.kind = $1)`, [q.kind ?? null]),
      member ? queryOne<{ n: string }>(`SELECT count(*) AS n FROM app_updates u WHERE ${LIVE} AND ($1::timestamptz IS NULL OR u.starts_at > $1)`, [seen]) : null,
    ]);
    const pics = await picturesFor("app_update", rows.map((r) => r.id));
    return ok({
      /** Signed in: how many came since the customer last opened the feed (POST /updates/seen); null for a guest */
      unseen: unseen ? Number(unseen.n) : null,
      ...paged(
        rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          title: pick(r.title_en, r.title_ar, locale),
          body: pick(r.body_en, r.body_ar, locale),
          photo: pics.get(r.id)?.photo ?? null,
          /** category: open the category's page (its key) · book: book that category ("Book now") · company: the company's page (its id) · url: a web page */
          link: r.link_kind === "none" ? null : { kind: r.link_kind, value: r.link_value },
          /** The button's words; null: the app's own ("Book now", "View") */
          button: pick(r.button_en, r.button_ar, locale) || null,
          /** The company the offer is from (a category or book link: with that company) */
          companyId: r.company_id,
          /** Shown first */
          pinned: r.pinned,
          startsAt: r.starts_at.toISOString(),
          endsAt: r.ends_at?.toISOString() ?? null,
          isNew: member ? !seen || r.starts_at > seen : false,
        })),
        Number(count?.n ?? 0),
        q.page,
        q.pageSize,
      ),
    });
  },
  { empty: { unseen: null, items: [], total: 0, page: 1, pageSize: 20, pages: 1 } },
);

// POST /api/v1/updates/seen (signed in) -> { unseen: 0 } (the customer opened the feed)
export const seenRoute = route(async ({ member }) => {
  await db.query(`UPDATE members SET updates_seen_at = now() WHERE id = $1`, [member.id]);
  return ok({ unseen: 0 });
});
