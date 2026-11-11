"use client";

import { useTranslations } from "next-intl";
import { useAuth } from "@/features/auth/auth-provider";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cleanyTeamService, companyTeamService } from "@/services/team.service";
import { ScheduleView } from "./schedule-view";
import { TeamView } from "./team-view";

// The four pages that share TeamView and ScheduleView: Cleany's (Operations) and a partner company's.

export function CleanyTeamPage() {
  const t = useTranslations("team");
  const { can } = useAuth();
  return <TeamView service={cleanyTeamService} useErrors={useErrorMessage} canManage={can("team.manage")} title={t("cleanyTitle")} description={t("cleanyText")} />;
}

export function CleanySchedulePage() {
  const t = useTranslations("team");
  return <ScheduleView service={cleanyTeamService} useErrors={useErrorMessage} title={t("scheduleTitle")} description={t("cleanyScheduleText")} pickCompany />;
}

export function CompanyTeamPage() {
  const t = useTranslations("team");
  return <TeamView service={companyTeamService} useErrors={useCompanyErrorMessage} canManage title={t("companyTitle")} description={t("companyText")} />;
}

export function CompanySchedulePage() {
  const t = useTranslations("team");
  return <ScheduleView service={companyTeamService} useErrors={useCompanyErrorMessage} title={t("scheduleTitle")} description={t("companyScheduleText")} />;
}
