import { z } from "zod";
import { PAGE_SIZE_MAX } from "@/config/constants";
import { queryWithDefault } from "@/utils/validation";
import { MEMBER_SEGMENTS } from "@/modules/members/member-segments";

const text = (max: number, label: string) => z.string().trim().min(1, `${label} is required`).max(max, `${label} is too long (max ${max})`);

const audience = {
  // The notification type it's sent as (switched on; members who turned it off are skipped)
  type: z
    .string()
    .trim()
    .regex(/^[a-z_]{2,40}$/)
    .default("announcements"),
  audience: z.enum(["all", "member", "segment"]),
  memberId: z.string().uuid().optional(),
  // A group of members, as of sending (member-segments)
  segment: z.enum(MEMBER_SEGMENTS).optional(),
};

const audienceRules = <T extends { audience: string; memberId?: string; segment?: string }>(v: T, ctx: z.RefinementCtx) => {
  if (v.audience === "segment" && !v.segment) ctx.addIssue({ code: "custom", path: ["segment"], message: "Choose a group of members" });
  if (v.audience === "member" && !v.memberId) ctx.addIssue({ code: "custom", path: ["memberId"], message: "Choose a member" });
};

// An admin's message: title and body in both languages, and who receives it
export const sendBroadcastBody = z
  .object({
    titleEn: text(100, "English title"),
    titleAr: text(100, "Arabic title"),
    bodyEn: text(1000, "English message"),
    bodyAr: text(1000, "Arabic message"),
    ...audience,
  })
  .superRefine(audienceRules);

export const audienceQuery = z.object(audience).superRefine(audienceRules);

export const listBroadcastsQuery = z.object({
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 10),
});

// The super admin edits a notification type: sent at all, members' default, and its text in the app
export const updateTypeBody = z
  .object({
    isActive: z.boolean(),
    defaultOn: z.boolean(),
    nameEn: z.string().trim().min(1).max(60),
    nameAr: z.string().trim().min(1).max(60),
    descriptionEn: z.string().trim().max(200),
    descriptionAr: z.string().trim().max(200),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const testPushBody = z.object({ memberId: z.string().uuid("Choose a member") });

export type SendBroadcastBody = z.infer<typeof sendBroadcastBody>;
export type UpdateTypeBody = z.infer<typeof updateTypeBody>;
export type AudienceQuery = z.infer<typeof audienceQuery>;
export type ListBroadcastsQuery = z.infer<typeof listBroadcastsQuery>;
