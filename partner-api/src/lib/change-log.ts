import type { NextRequest } from "next/server";
import { logChange, snapshot, type ChangeInput, type SnapshotType } from "@cleany/server/change-log";
import type { AuthUser } from "@/modules/auth/auth.types";
import { db } from "./db";

// The change log (Cleany Mart, delivery 7, part 4): what a company login changes on its shop side, with before and
// after (packages/server/src/change-log.ts). Take `snap` before the change and after it, then `logged`.

/** A thing as it is now, to compare (null: there's none) */
export const snap = (type: SnapshotType, id: string | null | undefined) => snapshot(db, type, id);

/** The login's change, in its company's log (never throws) */
export const logged = (req: NextRequest | null, user: AuthUser, input: ChangeInput) =>
  logChange(db, { type: "company_user", id: user.id, name: user.name }, { companyId: user.companyId, ...input }, req);
