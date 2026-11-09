"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { FullScreenSpinner } from "@/components/ui/spinner";
import { companyHomePath, useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { useAuth } from "../auth-provider";

/**
 * The sign-in page: shown only when nobody is signed in here. A Cleany team member goes to the
 * Overview, a company login to its own pages.
 */
export function SignedOutOnly({ children }) {
  const team = useAuth();
  const company = useCompanyAuth();
  const router = useRouter();
  const t = useTranslations("common");

  useEffect(() => {
    if (team.status === "authenticated") router.replace("/dashboard");
    else if (company.status === "authenticated") router.replace(companyHomePath(company.account));
  }, [team.status, company.status, company.account, router]);

  if (team.status !== "unauthenticated" || company.status !== "unauthenticated") return <FullScreenSpinner label={t("loading")} />;
  return children;
}
