import { LegalPage, legalMetadata } from "@/components/legal-page";

export const generateMetadata = legalMetadata("terms");

export default function TermsPage({ params }) {
  return <LegalPage params={params} kind="terms" />;
}
