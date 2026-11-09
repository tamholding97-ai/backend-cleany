import { z } from "zod";

const totp = z.string().trim().regex(/^\d{6}$/, "The code has 6 digits");
const backupCode = z.string().trim().min(8, "Invalid backup code").max(20, "Invalid backup code");

// A current authenticator code, or one of the backup codes (exactly one of the two)
const secondFactor = { code: totp.optional(), backupCode: backupCode.optional() };
const oneOf = (v: { code?: string; backupCode?: string }) => Boolean(v.code) !== Boolean(v.backupCode);
const oneOfMessage = { message: "Send either code or backupCode" };

export const enableTwoFactorBody = z.object({ code: totp });

export const verifyTwoFactorBody = z
  .object({ challengeToken: z.string().trim().min(20, "challengeToken is required").max(100), ...secondFactor })
  .refine(oneOf, oneOfMessage);

export const disableTwoFactorBody = z.object(secondFactor).refine(oneOf, oneOfMessage);

export type VerifyTwoFactorBody = z.infer<typeof verifyTwoFactorBody>;
export type DisableTwoFactorBody = z.infer<typeof disableTwoFactorBody>;
