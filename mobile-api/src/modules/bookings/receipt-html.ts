import type { customerReceipt } from "@cleany/server/orders";
import { escapeHtml } from "@/lib/mailer";

// The printable receipt (GET /bookings/:id/receipt?format=html): one page, English with Arabic beside it, for the
// app's "Receipt" and the website's booking link. Print or save it as PDF from the browser.

type Receipt = Awaited<ReturnType<typeof customerReceipt>>;

const money = (v: number | null | undefined) => `QAR ${(v ?? 0).toFixed(2)}`;
const date = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Qatar", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "—";
const METHOD: Record<string, [string, string]> = {
  cash: ["Cash", "نقدًا"],
  card_on_site: ["Card, to the team", "بطاقة للفريق"],
  online: ["Online", "عبر الإنترنت"],
  pay_link: ["Payment link", "رابط دفع"],
};

export function receiptHtml(r: Receipt) {
  const e = escapeHtml;
  const addr = r.address as Record<string, string | undefined> | null;
  const place = [r.area?.nameEn, addr?.zone && `Zone ${addr.zone}`, addr?.street && `Street ${addr.street}`, addr?.building && `Building ${addr.building}`, addr?.unit]
    .filter(Boolean)
    .join(", ");
  const row = (en: string, ar: string, value: string, strong = false) =>
    `<tr${strong ? ' class="total"' : ""}><td>${e(en)} <span class="ar">${e(ar)}</span></td><td class="num">${e(value)}</td></tr>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Receipt ${e(r.number)} · Cleany</title>
<style>
  :root { --ink: #1c2233; --muted: #6b7280; --line: #e5e7eb; --gold: #b08d57; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #f6f4ef; color: var(--ink); font: 14px/1.5 Arial, "Noto Sans Arabic", sans-serif; }
  main { max-width: 720px; margin: 24px auto; background: #fff; border: 1px solid var(--line); border-radius: 14px; padding: 28px; }
  header { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid var(--gold); padding-bottom: 14px; }
  h1 { margin: 0; font-size: 22px; letter-spacing: .02em; }
  .ar { color: var(--muted); font-size: 12.5px; }
  .muted { color: var(--muted); }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 18px 0; }
  .grid h2 { margin: 0 0 4px; font-size: 12px; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  td { padding: 8px 0; border-bottom: 1px solid var(--line); vertical-align: top; }
  .num { text-align: right; white-space: nowrap; }
  tr.total td { font-weight: 700; font-size: 16px; border-bottom: 2px solid var(--ink); }
  footer { margin-top: 20px; font-size: 12px; color: var(--muted); }
  @media print { body { background: #fff; } main { border: 0; margin: 0; } }
  @media (max-width: 520px) { main { margin: 0; border-radius: 0; padding: 18px; } .grid { grid-template-columns: 1fr; } }
</style></head>
<body><main>
<header>
  <div><h1>Receipt <span class="ar">إيصال</span></h1><div class="muted">${e(r.number)} · ${e(date(r.issuedAt))}</div></div>
  <div style="text-align:right"><strong>${e(r.company.nameEn)}</strong><div class="ar" dir="rtl">${e(r.company.nameAr)}</div>${r.company.crNumber ? `<div class="muted">CR ${e(r.company.crNumber)}</div>` : ""}<div class="muted">via Cleany · cleany.qa</div></div>
</header>
<div class="grid">
  <div><h2>Customer · العميل</h2><div>${e(r.customer.name)}</div>${r.customer.business ? `<div>${e(r.customer.business)}</div>` : ""}<div class="muted">${e(r.customer.phone)}</div>${r.customer.vatNumber ? `<div class="muted">VAT ${e(r.customer.vatNumber)}</div>` : ""}</div>
  <div><h2>Visit · الزيارة</h2><div>${e(r.category.nameEn)} <span class="ar">${e(r.category.nameAr)}</span></div><div class="muted">${e(date(r.visit.start))}</div><div class="muted">${e(place)}</div></div>
</div>
<table>
  ${r.lines.map((l) => row(`${l.nameEn}${l.hours ? ` · ${l.hours} h` : ""}`, l.nameAr, l.amount === null ? "—" : money(l.amount))).join("\n  ")}
  ${r.money.subtotal !== null ? row("Subtotal", "المجموع الفرعي", money(r.money.subtotal)) : ""}
  ${r.money.discount ? row("Discount", "الخصم", `− ${money(r.money.discount)}`) : ""}
  ${r.money.vat ? row("VAT", "ضريبة القيمة المضافة", money(r.money.vat)) : ""}
  ${row("Total", "الإجمالي", money(r.money.total), true)}
  ${r.payments.map((p) => row(`Paid · ${(METHOD[p.method] ?? [p.method, p.method])[0]} · ${date(p.at)}`, `مدفوع · ${(METHOD[p.method] ?? [p.method, p.method])[1]}`, money(p.amount))).join("\n  ")}
  ${row(r.due > 0 ? "Due" : "Balance", r.due > 0 ? "المستحق" : "الرصيد", money(r.due), true)}
</table>
<footer>Thank you for booking with Cleany. · شكرًا لحجزك مع كليني.</footer>
</main></body></html>`;
}
