import { create, list } from "@/modules/users/users.controller";

export const GET = list;
export const POST = create;
export const dynamic = "force-dynamic";
