import { AppError } from "@/lib/errors";
import { publicRoute } from "@/middleware/route";

// Any /api path without a route: the standard envelope (GET 200 / others 400), not an HTML 404 page
const notFound = publicRoute(
  async () => {
    throw new AppError("ROUTE_NOT_FOUND", "No such endpoint");
  },
  { skipVersionCheck: true },
);

export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
