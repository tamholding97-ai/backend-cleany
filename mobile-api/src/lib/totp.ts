import { createSecretBox, otpauthUri as uriFor } from "@cleany/server/totp";
import { APP_NAME } from "@/config/brand";
import { env } from "@/config/env";

// Two-step verification (shared with the other API: packages/server/src/totp.ts), with this API's
// encryption key and name. Nothing here is ever logged.
export const { assertTwoFactorAvailable, encryptSecret, decryptSecret } = createSecretBox(() => {
  const { TWO_FACTOR_ENCRYPTION_KEY, JWT_SECRET } = env();
  return { key: TWO_FACTOR_ENCRYPTION_KEY, devSeed: JWT_SECRET };
});

/** otpauth:// URI for the QR code, listed under the project's name in the authenticator app. */
export const otpauthUri = (secret: string, label: string) => uriFor(secret, label, APP_NAME.en);

export { currentStep, hashBackupCode, newBackupCodes, newChallengeToken, newTotpSecret, sha256, totpCode, verifyTotp } from "@cleany/server/totp";
