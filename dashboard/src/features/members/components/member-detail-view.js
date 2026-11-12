"use client";

import { useState } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { AlertCircle, BarChart3, FileCheck2, History, Smartphone, UserRound } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useScreenLabel } from "@/hooks/use-screen-label";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/features/auth/auth-provider";
import { MemberBookings } from "@/features/bookings/member-bookings";
import { FeedbackTypeBadge } from "@/features/feedback/components/app-feedback-tab";
import { FEATURES } from "@/lib/features";
import { useMemberProfile, useMemberSection } from "../hooks/use-members";
import { MemberDialog } from "./member-dialog";
import { MemberStatusDialog } from "./member-status-dialog";
import { MemberActions, STATUS_TONES } from "./members-view";
import { TwoFactorOffDialog } from "./two-factor-off-dialog";

// The tabs: each shows one or more sections (tables), every one in pages, newest first. A project
// adds its own sections (and the API's member-profile SECTIONS) here.
const TABS = [
  { key: "devices", icon: Smartphone, sections: ["signIns", "devices", "sessions"] },
  { key: "activity", icon: History, sections: ["activity", "notifications", ...(FEATURES.feedback ? ["feedback"] : [])] },
  { key: "legal", icon: FileCheck2, sections: ["legal"] },
];
const TAB_COUNT = {
  devices: (c) => c.signIns + c.devices + c.sessions,
  activity: (c) => c.activity + c.notifications + (FEATURES.feedback ? c.feedback : 0),
  legal: (c) => c.legal,
};

