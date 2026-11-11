import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

const intl = createMiddleware(routing);

// Behind nginx the app listens on 127.0.0.1, and Next.js builds the language redirect (/ → /en) from that address,
// not the visitor's domain: a redirect to localhost is made relative, so it stays on the domain the visitor used.
export default function middleware(request) {
  const response = intl(request);
  const location = response.headers.get("location");
  if (location) {
    const url = new URL(location, request.url);
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") response.headers.set("location", `${url.pathname}${url.search}${url.hash}`);
  }
  return response;
}

export const config = {
  // Everything except API routes, Next internals and static files
  matcher: ["/((?!api|_next|_vercel|.*\..*).*)"],
};
