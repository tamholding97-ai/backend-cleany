import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthScreen } from "@/features/auth/components/auth-screen";
import { AcceptInviteForm } from "@/features/company-auth/components/accept-invite-form";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.auth.invite" });
  return { title: t("title"), referrer: "no-referrer" };
}

// Opened from the emailed invitation: /<locale>/company/accept-invite?token=…
export default async function Page({ params, searchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { token } = await searchParams;
  const t = await getTranslations("company.auth.invite");
  return (
    <AuthScreen title={t("title")} subtitle={t("subtitle")}>
      <AcceptInviteForm token={typeof token === "string" ? token : ""} />
    </AuthScreen>
  );
}
