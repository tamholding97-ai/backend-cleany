import { z } from "zod";
import { email, lang, password, personName } from "@/utils/validation";

// The codes that confirm an applicant's email (modules/partner/apply.ts)
export const applyStartBody = z.object({ email, lang: lang.default("en") });
export const applyVerifyBody = z.object({ email, code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code"), handle: z.string().min(20).max(200) });
export const applyResendBody = z.object({ email, handle: z.string().min(20).max(200) });
export const loginBody = z.object({ email, password: z.string().min(1, "Password is required").max(200) });
export const refreshBody = z.object({ refreshToken: z.string().min(20).max(200) });
export const logoutBody = z.object({ everywhere: z.boolean().optional() }).default({});
export const forgotBody = z.object({ email });
export const resetBody = z.object({ token: z.string().min(20).max(200), password });
export const inviteQuery = z.object({ token: z.string().min(20).max(200) });
export const acceptInviteBody = z.object({ token: z.string().min(20).max(200), name: personName, password });

/** A password given but too weak answers WEAK_PASSWORD (not VALIDATION_ERROR) */
export const PASSWORD_CODES = { password: "WEAK_PASSWORD" };
