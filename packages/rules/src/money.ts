// Money in Qatari riyals, to 2 decimals, the same everywhere (the APIs store NUMERIC(12,2)).

export const CURRENCY = "QAR";

/** Rounds to 2 decimals, half away from zero (avoids 0.1 + 0.2 surprises) */
export function round2(value: number) {
  return Math.sign(value) * Math.round((Math.abs(value) + Number.EPSILON) * 100) / 100;
}

/** PostgreSQL NUMERIC comes back as a string: read it as a number (null stays null) */
export const toNumber = (value: string | number | null | undefined) => (value === null || value === undefined ? null : Number(value));

/** The order fee a partner pays from its wallet: the agreement's commission of the order's value */
export function orderFee(orderTotal: number, commissionPct: number) {
  if (orderTotal <= 0 || commissionPct <= 0) return 0;
  return round2((orderTotal * commissionPct) / 100);
}

/** "QAR 1,250.00" / "1,250.00 ر.ق" */
export function formatMoney(value: number, lang: "en" | "ar" = "en") {
  const amount = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  return lang === "ar" ? `${amount} ر.ق` : `${CURRENCY} ${amount}`;
}

/** Yearly references: TX-2026-00041 (wallet), CP-2026-0001 (companies) */
export function yearlyRef(prefix: string, year: number, n: number, digits: number) {
  return `${prefix}-${year}-${String(n).padStart(digits, "0")}`;
}
