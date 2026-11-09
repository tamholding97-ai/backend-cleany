import { z } from "zod";

// Small zod building blocks shared by the modules.

export const uuid = z.string().uuid();

const blankToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);

/** Treats "" and missing query params the same. */
export const optionalQuery = <T extends z.ZodTypeAny>(schema: T) => z.preprocess(blankToUndefined, schema.optional());

/** Like optionalQuery, but falls back to `fallback` when the param is missing or empty. */
export const queryWithDefault = <T extends z.ZodTypeAny>(schema: T, fallback: z.input<T>) =>
  z.preprocess(blankToUndefined, schema.default(fallback));

export const email = z.string().trim().toLowerCase().min(1, "Email is required").max(254).email("Invalid email address");

/** "+974 5555-1234" -> "+97455551234". Matches how the database compares phones (members_phone_unique). */
export const normalizePhone = (value: string) => value.replace(/[^\d+]/g, "");

export const phone = z
  .string()
  .trim()
  .max(30)
  .regex(/^\+?[\d\s()-]{7,}$/, "Invalid phone number")
  .transform(normalizePhone)
  .refine((v) => /^\+?\d{7,15}$/.test(v), "Invalid phone number");

/**
 * A strong password: 8-72 characters (bcrypt uses the first 72 bytes) with an uppercase letter, a
 * lowercase letter, a number and a symbol, and no spaces at either end.
 */
export const strongPassword = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(72, "Password can't be longer than 72 characters")
  .refine((v) => /[A-Z]/.test(v), "Password needs an uppercase letter")
  .refine((v) => /[a-z]/.test(v), "Password needs a lowercase letter")
  .refine((v) => /\d/.test(v), "Password needs a number")
  .refine((v) => /[^A-Za-z0-9]/.test(v), "Password needs a symbol")
  .refine((v) => v === v.trim(), "Password can't start or end with a space");

/** A person's full name: 2-100 characters (the database enforces the same). */
export const personName = z.string().trim().min(2, "Name is required").max(100, "Name can't be longer than 100 characters");

/** YYYY-MM-DD, for date-range filters. */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((v) => !Number.isNaN(Date.parse(v)), "Invalid date");

export const isUuid = (value: string) => uuid.safeParse(value).success;

/** Escapes % and _ so user input is matched literally inside ILIKE. */
export const likePattern = (value: string) => `%${value.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export const toIso = (value: Date | string | null | undefined) =>
  value ? new Date(value).toISOString() : null;
