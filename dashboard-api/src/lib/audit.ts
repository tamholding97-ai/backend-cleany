import type { NextRequest } from "next/server";
import { changeOwner, diffSnapshots, snapshot, type Snapshot, type SnapshotType } from "@cleany/server/change-log";
import { db, type Queryable } from "./db";

// The audit log: who changed what in the dashboard, and when (System -> Audit log). Write one entry
// after each change that matters (settings, roles, admins, app users, content…). Never passwords,
// tokens or secrets in `changes`. Never throws: a failed entry is logged, the change still stands.

export interface AuditEntry {
  /** What happened: "<area>.<verb>", e.g. "member.suspend", "role.update", "settings.update" */
  action: string;
  /** What it was done to, e.g. "member" + its id */
  entityType?: string;
  entityId?: string | null;
  /** In words, kept even if the thing is renamed later: a name, an email… */
  summary?: string | null;
  /** For edits: { field: [before, after] } (only the fields that changed) */
  changes?: Record<string, [unknown, unknown]> | null;
  /**
   * Delivery 7 (the change log): the thing before and after (snapshots from @cleany/server/change-log), its fields
   * compared instead of `changes`; `subject` only names it; `facts` are said once (a stock change's reason)
   */
  before?: Snapshot | null;
  after?: Snapshot | null;
  subject?: Snapshot | null;
  facts?: Record<string, unknown>;
  /** The company and shop it's about (by default worked out from what it names: a shop, its products, a company…) */
  companyId?: string | null;
  storeKey?: string | null;
}

/** { field: [before, after] } for the fields whose value differs. */
export function diff(before: object, after: object, fields: string[]) {
  const b = before as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  const out: Record<string, [unknown, unknown]> = {};
  for (const f of fields) {
    if (!(f in a) || a[f] === undefined) continue;
    if (JSON.stringify(b[f] ?? null) !== JSON.stringify(a[f] ?? null)) out[f] = [b[f] ?? null, a[f] ?? null];
  }
  return Object.keys(out).length ? out : null;
}

/** A thing as it is now, to compare (null: there's none) */
export const snap = (type: SnapshotType, id: string | null | undefined) => snapshot(db, type, id);

export async function audit(req: NextRequest | null, userId: string | null, entry: AuditEntry, q: Queryable = db) {
  try {
    const thing = entry.after ?? entry.before ?? entry.subject ?? null;
    const changes: Record<string, [unknown, unknown]> = { ...(entry.changes ?? diffSnapshots(entry.before, entry.after) ?? {}) };
    for (const [k, v] of Object.entries(entry.facts ?? {})) if (v !== null && v !== undefined && v !== "") changes[k] = [null, v];
    // An edit compared before and after that changed nothing isn't written (as in the companies' change log)
    if ((entry.before || entry.after) && /\.(update|driver)$/.test(entry.action) && !Object.keys(changes).length) return;
    // The company and shop it's about: the change log of that company (Cleany's team's changes to a shop, as "Cleany")
    const owner =
      entry.companyId !== undefined
        ? { company_id: entry.companyId, store_key: entry.storeKey ?? null }
        : thing?._company
          ? { company_id: thing._company, store_key: thing._store ?? null }
          : await changeOwner(q, entry.entityType, entry.entityId, entry.action);
    await q.query(
      `INSERT INTO audit_log (user_id, action, entity_type, entity_id, summary, changes, ip, user_agent, actor_type, company_id, store_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'user', $9, $10)`,
      [
        userId,
        entry.action,
        entry.entityType ?? null,
        entry.entityId ?? null,
        (entry.summary ?? thing?._name ?? null)?.slice(0, 300) ?? null,
        Object.keys(changes).length ? JSON.stringify(changes) : null,
        req?.headers.get("x-forwarded-for")?.split(",")[0].trim() || req?.headers.get("x-real-ip") || null,
        req?.headers.get("user-agent")?.slice(0, 500) ?? null,
        owner?.company_id ?? null,
        owner?.store_key ?? null,
      ],
    );
  } catch (error) {
    console.error("[audit] could not write the audit log:", (error as Error).message, entry.action);
  }
}
