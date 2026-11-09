/** "QAR 1,250.00" / "1,250.00 ر.ق" (the same as @cleany/rules/money) */
export function formatMoney(value, locale = "en") {
  const amount = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value) || 0);
  return locale === "ar" ? `${amount} ر.ق` : `QAR ${amount}`;
}
