export const LOCALES = ["en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];

// Sign-up codes and links (the Team app's rules, kept by the API)
export const SIGNUP_CODE_MINUTES = 15;
export const SIGNUP_CODE_TRIES = 5;
export const SIGNUP_SENDS_PER_DAY = 3;
export const RESET_LINK_DAYS = 3;
export const INVITE_LINK_DAYS = 7;
/** Wrong passwords in a row before a login pauses for LOGIN_LOCK_MINUTES */
export const LOGIN_MAX_FAILURES = 8;
export const LOGIN_LOCK_MINUTES = 15;
