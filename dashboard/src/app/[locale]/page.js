import { cookies } from "next/headers";
import { redirect } from "@/i18n/navigation";

// The dashboard's address: Cleany's team to its Overview, a partner company to its own pages, anyone
// else to the sign-in page (the sign-in cookies: lib/token.js and lib/company-token.js).
export default async function LocaleIndex({ params }) {
  const { locale } = await params;
  const jar = await cookies();
  if (jar.has("cleany_admin_token")) redirect({ href: "/dashboard", locale });
  if (jar.has("cleany_company_token")) redirect({ href: "/company", locale });
  redirect({ href: "/login", locale });
}
