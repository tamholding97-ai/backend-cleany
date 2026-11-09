import { fail } from "@/lib/response";

// Any /api path without a route still answers in the standard envelope (not an HTML 404 page).
const notFound = () => fail("ROUTE_NOT_FOUND", "No such endpoint");

export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
