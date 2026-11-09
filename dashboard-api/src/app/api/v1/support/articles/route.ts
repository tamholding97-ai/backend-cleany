import { createArticle, listArticles } from "@/modules/support/support.controller";

export const GET = listArticles;
export const POST = createArticle;
export const dynamic = "force-dynamic";
