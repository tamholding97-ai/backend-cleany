import { queryOne, queryRows } from "@/lib/db";
import { ok } from "@/lib/response";
import { hasPermission } from "@/middleware/auth.middleware";
import { route } from "@/middleware/route";

// Overview (the dashboard's first page): a few counts, sign-ups per day for the last 30 days, and the
// latest changes from the audit log. Each part only for admins allowed to see it. One round trip,
// every figure computed in the database (server time zone). A project adds its own tiles here.

// GET /api/v1/dashboard/overview  (any signed-in admin) -> { admins, members, feedback, errors, signups, recent }
export const overview = route(async ({ user }) => {
  const can = (p: string) => hasPermission(user, p);
  const [admins, members, feedback, errors, signups, recent] = await Promise.all([
    can("users.view")
      ? queryOne<{ active: number; invited: number; suspended: number }>(
          `SELECT count(*) FILTER (WHERE status = 'active')::int AS active, count(*) FILTER (WHERE status = 'invited')::int AS invited,
                  count(*) FILTER (WHERE status = 'suspended')::int AS suspended FROM users`,
        )
      : null,
    can("members.view")
      ? queryOne<{ total: number; active: number; new_week: number; active_today: number; active_month: number }>(
          `SELECT count(*) FILTER (WHERE status NOT IN ('deactivated', 'deleted'))::int AS total,
                  count(*) FILTER (WHERE status = 'active')::int AS active,
                  count(*) FILTER (WHERE created_at > now() - interval '7 days' AND status <> 'deleted')::int AS new_week,
                  count(*) FILTER (WHERE last_active_at > date_trunc('day', now()))::int AS active_today,
                  count(*) FILTER (WHERE last_active_at > now() - interval '30 days')::int AS active_month
           FROM members`,
        )
      : null,
    can("feedback.manage") ? queryOne<{ new: number }>(`SELECT count(*)::int AS new FROM app_feedback WHERE reviewed_at IS NULL`) : null,
    can("errorLogs.view")
      ? queryOne<{ errors: number; slow: number; crashes: number }>(
          `SELECT count(*) FILTER (WHERE severity IN ('error', 'critical'))::int AS errors,
                  count(*) FILTER (WHERE category = 'slow_request')::int AS slow,
                  count(*) FILTER (WHERE category = 'client_crash')::int AS crashes
           FROM api_error_logs WHERE occurred_at > now() - interval '24 hours'`,
        )
      : null,
    can("members.view")
      ? queryRows<{ day: string; n: number }>(
          `SELECT d::date::text AS day, (SELECT count(*)::int FROM members m WHERE m.created_at >= d AND m.created_at < d + interval '1 day') AS n
           FROM generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') d ORDER BY d`,
        )
      : [],
    can("auditLog.view")
      ? queryRows<{ id: string; at: Date; action: string; summary: string | null; user_name: string | null }>(
          `SELECT a.id::text, a.at, a.action, a.summary, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.at DESC LIMIT 8`,
        )
      : [],
  ]);
  return ok({
    /** null: not allowed to see it */
    admins,
    members: members && { total: members.total, active: members.active, newThisWeek: members.new_week, activeToday: members.active_today, activeThisMonth: members.active_month },
    feedback: feedback && { new: feedback.new },
    /** In the last 24 hours */
    errors: errors && { errors: errors.errors, slowRequests: errors.slow, appCrashes: errors.crashes },
    /** New app users per day, the last 30 days (oldest first) */
    signups: signups.map((s) => ({ day: s.day, count: s.n })),
    /** The latest changes made in the dashboard */
    recent: recent.map((r) => ({ id: r.id, at: r.at.toISOString(), action: r.action, summary: r.summary, by: r.user_name })),
  });
});
