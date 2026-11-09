import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthScreen } from "@/features/auth/components/auth-screen";
import { SignInSwitch } from "@/features/auth/components/sign-in-switch";
import { SignedOutOnly } from "@/features/auth/components/signed-out-only";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth" });
  return { title: t("signIn") };
}

// One sign-in page for Cleany's team and partner companies: /<locale>/login, ?as=company or ?as=team
export default async function LoginPage({ params, searchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { as } = await searchParams;
  const t = await getTranslations("auth");

  return (
    <SignedOutOnly>
      <AuthScreen title={t("title")} subtitle={t("subtitle")}>
        <SignInSwitch initial={as === "team" || as === "company" ? as : undefined} />
      </AuthScreen>
    </SignedOutOnly>
  );
}
