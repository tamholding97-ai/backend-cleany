import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { PageHero, Section } from "@/components/page";
import { PartnerApply } from "@/components/partner/partner-apply";
import { pageOn } from "@/config/site";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "partner" });
  return pageMetadata(locale, "partner", { title: t("title"), description: t("intro") });
}

// Become a partner: how it works, then the application itself (the Companies API, without a login: the email
// confirmed with a code opens it; the login comes with Cleany's approval)
export default async function PartnerPage({ params }) {
  if (!pageOn("partner")) notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("partner");
  const { partner } = await getMessages();
  const steps = t.raw("how.steps");
  return (
    <>
      <PageHero title={t("title")} intro={t("intro")} />
      <Section>
        <h2 className="text-ink mb-8 text-3xl font-extrabold">{t("how.title")}</h2>
        <ol className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <li key={s.title} className="border-line bg-surface rounded-[var(--radius-card)] border p-6">
              <span className="bg-brand mb-4 grid size-9 place-items-center rounded-full font-extrabold text-white">{i + 1}</span>
              <h3 className="text-ink text-lg font-bold">{s.title}</h3>
              <p className="text-muted mt-2">{s.text}</p>
            </li>
          ))}
        </ol>
      </Section>
      <Section className="pt-0">
        {/* Only the partner page's texts go to the browser */}
        <NextIntlClientProvider messages={{ partner }}>
          <PartnerApply />
        </NextIntlClientProvider>
      </Section>
    </>
  );
}
