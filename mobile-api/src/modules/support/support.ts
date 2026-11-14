import { FAQ_CATEGORY_NAMES, SUPPORT_LIMITS, SUPPORT_RESOLUTION_NAMES, SUPPORT_STATUS_NAMES, SUPPORT_TYPE_NAMES } from "@cleany/rules/support";
import type { Locale } from "@/config/constants";
import { queryOne, queryRows } from "@/lib/db";
import { ok } from "@/lib/response";
import { publicRoute } from "@/middleware/route";

// Help & Support (managed in the dashboard): the questions in the dashboard's order with their categories, the
// Contact Support screen (email, phone, WhatsApp, address, opening hours) and what the app needs for a support
// request: its types (with icons), statuses, resolutions and limits. Public: it can be opened before signing in.

const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);
const blank = (v: string) => v || null;

async function getSupport(locale: Locale) {
  const [faqs, contact] = await Promise.all([
    queryRows<{ id: string; category: string; question_en: string; question_ar: string; answer_en: string; answer_ar: string }>(
      `SELECT id, category, question_en, question_ar, answer_en, answer_ar FROM help_articles
       WHERE deleted_at IS NULL AND status = 'active' ORDER BY sort_order, created_at`,
    ),
    queryOne<{
      email: string;
      title_en: string;
      title_ar: string;
      text_en: string;
      text_ar: string;
      tips_en: string[];
      tips_ar: string[];
      phone: string;
      whatsapp: string;
      address_en: string;
      address_ar: string;
      hours_en: string;
      hours_ar: string;
    }>(`SELECT email, title_en, title_ar, text_en, text_ar, tips_en, tips_ar, phone, whatsapp, address_en, address_ar, hours_en, hours_ar FROM support_contact WHERE id = 1`),
  ]);
  const name = <T extends { key: string; en: string; ar: string }>({ en, ar, ...rest }: T) => ({ ...rest, name: locale === "ar" ? ar : en });
  return {
    /** "Help & Support": tap one to show its answer; `category` is one of faqCategories */
    faqs: faqs.map((f) => ({ id: f.id, category: f.category, question: pick(f.question_en, f.question_ar, locale), answer: pick(f.answer_en, f.answer_ar, locale) })),
    /** The FAQ's categories (the tabs), in order: only those with questions */
    faqCategories: FAQ_CATEGORY_NAMES.filter((c) => faqs.some((f) => f.category === c.key)).map(name),
    /** "Contact Support": the card's title and text, the email, phone and WhatsApp (null: not offered), address and opening hours */
    contact: contact
      ? {
          title: pick(contact.title_en, contact.title_ar, locale),
          text: pick(contact.text_en, contact.text_ar, locale),
          email: contact.email,
          phone: blank(contact.phone),
          whatsapp: blank(contact.whatsapp),
          address: blank(pick(contact.address_en, contact.address_ar, locale)),
          hours: blank(pick(contact.hours_en, contact.hours_ar, locale)),
          tips: locale === "ar" && contact.tips_ar.length ? contact.tips_ar : contact.tips_en,
        }
      : null,
    /** A support request's types (`aboutBooking`: offer to choose the booking), statuses and resolutions */
    requestTypes: SUPPORT_TYPE_NAMES.map(name),
    statuses: SUPPORT_STATUS_NAMES.map(name),
    resolutions: SUPPORT_RESOLUTION_NAMES.map(name),
    /** Characters of a request's description, a reply and feedback; photos per request and per reply; MB per photo */
    limits: SUPPORT_LIMITS,
  };
}

// GET /api/v1/support  (no sign-in needed)
//   -> { faqs, faqCategories, contact: { title, text, email, phone, whatsapp, address, hours, tips }, requestTypes, statuses, resolutions, limits }
export const support = publicRoute(async ({ locale }) => ok(await getSupport(locale)), {
  empty: { faqs: [], faqCategories: [], contact: null, requestTypes: [], statuses: [], resolutions: [], limits: SUPPORT_LIMITS },
});
