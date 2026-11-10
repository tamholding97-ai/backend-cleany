// The website's parts and contact details (the project generator sets these from project.yaml).
// Page texts are in messages/en.json and ar.json; this file holds what isn't translated.

/** Pages besides Home. Off: not in the menu, the footer or the sitemap, and its address shows "not found". */
export const PAGES = {
  about: false,
  services: false,
  faq: false,
  contact: false,
  // Become a partner: companies apply to the partner program here (the Companies API, without a login)
  partner: true,
  privacy: true,
  terms: true,
};

/** Parts that can be switched off */
export const FEATURES = {
  contactForm: false,
  whatsapp: true,
  map: false,
  socialLinks: true,
};

/** How people reach the business. Empty values are simply not shown. */
export const CONTACT = {
  email: "info@cleany.qa",
  phone: "+974 3133 3973",
  whatsapp: "97431333973",
  mapQuery: "Marina Twins Tower A, Lusail, Qatar",
};

/** Social media pages (empty: not shown) */
export const SOCIAL = {
  instagram: "https://www.instagram.com/cleany.qa",
  x: "",
  facebook: "https://www.facebook.com/share/18pJKFgrBX/",
  linkedin: "",
  tiktok: "https://www.tiktok.com/@cleany.qa1",
  youtube: "https://www.youtube.com/@cleany-u5s",
};

/** The logo badge in the header: initials, or an image in public/ (e.g. "/logo.svg") */
export const BRAND_INITIALS = "C";
export const BRAND_LOGO = "/logo.svg";

export const pageOn = (key) => key === "home" || Boolean(PAGES[key]);

/** The company name in the footer's copyright line */
export const COMPANY = "Cleany Facility Services W.L.L.";
/** "Last updated" on the Privacy policy and Terms of use pages (YYYY-MM-DD) */
export const LEGAL_UPDATED = "2026-11-09";
