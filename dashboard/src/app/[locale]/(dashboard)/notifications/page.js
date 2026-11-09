import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { NotificationsView } from "@/features/notifications/components/notifications-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("notifications") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="notifications.send">
      {/* Reads ?segment= from the address (Members' "Message them") */}
      <Suspense>
        <NotificationsView />
      </Suspense>
    </RequirePermission>
  );
}
