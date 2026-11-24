import { NextResponse } from "next/server";
import { findBrowser, pdfHeaders, PdfUnavailableError } from "@cleany/server/agreement-pdf";
import { companyStores } from "@cleany/server/shop";
import { shopReportFile } from "@cleany/server/shop-report-files";
import { buildShopReport, shopReportFileQuery, shopReportOrders, shopReportOrdersQuery, shopReportQuery, type ShopReportScope } from "@cleany/server/shop-reports";
import { xlsxHeaders } from "@cleany/server/xlsx";
import { env } from "@/config/env";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";

// Shop -> Reports (Cleany Mart, delivery 7, part 3): the company's shops over a period, against the one before, with
// filters (a shop, a branch, a payment method, a driver), every order, and the downloads (Excel: everything; PDF: the
// summary). The owner, the managers and accounts (the "reports" area). The numbers: packages/server/src/shop-reports.ts.

const shopOnly = { shopOnly: true } as const;

/** The company's shops (Cleany's own company: its shop) */
async function scopeOf(companyId: string): Promise<ShopReportScope> {
  return { stores: (await companyStores(db, companyId)).map((s) => s.key) };
}

// GET /api/v1/shop/reports?from&to&store&branch&method&driver&product&category&employee -> the report
export const reportRoute = route(async ({ req, user }) => {
  const q = parseQuery(req, shopReportQuery);
  return ok(await buildShopReport(db, q, await scopeOf(user.companyId)));
}, shopOnly);

// GET /api/v1/shop/reports/orders?from&to&store&branch&method&driver&status&page&pageSize -> the orders placed or
// delivered in the period, newest first: { orders, total, page, pageSize, pages }
export const ordersRoute = route(
  async ({ req, user }) => {
    const q = parseQuery(req, shopReportOrdersQuery);
    const r = await shopReportOrders(db, q, await scopeOf(user.companyId), q.pageSize, (q.page - 1) * q.pageSize);
    return ok({ orders: r.items, total: r.total, page: q.page, pageSize: q.pageSize, pages: Math.max(1, Math.ceil(r.total / q.pageSize)) });
  },
  { ...shopOnly, empty: { orders: [], total: 0, page: 1, pageSize: 20, pages: 1 } },
);

// GET /api/v1/shop/reports/file?format=xlsx|pdf&lang&from&to&store&branch&method&driver -> the file (the login's
// language unless `lang`)
export const fileRoute = route(async ({ req, user, locale }) => {
  const q = parseQuery(req, shopReportFileQuery);
  const scope = await scopeOf(user.companyId);
  const file = await printed(() => shopReportFile(db, { ...q, lang: q.lang ?? locale }, scope, { browser: findBrowser(env().PDF_BROWSER) }));
  const headers = file.format === "pdf" ? pdfHeaders(file.filename, file.body.length) : xlsxHeaders(file.filename, file.body.length);
  return new NextResponse(new Uint8Array(file.body), { headers });
}, shopOnly);

/** PDF_UNAVAILABLE when the server can't print the PDF */
async function printed<T>(make: () => Promise<T>): Promise<T> {
  try {
    return await make();
  } catch (error) {
    if (error instanceof PdfUnavailableError) {
      console.error("[partner-api] shop report PDF:", error.message);
      throw new AppError("PDF_UNAVAILABLE", "The PDF can't be made right now. Try again in a few minutes.");
    }
    throw error;
  }
}
