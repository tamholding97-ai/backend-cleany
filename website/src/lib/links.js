import { CONTACT, pageOn } from "@/config/site";

/** The site's pages in menu order (Home first); the off ones are left out. */
export const MENU = ["home", "about", "services", "faq", "contact", "partner"].filter(pageOn);
export const LEGAL = ["privacy", "terms"].filter(pageOn);
export const hrefOf = (key) => (key === "home" ? "/" : `/${key}`);

/** A WhatsApp chat with the business, with a first message filled in. */
export const whatsappUrl = (text) => `https://wa.me/${CONTACT.whatsapp.replace(/\D/g, "")}${text ? `?text=${encodeURIComponent(text)}` : ""}`;

/** "tel:" link from the number as written */
export const telHref = (phone) => `tel:${phone.replace(/[^\d+]/g, "")}`;

/** Google Maps without an API key: an embedded map, and directions in the Maps app / site. */
export const mapEmbedUrl = (locale) => `https://www.google.com/maps?q=${encodeURIComponent(CONTACT.mapQuery)}&hl=${locale}&z=15&output=embed`;
export const directionsUrl = () => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(CONTACT.mapQuery)}`;
