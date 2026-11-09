import type { Locale } from "@/config/constants";
import { queryOne, queryRows } from "@/lib/db";
import { ok } from "@/lib/response";
import { publicRoute } from "@/middleware/route";

// Help & Support (managed in the dashboard): the questions in the dashboard's order, and the
// Contact Support screen. Public: it can be opened before signing in.

const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);

async function getSupport(locale: Locale) {
  const [faqs, contact] = await Promise.all([
    queryRows<{ id: string; question_en: string; question_ar: string; answer_en: string; answer_ar: string }>(
      `SELECT id, question_en, question_ar, answer_en, answer_ar FROM help_articles
       WHERE deleted_at IS NULL AND status = 'active' ORDER BY sort_order, created_at`,
    ),
    queryOne<{ email: string; title_en: string; title_ar: string; text_en: string; text_ar: string; tips_en: string[]; tips_ar: string[] }>(
      `SELECT email, title_en, title_ar, text_en, text_ar, tips_en, tips_ar FROM support_contact WHERE id = 1`,
    ),
  ]);
  return {
    /** "Help & Support": tap one to show its answer */
    faqs: faqs.map((f) => ({ id: f.id, question: pick(f.question_en, f.question_ar, locale), answer: pick(f.answer_en, f.answer_ar, locale) })),
    /** "Contact Support": the card's title and text, the email (Write an Email / Copy address) and "For a faster reply" tips */
    contact: contact
      ? {
          title: pick(contact.title_en, contact.title_ar, locale),
          text: pick(contact.text_en, contact.text_ar, locale),
          email: contact.email,
          tips: locale === "ar" && contact.tips_ar.length ? contact.tips_ar : contact.tips_en,
        }
      : null,
  };
}

// GET /api/v1/support  (no sign-in needed) -> { faqs: [{ id, question, answer }], contact: { title, text, email, tips } }
export const support = publicRoute(async ({ locale }) => ok(await getSupport(locale)), { empty: { faqs: [], contact: null } });
