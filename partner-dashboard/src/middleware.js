import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

export default createMiddleware(routing);

export const config = {
  // The dashboard's own address (basePath) and everything under it except API routes, Next internals
  // and static files. With a basePath, the root has to be listed on its own.
  matcher: ["/", "/((?!api|_next|_vercel|.*\\..*).*)"],
};
