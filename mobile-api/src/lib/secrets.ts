import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { env } from "@/config/env";

/** An opaque refresh token for the app (64 random bytes, URL-safe). */
export const newRefreshToken = () => randomBytes(48).toString("base64url");

/** What is stored for a refresh token: its SHA-256. The token itself is never stored. */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** A 6-digit code for forgot password. */
export const newResetCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

/**
 * What is stored for a reset code. Keyed with the server secret, so a leaked database alone can't be
 * used to try all million codes; bound to the reset row so the same code differs per request.
 */
export const hashResetCode = (resetId: string, code: string) =>
  createHmac("sha256", env().JWT_SECRET).update(`${resetId}:${code}`).digest("hex");

export function sameHash(a: string, b: string) {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && timingSafeEqual(x, y);
}
