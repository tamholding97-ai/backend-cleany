import { z } from "zod";
import { BRANCH_ROLES, branchesRequired, ROLE_TEXT, SHOP_ROLES } from "@cleany/rules/company-roles";
import { COMPANY_ROLES, type CompanyRole } from "@cleany/rules/statuses";
import { CLEANY_COMPANY_SQL, companyStores } from "@cleany/server/shop";
import { bilingualMail } from "@cleany/server/mail-layout";
import { APP_NAME } from "@/config/brand";
import { logged, snap } from "@/lib/change-log";
import { env } from "@/config/env";
import { db, isUniqueViolation, queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { isMailConfigured, sendMail } from "@/lib/mailer";
import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import type { AuthUser } from "@/modules/auth/auth.types";
import { createLinkToken, revokeAllSessions } from "@/modules/auth/auth.repository";
import { INVITE_DAYS } from "@/modules/auth/auth.service";
import { addEvent } from "@/modules/partner/events";
import { email, personName, toIso } from "@/utils/validation";

// The company's logins (Account -> Users), for its owner: invite colleagues by email with a role, change their role,
// suspend them for a while or remove them. The invitation link (7 days, once) lets the colleague choose a name and a
// password; the same login signs in to the Team app. A company always keeps at least one active owner, and nobody
// changes their own login here. Mart step 5, the roles (@cleany/rules/company-roles): owner · manager (everything but
// the wallet's money and the logins) · and for a company that runs a shop branch_manager (the shop orders, stock and
// drivers of its branches: `branches`, one at least) · products · orders (every branch, or the `branches` given) ·
// accounts (the wallet and reports).

interface UserRow {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  role: CompanyRole;
  branches: Array<{ id: string; nameEn: string; nameAr: string }>;
  status: "invited" | "active" | "suspended" | "removed";
  last_active_at: Date | null;
  last_login_at: Date | null;
  created_at: Date;
  invited_by_name: string | null;
}

const USER_SELECT = `
  SELECT u.id, u.email, u.name, u.phone, u.role, u.status, u.last_active_at, u.last_login_at, u.created_at, i.name AS invited_by_name,
         (SELECT COALESCE(json_agg(json_build_object('id', b.id, 'nameEn', b.name_en, 'nameAr', COALESCE(NULLIF(b.name_ar, ''), b.name_en)) ORDER BY b.is_main DESC, b.name_en), '[]')
            FROM shop_branches b WHERE b.id = ANY(u.branch_ids) AND b.deleted_at IS NULL) AS branches
    FROM company_users u LEFT JOIN company_users i ON i.id = u.invited_by`;

const present = (u: UserRow, me: AuthUser) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  phone: u.phone,
  role: u.role,
  roleName: { en: ROLE_TEXT[u.role]?.en ?? u.role, ar: ROLE_TEXT[u.role]?.ar ?? u.role },
  /** The branches it covers (a branch manager's, an orders login's; empty: every branch) */
  branches: u.branches,
  /** invited (the link is out) · active · suspended */
  status: u.status,
  lastActiveAt: toIso(u.last_active_at ?? u.last_login_at),
  createdAt: toIso(u.created_at),
  invitedBy: u.invited_by_name,
  /** The signed-in login itself (it can't change itself here) */
  you: u.id === me.id,
});

// GET /api/v1/users (the owner) -> { users }
export const listRoute = route(
  async ({ user }) => {
    const rows = await queryRows<UserRow>(`${USER_SELECT} WHERE u.company_id = $1 AND u.status <> 'removed' ORDER BY u.role DESC, u.created_at`, [user.companyId]);
    return ok({ users: rows.map((u) => present(u, user)) });
  },
  { ownerOnly: true, empty: { users: [] } },
);

const dev = () => process.env.NODE_ENV !== "production" && !isMailConfigured();

