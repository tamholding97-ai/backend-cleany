import { create, list } from "@/modules/roles/roles.controller";

export const GET = list;
export const POST = create;
export const dynamic = "force-dynamic";
