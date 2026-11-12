import { NextResponse, type NextRequest } from "next/server";

// Runs before every /api request: CORS for the dashboard origin(s) and secure headers (see the root README).

const allowedOrigins = (process.env.CORS_ORIGINS ?? "http://localhost:3030")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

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
// Swagger UI (/api/docs) loads its files from jsDelivr
const DOCS_CSP = [
  "default-src 'none'",
  "script-src 'self' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "img-src 'self' data: https://cdn.jsdelivr.net",
  "font-src https://cdn.jsdelivr.net",
  "connect-src 'self'",
  "frame-ancestors 'none'",
].join("; ");

function withHeaders(res: NextResponse, origin: string | null, path: string) {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) res.headers.set(key, value);
  res.headers.set("Content-Security-Policy", path.startsWith("/api/docs") ? DOCS_CSP : path.endsWith("/receipt") ? RECEIPT_CSP : API_CSP);
  if (process.env.NODE_ENV === "production") {
    res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  if (origin && allowedOrigins.includes(origin)) {
    res.headers.set("Access-Control-Allow-Origin", origin);
    res.headers.set("Vary", "Origin");
    res.headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept-Language");
    res.headers.set("Access-Control-Max-Age", "600");
  }
  return res;
}

export function middleware(req: NextRequest) {
  const origin = req.headers.get("origin");
  const path = req.nextUrl.pathname;
  if (req.method === "OPTIONS") return withHeaders(new NextResponse(null, { status: 204 }), origin, path);
  return withHeaders(NextResponse.next(), origin, path);
}

export const config = { matcher: "/api/:path*" };
