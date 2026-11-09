import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthScreen } from "@/features/auth/components/auth-screen";
import { ResetPasswordForm } from "@/features/auth/components/reset-password-form";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth.reset" });
  return { title: t("title"), referrer: "no-referrer" };
}

// Opened from the emailed link: /<locale>/reset-password?token=…
// Not GuestOnly: the link works even if this browser is signed in (all sessions end afterwards).
export default async function ResetPasswordPage({ params, searchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { token } = await searchParams;
  const t = await getTranslations("auth.reset");

  return (
    <AuthScreen title={t("title")} subtitle={t("subtitle")}>
      <ResetPasswordForm token={typeof token === "string" ? token : ""} />
    </AuthScreen>
  );
}