/** Emails the invitation link; in development without a mail server the link also comes back */
async function sendInvite(user: AuthUser, invitee: { id: string; email: string; name: string; role: string }) {
  const token = await createLinkToken(invitee.id, "invite", INVITE_DAYS);
  const company = await queryOne<{ name_en: string; name_ar: string }>(`SELECT name_en, name_ar FROM companies WHERE id = $1`, [user.companyId]);
  const link = (lang: string) => `${env().DASHBOARD_URL.replace(/\/$/, "")}/${lang}/company/accept-invite?token=${encodeURIComponent(token)}`;
  const nameEn = company?.name_en || "your company";
  const nameAr = company?.name_ar || company?.name_en || "شركتك";
  const role = ROLE_TEXT[invitee.role as CompanyRole] ?? ROLE_TEXT.manager;
  await sendMail(
    bilingualMail(
      `${user.name || user.email} invited you to ${nameEn} on ${APP_NAME.en} · دعوة إلى ${APP_NAME.ar}`,
      invitee.email,
      {
        en: {
          title: `Join ${nameEn} on ${APP_NAME.en}`,
          lines: [`${user.name || user.email} invited you to the company's account on ${APP_NAME.en} (${role.en}: ${role.aboutEn.toLowerCase()}). Choose your password to start.`],
          link: { href: link("en"), label: "Accept the invitation" },
          foot: `The link works for ${INVITE_DAYS} days, once. If you weren't expecting it, you can ignore this email.`,
        },
        ar: {
          title: `انضم إلى ${nameAr} في ${APP_NAME.ar}`,
          lines: [`دعاك ${user.name || user.email} إلى حساب الشركة في ${APP_NAME.ar} بصفة ${role.ar} (${role.aboutAr}). اختر كلمة المرور للبدء.`],
          link: { href: link("ar"), label: "قبول الدعوة" },
          foot: `الرابط صالح لمدة ${INVITE_DAYS} أيام ولمرة واحدة. إذا لم تكن تتوقع هذه الرسالة، يمكنك تجاهلها.`,
        },
      },
      user.lang,
    ),
  );
  if (!dev()) return {};
  console.info(`[partner-api] (development) invitation for ${invitee.email}: ${link(user.lang)}`);
  return { devLink: link(user.lang) };
}

/** The branches a login with this role covers: the company's own shops' branches (BRANCH_NOT_FOUND), one at least for
 *  a branch manager (BRANCHES_REQUIRED); none for the other roles. A shop's role needs a company that runs a shop. */
async function branchesFor(user: AuthUser, role: CompanyRole, ids: string[] | undefined, q: Queryable = db) {
  if (SHOP_ROLES.includes(role) && !(await companyStores(q, user.companyId)).length) throw new AppError("NO_SHOP", "Your company doesn't run a shop on Cleany");
  if (!BRANCH_ROLES.includes(role)) return [];
  const list = [...new Set(ids ?? [])];
  if (list.length) {
    const found = await queryRows<{ id: string }>(
      `SELECT b.id FROM shop_branches b JOIN shop_stores s ON s.key = b.store_key
        WHERE b.id = ANY($1::uuid[]) AND b.deleted_at IS NULL AND s.deleted_at IS NULL AND COALESCE(s.company_id, ${CLEANY_COMPANY_SQL}) = $2`,
      [list, user.companyId],
      q,
    );
    if (found.length !== list.length) throw new AppError("BRANCH_NOT_FOUND", "Choose the company's own branches");
  }
  if (branchesRequired(role) && !list.length) throw new AppError("BRANCHES_REQUIRED", "Choose at least one branch for a branch manager");
  return list;
}

const branchIds = z.array(z.string().uuid()).max(50);
const inviteBody = z.object({ email, name: personName, role: z.enum(COMPANY_ROLES), branches: branchIds.optional() });

