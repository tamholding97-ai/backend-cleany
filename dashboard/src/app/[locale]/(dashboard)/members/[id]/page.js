import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { MemberDetailView } from "@/features/members/components/member-detail-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("members") };
}

export default async function Page({ params }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="members.view">
      <MemberDetailView id={id} />
    </RequirePermission>
  );
}
