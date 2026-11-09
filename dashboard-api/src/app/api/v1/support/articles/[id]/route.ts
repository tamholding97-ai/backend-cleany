import { deleteArticle, updateArticle } from "@/modules/support/support.controller";

export const PATCH = updateArticle;
export const DELETE = deleteArticle;
export const dynamic = "force-dynamic";
