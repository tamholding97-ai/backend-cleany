"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertCircle, Download, KeyRound, Pencil, ShieldCheck, ShieldOff, Smartphone, ToggleRight, UserPlus, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FilterPanel, FiltersButton, useFilters } from "@/components/ui/filter-panel";
import { Input, Select } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { SortableTh } from "@/components/ui/sortable-th";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { Tooltip } from "@/components/ui/tooltip";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { useAuth } from "@/features/auth/auth-provider";
import { useRouter } from "@/i18n/navigation";
import { membersService } from "@/services/members.service";
import { useMembers } from "../hooks/use-members";
import { LastActiveCell, TimeOnAppCell } from "./activity-cells";
import { MemberDialog } from "./member-dialog";
import { MemberStatusDialog, statusTargets } from "./member-status-dialog";
import { SegmentBar } from "./segment-bar";
import { TwoFactorOffDialog } from "./two-factor-off-dialog";

// A click on a button, link or field inside a row does only that; anywhere else opens the member
const isControl = (e) => Boolean(e.target.closest("button, a, input, select, [role=dialog]"));

export const STATUS_TONES = { active: "success", suspended: "danger", deactivated: "neutral", deleted: "neutral" };
const SOURCE_ICONS = { mobile_app: Smartphone, admin: UserPlus };
const NO_FILTERS = { search: "", source: "", dateFrom: "", dateTo: "" };
const dateFormat = { month: "short", day: "numeric", year: "numeric" };
// Actions stay in view while the wide table scrolls sideways (solid background, soft edge shadow)
const STICKY_END = "sticky end-0 z-[1] shadow-[-8px_0_8px_-8px_rgb(19_35_43/0.18)] rtl:shadow-[8px_0_8px_-8px_rgb(19_35_43/0.18)]";

/**
 * App users: status tabs, groups to act on (inactive, new), search and filters, sortable columns, a CSV
 * of the filtered list, and per row: edit, turn off two-step verification, change status. A row opens
 * the member's page.
 */
