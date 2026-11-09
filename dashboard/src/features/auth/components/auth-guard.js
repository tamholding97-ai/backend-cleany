"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";
import { FullScreenSpinner } from "@/components/ui/spinner";
import { TEAM_SIGN_IN, useAuth } from "../auth-provider";

// While Settings require two-step verification and this admin hasn't set it up, only this page opens
const SETUP_PAGE = "/account/security";

export function AuthGuard({ children }) {
  const { status, user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const t = useTranslations("common");
  const mustSetUp = status === "authenticated" && user?.twoFactorSetupRequired && pathname !== SETUP_PAGE;

  useEffect(() => {
    if (status === "unauthenticated") router.replace(TEAM_SIGN_IN);
    else if (mustSetUp) router.replace(SETUP_PAGE);
  }, [status, mustSetUp, router]);

  if (status !== "authenticated" || mustSetUp) return <FullScreenSpinner label={t("loading")} />;
  return children;
}

export function GuestOnly({ children }) {
  const { status } = useAuth();
  const router = useRouter();
  const t = useTranslations("common");

  useEffect(() => {
    if (status === "authenticated") router.replace("/dashboard");
  }, [status, router]);

  if (status !== "unauthenticated") return <FullScreenSpinner label={t("loading")} />;
  return children;
}
