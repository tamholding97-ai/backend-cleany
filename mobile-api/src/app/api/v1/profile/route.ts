import { get, remove, update } from "@/modules/profile/profile.controller";

export const GET = get;
export const PATCH = update;
export const DELETE = remove;
export const dynamic = "force-dynamic";
