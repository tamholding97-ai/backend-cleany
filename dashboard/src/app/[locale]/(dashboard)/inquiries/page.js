import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { InquiriesView } from "@/features/website/inquiries-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("inquiries") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="inquiries.manage">
      <Suspense>
        <InquiriesView />
      </Suspense>
    </RequirePermission>
  );
}
