import { remove, update } from "@/modules/roles/roles.controller";

export const PATCH = update;
export const DELETE = remove;
export const dynamic = "force-dynamic";
