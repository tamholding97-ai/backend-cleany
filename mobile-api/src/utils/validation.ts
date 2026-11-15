import { z } from "zod";

// Same rules as the Dashboard API and the database checks (migration 015).

export const email = z.string().trim().toLowerCase().min(1, "Email is required").max(254).email("Invalid email address");

/** "+974 5555-1234" -> "+97455551234". Matches how the database compares phones. */
export const normalizePhone = (value: string) => value.replace(/[^\d+]/g, "");

export const phone = z
  .string()
  .trim()
  .max(30)
  .regex(/^\+?[\d\s()-]{7,}$/, "Invalid phone number")
  .transform(normalizePhone)
  .refine((v) => /^\+?\d{7,15}$/.test(v), "Invalid phone number");

/** A Qatar mobile number, +974 and 8 digits starting with 3, 5, 6 or 7 (sign-up and a new number; NOT_QATAR_MOBILE) */
export const qatarMobile = phone.refine((v) => /^\+974[3567]\d{7}$/.test(v), "Use a Qatar mobile number: +974 and 8 digits starting with 3, 5, 6 or 7");

/** A person's full name: 2-100 characters. */
export const personName = z.string().trim().min(2, "Name is required").max(100, "Name can't be longer than 100 characters");

/**
 * A strong password: 8–72 characters (bcrypt uses the first 72 bytes) with an uppercase letter, a
 * lowercase letter, a number and a symbol, and no spaces at either end.
 */
export const password = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(72, "Password can't be longer than 72 characters")
  .refine((v) => /[A-Z]/.test(v), "Password needs an uppercase letter")
  .refine((v) => /[a-z]/.test(v), "Password needs a lowercase letter")
  .refine((v) => /\d/.test(v), "Password needs a number")
  .refine((v) => /[^A-Za-z0-9]/.test(v), "Password needs a symbol")
  .refine((v) => v === v.trim(), "Password can't start or end with a space");

/** Optional label for the signed-in device, e.g. "Mona's phone". */
export const deviceName = z.string().trim().max(100).optional();

export const toIso = (value: Date | string | null | undefined) => (value ? new Date(value).toISOString() : null);
