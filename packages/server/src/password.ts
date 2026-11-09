import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";

const ROUNDS = 12;

// Compared against when the email doesn't exist, so response time doesn't reveal which emails are registered.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= bcrypt.hash("dummy-password-for-unknown-emails", ROUNDS));

export const hashPassword = (password: string) => bcrypt.hash(password, ROUNDS);

export async function verifyPassword(password: string, hash: string | null | undefined) {
  const matches = await bcrypt.compare(password, hash ?? (await getDummyHash()));
  return Boolean(hash) && matches;
}

// No 0/O, 1/l/I: temporary passwords get read out or typed by hand
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const DIGITS = "23456789";

/** Random 12-character password with at least one digit, from a cryptographic RNG. */
export function generateTemporaryPassword(length = 12) {
  const chars = Array.from({ length: length - 1 }, () => ALPHABET[randomInt(ALPHABET.length)]);
  chars.splice(randomInt(length), 0, DIGITS[randomInt(DIGITS.length)]);
  return chars.join("");
}
