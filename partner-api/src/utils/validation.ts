import { z } from "zod";

// The same rules as the Team app (and the earlier company.php).

export const email = z.string().trim().toLowerCase().min(1, "Email is required").max(254).email("Invalid email address");

/** A company login's password: 8–200 characters with at least one letter and one number. */
export const password = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(200, "Use at most 200 characters")
  .refine((v) => /[A-Za-z؀-ۿ]/.test(v), "Add a letter")
  .refine((v) => /\d/.test(v), "Add a number");

export const lang = z.enum(["en", "ar"]);

/** "+974 5555-1234" -> "+97455551234" */
export const normalizePhone = (value: string) => value.replace(/[^\d+]/g, "");
export const phone = z
  .string()
  .trim()
  .max(30)
  .regex(/^\+?[\d\s()-]{7,}$/, "Invalid phone number")
  .transform(normalizePhone)
  .refine((v) => /^\+?\d{7,15}$/.test(v), "Invalid phone number");

export const personName = z.string().trim().min(2, "Name is required").max(100, "Name can't be longer than 100 characters");

export const toIso = (value: Date | string | null | undefined) => (value ? new Date(value).toISOString() : null);
