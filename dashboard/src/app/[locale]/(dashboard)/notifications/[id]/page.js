import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { BroadcastDetail } from "@/features/notifications/components/broadcast-detail";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "notificationsPage.detail" });
  return { title: t("pageTitle") };
}

export default async function Page({ params }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "notificationsPage.detail" });
  return (
    <RequirePermission permission="notifications.send">
      <PageHeader title={t("pageTitle")} />
      <BroadcastDetail id={id} />
    </RequirePermission>
  );
}
