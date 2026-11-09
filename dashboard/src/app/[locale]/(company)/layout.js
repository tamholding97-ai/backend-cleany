import { CompanyAppShell } from "@/components/company-layout/company-app-shell";
import { CompanyAuthGuard } from "@/features/company-auth/components/company-auth-guard";

// A partner company's pages (/company/…): its own sign-in, menu and top bar
export default function CompanyLayout({ children }) {
  return (
    <CompanyAuthGuard>
      <CompanyAppShell>{children}</CompanyAppShell>
    </CompanyAuthGuard>
  );
}
