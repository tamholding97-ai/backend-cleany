import { likePattern } from "./validation";

// Builders for list WHERE clauses. Each pushes its value(s) and a condition that uses them.
type Where = { where: string[]; values: unknown[] };

// Same expression as the members phone index: "+974 5555 1234" -> "+97455551234"
export const PHONE_KEY = (column: string) => `regexp_replace(${column}, '[^0-9+]', '', 'g')`;

/** Case-insensitive "contains". */
export function textFilter(q: Where, column: string, value: string | undefined) {
  if (!value) return;
  q.values.push(likePattern(value));
  q.where.push(`${column} ILIKE $${q.values.length}`);
}

/** Matches on digits, so "5555 1234" finds "+97455551234". */
export function phoneFilter(q: Where, column: string, value: string | undefined) {
  const digits = value?.replace(/\D/g, "");
  if (!digits) return;
  q.values.push(`%${digits}%`);
  q.where.push(`regexp_replace(${column}, '\\D', '', 'g') LIKE $${q.values.length}`);
}

/** `from` / `to` are YYYY-MM-DD; both days are included. */
export function dateRangeFilter(q: Where, column: string, from: string | undefined, to: string | undefined) {
  if (from) {
    q.values.push(from);
    q.where.push(`${column} >= $${q.values.length}::date`);
  }
  if (to) {
    q.values.push(to);
    q.where.push(`${column} < $${q.values.length}::date + 1`);
  }
}

/** One box for name, email or phone (kept for API clients that send `search`). */
export function anyTextFilter(q: Where, columns: { name: string; email: string; phone: string }, value: string | undefined) {
  if (!value) return;
  q.values.push(likePattern(value));
  const i = q.values.length;
  const text = `${columns.name} ILIKE $${i} OR ${columns.email} ILIKE $${i} OR ${columns.phone} ILIKE $${i}`;
  // Only a phone-like query ("5555 1234", "+974-5555") also matches phones on digits; otherwise
  // digits inside a name or email ("user474") would match unrelated phone numbers
  const digits = value.replace(/\D/g, "");
  if (digits.length >= 3 && /^[\d\s()+-]+$/.test(value)) {
    q.values.push(`%${digits}%`);
    q.where.push(`(${text} OR ${PHONE_KEY(columns.phone)} LIKE $${q.values.length})`);
  } else {
    q.where.push(`(${text})`);
  }
}
