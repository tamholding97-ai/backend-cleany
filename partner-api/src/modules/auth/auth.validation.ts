import { z } from "zod";
import { email, lang, password, personName } from "@/utils/validation";

export const registerBody = z.object({ email, password, lang: lang.default("en") });
export const verifyBody = z.object({ email, code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code"), signup: z.string().min(20).max(200) });
export const resendBody = z.object({ email, signup: z.string().min(20).max(200) });
export const loginBody = z.object({ email, password: z.string().min(1, "Password is required").max(200) });
export const refreshBody = z.object({ refreshToken: z.string().min(20).max(200) });
export const logoutBody = z.object({ everywhere: z.boolean().optional() }).default({});
export const forgotBody = z.object({ email });
export const resetBody = z.object({ token: z.string().min(20).max(200), password });
export const inviteQuery = z.object({ token: z.string().min(20).max(200) });
export const acceptInviteBody = z.object({ token: z.string().min(20).max(200), name: personName, password });

/** A password given but too weak answers WEAK_PASSWORD (not VALIDATION_ERROR) */
export const PASSWORD_CODES = { password: "WEAK_PASSWORD" };
