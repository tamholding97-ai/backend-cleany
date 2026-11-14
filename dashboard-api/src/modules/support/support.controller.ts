import { audit } from "@/lib/audit";
import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { addArticle, editArticle, getArticles, getContact, removeArticle, reorderArticles, saveContact } from "./support.service";
import { articleBody, contactBody, reorderBody, updateArticleBody } from "./support.validation";

const manage = { permission: "support.manage" };

// GET /api/v1/support/articles -> { items }   the Help & Support questions, in the app's order
export const listArticles = route(async ({ locale }) => ok(await getArticles(locale)), manage);

// POST /api/v1/support/articles  { questionEn, questionAr, answerEn, answerAr, category?, isActive? }
export const createArticle = route(async ({ req, user, locale }) => {
  const body = await parseBody(req, articleBody);
  const article = await addArticle(body, user.id, locale);
  await audit(req, user.id, { action: "help.create", entityType: "help_article", entityId: article.id, summary: body.questionEn });
  return created(article);
}, manage);

// PATCH /api/v1/support/articles/:id  { questionEn?, questionAr?, answerEn?, answerAr?, category?, isActive? }
export const updateArticle = route<{ id: string }>(
  async ({ req, params, user, locale }) => {
    const body = await parseBody(req, updateArticleBody);
    const article = await editArticle(params.id, body, user.id, locale);
    await audit(req, user.id, { action: "help.update", entityType: "help_article", entityId: params.id, summary: body.questionEn ?? null });
    return ok(article);
  },
  manage,
);

// DELETE /api/v1/support/articles/:id -> deleted (kept in the database)
export const deleteArticle = route<{ id: string }>(async ({ req, params, user }) => {
  const result = await removeArticle(params.id, user.id);
  await audit(req, user.id, { action: "help.delete", entityType: "help_article", entityId: params.id });
  return ok(result);
}, manage);

// PUT /api/v1/support/articles/order  { ids: [...] } -> the list in its new order
export const orderArticles = route(async ({ req, locale }) => ok(await reorderArticles((await parseBody(req, reorderBody)).ids, locale)), manage);

// GET /api/v1/support/contact -> the Contact Support screen
export const contact = route(async () => ok(await getContact()), manage);

// PUT /api/v1/support/contact  { email, titleEn, titleAr, textEn, textAr, tipsEn: [], tipsAr: [], phone?, whatsapp?, addressEn?, addressAr?, hoursEn?, hoursAr? }
export const updateContact = route(async ({ req, user }) => {
  const result = await saveContact(await parseBody(req, contactBody), user.id);
  await audit(req, user.id, { action: "support.contactUpdate", entityType: "support_contact" });
  return ok(result);
}, manage);
