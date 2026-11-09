"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { FullScreenSpinner } from "@/components/ui/spinner";
import { homePath, useAuth } from "../auth-provider";

export function AuthGuard({ children }) {
  const { status } = useAuth();
  const router = useRouter();
  const t = useTranslations("common");

  useEffect(() => {
    if (status === "unauthenticated") router.replace("/login");
  }, [status, router]);

  if (status !== "authenticated") return <FullScreenSpinner label={t("loading")} />;
  return children;
}

export function GuestOnly({ children }) {
  const { status, account } = useAuth();
  const router = useRouter();
  const t = useTranslations("common");

  useEffect(() => {
    if (status === "authenticated") router.replace(homePath(account));
  }, [status, account, router]);

  if (status !== "unauthenticated") return <FullScreenSpinner label={t("loading")} />;
  return children;
}
