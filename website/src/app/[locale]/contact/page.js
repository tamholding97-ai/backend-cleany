import { getTranslations, setRequestLocale } from "next-intl/server";
import { InquiryForm, ProfileForm } from "@/components/contact/lead-forms";
import { getContent, textsFor, waLink } from "@/content/get-content";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "leads" });
  return { title: t("metaTitle"), description: t("intro") };
}

// /contact: a message to the team, and the company profile to download (when one is uploaded in the dashboard).
// Both arrive in the dashboard (Website -> Inquiries & leads). The contact details are the published ones.
export default async function ContactPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [content, t] = await Promise.all([getContent(), getTranslations({ locale, namespace: "leads" })]);
  const site = textsFor(content, locale);
  const langs = ["en", "ar"].filter((l) => content.profiles[l]);
  const { phone, email, whatsapp } = content.contact;
  return (
    <section className="page-sec">
      <div className="wrap">
        <div className="contact-grid" style={{ marginBottom: 24 }}>
          <div>
            <span className="eyebrow">{t("eyebrow")}</span>
            <h1 className="h2" style={{ margin: "8px 0 10px" }}>
              {t("title")}
            </h1>
            <p className="lead">{t("intro")}</p>
            <p className="note" style={{ display: "flex", flexWrap: "wrap", gap: "6px 18px" }}>
              <a href={`tel:${phone.replace(/\s/g, "")}`} dir="ltr">
                {phone}
              </a>
              <a href={`mailto:${email}`} dir="ltr">
                {email}
              </a>
              <a href={waLink(whatsapp, site.wa_hello)} target="_blank" rel="noopener">
                WhatsApp
              </a>
              <span>{site.hours}</span>
            </p>
          </div>
        </div>
        <div className={langs.length ? "contact-grid two" : "contact-grid"}>
          <div className="page-card" id="message">
            <h2 className="h3">{t("messageTitle")}</h2>
            <p className="lead">{t("messageText")}</p>
            <InquiryForm />
          </div>
          {langs.length > 0 && (
            <div className="page-card" id="profile">
              <h2 className="h3">{t("profileTitle")}</h2>
              <p className="lead">{t("profileText")}</p>
              <ProfileForm langs={langs} />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