/** Members -> one member: details, what they accepted, numbers, and their history in tabs. */
export function MemberDetailView({ id }) {
  const t = useTranslations();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const { data, isPending, isError, error, refetch } = useMemberProfile(id);
  const [tab, setTab] = useState("devices");
  const [dialog, setDialog] = useState(null); // "edit" | "status" | "twoFactor"

  const crumbs = [{ label: t("nav.items.members"), href: "/members" }, { label: data?.member.name ?? t("members.detail.title") }];

  if (isPending)
    return (
      <div className="grid h-64 place-items-center">
        <Spinner label={t("common.loading")} />
      </div>
    );
  if (isError)
    return (
      <>
        <Breadcrumbs items={crumbs} label={t("common.breadcrumb")} />
        <StateMessage
          icon={AlertCircle}
          title={error?.code === "MEMBER_NOT_FOUND" ? t("members.detail.notFound") : t("members.detail.loadFailed")}
          description={error?.code === "MEMBER_NOT_FOUND" ? undefined : errorMessage(error)}
          action={
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => router.push("/members")}>
                {t("members.detail.back")}
              </Button>
              {error?.code !== "MEMBER_NOT_FOUND" && <Button onClick={() => refetch()}>{t("common.retry")}</Button>}
            </div>
          }
        />
      </>
    );

  const { member, counts, notificationsOff, legal } = data;
  const date = (v) => (v ? format.dateTime(new Date(v), { dateStyle: "medium" }) : "—");
  const item = (label, value) => (
    <div key={label} className="min-w-0">
      <dt className="text-muted text-[12px] font-medium tracking-wide uppercase">{label}</dt>
      <dd className="text-ink mt-0.5 text-sm break-words">{value ?? "—"}</dd>
    </div>
  );
  const active = TABS.find((x) => x.key === tab) ?? TABS[0];
  const linked = [member.linked.google && "Google", member.linked.apple && "Apple"].filter(Boolean).join(", ");

  return (
    <>
      <Breadcrumbs items={crumbs} label={t("common.breadcrumb")} />
      <div className="mb-5 flex flex-wrap items-start gap-3">
        <Avatar name={member.name} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-ink text-xl font-semibold">{member.name}</h1>
            <Badge tone={STATUS_TONES[member.status] ?? "neutral"} dot>
              {t(`members.status.${member.status}`)}
            </Badge>
          </div>
          <p className="text-muted mt-0.5 text-sm" dir="ltr">
            {[member.email, member.phone].filter(Boolean).join(" · ") || "—"}
          </p>
        </div>
        {can("members.manage") && (
          <MemberActions member={member} onEdit={() => setDialog("edit")} onStatus={() => setDialog("status")} onTwoFactorOff={() => setDialog("twoFactor")} />
        )}
      </div>

      <div className="mb-5 grid gap-4 lg:grid-cols-3">
        <Panel className="p-5">
          <h2 className="text-ink mb-3 flex items-center gap-2 font-semibold">
            <UserRound className="size-4" aria-hidden />
            {t("members.detail.details")}
          </h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            {item(t("members.detail.joined"), date(member.createdAt))}
            {item(t("members.detail.source"), t(`members.source.${member.source}`))}
            {item(t("members.detail.lastActive"), member.lastActiveAt ? format.relativeTime(new Date(member.lastActiveAt), now) : t("members.detail.never"))}
            {item(t("members.detail.timeOnApp"), `${format.number(Math.round(member.timeOnAppSeconds / 60))} ${t("members.detail.minutes")}`)}
            {item(t("members.detail.twoFactor"), member.twoFactorEnabled ? t("members.detail.on") : t("members.detail.off"))}
            {item(t("members.detail.linked"), linked || t("members.detail.none"))}
            {item(t("members.detail.verified"), [member.emailVerifiedAt && t("members.fields.email"), member.phoneVerifiedAt && t("members.fields.phone")].filter(Boolean).join(", ") || t("members.detail.none"))}
            {member.statusChangedAt && item(t("members.detail.statusChanged"), `${date(member.statusChangedAt)}${member.statusChangedBy ? ` · ${member.statusChangedBy.name}` : ""}`)}
            {member.closeReason && item(t("members.detail.closeReason"), member.closeReason)}
          </dl>
        </Panel>

        <Panel className="p-5">
          <h2 className="text-ink mb-3 flex items-center gap-2 font-semibold">
            <FileCheck2 className="size-4" aria-hidden />
            {t("members.detail.legalTitle")}
          </h2>
          <dl className="grid grid-cols-1 gap-y-3">
            {legal.map((l) =>
              item(
                t(`members.detail.legal.${l.kind}`),
                l.acceptedVersion ? (
                  <span className={l.upToDate ? "text-success" : "text-warning"}>
                    {t("members.detail.acceptedVersion", { version: l.acceptedVersion, date: date(l.acceptedAt) })}
                    {!l.upToDate && ` · ${t("members.detail.latestIs", { version: l.latestVersion })}`}
                  </span>
                ) : (
                  <span className="text-warning">{t("members.detail.notAccepted")}</span>
                ),
              ),
            )}
            {item(t("members.detail.notificationsOff"), notificationsOff.length ? notificationsOff.map((n) => n.name).join(", ") : t("members.detail.none"))}
          </dl>
        </Panel>

        <Panel className="p-5">
          <h2 className="text-ink mb-3 flex items-center gap-2 font-semibold">
            <BarChart3 className="size-4" aria-hidden />
            {t("members.detail.numbers")}
          </h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            {item(t("members.detail.notifications"), `${format.number(counts.notifications)} (${t("members.detail.unread", { count: counts.unreadNotifications })})`)}
            {item(t("members.detail.signIns"), format.number(counts.signIns))}
            {item(t("members.detail.devices"), format.number(counts.devices))}
            {item(t("members.detail.sessions"), format.number(counts.sessions))}
            {FEATURES.feedback && item(t("members.detail.feedback"), format.number(counts.feedback))}
          </dl>
        </Panel>
      </div>

      {can("bookings.view") && <MemberBookings memberId={id} />}

      <Panel>
        <div className="border-line border-b px-5 py-3">
          <StatusTabs
            label={t("members.detail.tabsLabel")}
            value={tab}
            onChange={setTab}
            options={TABS.map((x) => ({ value: x.key, label: `${t(`members.detail.tabs.${x.key}`)} (${format.number(TAB_COUNT[x.key](counts))})` }))}
          />
        </div>
        <div className="flex flex-col gap-6 p-5">
          {active.sections.map((section) => (
            <SectionTable key={section} memberId={id} section={section} showTitle={active.sections.length > 1} />
          ))}
        </div>
      </Panel>

      <MemberDialog member={dialog === "edit" ? member : null} onClose={() => setDialog(null)} />
      <MemberStatusDialog member={dialog === "status" ? member : null} onClose={() => setDialog(null)} />
      <TwoFactorOffDialog member={dialog === "twoFactor" ? member : null} onClose={() => setDialog(null)} />
    </>
  );
}

