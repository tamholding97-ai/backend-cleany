import { notFound } from "next/navigation";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { Clock, Mail, MapPin, Navigation, Phone } from "lucide-react";
import { ContactForm } from "@/components/contact-form";
import { WhatsAppIcon } from "@/components/icons";
import { PageHero, Section } from "@/components/page";
import { CONTACT, FEATURES, pageOn } from "@/config/site";
import { directionsUrl, mapEmbedUrl, telHref, whatsappUrl } from "@/lib/links";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "contact" });
  return pageMetadata(locale, "contact", { title: t("title"), description: t("intro") });
}

function Item({ icon: Icon, label, children }) {
  return (
    <li className="flex items-start gap-3">
      <span className="bg-brand-soft text-brand-strong grid size-10 shrink-0 place-items-center rounded-full">
        <Icon className="size-5" aria-hidden />
      </span>
      <div>
        <p className="text-muted text-sm">{label}</p>
        <div className="text-ink font-semibold">{children}</div>
      </div>
    </li>
  );
}

export default async function ContactPage({ params }) {
  if (!pageOn("contact")) notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("contact");
  const { contact } = await getMessages();
  const whatsapp = FEATURES.whatsapp && CONTACT.whatsapp;
  return (
    <>
      <PageHero title={t("title")} intro={t("intro")} />
      <Section className="grid gap-10 lg:grid-cols-[1fr_1.2fr]">
        <div className="flex flex-col gap-6">
          <ul className="flex flex-col gap-5">
            {CONTACT.email && (
              <Item icon={Mail} label={t("labels.email")}>
                <a href={`mailto:${CONTACT.email}`} className="hover:text-brand" dir="ltr">
                  {CONTACT.email}
                </a>
              </Item>
            )}
            {CONTACT.phone && (
              <Item icon={Phone} label={t("labels.phone")}>
                <a href={telHref(CONTACT.phone)} className="hover:text-brand" dir="ltr">
                  {CONTACT.phone}
                </a>
              </Item>
            )}
            <Item icon={MapPin} label={t("labels.address")}>
              {t("address")}
            </Item>
            <Item icon={Clock} label={t("labels.hours")}>
              {t("hours")}
            </Item>
          </ul>
          {whatsapp && (
            <a
              href={whatsappUrl(t("whatsappText"))}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-whatsapp inline-flex items-center justify-center gap-2 self-start rounded-full px-6 py-3 font-bold text-white hover:brightness-95"
            >
              <WhatsAppIcon className="size-5" />
              {t("chat")}
            </a>
          )}
          {FEATURES.map && CONTACT.mapQuery && (
            <div className="border-line overflow-hidden rounded-[var(--radius-card)] border">
              <iframe
                title={t("mapTitle")}
                src={mapEmbedUrl(locale)}
                className="block h-72 w-full"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                allowFullScreen
              />
              <a href={directionsUrl()} target="_blank" rel="noopener noreferrer" className="bg-surface text-brand flex items-center gap-2 px-4 py-3 font-bold hover:underline">
                <Navigation className="size-4" aria-hidden />
                {t("directions")}
              </a>
            </div>
          )}
        </div>
        {FEATURES.contactForm && (
          <div className="border-line bg-surface rounded-[var(--radius-card)] border p-6 sm:p-8">
            <h2 className="text-ink mb-5 text-2xl font-extrabold">{t("form.title")}</h2>
            <ContactForm texts={contact.form} locale={locale} />
          </div>
        )}
      </Section>
    </>
  );
}
