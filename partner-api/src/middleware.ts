import { NextResponse, type NextRequest } from "next/server";

// Runs before every /api request: secure headers, and CORS for the dashboard and the website's partner page (a
// browser only lets a page call the API when the API allows the page's address). Allowed addresses: CORS_ORIGINS,
// comma-separated (e.g. https://admin.cleany.qa), and WEBSITE_URL; never "*", since the pages send a bearer token. The Team
// app isn't a browser and doesn't need it. The Swagger UI page gets a CSP that lets it load its assets.

// The website's partner page calls the API too (WEBSITE_URL; in development http://localhost:3031 when it isn't set)
const website = process.env.WEBSITE_URL || (process.env.NODE_ENV === "production" ? "" : "http://localhost:3031");
const allowedOrigins = [...(process.env.CORS_ORIGINS ?? "").split(","), website]
  .map((o) => o.trim().replace(/\/$/, ""))
  .filter(Boolean);

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Accept-Language, X-App-Version, X-Device-Id, X-Platform, X-Locale, X-Client",
  "Access-Control-Max-Age": "86400",
  // The app's web version reads the server's time from Date (a browser hides other response headers)
  "Access-Control-Expose-Headers": "Date",
};

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-site",
  "Cache-Control": "no-store",
};
const API_CSP = "default-src 'none'; frame-ancestors 'none'";
// Printable receipts (…/receipt): their own styles, no scripts
const RECEIPT_CSP = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'";
const DOCS_CSP = [
  "default-src 'none'",
  "script-src 'self' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "img-src 'self' data: https://cdn.jsdelivr.net",
  "font-src https://cdn.jsdelivr.net",
  "connect-src 'self'",
  "frame-ancestors 'none'",
].join("; ");

export function middleware(req: NextRequest) {
  // The browser's "may this page call you?" check, before the real request: answered here
  const res = req.method === "OPTIONS" ? new NextResponse(null, { status: 204 }) : NextResponse.next();
  const origin = req.headers.get("origin");
  res.headers.set("Vary", "Origin");
  if (origin && allowedOrigins.includes(origin)) {
    res.headers.set("Access-Control-Allow-Origin", origin);
    for (const [key, value] of Object.entries(CORS_HEADERS)) res.headers.set(key, value);
  }
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) res.headers.set(key, value);
  const path = req.nextUrl.pathname;
  res.headers.set("Content-Security-Policy", path.startsWith("/api/docs") ? DOCS_CSP : path.endsWith("/receipt") ? RECEIPT_CSP : API_CSP);
  if (process.env.NODE_ENV === "production") {
    res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  return res;
}

export const config = { matcher: "/api/:path*" };
