import { LegalPage, legalMetadata } from "@/components/legal-page";

export const generateMetadata = legalMetadata("privacy");

export default function PrivacyPage({ params }) {
  return <LegalPage params={params} kind="privacy" />;
}
