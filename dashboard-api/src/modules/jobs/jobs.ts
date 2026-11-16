import { lowBalanceNotices } from "@cleany/server/wallet-history";
import { followVisits } from "@cleany/server/shop";
import { trimSearchHistory } from "@/modules/app-content/search-settings";
import { trimVisits } from "@/modules/website/website-leads";
import { expireQuotes, lapseCancellations, remindVisits } from "@cleany/server/orders";
import { env } from "@/config/env";
import { SUPER_ADMIN_ROLE } from "@/config/constants";
import { audit } from "@/lib/audit";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { ok } from "@/lib/response";
import { route } from "@/middleware/route";
import { trimOldActivity } from "@/modules/members/activity-retention";
import { remindUnfinishedApplications } from "@/modules/partners/reminders";
import { pushNewNotices, retryFailedPushes } from "@/modules/notifications/notifications.service";
import { pushTeamAppNotices } from "@/modules/notifications/partner-push";

// Background jobs, run inside the Dashboard API (JOBS=on). Each job runs every `everyMinutes`, at most
// once per interval across all instances: a database lock picks who runs it, and the last run in
// job_runs says whether it's due. Every run is recorded (job_runs) with its result or error; a failed
// run also goes to Error logs. A project adds its own jobs to JOBS. Super Admin can run one now
// (POST /api/v1/jobs/:name).

export interface Job {
  name: string;
  /** What it does, for the Super Admin page */
  description: string;
  everyMinutes: number;
  run: () => Promise<unknown>;
}

export const JOBS: Job[] = [
  {
    name: "website-visits-cleanup",
    description: "Deletes the website's page views older than 400 days (Visitors)",
    everyMinutes: 1440,
    run: trimVisits,
  },
  {
    name: "search-cleanup",
    description: "Deletes searches older than a year and guests' recently viewed older than 90 days",
    everyMinutes: 1440,
    run: trimSearchHistory,
  },
  {
    name: "shop-visit-orders",
    description: "Cleany Shop orders coming with a visit: a rescheduled visit takes its order along; a cancelled one sends it in the next day's first delivery time (free) and tells the customer",
    everyMinutes: 15,
    run: () => withTransaction((tx) => followVisits(tx)),
  },
  {
    name: "low-balance",
    description: "Tells a partner when a category wallet is below the low-balance amount (once every 3 days while it stays low)",
    everyMinutes: 60,
    run: () => withTransaction((tx) => lowBalanceNotices(tx)),
  },
  {
    name: "booking-reminders",
    description: "Reminds customers of a confirmed visit the day before (once per visit; moving it reminds again)",
    everyMinutes: 30,
    run: () => withTransaction((tx) => remindVisits(tx)),
  },
  {
    name: "cancellation-lapse",
    description: "Closes cancellation requests the company didn't answer before the visit started: the visit goes ahead",
    everyMinutes: 10,
    run: () => withTransaction((tx) => lapseCancellations(tx)),
  },
  {
    name: "quote-expiry",
    description: "Marks final quotations unanswered after 3 days as expired and tells the customer",
    everyMinutes: 60,
    run: () => withTransaction((tx) => expireQuotes(tx)),
  },
  {
    name: "push-new",
    description: "Sends the customers' new notices (bookings, the Shop, support) to their phones within a minute",
    everyMinutes: 1,
    run: pushNewNotices,
  },
  {
    name: "partner-push",
    description: "Sends the Team app's new notices to the company's logins and to each employee's phones (not the wallet's); a failed one is tried again",
    everyMinutes: 1,
    run: pushTeamAppNotices,
  },
  {
    name: "push-retry",
    description: "Sends again the push notifications that failed or got stuck in the last 6 hours",
    everyMinutes: 10,
    run: retryFailedPushes,
  },
  {
    name: "apply-reminders",
    description: "Emails partner applications started on the website and left unsent for a day the link to finish them (once)",
    everyMinutes: 60,
    run: remindUnfinishedApplications,
  },
  {
    name: "activity-cleanup",
    description: "Deletes app activity older than ACTIVITY_RETENTION_DAYS (off when 0)",
    everyMinutes: 60,
    run: trimOldActivity,
  },
  {
    name: "job-runs-cleanup",
    description: "Deletes this page's job runs older than 30 days (the push jobs run every minute)",
    everyMinutes: 24 * 60,
    run: async () => {
      const r = await db.query(`DELETE FROM job_runs WHERE started_at < now() - interval '30 days'`);
      return { deleted: r.rowCount ?? 0 };
    },
  },
  {
    name: "error-log-cleanup",
    description: "Deletes error logs older than ERROR_LOG_RETENTION_DAYS (off when 0)",
    everyMinutes: 24 * 60,
    run: async () => {
      const days = env().ERROR_LOG_RETENTION_DAYS;
      if (!days) return { deleted: 0 };
      const r = await db.query(`DELETE FROM api_error_logs WHERE occurred_at < now() - make_interval(days => $1)`, [days]);
      return { deleted: r.rowCount ?? 0 };
    },
  },
];

const byName = (name: string) => JOBS.find((j) => j.name === name);

