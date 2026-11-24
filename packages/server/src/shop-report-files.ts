import { ROLE_TEXT } from "@cleany/rules/company-roles";
import type { Bilingual, Lang } from "@cleany/rules/kits";
import { RETURN_REASON_TEXT, type ReturnReason } from "@cleany/rules/returns";
import {
  PAYMENT_STATUS_TEXT,
  REPORT_FILE_MAX_ORDERS,
  REPORT_STATUS_GROUPS,
  REPORT_STATUS_TEXT,
  reportChange,
  reportMoney,
  reportWord,
  SHOP_REPORT_DEFINITIONS,
  SHOP_REPORT_MEASURES,
  type ShopReportWord,
} from "@cleany/rules/shop-reports";
import { htmlToPdf } from "./agreement-pdf";
import type { Queryable } from "./db";
import {
  buildShopReport,
  shopReportFilename,
  shopReportOrders,
  shopReportReturns,
  type ShopReport,
  type ShopReportOrder,
  type ShopReportQuery,
  type ShopReportScope,
} from "./shop-reports";
import { buildXlsx, type XlsxCell, type XlsxColumn, type XlsxSheet } from "./xlsx";

// The shop report's downloads (Cleany Mart, delivery 7, part 3), in the reader's language: an Excel workbook with
// everything (the summary with the card payments and card money, each day or month, every order, the products,
// categories, branches, drivers, employees, returns, low stock, every shop for Cleany's team, how each number is
// counted) and a PDF of the summary, printed by the server's browser like the agreements (PdfUnavailableError when it
// has none). A number counted only per order is "—" with a product or a category filter.

type Returned = Awaited<ReturnType<typeof shopReportReturns>>;

/** The file asked for: its bytes and name */
export async function shopReportFile(
  q: Queryable,
  query: ShopReportQuery & { format: "xlsx" | "pdf"; lang: Lang },
  scope: ShopReportScope,
  opts: { shops?: boolean; browser?: string | null } = {},
) {
  const report = await buildShopReport(q, query, scope, { full: query.format === "xlsx", shops: opts.shops });
  if (query.format === "pdf") {
    const body = await htmlToPdf(shopReportHtml(report, query.lang), opts.browser ?? null);
    return { body, filename: shopReportFilename(report, "pdf"), format: "pdf" as const };
  }
  const [orders, returns] = await Promise.all([shopReportOrders(q, query, scope, REPORT_FILE_MAX_ORDERS), shopReportReturns(q, query, scope)]);
  const body = buildXlsx(shopReportSheets(report, orders, returns, query.lang));
  return { body, filename: shopReportFilename(report, "xlsx"), format: "xlsx" as const };
}

// ---------------------------------------------------------------- shared

/** "2026-11-23 14:05", Qatar time */
const qatarTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString("sv-SE", { timeZone: "Asia/Qatar" }).slice(0, 16) : "");
const pickName = (lang: Lang, en: string | null | undefined, ar: string | null | undefined) => (lang === "ar" ? ar || en || "" : en || "");

