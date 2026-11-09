import { useTranslations } from "next-intl";
import { Mail, MapPin, Phone } from "lucide-react";
import { COMPANY, CONTACT, FEATURES, SOCIAL } from "@/config/site";
import { Link } from "@/i18n/navigation";
import { hrefOf, LEGAL, MENU, telHref } from "@/lib/links";
import { SOCIAL_ICONS, SOCIAL_NAMES } from "./icons";

export function Footer({ brand }) {
  const t = useTranslations();
  const social = FEATURES.socialLinks ? Object.entries(SOCIAL).filter(([, url]) => url) : [];
  return (
    <footer className="bg-ink mt-20 text-white/80">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div className="flex flex-col gap-4">
          {brand}
          <p className="max-w-sm text-[15px]">{t("brand.tagline")}</p>
          {social.length > 0 && (
            <div>
              <p className="mb-2 text-sm font-semibold text-white">{t("footer.follow")}</p>
              <ul className="flex flex-wrap gap-2">
                {social.map(([key, url]) => {
                  const Icon = SOCIAL_ICONS[key];
                  return (
                    <li key={key}>
                      <a href={url} target="_blank" rel="noopener noreferrer" aria-label={SOCIAL_NAMES[key]} className="grid size-10 place-items-center rounded-full bg-white/10 hover:bg-white/20">
                        <Icon className="size-5" />
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
        <div>
          <p className="mb-3 text-sm font-semibold text-white">{t("footer.links")}</p>
          <ul className="flex flex-col gap-2 text-[15px]">
            {[...MENU, ...LEGAL].map((key) => (
              <li key={key}>
                <Link href={hrefOf(key)} className="hover:text-white">
                  {t(`nav.${key}`)}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="mb-3 text-sm font-semibold text-white">{t("footer.contact")}</p>
          <ul className="flex flex-col gap-3 text-[15px]">
            {CONTACT.email && (
              <li className="flex items-center gap-2">
                <Mail className="size-4 shrink-0" aria-hidden />
                <a href={`mailto:${CONTACT.email}`} className="hover:text-white" dir="ltr">
                  {CONTACT.email}
                </a>
              </li>
            )}
            {CONTACT.phone && (
              <li className="flex items-center gap-2">
                <Phone className="size-4 shrink-0" aria-hidden />
                <a href={telHref(CONTACT.phone)} className="hover:text-white" dir="ltr">
                  {CONTACT.phone}
                </a>
              </li>
            )}
            <li className="flex items-start gap-2">
              <MapPin className="mt-1 size-4 shrink-0" aria-hidden />
              {t("contact.address")}
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10">
        <p className="mx-auto max-w-6xl px-4 py-5 text-sm sm:px-6">{t("footer.rights", { year: new Date().getFullYear(), company: COMPANY })}</p>
      </div>
    </footer>
  );
}
