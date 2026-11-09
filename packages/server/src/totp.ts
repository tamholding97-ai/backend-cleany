import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { AppError } from "./errors";

// Two-factor authentication building blocks: TOTP codes (RFC 6238: SHA-1, 6 digits, 30 seconds —
// what Google and Microsoft Authenticator use), the secret's encryption at rest, backup codes and
// challenge tokens. Nothing here is ever logged.

const STEP_SECONDS = 30;
const DIGITS = 6;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Buffer) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string) {
  const clean = text.replace(/[\s=-]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const index = BASE32.indexOf(ch);
    if (index < 0) throw new Error("Invalid base32");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new secret: 20 random bytes, Base32 (what the authenticator app stores). */
export const newTotpSecret = () => base32Encode(randomBytes(20));

/** The 30-second step for a moment (defaults to now). */
export const currentStep = (ms = Date.now()) => Math.floor(ms / 1000 / STEP_SECONDS);

/** The 6-digit code for a Base32 secret at a given step (RFC 4226 dynamic truncation). */
export function totpCode(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 15;
  const binary = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return String(binary).padStart(DIGITS, "0");
}

/**
 * Checks a code against the current step and one either side (clock drift). A step not later than
 * `lastStep` is refused, so a code works once. Returns the matching step, or null.
 */
export function verifyTotp(secret: string, code: string, lastStep: number | null) {
  if (!/^\d{6}$/.test(code)) return null;
  const now = currentStep();
  for (const step of [now - 1, now, now + 1]) {
    if (lastStep !== null && step <= lastStep) continue;
    const expected = Buffer.from(totpCode(secret, step));
    if (timingSafeEqual(expected, Buffer.from(code))) return step;
  }
  return null;
}

/**
 * otpauth:// URI for the QR code. `label` is the email (or phone) shown in the authenticator app,
 * `issuer` the name it's listed under (the project's name).
 */
export function otpauthUri(secret: string, label: string, issuer: string) {
  const account = encodeURIComponent(`${issuer}:${label}`);
  return `otpauth://totp/${account}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}

// ---------------------------------------------------------------- the secret, encrypted at rest

export interface SecretBoxSettings {
  /** TWO_FACTOR_ENCRYPTION_KEY: 32 bytes, Base64 or 64 hex characters */
  key?: string;
  /** JWT_SECRET: in development only, the key is derived from it when `key` isn't set */
  devSeed: string;
}

/**
 * The secret's encryption at rest (AES-256-GCM) for one API. Losing the key means every two-step
 * verification stops working, so it's backed up with the other secrets.
 */
export function createSecretBox(settings: () => SecretBoxSettings) {
  function encryptionKey() {
    const { key, devSeed } = settings();
    if (key) {
      const raw = /^[0-9a-fA-F]{64}$/.test(key) ? Buffer.from(key, "hex") : Buffer.from(key, "base64");
      if (raw.length === 32) return raw;
    }
    if (process.env.NODE_ENV !== "production") return createHash("sha256").update(`two-factor:${devSeed}`).digest();
    throw new AppError("TWO_FACTOR_UNAVAILABLE", "Two-factor authentication isn't available right now.");
  }

  /** Throws TWO_FACTOR_UNAVAILABLE when the encryption key isn't set up (production). */
  const assertTwoFactorAvailable = () => void encryptionKey();

  function encryptSecret(secret: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
    const data = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
    return `v1:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64")}`;
  }

  function decryptSecret(stored: string) {
    const raw = Buffer.from(stored.replace(/^v1:/, ""), "base64");
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  }

  return { assertTwoFactorAvailable, encryptSecret, decryptSecret };
}

// ---------------------------------------------------------------- backup codes and challenges

// No look-alikes (0/O, 1/I/L)
const BACKUP_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** 10 codes like "7KQ2-9XMA": shown once, stored as hashes. */
export function newBackupCodes(count = 10) {
  return Array.from({ length: count }, () => {
    const chars = Array.from({ length: 8 }, () => BACKUP_ALPHABET[randomInt(BACKUP_ALPHABET.length)]).join("");
    return `${chars.slice(0, 4)}-${chars.slice(4)}`;
  });
}

/** Hash of a backup code, ignoring case, spaces and the dash. */
export const hashBackupCode = (code: string) => sha256(code.replace(/[\s-]/g, "").toUpperCase());

/** A sign-in challenge token: 32 random bytes, Base64URL; only its SHA-256 is stored. */
export const newChallengeToken = () => randomBytes(32).toString("base64url");

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