/** The words a file needs, in its language */
function wordsOf(report: ShopReport, lang: Lang) {
  const w = (key: ShopReportWord) => reportWord(key, lang);
  const t = (b: Bilingual) => b[lang];
  const store = (key: string) => {
    const s = report.options.stores.find((x) => x.key === key);
    return s ? pickName(lang, s.nameEn, s.nameAr) : key;
  };
  const f = report.filters;
  const branch = f.branch ? report.options.branches.find((b) => b.id === f.branch) : null;
  const driver = f.driver ? report.options.drivers.find((d) => d.id === f.driver) : null;
  const method = f.method ? report.options.methods.find((m) => m.key === f.method) : null;
  const product = f.product ? report.options.products.find((p) => p.id === f.product) : null;
  const category = f.category ? report.options.categories.find((c) => c.id === f.category) : null;
  const employee = f.employee ? report.options.employees.find((u) => u.id === f.employee) : null;
  /** A filter that names something the choices don't list any more: "—" */
  const named = (on: string | null, found: unknown, name: () => string) => (!on ? w("all") : found ? name() : "—");
  return {
    w,
    t,
    store,
    shopName: f.store ? store(f.store) : report.options.stores.length === 1 ? store(report.options.stores[0].key) : w("allShops"),
    /** Several shops in the report: the tables show each row's shop */
    several: !f.store && report.options.stores.length > 1,
    period: `${report.period.from} – ${report.period.to}`,
    previous: `${report.period.previous.from} – ${report.period.previous.to}`,
    made: `${qatarTime(new Date().toISOString())} (${w("qatarTime")})`,
    filters: [
      [w("branch"), branch ? pickName(lang, branch.nameEn, branch.nameAr) : w("all")],
      [w("method"), method ? t(method.label) : w("all")],
      [w("driver"), driver ? pickName(lang, driver.name, driver.nameAr) : w("all")],
      [w("product"), named(f.product, product, () => [pickName(lang, product!.nameEn, product!.nameAr), pickName(lang, product!.sizeEn, product!.sizeAr)].filter(Boolean).join(" · "))],
      [w("category"), named(f.category, category, () => pickName(lang, category!.nameEn, category!.nameAr))],
      [w("employee"), named(f.employee, employee, () => pickName(lang, employee!.name, employee!.nameAr))],
    ] as [string, string][],
    role: (role: string) => (ROLE_TEXT[role as keyof typeof ROLE_TEXT] ? (lang === "ar" ? ROLE_TEXT[role as keyof typeof ROLE_TEXT].ar : ROLE_TEXT[role as keyof typeof ROLE_TEXT].en) : role),
    product: (p: { nameEn: string; nameAr: string | null; sizeEn: string | null; sizeAr: string | null }) => ({
      name: pickName(lang, p.nameEn, p.nameAr),
      size: pickName(lang, p.sizeEn, p.sizeAr),
    }),
    reason: (r: string) => (RETURN_REASON_TEXT[r as ReturnReason] ? t(RETURN_REASON_TEXT[r as ReturnReason]) : r),
  };
}

// ---------------------------------------------------------------- Excel

