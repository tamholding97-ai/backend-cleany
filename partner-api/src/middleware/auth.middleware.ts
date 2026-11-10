import type { NextRequest } from "next/server";
import { canSignIn } from "@cleany/rules/partners";
import { queryOne } from "@/lib/db";
import { Errors } from "@/lib/errors";
import { verifyAccessToken, verifyApplicantToken } from "@/lib/jwt";
import { findAuthUser } from "@/modules/auth/auth.repository";
import type { AuthUser } from "@/modules/auth/auth.types";

const bearer = (req: NextRequest) => {
  const [scheme, token] = (req.headers.get("authorization") ?? "").split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) throw Errors.authRequired();
  return token;
};

/**
 * Verifies the bearer access token and loads the login with its company. Read on every request, so a
 * suspended login, a removed colleague, a signed-out session or a declined company stops working at once.
 */
export async function authenticate(req: NextRequest): Promise<AuthUser> {
  const { companyUserId, sessionFamily } = await verifyAccessToken(bearer(req));
  const user = await findAuthUser(companyUserId, sessionFamily);
  if (!user) throw Errors.tokenInvalid();
  if (!user.sessionActive) throw Errors.sessionEnded();
  if (user.status === "suspended") throw Errors.accountSuspended();
  if (user.status !== "active") throw Errors.tokenInvalid();
  // Logins come with the approval, and stop when the company is declined
  if (user.companyKind === "partner" && !canSignIn(user.partnerStatus)) throw Errors.sessionEnded();
  return user;
}

/** An applicant (no login): the company they apply for, and the email they confirmed with a code */
export interface Applicant {
  companyId: string;
  email: string;
  /** For the timeline: the contact person's name, or the email */
  name: string;
  /** Who did it, as the timeline and the files record it (no login: no id) */
  id: null;
}

/** Verifies the applicant token (POST /api/v1/apply/verify) and that its email is still the company's */
export async function authenticateApplicant(req: NextRequest): Promise<Applicant> {
  const { companyId, email } = await verifyApplicantToken(bearer(req));
  const row = await queryOne<{ contact_name: string }>(
    `SELECT c.contact_name FROM companies c
      WHERE c.id = $1 AND c.kind = 'partner' AND c.deleted_at IS NULL
        AND (lower(c.contact_email) = lower($2)
             OR EXISTS (SELECT 1 FROM company_users u WHERE u.company_id = c.id AND lower(u.email) = lower($2) AND u.status <> 'removed'))`,
    [companyId, email],
  );
  if (!row) throw Errors.tokenInvalid();
  return { companyId, email, name: row.contact_name || email, id: null };
}
