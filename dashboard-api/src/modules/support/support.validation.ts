import { z } from "zod";
import { FAQ_CATEGORIES } from "@cleany/rules/support";

const text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const articleBody = z.object({
  questionEn: text(1, 200),
  questionAr: text(1, 200),
  answerEn: text(1, 4000),
  answerAr: text(1, 4000),
  /** The app's FAQ tab: bookings · payments · account · shop · partners · general */
  category: z.enum(FAQ_CATEGORIES).default("general"),
  isActive: z.boolean().default(true),
});
export const updateArticleBody = articleBody.partial().refine((v) => Object.keys(v).length > 0, "Nothing to update");
export const reorderBody = z.object({ ids: z.array(z.string().uuid()).min(1).max(500) });

const tips = z.array(z.string().trim().max(200)).max(10).transform((list) => list.filter(Boolean));
export const contactBody = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  titleEn: text(1, 100),
  titleAr: text(1, 100),
  textEn: text(0, 500),
  textAr: text(0, 500),
  tipsEn: tips,
  tipsAr: tips,
  /** Shown in the app when set (empty: not offered) */
  phone: text(0, 30).default(""),
  whatsapp: text(0, 30).default(""),
  addressEn: text(0, 200).default(""),
  addressAr: text(0, 200).default(""),
  hoursEn: text(0, 200).default(""),
  hoursAr: text(0, 200).default(""),
});

export type ArticleBody = z.infer<typeof articleBody>;
export type UpdateArticleBody = z.infer<typeof updateArticleBody>;
export type ContactBody = z.infer<typeof contactBody>;
