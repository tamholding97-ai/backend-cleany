import { z } from "zod";
import { db, withTransaction } from "@/lib/db";
import { Errors } from "@/lib/errors";
import { hashPassword, verifyPassword } from "@/lib/password";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { findUserById, revokeAllSessions, setPassword } from "@/modules/auth/auth.repository";
import { lang, password, personName, phone } from "@/utils/validation";
import { loadAccount, walletNoticesFor } from "./account.service";

// GET /api/v1/me -> the login, its company, the activation checklist and whether customers can see it
export const meRoute = route(async ({ req, user }) => ok(await loadAccount(user.id, { walletNotices: walletNoticesFor(req) })));

export const updateBody = z
  .object({
    name: personName.optional(),
    /** The name in Arabic (empty: the English one) */
    nameAr: z.string().trim().max(100).optional(),
    phone: phone.nullable().optional(),
    lang: lang.optional(),
  })
  .refine((b) => Object.keys(b).length > 0, "Nothing to change");

// PATCH /api/v1/me { name?, nameAr?, phone?, lang? } -> the account
export const updateMeRoute = route(async ({ req, user }) => {
  const body = await parseBody(req, updateBody);
  await db.query(
    `UPDATE company_users
        SET name = COALESCE($2, name),
            phone = CASE WHEN $3::boolean THEN $4 ELSE phone END,
            lang = COALESCE($5, lang),
            name_ar = COALESCE($6, name_ar)
      WHERE id = $1`,
    [user.id, body.name ?? null, body.phone !== undefined, body.phone ?? null, body.lang ?? null, body.nameAr ?? null],
  );
  return ok(await loadAccount(user.id, { walletNotices: walletNoticesFor(req) }));
});

export const passwordBody = z.object({ currentPassword: z.string().min(1).max(200), newPassword: password });

// POST /api/v1/me/password { currentPassword, newPassword } -> { ok } (every other sign-in ends)
export const changePasswordRoute = route(async ({ req, user }) => {
  const body = await parseBody(req, passwordBody, { newPassword: "WEAK_PASSWORD" });
  const row = await findUserById(user.id);
  if (!(await verifyPassword(body.currentPassword, row?.password_hash))) throw Errors.wrongPassword();
  const hash = await hashPassword(body.newPassword);
  await withTransaction(async (client) => {
    await setPassword(user.id, hash, client);
    await revokeAllSessions(user.id, "password_changed", user.sessionFamily, client);
  });
  return ok({ ok: true });
});
