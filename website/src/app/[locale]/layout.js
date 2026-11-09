import { notFound } from "next/navigation";
import Script from "next/script";
import { Nunito_Sans, Tajawal } from "next/font/google";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { Brand } from "@/components/brand";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { WhatsAppButton } from "@/components/whatsapp-button";
import { getDirection, routing } from "@/i18n/routing";
import { SITE_URL } from "@/lib/seo";
import "@/styles/globals.css";

const nunito = Nunito_Sans({ subsets: ["latin"], weight: ["400", "600", "700", "800"], variable: "--font-nunito", display: "swap" });
const tajawal = Tajawal({ subsets: ["arabic"], weight: ["400", "500", "700", "800"], variable: "--font-tajawal", display: "swap" });
const GA_ID = process.env.NEXT_PUBLIC_GA_ID;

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
  const brand = <Brand />;
  const { nav } = await getMessages();

  return (
    <html lang={locale} dir={getDirection(locale)} className={`${nunito.variable} ${tajawal.variable}`}>
      <body>
        {/* Links need the locale in the browser too; of the texts only the menu's are sent there (the
            header's phone menu), the contact form adds its own */}
        <NextIntlClientProvider locale={locale} messages={{ nav }}>
          <Header brand={brand} />
          <main id="main">{children}</main>
          <Footer brand={<Brand inverted />} />
          <WhatsAppButton />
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
