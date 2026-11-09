"use client";

import { useState } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertCircle, Bug, ChevronRight, Download, Smartphone, UserCog } from "lucide-react";
import { errorLogsService } from "@/services/error-logs.service";
import { PageHeader } from "@/components/layout/page-header";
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
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { useErrorLogs, useErrorLogSummary } from "../hooks/use-error-logs";
import { ErrorLogDialog } from "./error-log-dialog";
import { SeverityBadge } from "./severity-badge";

const SOURCES = ["mobile_api", "dashboard_api", "mobile_app"];
const CATEGORIES = [
  "validation",
  "business",
  "not_found",
  "auth",
  "rate_limit",
  "outdated_app",
  "database",
  "external_service",
  "code_bug",
  "client_crash",
  "client_error",
  "slow_request",
];
const SEVERITIES = ["critical", "error", "warning", "info"];
const NO_FILTERS = { severity: "", category: "", code: "", search: "", path: "", who: "", platform: "", appVersion: "", dateFrom: "", dateTo: "" };
const timeFormat = { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" };

/**
 * Error Logs: every error the Mobile API and Dashboard API returned and every error or crash the app
 * reported — newest first, with where it happened, who, which device and app version. Read only.
 */
export function ErrorLogsView() {
  const t = useTranslations();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const errorMessage = useErrorMessage();
  const [source, setSource] = useState("");
  const [sort, setSort] = useState({ by: "occurredAt", dir: "desc" });
  const [openId, setOpenId] = useState(null);
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("error-logs", 20);
  const filters = useFilters(NO_FILTERS, { onChange: resetPage });
  const { data: summary } = useErrorLogSummary();
  const { data, isPending, isError, error, isFetching, refetch } = useErrorLogs({
    page,
    pageSize,
    source,
    ...filters.applied,
    sortBy: sort.by,
    sortDir: sort.dir,
  });

  const onSort = (column) => {
    setSort((current) => ({ by: column, dir: current.by === column && current.dir === "desc" ? "asc" : "desc" }));
    resetPage();
  };
  const [exporting, setExporting] = useState(false);
  const exportCsv = async () => {
    setExporting(true);
    try {
      await errorLogsService.exportCsv({ source, ...filters.applied, sortBy: sort.by, sortDir: sort.dir });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(false);
    }
  };
  const sortProps = { sort, onSort };
  const f = filters.filters;
  const hasFilters = filters.activeCount > 0 || Boolean(source);
  const last = summary?.last24Hours;

  // Clicking a summary card filters the list
  const showOnly = (patch) => {
    filters.clear();
    for (const [key, value] of Object.entries(patch)) filters.set(key)({ target: { value } });
  };

  return (
    <>
      <PageHeader
        title={t("errorLogs.title")}
        description={t("errorLogs.description")}
        actions={
          <Button variant="secondary" onClick={exportCsv} loading={exporting} disabled={!data?.total}>
            <Download className="size-4" aria-hidden />
            {t("common.exportCsv")}
          </Button>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {[
          { key: "total", value: last?.total, onClick: () => showOnly({}) },
          { key: "critical", value: last?.critical, tone: "danger", onClick: () => showOnly({ severity: "critical" }) },
          { key: "errors", value: last?.errors, tone: "danger", onClick: () => showOnly({ severity: "error" }) },
          { key: "serverErrors", value: last?.serverErrors, tone: "danger" },
          { key: "codeBugs", value: last?.codeBugs, tone: "warning", onClick: () => showOnly({ category: "code_bug" }) },
          { key: "appCrashes", value: last?.appCrashes, tone: "warning", onClick: () => showOnly({ category: "client_crash" }) },
        ].map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={card.onClick}
            disabled={!card.onClick}
            className="border-line bg-surface rounded-[var(--radius-panel)] border px-4 py-3 text-start transition-shadow enabled:cursor-pointer enabled:hover:shadow-md"
          >
            <p
              className={cn(
                "text-2xl font-extrabold tabular-nums",
                card.value > 0 && card.tone === "danger" && "text-danger",
                card.value > 0 && card.tone === "warning" && "text-warning",
              )}
            >
              {last ? format.number(card.value) : "—"}
            </p>
            <p className="text-muted text-xs">{t(`errorLogs.summary.${card.key}`)}</p>
          </button>
        ))}
      </div>
      {summary?.topCodes?.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-2 text-[13px]">
          <span className="text-muted">{t("errorLogs.summary.topCodes")}</span>
          {summary.topCodes.map((c) => (
            <button
              key={c.code}
              type="button"
              onClick={() => showOnly({ code: c.code })}
              className="border-line bg-surface hover:bg-paper cursor-pointer rounded-full border px-2.5 py-0.5 font-mono"
              dir="ltr"
            >
              {c.code} <span className="text-muted">×{format.number(c.count)}</span>
            </button>
          ))}
        </div>
      )}

      <Panel>
        <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <StatusTabs
            label={t("errorLogs.fields.source")}
            value={source}
            onChange={(value) => {
              setSource(value);
              resetPage();
            }}
            options={["", ...SOURCES].map((value) => ({
              value,
              label: value ? t(`errorLogs.sources.${value}`) : t("errorLogs.all"),
            }))}
          />
          <div className="flex items-center gap-3">
            {isFetching && !isPending && <Spinner />}
            <FiltersButton open={filters.open} onToggle={filters.toggle} count={filters.activeCount} controls="error-log-filters" />
          </div>
        </div>

        <FilterPanel id="error-log-filters" open={filters.open} onClear={filters.clear} canClear={filters.activeCount > 0}>
          <Field label={t("errorLogs.fields.severity")} htmlFor="ef-severity">
            <Select id="ef-severity" value={f.severity} onChange={filters.set("severity")}>
              <option value="">{t("errorLogs.filters.any")}</option>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {t(`errorLogs.severities.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("errorLogs.fields.category")} htmlFor="ef-category">
            <Select id="ef-category" value={f.category} onChange={filters.set("category")}>
              <option value="">{t("errorLogs.filters.any")}</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`errorLogs.categories.${c}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("errorLogs.fields.code")} htmlFor="ef-code">
            <Input id="ef-code" type="search" dir="ltr" value={f.code} onChange={filters.set("code")} placeholder="OTP_EXPIRED" />
          </Field>
          <Field label={t("errorLogs.filters.search")} htmlFor="ef-search">
            <Input id="ef-search" type="search" value={f.search} onChange={filters.set("search")} />
          </Field>
          <Field label={t("errorLogs.fields.endpoint")} htmlFor="ef-path">
            <Input id="ef-path" type="search" dir="ltr" value={f.path} onChange={filters.set("path")} placeholder="/api/v1/auth/login" />
          </Field>
          <Field label={t("errorLogs.filters.who")} htmlFor="ef-who">
            <Input id="ef-who" type="search" value={f.who} onChange={filters.set("who")} />
          </Field>
          <Field label={t("errorLogs.fields.platform")} htmlFor="ef-platform">
            <Select id="ef-platform" value={f.platform} onChange={filters.set("platform")}>
              <option value="">{t("errorLogs.filters.any")}</option>
              {["android", "ios", "web"].map((p) => (
                <option key={p} value={p}>
                  {t(`errorLogs.platforms.${p}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("errorLogs.fields.appVersion")} htmlFor="ef-version">
            <Input id="ef-version" type="search" dir="ltr" value={f.appVersion} onChange={filters.set("appVersion")} placeholder="1.0.3" />
          </Field>
          <Field label={t("errorLogs.filters.dateFrom")} htmlFor="ef-from">
            <Input id="ef-from" type="date" value={f.dateFrom} max={f.dateTo || undefined} onChange={filters.set("dateFrom")} />
          </Field>
          <Field label={t("errorLogs.filters.dateTo")} htmlFor="ef-to">
            <Input id="ef-to" type="date" value={f.dateTo} min={f.dateFrom || undefined} onChange={filters.set("dateTo")} />
          </Field>
        </FilterPanel>

        {isPending ? (
          <div className="grid h-64 place-items-center">
            <Spinner label={t("common.loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("errorLogs.loadFailed")}
            description={errorMessage(error)}
            action={
              <Button variant="secondary" onClick={() => refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        ) : data.items.length === 0 ? (
          <StateMessage
            icon={Bug}
            title={hasFilters ? t("errorLogs.emptyFiltered") : t("errorLogs.empty")}
            description={hasFilters ? undefined : t("errorLogs.emptyHint")}
            action={
              filters.activeCount > 0 && (
                <Button variant="secondary" onClick={filters.clear}>
                  {t("errorLogs.clearFilters")}
                </Button>
              )
            }
          />
        ) : (
          <>
            <Table dense className="min-w-[1180px]">
              <thead>
                <tr>
                  <SortableTh column="occurredAt" {...sortProps}>{t("errorLogs.fields.occurredAt")}</SortableTh>
                  <SortableTh column="severity" {...sortProps}>{t("errorLogs.fields.severity")}</SortableTh>
                  <SortableTh column="code" {...sortProps}>{t("errorLogs.fields.error")}</SortableTh>
                  <SortableTh column="statusCode" {...sortProps}>{t("errorLogs.fields.endpoint")}</SortableTh>
                  <SortableTh column="source" {...sortProps}>{t("errorLogs.fields.source")}</SortableTh>
                  <Th>{t("errorLogs.fields.who")}</Th>
                  <Th>{t("errorLogs.fields.device")}</Th>
                  <Th className="w-px">
                    <span className="sr-only">{t("common.actions")}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((log) => (
                  <tr
                    key={log.id}
                    onClick={() => setOpenId(log.id)}
                    className="group hover:bg-paper/50 cursor-pointer"
                  >
                    <Td className="whitespace-nowrap">
                      <p className="text-[13px] font-medium">{format.relativeTime(new Date(log.occurredAt), now)}</p>
                      <p className="text-muted text-xs">{format.dateTime(new Date(log.occurredAt), timeFormat)}</p>
                    </Td>
                    <Td>
                      <SeverityBadge severity={log.severity} />
                      <p className="text-muted mt-1 text-xs whitespace-nowrap">{t(`errorLogs.categories.${log.category}`)}</p>
                    </Td>
                    <Td className="max-w-80">
                      <p className="truncate font-mono text-[13px] font-semibold" dir="ltr" title={log.code}>
                        {log.code}
                      </p>
                      {log.message && (
                        <p className="text-muted truncate text-[13px]" title={log.message}>
                          {log.message}
                        </p>
                      )}
                    </Td>
                    <Td className="max-w-72">
                      {log.request ? (
                        <p className="truncate font-mono text-xs" dir="ltr" title={`${log.request.method ?? ""} ${log.request.path ?? ""}`}>
                          <span className="font-semibold">{log.request.method}</span> {log.request.path}
                          {log.request.statusCode && (
                            <span className={cn("ms-1.5 font-semibold", log.request.statusCode >= 500 ? "text-danger" : "text-muted")}>
                              {log.request.statusCode}
                            </span>
                          )}
                          {log.request.durationMs !== null && log.request.durationMs !== undefined && (
                            <span className="text-warning ms-1.5 font-semibold">{format.number(log.request.durationMs)} ms</span>
                          )}
                        </p>
                      ) : (
                        <span className="text-muted text-[13px]">—</span>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap text-[13px]">{t(`errorLogs.sources.${log.source}`)}</Td>
                    <Td className="max-w-56">
                      {log.member ? (
                        <div className="flex items-center gap-1.5 text-[13px]">
                          <Smartphone className="text-muted size-3.5 shrink-0" aria-hidden />
                          <span className="truncate" title={log.member.email ?? log.member.phone ?? ""}>
                            {log.member.name ?? log.member.email ?? log.member.phone}
                          </span>
                        </div>
                      ) : log.admin ? (
                        <div className="flex items-center gap-1.5 text-[13px]">
                          <UserCog className="text-muted size-3.5 shrink-0" aria-hidden />
                          <span className="truncate" title={log.admin.email ?? ""}>
                            {log.admin.name ?? log.admin.email}
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted text-[13px]">{t("errorLogs.anonymous")}</span>
                      )}
                      {log.ip && (
                        <p className="text-muted font-mono text-xs" dir="ltr">
                          {log.ip}
                        </p>
                      )}
                    </Td>
                    <Td className="text-[13px] whitespace-nowrap">
                      {log.device.platform || log.device.appVersion ? (
                        <>
                          <p>
                            {log.device.platform ? t(`errorLogs.platforms.${log.device.platform}`) : "—"}
                            {log.device.appVersion && (
                              <span className="text-muted" dir="ltr">
                                {" "}
                                v{log.device.appVersion}
                              </span>
                            )}
                          </p>
                          {(log.device.deviceModel || log.device.osVersion) && (
                            <p className="text-muted text-xs">
                              {[log.device.deviceModel, log.device.osVersion].filter(Boolean).join(" · ")}
                            </p>
                          )}
                        </>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </Td>
                    <Td>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenId(log.id);
                        }}
                        aria-label={t("errorLogs.openLabel", { code: log.code })}
                      >
                        <ChevronRight className="size-4 rtl:rotate-180" />
                      </Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}
      </Panel>

      <ErrorLogDialog id={openId} onClose={() => setOpenId(null)} />
    </>
  );
}
