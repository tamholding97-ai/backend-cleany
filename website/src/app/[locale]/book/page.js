import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { BookingForm } from "@/components/book/booking-form";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "book" });
  return { title: t("metaTitle") };
}

// /book?category=&service=: the booking form, opened on a service from the home page's "Book" buttons
export default async function BookPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <section className="page-sec">
      <div className="wrap">
        {/* The address's ?… is read in the browser (the page itself is built ahead of time) */}
        <Suspense fallback={<div className="page-card" />}>
          <BookingForm />
        </Suspense>
      </div>
    </section>
  );
}