/** The workbook's sheets: right to left in Arabic */
export function shopReportSheets(report: ShopReport, orders: { total: number; items: ShopReportOrder[] }, returns: Returned, lang: Lang): XlsxSheet[] {
  const x = wordsOf(report, lang);
  const { w, t } = x;
  const rtl = lang === "ar";
  const bold = (value: string) => ({ value, kind: "bold" as const });
  const money = (value: number) => ({ value, kind: "money" as const });
  const int = (value: number) => ({ value, kind: "int" as const });
  const pct = (value: number | null) => ({ value: value ?? "", kind: "pct" as const });
  /** A number counted only per order: "—" with a product or a category */
  const orMoney = (value: number | null): XlsxCell => (value === null ? "—" : money(value));
  const shopCol: XlsxColumn[] = x.several ? [{ header: w("shop"), width: 20 }] : [];
  const shopCell = (key: string): XlsxCell[] => (x.several ? [x.store(key)] : []);

  // Summary: the report's facts, each measure now and before, the orders by status, by payment, returns and fees
  const summary: XlsxCell[][] = [
    [bold(`${w("title")}: ${x.shopName}`)],
    [w("period"), x.period],
    [w("previous"), x.previous],
    [w("made"), x.made],
    ...x.filters.map(([k, v]) => [k, v]),
  ];
  if (orders.total > orders.items.length) summary.push([w("orders"), w("firstRows").replace("{n}", String(orders.items.length))]);
  summary.push([], [bold(w("measure")), bold(w("thisPeriod")), bold(w("before")), bold(w("change"))]);
  for (const m of SHOP_REPORT_MEASURES) {
    const c = report.cards[m];
    const v = (n: number | null): XlsxCell => (n === null ? "—" : m === "orders" ? int(n) : money(n));
    summary.push([t(SHOP_REPORT_DEFINITIONS[m].label), v(c.now), v(c.before), c.now === null || c.before === null ? "" : pct(reportChange(c.now, c.before))]);
  }
  if (report.byLine) summary.push([t(report.notes.byLine)]);
  summary.push([], [bold(w("byStatus")), bold(w("count"))]);
  for (const g of REPORT_STATUS_GROUPS) summary.push([t(REPORT_STATUS_TEXT[g]), int(report.orders.byStatus[g])]);
  summary.push([t(REPORT_STATUS_TEXT.returned), int(report.orders.returned)]);
  summary.push([], [bold(w("byMethod")), bold(w("orders")), bold(w("amount")), bold(w("collectedCol")), bold(w("owedCol"))]);
  for (const m of report.byMethod) summary.push([t(m.label), int(m.orders), money(m.amount), orMoney(m.collected), orMoney(m.owed)]);
  if (report.cardNote) summary.push([t(report.cardNote)]);
  summary.push(
    [],
    [bold(w("returnsAndFees")), bold(w("count")), bold(w("amount"))],
    [w("fullReturns"), int(report.returns.whole)],
    [w("partReturns"), int(report.returns.partial)],
    [w("productsRefunded"), "", money(report.returns.products)],
    [w("feesRefunded"), "", orMoney(report.returns.deliveryFees)],
    [w("totalRefunded"), "", orMoney(report.returns.refunded)],
    [w("feesCharged"), "", orMoney(report.cleany.charged)],
    [w("feesBack"), "", orMoney(report.cleany.back)],
  );
  const pay = report.payments;
  if (pay) {
    summary.push(
      [],
      [bold(w("cardPayments")), bold(w("count")), bold(w("amount"))],
      [w("paidByCard"), int(pay.paid.count), money(pay.paid.amount)],
      [w("failedPayments"), int(pay.failed.count), money(pay.failed.amount)],
      [w("notFinished"), int(pay.waiting.count), money(pay.waiting.amount)],
      [w("unpaidOrders"), int(pay.unpaidOrders.count), money(pay.unpaidOrders.amount)],
      [w("refundedToCard"), int(pay.refunded.count), money(pay.refunded.amount)],
      [w("refundsWaiting"), int(pay.refundsWaiting.count), money(pay.refundsWaiting.amount)],
      [t(report.notes.payments)],
    );
  }
  const cm = report.cardMoney;
  if (cm) {
    summary.push(
      [],
      [bold(w("cardMoney")), bold(w("count")), bold(w("amount"))],
      [w("cardSales"), int(cm.sales.count), money(cm.sales.amount)],
      [w("cardReturns"), int(cm.returns.count), money(cm.returns.amount)],
      [w("payouts"), int(cm.payouts.count), money(cm.payouts.amount)],
      [w("payableNow"), "", money(cm.payableNow)],
      [w("comingLater"), "", money(cm.coming)],
      ...(cm.nextAt ? [[w("nextPayable"), qatarTime(cm.nextAt).slice(0, 10)]] : []),
      [t(report.notes.cardMoney)],
    );
  }

  const byMonth = report.period.step === "month";
  const sheets: XlsxSheet[] = [
    { name: w("summary"), rtl, table: false, columns: [{ header: "", width: 40 }, { header: "", width: 18 }, { header: "", width: 18 }, { header: "", width: 16 }, { header: "", width: 16 }], rows: summary },
    {
      name: w(byMonth ? "byMonth" : "byDay"),
      rtl,
      columns: [
        { header: w(byMonth ? "month" : "day"), width: 12 },
        { header: w("placedCount"), width: 16, kind: "int" },
        { header: w("deliveredCount"), width: 14, kind: "int" },
        { header: w("sales"), width: 16, kind: "money" },
        { header: w("refundsPaid"), width: 18, kind: "money" },
      ],
      rows: report.timeline.map((d) => [d.key, d.placed, d.delivered, d.sales, d.refunds]),
    },
    {
      name: w("orders"),
      rtl,
      columns: [
        { header: w("ref"), width: 16 },
        { header: w("placed"), width: 17 },
        { header: w("delivered"), width: 17 },
        { header: w("status"), width: 18 },
        ...shopCol,
        { header: w("branch"), width: 18 },
        { header: w("driver"), width: 18 },
        { header: w("method"), width: 18 },
        { header: w("payment"), width: 16 },
        { header: w("items"), width: 8, kind: "int" },
        { header: w("subtotal"), width: 14, kind: "money" },
        { header: w("discount"), width: 13, kind: "money" },
        { header: w("fee"), width: 15, kind: "money" },
        { header: w("total"), width: 13, kind: "money" },
        { header: w("cleanyFee"), width: 15, kind: "money" },
        { header: w("refunded"), width: 14, kind: "money" },
      ],
      rows: orders.items.map((o) => [
        o.ref,
        qatarTime(o.placedAt),
        qatarTime(o.deliveredAt),
        t(REPORT_STATUS_TEXT[o.group]),
        ...shopCell(o.store.key),
        o.branch ? pickName(lang, o.branch.nameEn, o.branch.nameAr) : "",
        o.driver ? pickName(lang, o.driver.name, o.driver.nameAr) : "",
        t(report.options.methods.find((m) => m.key === o.payMethod)?.label ?? { en: o.payMethod, ar: o.payMethod }),
        PAYMENT_STATUS_TEXT[o.paymentStatus] ? t(PAYMENT_STATUS_TEXT[o.paymentStatus]) : o.paymentStatus,
        o.items,
        o.subtotal,
        o.discount,
        o.deliveryFee,
        o.total,
        o.cleanyFee,
        o.refunded,
      ]),
    },
    {
      name: w("products"),
      rtl,
      columns: [
        { header: w("product"), width: 32 },
        { header: w("size"), width: 12 },
        { header: w("sku"), width: 14 },
        ...shopCol,
        { header: w("qty"), width: 14, kind: "int" },
        { header: w("sales"), width: 14, kind: "money" },
        { header: w("returnedQty"), width: 16, kind: "int" },
        { header: w("returnedValue"), width: 15, kind: "money" },
      ],
      rows: report.products.top.map((p) => {
        const n = x.product(p);
        return [n.name, n.size, p.sku ?? "", ...shopCell(p.store), p.qty, p.sales, p.returnedQty, p.returnedValue];
      }),
    },
    {
      name: w("categories"),
      rtl,
      columns: [{ header: w("category"), width: 28 }, ...shopCol, { header: w("qty"), width: 14, kind: "int" }, { header: w("sales"), width: 14, kind: "money" }],
      rows: report.categories.map((c) => [pickName(lang, c.nameEn, c.nameAr), ...shopCell(c.store), c.qty, c.sales]),
    },
    {
      name: w("branches"),
      rtl,
      columns: [
        { header: w("branch"), width: 24 },
        ...shopCol,
        { header: w("placedCount"), width: 15, kind: "int" },
        { header: w("deliveredCount"), width: 12, kind: "int" },
        { header: w("cancelledCount"), width: 12, kind: "int" },
        { header: w("sales"), width: 14, kind: "money" },
        { header: w("minutes"), width: 26, kind: "int" },
      ],
      rows: report.branches.map((b) => [b.id ? pickName(lang, b.nameEn, b.nameAr) : "—", ...shopCell(b.store), b.placed, b.delivered, b.cancelled, b.sales, b.minutes]),
    },
    {
      name: w("drivers"),
      rtl,
      columns: [
        { header: w("driver"), width: 24 },
        { header: w("deliveries"), width: 12, kind: "int" },
        { header: w("cash"), width: 20, kind: "money" },
        { header: w("failed"), width: 16, kind: "int" },
        { header: w("pickups"), width: 16, kind: "int" },
        { header: w("refundsPaid"), width: 18, kind: "money" },
      ],
      rows: report.drivers.map((d) => [pickName(lang, d.name, d.nameAr), d.deliveries, d.cash ?? "—", d.failed, d.pickups, d.refunds ?? "—"]),
    },
    {
      name: w("employees"),
      rtl,
      columns: [
        { header: w("employee"), width: 24 },
        { header: w("role"), width: 16 },
        { header: w("accepted"), width: 11, kind: "int" },
        { header: w("minutesToAccept"), width: 24, kind: "int" },
        { header: w("rejected"), width: 11, kind: "int" },
        { header: w("markedReady"), width: 14, kind: "int" },
        { header: w("givenToDriver"), width: 16, kind: "int" },
        { header: w("cashRecorded"), width: 14, kind: "int" },
        { header: w("returnsDecided"), width: 16, kind: "int" },
        { header: w("refundsMarked"), width: 16, kind: "int" },
        { header: w("stockChanges"), width: 15, kind: "int" },
      ],
      rows: report.employees.map((u) => [
        pickName(lang, u.name, u.nameAr),
        x.role(u.role),
        u.accepted,
        u.minutesToAccept,
        u.rejected,
        u.ready,
        u.drivers,
        u.collected,
        u.returnsDecided,
        u.refundsMarked,
        u.stockChanges,
      ]),
    },
    {
      name: w("returnsSheet"),
      rtl,
      columns: [
        { header: w("returnRef"), width: 14 },
        { header: w("ref"), width: 16 },
        { header: w("refundedAt"), width: 17 },
        ...shopCol,
        { header: w("reason"), width: 18 },
        { header: w("items"), width: 8, kind: "int" },
        { header: w("subtotal"), width: 14, kind: "money" },
        { header: w("fee"), width: 15, kind: "money" },
        { header: w("refunded"), width: 14, kind: "money" },
        { header: w("whole"), width: 12 },
      ],
      rows: returns.map((r) => [r.ref, r.order, qatarTime(r.refundedAt), ...shopCell(r.store), x.reason(r.reason), r.items, r.products, r.deliveryFee, r.refund, w(r.whole ? "yes" : "no")]),
    },
    {
      name: w("lowStock"),
      rtl,
      columns: [
        { header: w("product"), width: 32 },
        { header: w("size"), width: 12 },
        { header: w("sku"), width: 14 },
        ...shopCol,
        { header: w("stock"), width: 10, kind: "int" },
        { header: w("lowAt"), width: 12, kind: "int" },
      ],
      rows: report.lowStock.map((p) => {
        const n = x.product(p);
        return [n.name, n.size, p.sku ?? "", ...shopCell(p.store), p.stock, p.lowAt];
      }),
    },
  ];
  if (report.shops) {
    sheets.push({
      name: w("shops"),
      rtl,
      columns: [
        { header: w("shop"), width: 24 },
        { header: w("placedCount"), width: 15, kind: "int" },
        { header: w("deliveredCount"), width: 12, kind: "int" },
        { header: w("sales"), width: 14, kind: "money" },
        { header: w("refundsPaid"), width: 18, kind: "money" },
        { header: w("cleanyFee"), width: 16, kind: "money" },
      ],
      rows: report.shops.map((s) => [pickName(lang, s.nameEn, s.nameAr), s.placed, s.delivered, s.sales, s.refunds ?? "—", s.cleanyFees ?? "—"]),
    });
  }
  sheets.push({
    name: w("definitions"),
    rtl,
    columns: [
      { header: w("measure"), width: 24 },
      { header: w("meaning"), width: 110 },
    ],
    rows: [
      ...report.definitions.map((d) => [t(d.label), t(d.text)]),
      [w("employees"), t(report.notes.employees)],
      [w("cardPayments"), t(report.notes.payments)],
      [w("cardMoney"), t(report.notes.cardMoney)],
      ...(report.byLine ? [[w("perOrder"), t(report.notes.byLine)]] : []),
    ],
  });
  return sheets;
}

