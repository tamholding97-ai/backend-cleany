import { env } from "@/config/env";
import { openApiSpec } from "@/docs/openapi";
import { fail } from "@/lib/response";

// GET /api/openapi.json - the OpenAPI 3 spec (for Swagger UI, Postman, code generators)
export function GET() {
  if (!env().API_DOCS) return fail("NOT_FOUND", "Not found");
  return Response.json(openApiSpec);
}
export const dynamic = "force-dynamic";
