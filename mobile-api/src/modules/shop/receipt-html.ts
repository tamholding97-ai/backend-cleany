import { escapeHtml } from "@/lib/mailer";
import type { shopReceipt } from "./shop";

// The printable receipt of a Cleany Shop order (GET /shop/orders/:id/receipt?format=html): one page, English with
// Arabic beside it, like the bookings' receipt. Print or save it as PDF from the browser.

type Receipt = Awaited<ReturnType<typeof shopReceipt>>;

const money = (v: number | null | undefined) => `QAR ${(v ?? 0).toFixed(2)}`;
const date = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Qatar", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "—";
const METHOD: Record<string, [string, string]> = {
  online: ["Paid online", "مدفوع عبر الإنترنت"],
  card_on_delivery: ["Card on delivery", "بطاقة عند التوصيل"],
  cash: ["Cash on delivery", "نقدًا عند التوصيل"],
};

export function shopReceiptHtml(r: Receipt) {
  const e = escapeHtml;
  const a = r.address as Record<string, unknown> & { area?: { nameEn?: string | null } | null };
  const place = [a.area?.nameEn, a.zone && `Zone ${a.zone}`, a.street && `Street ${a.street}`, a.building && `Building ${a.building}`, a.unit].filter(Boolean).join(", ");
  const row = (en: string, ar: string, value: string, strong = false) =>
    `<tr${strong ? ' class="total"' : ""}><td>${e(en)} <span class="ar">${e(ar)}</span></td><td class="num">${e(value)}</td></tr>`;
  const method = METHOD[r.payment.method] ?? [r.payment.method, r.payment.method];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Receipt ${e(r.number)} · Cleany Shop</title>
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
  <div style="text-align:right"><strong>${e(r.seller.nameEn)} Shop</strong><div class="ar" dir="rtl">متجر ${e(r.seller.nameAr)}</div>${r.seller.crNumber ? `<div class="muted">CR ${e(r.seller.crNumber)}</div>` : ""}<div class="muted">cleany.qa</div></div>
</header>
<div class="grid">
  <div><h2>Customer · العميل</h2><div>${e(r.customer.name)}</div><div class="muted">${e(r.customer.phone ?? "")}</div></div>
  <div><h2>Delivery · التوصيل</h2><div>${e(r.delivery.label.en)}</div><div class="muted">${e(r.delivery.deliveredAt ? `Delivered ${date(r.delivery.deliveredAt)}` : "")}</div><div class="muted">${e(place)}</div></div>
</div>
<table>
  ${r.items
    .map((i) =>
      row(
        `${i.nameEn}${i.sizeEn ? ` · ${i.sizeEn}` : ""} × ${i.qty}${i.free ? ` (${i.free} free: ${i.offer?.en ?? ""})` : ""}`,
        `${i.nameAr}${i.free ? ` (${i.free} مجانًا)` : ""}`,
        money(i.total),
      ),
    )
    .join("\n  ")}
  ${row("Subtotal", "المجموع الفرعي", money(r.money.subtotal))}
  ${row("Delivery", "التوصيل", r.money.fee ? money(r.money.fee) : "Free · مجاني")}
  ${row("Total", "الإجمالي", money(r.money.total), true)}
  ${r.paid ? row(method[0], method[1], money(r.paid)) : ""}
  ${row(r.due > 0 ? "Due" : "Balance", r.due > 0 ? "المستحق" : "الرصيد", money(r.due), true)}
</table>
<footer>Thank you for shopping with Cleany. · شكرًا لتسوقك مع كليني.</footer>
</main></body></html>`;
}
