import { NextResponse } from "next/server";
import { findBrowser, pdfHeaders, PdfUnavailableError } from "@cleany/server/agreement-pdf";
import { shopReportFile } from "@cleany/server/shop-report-files";
import { buildShopReport, shopReportFileQuery, shopReportOrders, shopReportOrdersQuery, shopReportQuery } from "@cleany/server/shop-reports";
import { xlsxHeaders } from "@cleany/server/xlsx";
import { env } from "@/config/env";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";

// Cleany Shop -> Shop reports (reports.view; Cleany Mart, delivery 7, part 3): every shop together or one, over a
// period against the one before, with the same filters and numbers as a shop's own Reports page (the Companies API),
// and a table comparing the shops. The numbers: packages/server/src/shop-reports.ts.

const EVERY_SHOP = { stores: null };
const viewing = { permission: "reports.view" };

// GET /api/v1/shop/reports?from&to&store&branch&method&driver&product&category&employee -> the report (`shops`: each shop, without `store`)
export const reportRoute = route(async ({ req }) => {
  const q = parseQuery(req, shopReportQuery);
  return ok(await buildShopReport(db, q, EVERY_SHOP, { shops: !q.store }));
}, viewing);

// GET /api/v1/shop/reports/orders?…&status&page&pageSize -> { orders, total, page, pageSize, pages }
export const ordersRoute = route(async ({ req }) => {
  const q = parseQuery(req, shopReportOrdersQuery);
  const r = await shopReportOrders(db, q, EVERY_SHOP, q.pageSize, (q.page - 1) * q.pageSize);
  return ok({ orders: r.items, total: r.total, page: q.page, pageSize: q.pageSize, pages: Math.max(1, Math.ceil(r.total / q.pageSize)) });
}, viewing);

// GET /api/v1/shop/reports/file?format=xlsx|pdf&lang&… -> the file (Excel: everything; PDF: the summary)
export const fileRoute = route(async ({ req, locale }) => {
  const q = parseQuery(req, shopReportFileQuery);
  let file;
  try {
    file = await shopReportFile(db, { ...q, lang: q.lang ?? locale }, EVERY_SHOP, { shops: !q.store, browser: findBrowser(env().PDF_BROWSER) });
  } catch (error) {
    if (!(error instanceof PdfUnavailableError)) throw error;
    console.error("[dashboard-api] shop report PDF:", error.message);
    throw new AppError("PDF_UNAVAILABLE", "The PDF can't be made right now. Try again in a few minutes.");
  }
  const headers = file.format === "pdf" ? pdfHeaders(file.filename, file.body.length) : xlsxHeaders(file.filename, file.body.length);
  return new NextResponse(new Uint8Array(file.body), { headers });
}, viewing);
