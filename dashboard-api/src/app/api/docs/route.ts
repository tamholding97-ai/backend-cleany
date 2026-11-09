import { env } from "@/config/env";
import { fail } from "@/lib/response";
import { APP_NAME } from "@/config/brand";

// GET /api/docs - Swagger UI for the Dashboard API. Off in production unless API_DOCS=on.
const SWAGGER = "https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14";

const PAGE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${APP_NAME.en} Dashboard API</title>
  <link rel="stylesheet" href="${SWAGGER}/swagger-ui.css">
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="${SWAGGER}/swagger-ui-bundle.js"></script>
  <script src="/api/docs/init.js"></script>
</body>
</html>`;

export function GET() {
  if (!env().API_DOCS) return fail("NOT_FOUND", "Not found");
  return new Response(PAGE, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
export const dynamic = "force-dynamic";