// POST /api/v1/users { email, name, role, branches? } (the owner) -> 201 { user, devLink? }: the colleague gets the invitation by email
//   · NO_SHOP (a shop's role for a company without a shop) · BRANCHES_REQUIRED · BRANCH_NOT_FOUND
export const inviteRoute = route(
  async ({ req, user }) => {
    const body = await parseBody(req, inviteBody);
    const branches = await branchesFor(user, body.role, body.branches);
    let invitee: UserRow;
    try {
      invitee = await withTransaction(async (tx) => {
        const row = await queryOne<{ id: string }>(
          `INSERT INTO company_users (company_id, email, name, role, branch_ids, status, invited_by, lang)
           VALUES ($1, lower($2), $3, $4, $5::uuid[], 'invited', $6, $7) RETURNING id`,
          [user.companyId, body.email, body.name, body.role, branches, user.id, user.lang],
          tx,
        );
        await addEvent(tx, user, { companyId: user.companyId, kind: "user_invited", data: { email: body.email, role: body.role, branches } });
        return (await queryOne<UserRow>(`${USER_SELECT} WHERE u.id = $1`, [row!.id], tx))!;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppError("EMAIL_TAKEN", "This email already has a Cleany company login");
      throw error;
    }
    const extra = await sendInvite(user, invitee);
    await logged(req, user, { action: "company_user.invite", entityType: "company_user", entityId: invitee.id, after: await snap("company_user", invitee.id) });
    return created({ user: present(invitee, user), ...extra });
  },
  { ownerOnly: true },
);

async function findColleague(user: AuthUser, id: string, q?: Queryable, lock = false) {
  const row = z.string().uuid().safeParse(id).success
    ? await queryOne<UserRow>(`${USER_SELECT} WHERE u.id = $1 AND u.company_id = $2 AND u.status <> 'removed'${lock ? " FOR UPDATE OF u" : ""}`, [id, user.companyId], q)
    : null;
  if (!row) throw new AppError("USER_NOT_FOUND", "This login doesn't exist");
  if (row.id === user.id) throw new AppError("NOT_YOURSELF", "You can't change your own login here");
  return row;
}

/** The company keeps an active owner other than this one */
async function assertAnotherOwner(user: AuthUser, exceptId: string, q: Queryable) {
  const row = await queryOne<{ n: number }>(
    `SELECT count(*)::int AS n FROM company_users WHERE company_id = $1 AND role = 'owner' AND status = 'active' AND id <> $2`,
    [user.companyId, exceptId],
    q,
  );
  if (!row?.n) throw new AppError("LAST_OWNER", "Your company needs at least one active owner");
}

// POST /api/v1/users/:id/resend (the owner) -> { user, devLink? }: a new invitation link (the earlier one stops working)
export const resendRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const row = await findColleague(user, params.id);
    if (row.status !== "invited") throw new AppError("NOT_INVITED", "This colleague has already accepted the invitation");
    const extra = await sendInvite(user, row);
    await logged(req, user, { action: "company_user.resend", entityType: "company_user", entityId: row.id, subject: await snap("company_user", row.id) });
    return ok({ user: present(row, user), ...extra });
  },
  { ownerOnly: true },
);

const updateBody = z
  .object({ role: z.enum(COMPANY_ROLES), branches: branchIds, status: z.enum(["active", "suspended"]) })
  .partial()
  .refine((b) => b.role !== undefined || b.status !== undefined || b.branches !== undefined, "Nothing to change");

// PATCH /api/v1/users/:id { role?, branches?, status? (active · suspended) } (the owner) -> { user }. Suspending signs them out
// everywhere. A new role keeps the branches given (or the ones it had, if the role has branches).
export const updateRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const body = await parseBody(req, updateBody);
    const before = await snap("company_user", params.id);
    const row = await withTransaction(async (tx) => {
      const u = await findColleague(user, params.id, tx, true);
      if (body.status && u.status === "invited") throw new AppError("NOT_ACCEPTED", "This colleague hasn't accepted the invitation yet");
      const losesOwner = u.role === "owner" && u.status === "active" && ((body.role !== undefined && body.role !== "owner") || body.status === "suspended");
      if (losesOwner) await assertAnotherOwner(user, u.id, tx);
      const role = body.role ?? u.role;
      const branches = body.role !== undefined || body.branches !== undefined ? await branchesFor(user, role, body.branches ?? u.branches.map((b) => b.id), tx) : null;
      await tx.query(`UPDATE company_users SET role = COALESCE($2, role), status = COALESCE($3, status), branch_ids = COALESCE($4::uuid[], branch_ids) WHERE id = $1`, [
        u.id,
        body.role ?? null,
        body.status ?? null,
        branches,
      ]);
      if (body.status === "suspended") await revokeAllSessions(u.id, "account_blocked", null, tx);
      return (await queryOne<UserRow>(`${USER_SELECT} WHERE u.id = $1`, [u.id], tx))!;
    });
    await logged(req, user, { action: "company_user.update", entityType: "company_user", entityId: row.id, before, after: await snap("company_user", row.id) });
    return ok({ user: present(row, user) });
  },
  { ownerOnly: true },
);

// DELETE /api/v1/users/:id (the owner) -> { id }: the login is removed (an invitation is withdrawn) and signed out
export const removeRoute = route<{ id: string }>(
  async ({ req, params, user }) => {
    const before = await snap("company_user", params.id);
    await withTransaction(async (tx) => {
      const u = await findColleague(user, params.id, tx, true);
      if (u.role === "owner" && u.status === "active") await assertAnotherOwner(user, u.id, tx);
      await tx.query(`UPDATE company_users SET status = 'removed' WHERE id = $1`, [u.id]);
      await tx.query(`UPDATE company_user_tokens SET superseded_at = now() WHERE company_user_id = $1 AND used_at IS NULL AND superseded_at IS NULL`, [u.id]);
      await revokeAllSessions(u.id, "account_blocked", null, tx);
    });
    await logged(req, user, { action: "company_user.remove", entityType: "company_user", entityId: params.id, before });
    return ok({ id: params.id });
  },
  { ownerOnly: true },
);
