import { notFound } from "next/navigation";
import Script from "next/script";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { Consent } from "@/components/site/consent";
import { Effects } from "@/components/site/effects";
import { WhatsApp } from "@/components/site/icons";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { Water } from "@/components/site/water";
import { getContent, textsFor, waLink } from "@/content/get-content";
import { getDirection, routing } from "@/i18n/routing";
import { SITE_URL } from "@/lib/seo";
import "@/styles/globals.css";
import "@/styles/site.css";

const GA_ID = process.env.NEXT_PUBLIC_GA_ID;

// The fonts of the design: loaded by the browser from Google Fonts (nothing is downloaded at build time)
const FONTS =
  "https://fonts.googleapis.com/css2?family=Alexandria:wght@500;600;700;800&family=Bricolage+Grotesque:opsz,wght@12..96,400..800&family=IBM+Plex+Sans+Arabic:wght@400;500;600&family=Instrument+Sans:wght@400..700&display=swap";

// Every page is built ahead of time in each language (fast, and nothing to run per visit)
export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: t("title"), template: `%s · ${t("title")}` },
    description: t("description"),
  };
}

export default async function LocaleLayout({ children, params }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const [content, messages, s] = await Promise.all([getContent(), getMessages(), getTranslations({ locale, namespace: "site" })]);
  const t = textsFor(content, locale);
  const extraLinks = [
    { href: "/contact", label: s("contact_link") },
    ...(content.profiles.en || content.profiles.ar ? [{ href: "/contact#profile", label: s("profile_link") }] : []),
    { href: "/book/track", label: s("track_link") },
    { href: "/partner", label: s("partner_link") },
    { href: "/privacy", label: s("privacy") },
    { href: "/terms", label: s("terms") },
  ];

  return (
    <html lang={locale} dir={getDirection(locale)}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href={FONTS} />
      </head>
      <body>
        <NextIntlClientProvider locale={locale} messages={{ nav: messages.nav, book: messages.book, track: messages.track, partner: messages.partner, leads: messages.leads, consent: messages.consent }}>
          <Water />
          <SiteHeader t={t} phone={content.contact.phone} social={content.social} />
          <main id="main">{children}</main>
          <SiteFooter t={t} contact={content.contact} social={content.social} locale={locale} extraLinks={extraLinks} cookieLabel={s("cookies")} />
          <a className="fab" href={waLink(content.contact.whatsapp, t.wa_hello)} target="_blank" rel="noopener" aria-label={t.fab}>
            <WhatsApp />
          </a>
          <Effects />
          <Consent />
        </NextIntlClientProvider>
        {GA_ID && (
          <>
            <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
            <Script id="ga" strategy="afterInteractive">
              {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${GA_ID}');`}
            </Script>
          </>
        )}
      </body>
    </html>
  );
}
