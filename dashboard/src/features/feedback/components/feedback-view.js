"use client";

import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/page-header";
import { AppFeedbackTab } from "./app-feedback-tab";

/** Feedback: one-way feedback from the app (an issue, an idea, general), read and marked reviewed. */
export function FeedbackView() {
  const t = useTranslations("feedback");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <AppFeedbackTab />
    </>
  );
}
