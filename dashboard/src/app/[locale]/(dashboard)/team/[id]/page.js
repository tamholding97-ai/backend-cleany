import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { CleanyMemberPage } from "@/features/team/team-pages";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "team" });
  return { title: t("cleanyTitle") };
}

// A member of Cleany's team (/team/:id), or a new one (/team/new)
export default async function Page({ params }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="team.view">
      <CleanyMemberPage id={id} />
    </RequirePermission>
  );
}
