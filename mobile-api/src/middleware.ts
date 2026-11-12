import { NextResponse, type NextRequest } from "next/server";

// Runs before every /api request: secure headers (root README §16), and CORS for the app's web
// version (a browser only lets a page call the API when the API allows the page's address). Allowed
// addresses: CORS_ORIGINS, comma-separated (e.g. https://app.example.com); never "*", since the app
// sends a bearer token. The phone apps aren't browsers and don't need it. The Swagger UI page gets a
// CSP that lets it load its assets.

const allowedOrigins = (process.env.CORS_ORIGINS ?? "")
  .split(",")
  .map((o) => o.trim().replace(/\/$/, ""))
  .filter(Boolean);

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Accept-Language, X-App-Version, X-Device-Id, X-Platform, X-Locale",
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
// The printable receipt (GET /bookings/:id/receipt?format=html): its own styles, no scripts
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
