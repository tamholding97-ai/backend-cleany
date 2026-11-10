import type { CompanyEventKind } from "@cleany/rules/partners";
import { queryRows, type Queryable } from "@/lib/db";
import { ok } from "@/lib/response";
import { route } from "@/middleware/route";
import { toIso } from "@/utils/validation";

// The company's timeline (company_events): every step of its application, agreement, profile, account and
// transfers, by whom, with the messages. The company sees all of it except Cleany's team's own notes.

/** Who did it: a login, or an applicant without one (the website's partner page: no id) */
export interface Actor {
  id: string | null;
  name: string;
  email: string;
}

export interface EventInput {
  companyId: string;
  kind: CompanyEventKind;
  message?: string | null;
  data?: Record<string, unknown>;
}

/** Writes a step done by the signed-in login, or by the applicant */
export async function addEvent(q: Queryable, user: Actor, e: EventInput) {
  await q.query(
    `INSERT INTO company_events (company_id, kind, actor_type, actor_id, actor_name, message, data)
     VALUES ($1, $2, 'company_user', $3, $4, $5, $6)`,
    [e.companyId, e.kind, user.id, (user.name || user.email).slice(0, 120), e.message ?? null, JSON.stringify(e.data ?? {})],
  );
}

interface EventRow {
  id: string;
  kind: string;
  actor_type: "company_user" | "admin" | "system";
  actor_name: string;
  message: string | null;
  data: Record<string, unknown>;
  created_at: Date;
}

export async function listEvents(companyId: string, limit = 100) {
  const rows = await queryRows<EventRow>(
    `SELECT id, kind, actor_type, actor_name, message, data, created_at FROM company_events
      WHERE company_id = $1 AND NOT internal ORDER BY created_at DESC, id LIMIT $2`,
    [companyId, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    /** company_user: someone at your company · admin: Cleany's team (named "Cleany") · system */
    actor: { type: r.actor_type, name: r.actor_type === "admin" ? "Cleany" : r.actor_name },
    message: r.message,
    data: r.data,
    createdAt: toIso(r.created_at),
  }));
}

// GET /api/v1/timeline -> { events: [{ id, kind, actor: { type, name }, message, data, createdAt }] } (newest first)
export const timelineRoute = route(async ({ user }) => ok({ events: await listEvents(user.companyId) }), { empty: { events: [] } });