/** One section of the member: a table, 10 a page. */
function SectionTable({ memberId, section, showTitle }) {
  const t = useTranslations("members.detail");
  const tc = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const screenLabel = useScreenLabel();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const { data, isPending, isError, error } = useMemberSection(memberId, section, page, pageSize);
  const when = (v) => (v ? format.dateTime(new Date(v), { dateStyle: "medium", timeStyle: "short" }) : "—");
  const yesNo = (v) => (v ? t("yes") : t("no"));
  // A translated label when there is one, else the value itself
  const label = (group, value) => (value && t.has(`${group}.${value}`) ? t(`${group}.${value}`) : (value ?? "—"));

  const COLUMNS = {
    signIns: [
      ["when", (r) => <span className="whitespace-nowrap">{when(r.at)}</span>],
      ["method", (r) => label("signInMethods", r.method)],
      ["result", (r) => (r.success ? <Badge tone="success">{t("success")}</Badge> : <Badge tone="danger">{r.failureCode ?? t("failed")}</Badge>)],
      ["device", (r) => [r.platform, r.device, r.osVersion].filter(Boolean).join(" · ") || "—"],
      ["appVersion", (r) => r.appVersion ?? "—"],
      ["ip", (r) => <span dir="ltr">{r.ip ?? "—"}</span>],
    ],
    devices: [
      ["platform", (r) => [r.platform, r.osVersion].filter(Boolean).join(" ")],
      ["appVersion", (r) => r.appVersion ?? "—"],
      ["push", (r) => yesNo(r.push)],
      ["status", (r) => (r.isActive ? <Badge tone="success">{t("activeDevice")}</Badge> : <Badge>{label("inactiveReasons", r.inactiveReason)}</Badge>)],
      ["lastSeen", (r) => when(r.lastSeenAt)],
    ],
    sessions: [
      ["when", (r) => <span className="whitespace-nowrap">{when(r.startedAt)}</span>],
      ["platform", (r) => r.platform ?? "—"],
      ["appVersion", (r) => r.appVersion ?? "—"],
      ["duration", (r) => t("durationMinutes", { minutes: Math.round((r.durationSeconds ?? 0) / 60) })],
    ],
    activity: [
      ["when", (r) => <span className="whitespace-nowrap">{when(r.at)}</span>],
      ["what", (r) => (r.kind === "screen" ? screenLabel(r.screen) : <span className="font-mono text-[12.5px]">{r.kind}</span>)],
      ["detail", (r) => r.detail ?? "—"],
      ["platform", (r) => [r.platform, r.appVersion && `v${r.appVersion}`].filter(Boolean).join(" · ") || "—"],
    ],
    notifications: [
      ["when", (r) => <span className="whitespace-nowrap">{when(r.at)}</span>],
      ["title", (r) => r.title],
      ["push", (r) => label("pushStatus", r.push)],
      ["email", (r) => label("emailStatus", r.email)],
      ["read", (r) => (r.readAt ? when(r.readAt) : t("unreadShort"))],
    ],
    feedback: [
      ["when", (r) => <span className="whitespace-nowrap">{when(r.at)}</span>],
      ["kind", (r) => <FeedbackTypeBadge type={r.type} />],
      ["message", (r) => <span className="block max-w-md whitespace-pre-line">{r.message}</span>],
      ["reviewed", (r) => yesNo(r.reviewed)],
    ],
    legal: [
      ["when", (r) => <span className="whitespace-nowrap">{when(r.at)}</span>],
      ["document", (r) => t(`legal.${r.kind}`)],
      ["version", (r) => r.version],
      ["platform", (r) => [r.platform, r.appVersion && `v${r.appVersion}`].filter(Boolean).join(" · ") || "—"],
    ],
  };
  const columns = COLUMNS[section] ?? [];

  return (
    <section>
      {showTitle && <h3 className="text-ink mb-2 text-sm font-semibold">{t(`sections.${section}`)}</h3>}
      {isPending ? (
        <div className="grid h-24 place-items-center">
          <Spinner label={tc("common.loading")} />
        </div>
      ) : isError ? (
        <p role="alert" className="text-danger text-sm">
          {errorMessage(error)}
        </p>
      ) : data.items.length === 0 ? (
        <p className="text-muted bg-paper/60 rounded-lg px-4 py-3 text-sm">{t(`empty.${section}`)}</p>
      ) : (
        <div className="border-line overflow-hidden rounded-xl border">
          <Table dense className="min-w-[640px]">
            <thead>
              <tr>
                {columns.map(([key]) => (
                  <Th key={key}>{t(`columns.${key}`)}</Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr key={row.id} className="hover:bg-paper/50">
                  {columns.map(([key, cell]) => (
                    <Td key={key} className="text-[13px]">
                      {cell(row)}
                    </Td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination
            className="border-line border-t px-4 py-2"
            page={page}
            pageSize={pageSize}
            total={data.total}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </div>
      )}
    </section>
  );
}
