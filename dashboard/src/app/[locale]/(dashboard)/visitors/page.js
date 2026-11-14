import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { VisitorsView } from "@/features/website/visitors-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("visitors") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="visitors.view">
      <Suspense>
        <VisitorsView />
      </Suspense>
    </RequirePermission>
  );
}
