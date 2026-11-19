import { AppError } from "@/lib/errors";
import { publicRoute } from "@/middleware/route";

// Any /api path without a route: the standard envelope with HTTP 404, not an HTML page
const notFound = publicRoute(async () => {
  throw new AppError("ROUTE_NOT_FOUND", "No such endpoint");
});

export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