export function MembersView() {
  const t = useTranslations();
  const router = useRouter();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canManage = can("members.manage");
  // "All" leaves out deactivated and deleted members, which only managers can list
  const statusTabs = ["", "active", "suspended", ...(canManage ? ["deactivated", "deleted"] : [])];

  // Opens on Active members
  const [status, setStatus] = useState("active");
  const [segment, setSegment] = useState("");
  const [sort, setSort] = useState({ by: "createdAt", dir: "desc" });
  const [editing, setEditing] = useState(null);
  const [statusMember, setStatusMember] = useState(null);
  const [twoFactorMember, setTwoFactorMember] = useState(null);
  const [exporting, setExporting] = useState(false);
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("members");
  const filters = useFilters(NO_FILTERS, { onChange: resetPage });
  const query = { status, segment: segment || undefined, ...filters.applied, sortBy: sort.by, sortDir: sort.dir };
  const { data, isPending, isError, error, isFetching, refetch } = useMembers({ ...query, page, pageSize });

  const onSort = (column) => {
    setSort((current) => ({ by: column, dir: current.by === column && current.dir === "asc" ? "desc" : "asc" }));
    resetPage();
  };
  const exportCsv = async () => {
    setExporting(true);
    try {
      await membersService.exportCsv(query);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };
  const hasFilters = filters.activeCount > 0;
  const f = filters.filters;
  const sortProps = { sort, onSort };

  return (
    <>
      <PageHeader
        title={t("members.title")}
        description={t("members.description")}
        actions={
          <Button variant="secondary" onClick={exportCsv} loading={exporting} disabled={!data?.total}>
            <Download className="size-4" aria-hidden />
            {t("common.exportCsv")}
          </Button>
        }
      />

      <Panel>
        <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <StatusTabs
            label={t("members.columns.status")}
            value={status}
            onChange={(value) => {
              setStatus(value);
              resetPage();
            }}
            options={statusTabs.map((value) => ({ value, label: value ? t(`members.status.${value}`) : t("members.all") }))}
          />
          <div className="flex items-center gap-3">
            {isFetching && !isPending && <Spinner />}
            <FiltersButton open={filters.open} onToggle={filters.toggle} count={filters.activeCount} controls="member-filters" />
          </div>
        </div>

        <SegmentBar
          value={segment}
          onChange={(value) => {
            setSegment(value);
            resetPage();
          }}
        />

        <FilterPanel id="member-filters" open={filters.open} onClear={filters.clear} canClear={hasFilters}>
          <Field label={t("members.filters.search")} htmlFor="mf-search">
            <Input id="mf-search" type="search" value={f.search} onChange={filters.set("search")} placeholder={t("members.filters.searchHint")} />
          </Field>
          <Field label={t("members.columns.source")} htmlFor="mf-source">
            <Select id="mf-source" value={f.source} onChange={filters.set("source")}>
              <option value="">{t("members.allSources")}</option>
              {["mobile_app", "admin"].map((s) => (
                <option key={s} value={s}>
                  {t(`members.source.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("members.filters.dateFrom")} htmlFor="mf-from">
            <Input id="mf-from" type="date" value={f.dateFrom} max={f.dateTo || undefined} onChange={filters.set("dateFrom")} />
          </Field>
          <Field label={t("members.filters.dateTo")} htmlFor="mf-to">
            <Input id="mf-to" type="date" value={f.dateTo} min={f.dateFrom || undefined} onChange={filters.set("dateTo")} />
          </Field>
        </FilterPanel>

        {isPending ? (
          <div className="grid h-64 place-items-center">
            <Spinner label={t("common.loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("members.loadFailed")}
            description={errorMessage(error)}
            action={<Button variant="secondary" onClick={() => refetch()}>{t("common.retry")}</Button>}
          />
        ) : data.items.length === 0 ? (
          <StateMessage
            icon={Users}
            title={hasFilters || status || segment ? t("members.emptyFiltered") : t("members.empty")}
            description={hasFilters || status || segment ? undefined : t("members.emptyHint")}
            action={
              hasFilters && (
                <Button variant="secondary" onClick={filters.clear}>
                  {t("members.clearFilters")}
                </Button>
              )
            }
          />
        ) : (
          <>
            <Table dense className="min-w-[960px]">
              <thead>
                <tr>
                  <SortableTh column="name" {...sortProps}>{t("members.columns.member")}</SortableTh>
                  <SortableTh column="status" {...sortProps}>{t("members.columns.status")}</SortableTh>
                  <SortableTh column="lastActive" {...sortProps}>{t("members.columns.lastActive")}</SortableTh>
                  <SortableTh column="timeOnApp" {...sortProps}>{t("members.columns.timeOnApp")}</SortableTh>
                  <SortableTh column="source" {...sortProps}>{t("members.columns.source")}</SortableTh>
                  <SortableTh column="createdAt" {...sortProps}>{t("members.columns.joined")}</SortableTh>
                  {canManage && (
                    <Th className={cn(STICKY_END, "w-px bg-[color-mix(in_srgb,var(--color-paper)_60%,var(--color-surface))]")}>
                      <span className="sr-only">{t("common.actions")}</span>
                    </Th>
                  )}
                </tr>
              </thead>
              <tbody>
                {data.items.map((member) => {
                  const SourceIcon = SOURCE_ICONS[member.source] ?? Smartphone;
                  const changed = member.statusChangedAt && member.status !== "active";
                  return (
                    <tr key={member.id} onClick={(e) => !isControl(e) && router.push(`/members/${member.id}`)} className="group hover:bg-paper/50 cursor-pointer">
                      <Td>
                        <div className="flex items-center gap-3">
                          <Avatar name={member.name} />
                          <div className="max-w-64 min-w-0 leading-tight">
                            <p className="flex items-center gap-1 truncate font-medium" title={member.name}>
                              <span className="truncate">{member.name}</span>
                              {member.twoFactorEnabled && (
                                <Tooltip content={t("members.twoFactor.on")}>
                                  <ShieldCheck className="text-success size-3.5 shrink-0" aria-label={t("members.twoFactor.on")} />
                                </Tooltip>
                              )}
                            </p>
                            {member.email && (
                              <p className="text-muted truncate text-[13px]" dir="ltr" title={member.email}>
                                {member.email}
                              </p>
                            )}
                            {member.phone && (
                              <p className="text-muted truncate text-[13px]" dir="ltr">
                                {member.phone}
                              </p>
                            )}
                          </div>
                        </div>
                      </Td>
                      <Td>
                        <Badge tone={STATUS_TONES[member.status] ?? "neutral"} dot>
                          {t(`members.status.${member.status}`)}
                        </Badge>
                        {changed && (
                          <p className="text-muted mt-1 text-xs whitespace-nowrap">
                            {member.closedByMember
                              ? t("members.closedByMember", { date: format.dateTime(new Date(member.statusChangedAt), dateFormat) })
                              : member.statusChangedBy
                                ? t("members.statusChangedBy", { name: member.statusChangedBy.name, date: format.dateTime(new Date(member.statusChangedAt), dateFormat) })
                                : null}
                          </p>
                        )}
                      </Td>
                      <Td>
                        <LastActiveCell at={member.lastActiveAt} />
                      </Td>
                      <Td>
                        <TimeOnAppCell seconds={member.timeOnAppSeconds} />
                      </Td>
                      <Td className="text-[13px] whitespace-nowrap">
                        <span className="text-muted inline-flex items-center gap-1.5">
                          <SourceIcon className="size-3.5" aria-hidden />
                          {t(`members.source.${member.source}`)}
                          {member.mustChangePassword && (
                            <Tooltip content={t("members.tempPasswordPending")}>
                              <span tabIndex={0} className="text-warning" aria-label={t("members.tempPasswordPending")}>
                                <KeyRound className="size-3.5" aria-hidden />
                              </span>
                            </Tooltip>
                          )}
                        </span>
                      </Td>
                      <Td className="text-muted text-[13px] whitespace-nowrap">{format.dateTime(new Date(member.createdAt), dateFormat)}</Td>
                      {canManage && (
                        <Td className={cn(STICKY_END, "bg-surface group-hover:bg-[color-mix(in_srgb,var(--color-paper)_50%,var(--color-surface))]")}>
                          <MemberActions member={member} onEdit={() => setEditing(member)} onStatus={() => setStatusMember(member)} onTwoFactorOff={() => setTwoFactorMember(member)} />
                        </Td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </Table>

            <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}
      </Panel>

      {canManage && (
        <>
          <MemberDialog member={editing} onClose={() => setEditing(null)} />
          <MemberStatusDialog member={statusMember} onClose={() => setStatusMember(null)} />
          <TwoFactorOffDialog member={twoFactorMember} onClose={() => setTwoFactorMember(null)} />
        </>
      )}
    </>
  );
}

/** Edit, turn off two-step verification, change status. Deleted (by the member): nothing to change. */
export function MemberActions({ member, onEdit, onStatus, onTwoFactorOff }) {
  const t = useTranslations("members.actions");
  const icon = "size-4";
  if (member.status === "deleted") return null;
  const statusButton = statusTargets(member).length > 0 && (
    <Button variant="ghost" size="icon" onClick={onStatus} aria-label={t("changeStatusLabel", { name: member.name })} tooltip={t("changeStatus")}>
      <ToggleRight className={icon} />
    </Button>
  );
  if (member.status === "deactivated") return <div className="flex justify-end">{statusButton}</div>;
  return (
    <div className="flex items-center justify-end gap-1">
      <Button variant="ghost" size="icon" onClick={onEdit} aria-label={t("edit", { name: member.name })}>
        <Pencil className={icon} />
      </Button>
      {member.twoFactorEnabled && (
        <Button variant="ghost" size="icon" onClick={onTwoFactorOff} aria-label={t("twoFactorOffLabel", { name: member.name })} tooltip={t("twoFactorOff")}>
          <ShieldOff className={icon} />
        </Button>
      )}
      {statusButton}
    </div>
  );
}