// ---------------------------------------------------------------- PDF

const e = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** A date or a percentage kept in one piece, left to right, within Arabic text */
const ltr = (s: string) => `<bdi dir="ltr">${e(s)}</bdi>`;

/** The PDF's page: the summary, the main tables (first rows), how each number is counted */
export function shopReportHtml(report: ShopReport, lang: Lang) {
  const x = wordsOf(report, lang);
  const { w, t } = x;
  /** An amount with its currency (the cards); in the tables the column says QAR */
  const money = (v: number) => `<bdi>${e(reportMoney(v, lang))}</bdi>`;
  const amount = (v: number) => e(new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v));
  const count = (v: number) => e(new Intl.NumberFormat("en-US").format(v));
  /** A number counted only per order: "—" with a product or a category */
  const orAmount = (v: number | null) => (v === null ? "—" : amount(v));
  const change = (now: number, before: number) => {
    const c = reportChange(now, before);
    if (c === null) return "";
    const p = `${c > 0 ? "+" : ""}${new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(c * 100)}%`;
    return `<span class="chg ${c > 0 ? "up" : c < 0 ? "down" : ""}">${ltr(p)}</span>`;
  };
  const table = (head: string[], rows: string[][], numeric: number[] = []) =>
    rows.length
      ? `<table><thead><tr>${head.map((h, i) => `<th${numeric.includes(i) ? ' class="n"' : ""}>${e(h)}</th>`).join("")}</tr></thead><tbody>${rows
          .map((r) => `<tr>${r.map((c, i) => `<td${numeric.includes(i) ? ' class="n"' : ""}>${c}</td>`).join("")}</tr>`)
          .join("")}</tbody></table>`
      : `<p class="none">${e(w("nothing"))}</p>`;
  const first = (n: number, all: number) => (all > n ? `<p class="more">${e(w("firstOnly").replace("{n}", String(n)))}</p>` : "");
  const shopHead = x.several ? [w("shop")] : [];
  const shopCell = (key: string) => (x.several ? [e(x.store(key))] : []);
  const productCell = (p: Parameters<typeof x.product>[0]) => {
    const n = x.product(p);
    return `${e(n.name)}${n.size ? ` <span class="size">${e(n.size)}</span>` : ""}`;
  };

  const cards = SHOP_REPORT_MEASURES.map((m) => {
    const c = report.cards[m];
    const v = (n: number | null) => (n === null ? "—" : m === "orders" ? count(n) : money(n));
    const chg = c.now === null || c.before === null ? "" : change(c.now, c.before);
    return `<div class="card${m === "keeps" || m === "netSales" ? " main" : ""}"><p class="k">${e(t(SHOP_REPORT_DEFINITIONS[m].label))}</p><p class="v">${v(c.now)}</p><p class="b">${e(w("before"))}: ${v(c.before)} ${chg}</p></div>`;
  }).join("");

  const status = table(
    [w("status"), w("count")],
    [...REPORT_STATUS_GROUPS.map((g) => [e(t(REPORT_STATUS_TEXT[g])), count(report.orders.byStatus[g])]), [e(t(REPORT_STATUS_TEXT.returned)), count(report.orders.returned)]],
    [1],
  );
  const methods = table(
    [w("method"), w("orders"), w("amount"), w("collectedCol"), w("owedCol")],
    report.byMethod.map((m) => [e(t(m.label)), count(m.orders), amount(m.amount), orAmount(m.collected), orAmount(m.owed)]),
    [1, 2, 3, 4],
  );
  const returnsAndFees = table(
    [w("measure"), w("count"), w("amount")],
    [
      [e(w("fullReturns")), count(report.returns.whole), ""],
      [e(w("partReturns")), count(report.returns.partial), ""],
      [e(w("productsRefunded")), "", amount(report.returns.products)],
      [e(w("feesRefunded")), "", orAmount(report.returns.deliveryFees)],
      [e(w("totalRefunded")), "", orAmount(report.returns.refunded)],
      [e(w("feesCharged")), "", orAmount(report.cleany.charged)],
      [e(w("feesBack")), "", orAmount(report.cleany.back)],
    ],
    [1, 2],
  );
  const top = report.products.top.slice(0, 10);
  const products = table(
    [w("product"), ...shopHead, w("qty"), w("sales"), w("returnedQty")],
    top.map((p) => [productCell(p), ...shopCell(p.store), count(p.qty), amount(p.sales), count(p.returnedQty)]),
    [1 + shopHead.length, 2 + shopHead.length, 3 + shopHead.length],
  );
  const fewest = table(
    [w("product"), ...shopHead, w("qty"), w("stock")],
    report.products.fewest.map((p) => [productCell(p), ...shopCell(p.store), count(p.qty), count(p.stock)]),
    [1 + shopHead.length, 2 + shopHead.length],
  );
  const branches = table(
    [w("branch"), ...shopHead, w("placedCount"), w("deliveredCount"), w("cancelledCount"), w("sales"), w("minutes")],
    report.branches.slice(0, 12).map((b) => [
      b.id ? e(pickName(lang, b.nameEn, b.nameAr)) : "—",
      ...shopCell(b.store),
      count(b.placed),
      count(b.delivered),
      count(b.cancelled),
      amount(b.sales),
      b.minutes === null ? "—" : count(b.minutes),
    ]),
    [1, 2, 3, 4, 5].map((i) => i + shopHead.length),
  );
  const drivers = table(
    [w("driver"), w("deliveries"), w("cash"), w("failed"), w("pickups")],
    report.drivers.slice(0, 12).map((d) => [e(pickName(lang, d.name, d.nameAr)), count(d.deliveries), orAmount(d.cash), count(d.failed), count(d.pickups)]),
    [1, 2, 3, 4],
  );
  const employees = table(
    [w("employee"), w("accepted"), w("rejected"), w("markedReady"), w("givenToDriver"), w("returnsDecided"), w("stockChanges")],
    report.employees
      .slice(0, 12)
      .map((u) => [e(pickName(lang, u.name, u.nameAr)), count(u.accepted), count(u.rejected), count(u.ready), count(u.drivers), count(u.returnsDecided), count(u.stockChanges)]),
    [1, 2, 3, 4, 5, 6],
  );
  const pay = report.payments;
  const payments = pay
    ? table(
        [w("cardPayments"), w("count"), w("amount")],
        (
          [
            ["paidByCard", pay.paid],
            ["failedPayments", pay.failed],
            ["notFinished", pay.waiting],
            ["unpaidOrders", pay.unpaidOrders],
            ["refundedToCard", pay.refunded],
            ["refundsWaiting", pay.refundsWaiting],
          ] as const
        ).map(([k, v]) => [e(w(k)), count(v.count), amount(v.amount)]),
        [1, 2],
      )
    : "";
  const cm = report.cardMoney;
  const cardMoney = cm
    ? table(
        [w("cardMoney"), w("count"), w("amount")],
        [
          [e(w("cardSales")), count(cm.sales.count), amount(cm.sales.amount)],
          [e(w("cardReturns")), count(cm.returns.count), amount(cm.returns.amount)],
          [e(w("payouts")), count(cm.payouts.count), amount(cm.payouts.amount)],
          [e(w("payableNow")), "", amount(cm.payableNow)],
          [e(w("comingLater")), cm.nextAt ? `${e(w("nextPayable"))} ${ltr(qatarTime(cm.nextAt).slice(0, 10))}` : "", amount(cm.coming)],
        ],
        [1, 2],
      )
    : "";
  const low = table(
    [w("product"), ...shopHead, w("stock"), w("lowAt")],
    report.lowStock.slice(0, 12).map((p) => [productCell(p), ...shopCell(p.store), count(p.stock), count(p.lowAt)]),
    [1 + shopHead.length, 2 + shopHead.length],
  );
  const shops = report.shops
    ? table(
        [w("shop"), w("placedCount"), w("deliveredCount"), w("sales"), w("refundsPaid"), w("cleanyFee")],
        report.shops.slice(0, 20).map((s) => [e(pickName(lang, s.nameEn, s.nameAr)), count(s.placed), count(s.delivered), amount(s.sales), orAmount(s.refunds), orAmount(s.cleanyFees)]),
        [1, 2, 3, 4, 5],
      )
    : "";
  const notes: Array<[string, Bilingual]> = [
    [w("employees"), report.notes.employees],
    [w("cardPayments"), report.notes.payments],
    [w("cardMoney"), report.notes.cardMoney],
    ...(report.byLine ? [[w("perOrder"), report.notes.byLine] as [string, Bilingual]] : []),
  ];
  const definitions = [...report.definitions.map((d) => [t(d.label), t(d.text)]), ...notes.map(([k, v]) => [k, t(v)])]
    .map(([k, v]) => `<div><dt>${e(k)}</dt><dd>${e(v)}</dd></div>`)
    .join("");
  const dir = lang === "ar" ? "rtl" : "ltr";

  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${e(w("title"))} · ${e(x.shopName)} · ${e(x.period)}</title>
