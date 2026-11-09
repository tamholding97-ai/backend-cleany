export const LOCALES = ["en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];

/** active · suspended (temporary block) · deactivated (by an admin) · deleted (by the member) */
export const MEMBER_STATUSES = ["active", "suspended", "deactivated", "deleted"] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];
