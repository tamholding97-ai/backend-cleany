// The project's name and contact details, used in emails, notifications and the API docs.
// The project generator fills these from project.yaml.
export const APP_NAME = { en: "Cleany", ar: "كليني" } as const;
export const COMPANY = "Cleany Facility Services W.L.L.";
/** Used when Settings has no support email yet */
export const SUPPORT_EMAIL = "support@cleany.qa";
/** The web address shown in emails (the website, or the store page) */
export const WEBSITE_URL = "https://cleany.qa";
/** The logo badge in emails (the project's initials) */
export const INITIALS = "C";
/** The SMS sender name (up to 11 letters / digits; some countries need it registered) */
export const SMS_SENDER = "Cleany";
/** The business's time zone and currency (project.yaml), for the project's own features: dates in emails, prices */
export const TIMEZONE = "Asia/Qatar";
export const CURRENCY = "QAR";
