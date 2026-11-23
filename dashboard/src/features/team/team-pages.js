"use client";

import { useTranslations } from "next-intl";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cleanyTeamService, companyTeamService } from "@/services/team.service";
import { ScheduleView } from "./schedule-view";
import { MemberPage, TeamView } from "./team-view";

// The pages that share TeamView and ScheduleView: the company dashboard's (partners and Cleany's own company), and
// the main dashboard's Schedule, an overview of every company's team (read only).

export function CleanySchedulePage() {
  const t = useTranslations("team");
  return <ScheduleView service={cleanyTeamService} useErrors={useErrorMessage} title={t("scheduleTitle")} description={t("cleanyScheduleText")} pickCompany />;
}

// Mart step 5: a role without the team's changes (a branch manager, an orders login) sees the team, and its drivers' details
export function CompanyTeamPage() {
  const t = useTranslations("team");
  const { allows } = useCompanyAuth();
  return <TeamView service={companyTeamService} useErrors={useCompanyErrorMessage} canManage={allows("teamEdit")} title={t("companyTitle")} description={t("companyText")} basePath="/company/team" />;
}

export function CompanySchedulePage() {
  const t = useTranslations("team");
  return <ScheduleView service={companyTeamService} useErrors={useCompanyErrorMessage} title={t("scheduleTitle")} description={t("companyScheduleText")} />;
}

export function CompanyMemberPage({ id }) {
  const t = useTranslations("team");
  const { allows } = useCompanyAuth();
  return <MemberPage service={companyTeamService} useErrors={useCompanyErrorMessage} canManage={allows("teamEdit")} id={id} basePath="/company/team" listLabel={t("companyTitle")} />;
}

export { WorkHoursView as CompanyWorkHoursPage } from "./work-hours-view";