<style>
  @page { size: A4; margin: 13mm 12mm; }
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: "Segoe UI", Tahoma, "Noto Sans", "Noto Sans Arabic", "DejaVu Sans", Arial, sans-serif; color: #1E1914; font-size: 9pt; line-height: 1.45; background: #fff; }
  [dir="rtl"] body, body[dir="rtl"] { line-height: 1.6; }
  header { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; border-bottom: 3px solid #C9A86A; padding-bottom: 7px; margin-bottom: 8px; }
  .brand { font-size: 8pt; letter-spacing: .14em; text-transform: uppercase; color: #80612F; }
  h1 { margin: 2px 0 0; font-size: 16pt; }
  h1 span { display: block; font-size: 11.5pt; color: #5A4F45; font-weight: 600; }
  .meta { text-align: end; font-size: 8pt; color: #5A4F45; }
  .meta p { margin: 0; }
  .filters { margin: 0 0 8px; font-size: 8pt; color: #5A4F45; }
  .filters b { color: #1E1914; font-weight: 600; }
  .cards { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; margin-bottom: 10px; }
  .card { border: 1px solid #E6DDD0; border-radius: 7px; padding: 6px 8px; page-break-inside: avoid; }
  .card.main { background: #F7F2EA; border-color: #E2D3B8; }
  .card p { margin: 0; }
  .card .k { font-size: 7.6pt; color: #5A4F45; font-weight: 600; }
  .card .v { font-size: 11.5pt; font-weight: 700; margin: 1px 0; }
  .card .b { font-size: 7.2pt; color: #7A6E62; }
  .chg { font-weight: 700; color: #5A4F45; }
  .chg.up { color: #1E6B47; }
  .chg.down { color: #A3302A; }
  h2 { font-size: 8.6pt; letter-spacing: .08em; text-transform: uppercase; color: #80612F; margin: 10px 0 4px; }
  [dir="rtl"] h2 { letter-spacing: 0; font-size: 9.4pt; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  section { page-break-inside: avoid; }
  table { width: 100%; border-collapse: collapse; font-size: 8.4pt; }
  th, td { border-bottom: 1px solid #E6DDD0; padding: 3px 5px; text-align: start; vertical-align: top; }
  th { font-weight: 600; color: #5A4F45; background: #F7F2EA; }
  td.n, th.n { text-align: end; white-space: nowrap; }
  .size { color: #7A6E62; }
  .none, .more, .note { color: #7A6E62; font-size: 8pt; margin: 3px 0 0; }
  .defs { page-break-before: auto; margin-top: 12px; border-top: 1px solid #E6DDD0; padding-top: 4px; }
  dl { margin: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 4px 16px; }
  dl div { page-break-inside: avoid; }
  dt { font-weight: 700; font-size: 8.2pt; }
  dd { margin: 0; font-size: 7.8pt; color: #5A4F45; }
</style>
</head>
<body dir="${dir}">
<header>
  <div>
    <div class="brand">Cleany</div>
    <h1>${e(w("title"))}<span>${e(x.shopName)}</span></h1>
  </div>
  <div class="meta">
    <p>${e(w("period"))}: ${ltr(x.period)}</p>
    <p>${e(w("previous"))}: ${ltr(x.previous)}</p>
    <p>${e(w("made"))}: ${e(x.made)}</p>
  </div>
</header>
<p class="filters">${x.filters.map(([k, v]) => `${e(k)}: <b>${e(v)}</b>`).join(" · ")}</p>
<div class="cards">${cards}</div>
${report.byLine ? `<p class="note">${e(t(report.notes.byLine))}</p>` : ""}
<div class="two">
  <section><h2>${e(w("byStatus"))}</h2>${status}</section>
  <section><h2>${e(w("byMethod"))}</h2>${methods}${report.cardNote ? `<p class="note">${e(t(report.cardNote))}</p>` : ""}</section>
</div>
<div class="two">
  <section><h2>${e(w("returnsAndFees"))}</h2>${returnsAndFees}</section>
  <section><h2>${e(w("lowStock"))}</h2>${low}${first(12, report.lowStock.length)}</section>
</div>
<section><h2>${e(w("topProducts"))}</h2>${products}${first(10, report.products.count)}</section>
<section><h2>${e(w("lowProducts"))}</h2>${fewest}</section>
${shops ? `<section><h2>${e(w("shops"))}</h2>${shops}${first(20, report.shops?.length ?? 0)}</section>` : ""}
<section><h2>${e(w("branches"))}</h2>${branches}${first(12, report.branches.length)}</section>
<section><h2>${e(w("drivers"))}</h2>${drivers}${first(12, report.drivers.length)}</section>
<section><h2>${e(w("employees"))}</h2>${employees}${first(12, report.employees.length)}</section>
${payments || cardMoney ? `<div class="two">${payments ? `<section><h2>${e(w("cardPayments"))}</h2>${payments}</section>` : "<div></div>"}${cardMoney ? `<section><h2>${e(w("cardMoney"))}</h2>${cardMoney}</section>` : ""}</div>` : ""}
<section class="defs"><h2>${e(w("definitions"))}</h2><dl>${definitions}</dl></section>
</body>
</html>`;
}