/**
 * Runs a job if it's due (or always, when started by hand), holding a database lock so two instances
 * never run it at once. Returns the run, or null when skipped (not due, or another instance has it).
 */
export async function runJob(job: Job, trigger: "schedule" | "manual") {
  return withTransaction(async (tx) => {
    // Held until this transaction ends; another instance trying the same job gets false and skips
    const lock = await queryOne<{ ok: boolean }>(`SELECT pg_try_advisory_xact_lock(hashtext('job:' || $1)) AS ok`, [job.name], tx);
    if (!lock?.ok) return null;
    if (trigger === "schedule") {
      const due = await queryOne<{ due: boolean }>(
        `SELECT NOT EXISTS (SELECT 1 FROM job_runs WHERE job = $1 AND started_at > now() - make_interval(mins => $2)) AS due`,
        [job.name, job.everyMinutes],
        tx,
      );
      if (!due?.due) return null;
    }
    const run = await queryOne<{ id: string }>(`INSERT INTO job_runs (job, trigger) VALUES ($1, $2) RETURNING id`, [job.name, trigger]);
    try {
      const result = await job.run();
      await db.query(`UPDATE job_runs SET status = 'succeeded', finished_at = now(), result = $2 WHERE id = $1`, [run!.id, JSON.stringify(result ?? null)]);
      return { id: run!.id, status: "succeeded" as const, result };
    } catch (error) {
      const message = (error as Error).message ?? String(error);
      await db.query(`UPDATE job_runs SET status = 'failed', finished_at = now(), error = $2 WHERE id = $1`, [run!.id, message.slice(0, 4000)]);
      await db
        .query(
          `INSERT INTO api_error_logs (source, category, severity, code, message, detail, stack, path)
           VALUES ('dashboard_api', 'code_bug', 'error', 'JOB_FAILED', $1, $2, $3, $4)`,
          [`The job "${job.name}" failed`, message.slice(0, 4000), (error as Error).stack?.slice(0, 20000) ?? null, `job:${job.name}`],
        )
        .catch(() => {});
      console.error(`[jobs] ${job.name} failed:`, message);
      return { id: run!.id, status: "failed" as const, error: message };
    }
  });
}

const state = globalThis as unknown as { jobsTimer?: NodeJS.Timeout };

/** Checks every minute which jobs are due (started once per process, from instrumentation). */
export function startJobs() {
  if (!env().JOBS || state.jobsTimer) return;
  const tick = () => {
    for (const job of JOBS) void runJob(job, "schedule").catch((e) => console.error(`[jobs] ${job.name}:`, (e as Error).message));
  };
  setTimeout(tick, 15_000).unref();
  state.jobsTimer = setInterval(tick, 60_000);
  state.jobsTimer.unref();
  console.info(`[jobs] ${JOBS.length} jobs scheduled: ${JOBS.map((j) => j.name).join(", ")}`);
}

// ---------------------------------------------------------------- routes (super admin)

const superAdminOnly = (role: string | null) => {
  if (role !== SUPER_ADMIN_ROLE) throw Errors.permissionDenied();
};

// GET /api/v1/jobs -> { items: [{ name, description, everyMinutes, lastRun, lastSuccessAt, failedLast24h }] }
export const listRoute = route(async ({ user }) => {
  superAdminOnly(user.role_key);
  const last = await queryRows<{ job: string; status: string; started_at: Date; finished_at: Date | null; error: string | null; result: unknown; trigger: string }>(
    `SELECT DISTINCT ON (job) job, status, started_at, finished_at, error, result, trigger FROM job_runs ORDER BY job, started_at DESC`,
  );
  const stats = await queryRows<{ job: string; last_success: Date | null; failed: number }>(
    `SELECT job, max(finished_at) FILTER (WHERE status = 'succeeded') AS last_success,
            count(*) FILTER (WHERE status = 'failed' AND started_at > now() - interval '24 hours')::int AS failed
     FROM job_runs GROUP BY job`,
  );
  return ok({
    enabled: env().JOBS,
    items: JOBS.map((j) => {
      const l = last.find((r) => r.job === j.name);
      const s = stats.find((r) => r.job === j.name);
      return {
        name: j.name,
        description: j.description,
        everyMinutes: j.everyMinutes,
        lastRun: l
          ? { status: l.status, trigger: l.trigger, startedAt: l.started_at.toISOString(), finishedAt: l.finished_at?.toISOString() ?? null, error: l.error, result: l.result }
          : null,
        lastSuccessAt: s?.last_success?.toISOString() ?? null,
        failedLast24h: s?.failed ?? 0,
      };
    }),
  });
});

// POST /api/v1/jobs/:name -> the run { id, status, result | error }
export const runRoute = route<{ name: string }>(async ({ req, params, user }) => {
  superAdminOnly(user.role_key);
  const job = byName(params.name);
  if (!job) throw new AppError("JOB_NOT_FOUND", `Unknown job. One of: ${JOBS.map((j) => j.name).join(", ")}`);
  const run = await runJob(job, "manual");
  if (!run) throw new AppError("JOB_RUNNING", "This job is running right now. Try again in a moment.");
  await audit(req, user.id, { action: "job.run", entityType: "job", entityId: job.name, summary: `${job.name}: ${run.status}` });
  return ok(run);
});
