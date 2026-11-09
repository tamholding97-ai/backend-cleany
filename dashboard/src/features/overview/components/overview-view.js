"use client";

import { useFormatter, useNow, useTranslations } from "next-intl";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertCircle, AlertTriangle, ClipboardList, Inbox, UserCog, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { FEATURES } from "@/lib/features";
import { useOverview } from "../hooks/use-overview";

/**
 * Overview: count tiles (each opens its page), new app users per day for the last 30 days, and the
 * latest changes from the audit log. Each part only for admins allowed to see it. A project adds its
 * own tiles here (and in the API's dashboard/overview).
 */
export function OverviewView() {
  const t = useTranslations("overview");
  const tc = useTranslations("common");
  const format = useFormatter();
  const { user } = useAuth();
  const { data, isPending, isError, error, refetch } = useOverview();
  const errorMessage = useErrorMessage();
  const n = (v) => format.number(v ?? 0);

  const header = <PageHeader title={t("greeting", { name: user?.name?.split(" ")[0] ?? "" })} description={t("description")} />;
  if (isPending)
    return (
      <>
        {header}
        <Panel className="grid h-72 place-items-center">
          <Spinner label={tc("loading")} />
        </Panel>
      </>
    );
  if (isError)
    return (
      <>
        {header}
        <Panel>
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        </Panel>
      </>
    );

  const tiles = [
    FEATURES.appUsers &&
      data.members && { href: "/members", icon: Users, label: t("tiles.members"), value: n(data.members.total), sub: t("tiles.membersSub", { today: n(data.members.activeToday), week: n(data.members.newThisWeek) }) },
    FEATURES.appUsers && data.members && { href: "/members", icon: Users, label: t("tiles.activeMonth"), value: n(data.members.activeThisMonth), sub: t("tiles.activeMonthSub") },
    FEATURES.feedback && data.feedback && { href: "/feedback", icon: Inbox, label: t("tiles.feedback"), value: n(data.feedback.new), sub: t("tiles.feedbackSub"), tone: data.feedback.new ? "text-brand" : undefined },
    data.errors && {
      href: "/error-logs",
      icon: AlertTriangle,
      label: t("tiles.errors"),
      value: n(data.errors.errors),
      sub: t("tiles.errorsSub", { slow: n(data.errors.slowRequests), crashes: n(data.errors.appCrashes) }),
      tone: data.errors.errors ? "text-danger" : undefined,
    },
    data.admins && { href: "/admins", icon: UserCog, label: t("tiles.admins"), value: n(data.admins.active), sub: t("tiles.adminsSub", { invited: n(data.admins.invited) }) },
  ].filter(Boolean);

  return (
    <>
      {header}
      <div className="flex flex-col gap-5">
        {tiles.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {tiles.map((tile) => (
              <Link key={tile.label} href={tile.href} className="border-line bg-surface hover:border-brand/40 rounded-[var(--radius-panel)] border p-5 transition-colors">
                <p className="text-muted flex items-center gap-2 text-[12.5px] font-medium tracking-wide uppercase">
                  <tile.icon className="size-4" aria-hidden />
                  {tile.label}
                </p>
                <p className={cn("mt-2 text-3xl font-bold tabular-nums", tile.tone ?? "text-ink")}>{tile.value}</p>
                <p className="text-muted mt-1 text-[13px]">{tile.sub}</p>
              </Link>
            ))}
          </div>
        )}

        <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(320px,1fr)]">
          {FEATURES.appUsers && data.members && <SignupsChart days={data.signups} />}
          {data.recent.length > 0 && <RecentChanges items={data.recent} />}
        </div>
      </div>
    </>
  );
}

function SignupsChart({ days }) {
  const t = useTranslations("overview");
  const format = useFormatter();
  const total = days.reduce((sum, d) => sum + d.count, 0);
  const label = (day) => format.dateTime(new Date(`${day}T00:00:00`), { month: "short", day: "numeric" });
  return (
    <Panel className="p-5">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="text-ink font-semibold">{t("signups.title")}</h2>
        <span className="text-muted text-[13px]">{t("signups.total", { count: total })}</span>
      </div>
      <div className="h-64" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={days} margin={{ top: 4, right: 4, bottom: 0, left: -16 }}>
            <CartesianGrid vertical={false} stroke="var(--color-line)" />
            <XAxis dataKey="day" tickFormatter={label} tick={{ fontSize: 11, fill: "var(--color-muted)" }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--color-muted)" }} tickLine={false} axisLine={false} />
            <Tooltip
              cursor={{ fill: "var(--color-brand-soft)" }}
              labelFormatter={label}
              formatter={(v) => [format.number(v), t("signups.label")]}
              contentStyle={{ borderRadius: 8, border: "1px solid var(--color-line)", background: "var(--color-surface)", fontSize: 13 }}
            />
            <Bar dataKey="count" fill="var(--color-brand)" radius={[4, 4, 0, 0]} maxBarSize={22} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}

function RecentChanges({ items }) {
  const t = useTranslations("overview");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  return (
    <Panel className="p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-ink flex items-center gap-2 font-semibold">
          <ClipboardList className="size-4" aria-hidden />
          {t("recent.title")}
        </h2>
        <Link href="/audit-log" className="text-brand text-[13px] font-medium hover:underline">
          {t("recent.all")}
        </Link>
      </div>
      <ul className="divide-line divide-y">
        {items.map((r) => (
          <li key={r.id} className="py-2.5">
            <p className="text-ink text-[13.5px]">
              <span className="font-medium">{r.by ?? t("recent.system")}</span> · <span className="font-mono text-[12.5px]">{r.action}</span>
            </p>
            <p className="text-muted truncate text-[12.5px]" title={r.summary ?? undefined}>
              {[r.summary, format.relativeTime(new Date(r.at), now)].filter(Boolean).join(" · ")}
            </p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
