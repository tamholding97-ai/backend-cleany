import type { NextRequest } from "next/server";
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

export async function audit(req: NextRequest | null, userId: string | null, entry: AuditEntry, q: Queryable = db) {
  try {
    await q.query(
      `INSERT INTO audit_log (user_id, action, entity_type, entity_id, summary, changes, ip, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        userId,
        entry.action,
        entry.entityType ?? null,
        entry.entityId ?? null,
        entry.summary?.slice(0, 300) ?? null,
        entry.changes ? JSON.stringify(entry.changes) : null,
        req?.headers.get("x-forwarded-for")?.split(",")[0].trim() || req?.headers.get("x-real-ip") || null,
        req?.headers.get("user-agent")?.slice(0, 500) ?? null,
      ],
    );
  } catch (error) {
    console.error("[audit] could not write the audit log:", (error as Error).message, entry.action);
  }
}
