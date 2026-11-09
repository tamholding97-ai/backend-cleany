import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthScreen } from "@/features/auth/components/auth-screen";
import { ResetPasswordForm } from "@/features/auth/components/reset-password-form";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth.invite" });
  return { title: t("title"), referrer: "no-referrer" };
}

// Opened from the invitation email: /<locale>/accept-invite?token=…
export default async function AcceptInvitePage({ params, searchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { token } = await searchParams;
  const t = await getTranslations("auth.invite");

  return (
    <AuthScreen title={t("title")} subtitle={t("subtitle")}>
      <ResetPasswordForm token={typeof token === "string" ? token : ""} mode="invite" />
    </AuthScreen>
  );
}
