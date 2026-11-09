"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { FullScreenSpinner } from "@/components/ui/spinner";
import { COMPANY_SIGN_IN, companyHomePath, useCompanyAuth } from "../company-auth-provider";

/** The company area (/company/…): only for a signed-in company login */
export function CompanyAuthGuard({ children }) {
  const { status } = useCompanyAuth();
  const router = useRouter();
  const t = useTranslations("common");

  useEffect(() => {
    if (status === "unauthenticated") router.replace(COMPANY_SIGN_IN);
  }, [status, router]);

  if (status !== "authenticated") return <FullScreenSpinner label={t("loading")} />;
  return children;
}

/** Company sign-up and forgot password: a signed-in company goes to its own pages instead */
export function CompanyGuestOnly({ children }) {
  const { status, account } = useCompanyAuth();
  const router = useRouter();
  const t = useTranslations("common");

  useEffect(() => {
    if (status === "authenticated") router.replace(companyHomePath(account));
  }, [status, account, router]);

  if (status !== "unauthenticated") return <FullScreenSpinner label={t("loading")} />;
  return children;
}
