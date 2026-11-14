import type { Locale } from "@/config/constants";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/utils/validation";
import type { ArticleBody, ContactBody, UpdateArticleBody } from "./support.validation";

// Help & Support in the app: the questions (FAQ, in the dashboard's order) and the Contact Support
// screen (email, title, text and tips). Deleting a question only marks it deleted (kept).

interface ArticleRow {
  id: string;
  question_en: string;
  question_ar: string;
  answer_en: string;
  answer_ar: string;
  category: string;
  sort_order: number;
  status: "active" | "inactive";
  updated_at: Date;
}

const notFound = () => new AppError("HELP_ARTICLE_NOT_FOUND", "Question not found");
const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);

const presentArticle = (r: ArticleRow, locale: Locale) => ({
  id: r.id,
  question: pick(r.question_en, r.question_ar, locale),
  questionEn: r.question_en,
  questionAr: r.question_ar,
  answerEn: r.answer_en,
  answerAr: r.answer_ar,
  category: r.category,
  isActive: r.status === "active",
  updatedAt: r.updated_at.toISOString(),
});

const SELECT = `SELECT id, question_en, question_ar, answer_en, answer_ar, category, sort_order, status, updated_at FROM help_articles WHERE deleted_at IS NULL`;

export async function getArticles(locale: Locale) {
  const rows = await queryRows<ArticleRow>(`${SELECT} ORDER BY sort_order, created_at`);
  return { items: rows.map((r) => presentArticle(r, locale)) };
}

async function findArticle(id: string) {
  const row = isUuid(id) ? await queryOne<ArticleRow>(`${SELECT} AND id = $1`, [id]) : null;
  if (!row) throw notFound();
  return row;
}

export async function addArticle(input: ArticleBody, userId: string, locale: Locale) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO help_articles (question_en, question_ar, answer_en, answer_ar, status, created_by, updated_by, sort_order, category)
     VALUES ($1, $2, $3, $4, $5, $6, $6, (SELECT COALESCE(max(sort_order), 0) + 10 FROM help_articles WHERE deleted_at IS NULL), $7)
     RETURNING id`,
    [input.questionEn, input.questionAr, input.answerEn, input.answerAr, input.isActive ? "active" : "inactive", userId, input.category],
  );
  return presentArticle(await findArticle(row!.id), locale);
}

export async function editArticle(id: string, changes: UpdateArticleBody, userId: string, locale: Locale) {
  const current = await findArticle(id);
  await db.query(
    `UPDATE help_articles SET question_en = $2, question_ar = $3, answer_en = $4, answer_ar = $5, status = $6, updated_by = $7, category = $8 WHERE id = $1`,
    [
      id,
      changes.questionEn ?? current.question_en,
      changes.questionAr ?? current.question_ar,
      changes.answerEn ?? current.answer_en,
      changes.answerAr ?? current.answer_ar,
      changes.isActive === undefined ? current.status : changes.isActive ? "active" : "inactive",
      userId,
      changes.category ?? current.category,
    ],
  );
  return presentArticle(await findArticle(id), locale);
}

/** Deleted: hidden everywhere, kept in the database. */
export async function removeArticle(id: string, userId: string) {
  await findArticle(id);
  await db.query(`UPDATE help_articles SET deleted_at = now(), deleted_by = $2 WHERE id = $1`, [id, userId]);
  return { id, deleted: true };
}

/** The order the app shows them in (the ids in the new order). */
export async function reorderArticles(ids: string[], locale: Locale) {
  await withTransaction(async (tx) => {
    for (const [i, id] of ids.entries()) await tx.query(`UPDATE help_articles SET sort_order = $2 WHERE id = $1 AND deleted_at IS NULL`, [id, (i + 1) * 10]);
  });
  return getArticles(locale);
}

interface ContactRow {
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
  updated_at: Date;
}

export async function getContact() {
  const r = (await queryOne<ContactRow>(
    `SELECT email, title_en, title_ar, text_en, text_ar, tips_en, tips_ar, phone, whatsapp, address_en, address_ar, hours_en, hours_ar, updated_at FROM support_contact WHERE id = 1`,
  ))!;
  return {
    email: r.email,
    titleEn: r.title_en,
    titleAr: r.title_ar,
    textEn: r.text_en,
    textAr: r.text_ar,
    tipsEn: r.tips_en,
    tipsAr: r.tips_ar,
    phone: r.phone,
    whatsapp: r.whatsapp,
    addressEn: r.address_en,
    addressAr: r.address_ar,
    hoursEn: r.hours_en,
    hoursAr: r.hours_ar,
    updatedAt: r.updated_at.toISOString(),
  };
}

export async function saveContact(input: ContactBody, userId: string) {
  await db.query(
    `UPDATE support_contact SET email = $1, title_en = $2, title_ar = $3, text_en = $4, text_ar = $5, tips_en = $6, tips_ar = $7,
            updated_by = $8, updated_at = now(), phone = $9, whatsapp = $10, address_en = $11, address_ar = $12, hours_en = $13, hours_ar = $14 WHERE id = 1`,
    [input.email, input.titleEn, input.titleAr, input.textEn, input.textAr, input.tipsEn, input.tipsAr, userId, input.phone, input.whatsapp, input.addressEn, input.addressAr, input.hoursEn, input.hoursAr],
  );
  return getContact();
}
