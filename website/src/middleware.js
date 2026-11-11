import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

const intl = createMiddleware(routing);

// Behind nginx the app listens on 127.0.0.1, and Next.js builds the language redirect (/ → /en) from that address,
// not the visitor's domain: a redirect to localhost goes to the domain the visitor used (nginx's X-Forwarded-Host).
export default function middleware(request) {
  const response = intl(request);
  const location = response.headers.get("location");
  const host = request.headers.get("x-forwarded-host");
  if (location && host) {
    const url = new URL(location, request.url);
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
      const proto = request.headers.get("x-forwarded-proto") || "https";
      response.headers.set("location", `${proto}://${host}${url.pathname}${url.search}${url.hash}`);
    }
  }
  return response;
}

export const config = {
  // Everything except API routes, Next internals and static files
  matcher: ["/((?!api|_next|_vercel|.*\..*).*)"],
};
