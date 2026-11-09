import { redirect } from "@/i18n/navigation";

export default async function LocaleIndex({ params }) {
  const { locale } = await params;
  redirect({ href: "/dashboard", locale });
}
