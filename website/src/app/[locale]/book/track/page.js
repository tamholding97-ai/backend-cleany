import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { TrackBooking } from "@/components/book/track-booking";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "track" });
  return { title: t("metaTitle"), robots: { index: false } };
}

// /book/track?id=&token=: a booking by its private link (no account)
export default async function TrackPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <section className="page-sec">
      <div className="wrap">
        {/* The address's ?… is read in the browser (the page itself is built ahead of time) */}
        <Suspense fallback={<div className="page-card" />}>
          <TrackBooking />
        </Suspense>
      </div>
    </section>
  );
}
