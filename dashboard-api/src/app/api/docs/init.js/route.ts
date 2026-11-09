import { env } from "@/config/env";
import { fail } from "@/lib/response";

// Starts Swagger UI (a separate file so the docs page's CSP needs no inline scripts)
const SCRIPT = `window.ui = SwaggerUIBundle({
  url: "/api/openapi.json",
  dom_id: "#swagger-ui",
  deepLinking: true,
  persistAuthorization: true,
  tryItOutEnabled: true,
  displayRequestDuration: true,
});`;

export function GET() {
  if (!env().API_DOCS) return fail("NOT_FOUND", "Not found");
  return new Response(SCRIPT, {
    headers: { "Content-Type": "text/javascript; charset=utf-8" },
  });
}
export const dynamic = "force-dynamic";
