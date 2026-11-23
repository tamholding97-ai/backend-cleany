import type { AccountStatus, CompanyRole, PartnerStatus } from "@cleany/rules/statuses";

/** The signed-in login, read on every request (middleware/auth.middleware.ts) */
export interface AuthUser {
  id: string;
  companyId: string;
  email: string;
  name: string;
  role: CompanyRole;
  /** Mart step 5: the branches the login covers (a branch manager's, or an orders login's; empty: every branch) */
  branchIds: string[];
  status: "invited" | "active" | "suspended" | "removed";
  lang: "en" | "ar";
  sessionFamily: string;
  /** false once the sign-in was ended (sign out, password changed, reuse detected) */
  sessionActive: boolean;
  companyKind: "cleany" | "partner";
  partnerStatus: PartnerStatus;
  accountStatus: AccountStatus;
}

export interface CompanyUserRow {
  id: string;
  company_id: string;
  email: string;
  name: string;
  phone: string | null;
  role: CompanyRole;
  status: AuthUser["status"];
  password_hash: string | null;
  email_verified_at: Date | null;
  failed_logins: number;
  locked_until: Date | null;
  lang: "en" | "ar";
}

/** A code request that confirms an applicant's email (company_signups) */
export interface SignupRow {
  id: string;
  email: string;
  lang: "en" | "ar";
  code_hash: string;
  attempts: number;
  sends: number;
  expires_at: Date;
  verified_at: Date | null;
  superseded_at: Date | null;
}

export interface SessionRow {
  id: string;
  company_user_id: string;
  family_id: string;
  expires_at: Date;
  revoked_at: Date | null;
  revoked_reason: string | null;
}

/** What a successful sign-in answers */
export interface Tokens {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: string;
}
