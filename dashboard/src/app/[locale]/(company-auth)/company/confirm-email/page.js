import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthScreen } from "@/features/auth/components/auth-screen";
import { ConfirmEmailForm } from "@/features/company-auth/components/confirm-email-form";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.auth.confirmEmail" });
  return { title: t("title"), referrer: "no-referrer" };
}

// Opened from the link Cleany's team had sent to a company's new contact email: /<locale>/company/confirm-email?token=…
export default async function Page({ params, searchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { token } = await searchParams;
  const t = await getTranslations("company.auth.confirmEmail");
  return (
    <AuthScreen title={t("title")} subtitle={t("subtitle")}>
      <ConfirmEmailForm token={typeof token === "string" ? token : ""} />
    </AuthScreen>
  );
}
