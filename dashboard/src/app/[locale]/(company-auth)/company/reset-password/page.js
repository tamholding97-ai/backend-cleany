import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthScreen } from "@/features/auth/components/auth-screen";
import { CompanyResetPasswordForm } from "@/features/company-auth/components/company-reset-password-form";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "company.auth.reset" });
  return { title: t("title"), referrer: "no-referrer" };
}

// Opened from the emailed link: /<locale>/company/reset-password?token=…
// Not guest-only: the link works even if this browser is signed in (all sessions end afterwards).
export default async function Page({ params, searchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { token } = await searchParams;
  const t = await getTranslations("company.auth.reset");

  return (
    <AuthScreen title={t("title")} subtitle={t("subtitle")}>
      <CompanyResetPasswordForm token={typeof token === "string" ? token : ""} />
    </AuthScreen>
  );
}
