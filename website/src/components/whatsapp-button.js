import { useTranslations } from "next-intl";
import { CONTACT, FEATURES } from "@/config/site";
import { whatsappUrl } from "@/lib/links";
import { WhatsAppIcon } from "./icons";

/** The round WhatsApp button in the bottom corner of every page (FEATURES.whatsapp). */
export function WhatsAppButton() {
  const t = useTranslations();
  if (!FEATURES.whatsapp || !CONTACT.whatsapp) return null;
  return (
    <a
      href={whatsappUrl(t("contact.whatsappText"))}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("whatsapp.label")}
      title={t("whatsapp.label")}
      className="bg-whatsapp fixed end-5 bottom-5 z-40 grid size-14 place-items-center rounded-full text-white shadow-lg shadow-black/20 transition-transform hover:scale-105"
    >
      <WhatsAppIcon className="size-8" />
    </a>
  );
}
