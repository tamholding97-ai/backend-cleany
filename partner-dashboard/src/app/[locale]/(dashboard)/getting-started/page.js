import { getTranslations, setRequestLocale } from "next-intl/server";
import { GettingStartedView } from "@/features/company/components/getting-started-view";
import { RequirePermission } from "@/features/auth/components/require-permission";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("gettingStarted") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission>
      <GettingStartedView />
    </RequirePermission>
  );
}
