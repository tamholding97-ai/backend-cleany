"use client";

import { Fragment, useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertCircle, ChevronDown, ClipboardList, Download, Search } from "lucide-react";
import { byChangeField, CHANGE_ACTION_TEXT, CHANGE_FIELDS, changeArea, changeValueText } from "@cleany/rules/change-log";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FilterPanel, FiltersButton, useFilters } from "@/components/ui/filter-panel";
import { Input, Select } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { systemService } from "@/services/system.service";
import { useAuditActions, useAuditLog } from "../hooks/use-system";

const NO_FILTERS = { action: "", actor: "", companyId: "", dateFrom: "", dateTo: "" };
const show = (v) => (v === null || v === undefined || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

/**
 * System -> Audit log: who changed what, newest first; a row opens its before / after. Delivery 7: the companies'
 * logins' changes too (their change log), with the company, filtered by who (Cleany's team or the companies) and by
 * company; the change log's entries read with their fields' names.
 */
export function AuditLogView() {
  const t = useTranslations("auditLog");
  const tc = useTranslations("common");
  const locale = useLocale();
  const lang = locale === "ar" ? "ar" : "en";
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search.trim(), 300);
  const [openId, setOpenId] = useState(null);
  const [exporting, setExporting] = useState(false);
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("audit-log");
  const filters = useFilters(NO_FILTERS, { onChange: resetPage });
  const query = { search: debounced || undefined, ...filters.applied };
  const { data, isPending, isError, error, isFetching, refetch } = useAuditLog({ ...query, page, pageSize });
  const { data: actions } = useAuditActions();
  const f = filters.filters;

  const exportCsv = async () => {
    setExporting(true);
    try {
      await systemService.auditLogCsv(query);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Button variant="secondary" onClick={exportCsv} loading={exporting} disabled={!data?.total}>
            <Download className="size-4" aria-hidden />
            {tc("exportCsv")}
          </Button>
        }
      />
      <Panel>
        <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <div className="relative w-full max-w-sm">
            <Search className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
            <Input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                resetPage();
              }}
              placeholder={t("search")}
              aria-label={t("search")}
              className="ps-9"
            />
          </div>
          <div className="flex items-center gap-3">
            {isFetching && !isPending && <Spinner />}
            <FiltersButton open={filters.open} onToggle={filters.toggle} count={filters.activeCount} controls="audit-filters" />
          </div>
        </div>
        <FilterPanel id="audit-filters" open={filters.open} onClear={filters.clear} canClear={filters.activeCount > 0}>
          <Field label={t("columns.action")} htmlFor="af-action">
            <Select id="af-action" value={f.action} onChange={filters.set("action")}>
              <option value="">{t("allActions")}</option>
              {(actions?.items ?? []).map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("who")} htmlFor="af-actor">
            <Select id="af-actor" value={f.actor} onChange={filters.set("actor")}>
              <option value="">{t("everyone")}</option>
              <option value="team">{t("team")}</option>
              <option value="companies">{t("companies")}</option>
            </Select>
          </Field>
          <Field label={t("company")} htmlFor="af-company">
            <Select id="af-company" value={f.companyId} onChange={filters.set("companyId")}>
              <option value="">{t("allCompanies")}</option>
              {(actions?.companies ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {lang === "ar" ? c.nameAr || c.nameEn : c.nameEn}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("from")} htmlFor="af-from">
            <Input id="af-from" type="date" value={f.dateFrom} max={f.dateTo || undefined} onChange={filters.set("dateFrom")} />
          </Field>
          <Field label={t("to")} htmlFor="af-to">
            <Input id="af-to" type="date" value={f.dateTo} min={f.dateFrom || undefined} onChange={filters.set("dateTo")} />
          </Field>
        </FilterPanel>

        {isPending ? (
          <div className="grid h-48 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : data.items.length === 0 ? (
          <StateMessage icon={ClipboardList} title={t("empty")} />
        ) : (
          <>
            <Table className="min-w-[900px]">
              <thead>
                <tr>
                  <Th>{t("columns.when")}</Th>
                  <Th>{t("columns.by")}</Th>
                  <Th>{t("columns.action")}</Th>
                  <Th>{t("columns.summary")}</Th>
                  <Th className="w-px" />
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => {
                  const open = openId === r.id;
                  const hasMore = Boolean(r.changes || r.ip);
                  // The change log's entries (delivery 7) read with their fields' names and values
                  const logged = changeArea(r.action) !== "other";
                  const company = r.company && (lang === "ar" ? r.company.nameAr || r.company.nameEn : r.company.nameEn);
                  const fromCompany = r.actor?.type === "company_user" || r.actor?.type === "staff";
                  return (
                    <Fragment key={r.id}>
                      <tr className={cn(hasMore && "hover:bg-paper/50 cursor-pointer")} onClick={() => hasMore && setOpenId(open ? null : r.id)}>
                        <Td className="text-[13px] whitespace-nowrap">{format.dateTime(new Date(r.at), { dateStyle: "medium", timeStyle: "short" })}</Td>
                        <Td className="text-[13px]">
                          {fromCompany ? (
                            <>
                              <span className="font-medium">{r.actor.name || "—"}</span>
                              <span className="text-muted block text-[12px]">{t(r.actor.type === "staff" ? "byStaff" : "byLogin", { company: company || "—" })}</span>
                            </>
                          ) : r.by ? (
                            <>
                              <span className="font-medium">{r.by.name}</span>
                              <span className="text-muted block text-[12px]" dir="ltr">
                                {r.by.email}
                              </span>
                            </>
                          ) : (
                            <span className="text-muted">{t("system")}</span>
                          )}
                        </Td>
                        <Td className="text-[12.5px] whitespace-nowrap">
                          <span className="font-mono">{r.action}</span>
                          {CHANGE_ACTION_TEXT[r.action] && <span className="text-muted block text-[12px]">{CHANGE_ACTION_TEXT[r.action][lang]}</span>}
                        </Td>
                        <Td className="max-w-md text-[13px]">
                          <span className="block truncate" title={r.summary ?? undefined}>
                            {r.summary ?? "—"}
                          </span>
                          {company && !fromCompany && <span className="text-muted block truncate text-[12px]">{company}</span>}
                        </Td>
                        <Td>{hasMore && <ChevronDown className={cn("text-muted size-4 transition-transform", open && "rotate-180")} aria-label={t("details")} />}</Td>
                      </tr>
                      {open && (
                        <tr className="bg-paper/40">
                          <td colSpan={5} className="border-line border-b px-5 py-3">
                            {r.changes && (
                              <table className="mb-2 text-[12.5px]">
                                <thead>
                                  <tr className="text-muted">
                                    <th className="pe-6 text-start font-medium">{t("field")}</th>
                                    <th className="pe-6 text-start font-medium">{t("before")}</th>
                                    <th className="text-start font-medium">{t("after")}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(logged ? Object.entries(r.changes).sort(([a], [b]) => byChangeField(a, b)) : Object.entries(r.changes)).map(([field, [before, after]]) => {
                                    const named = logged && CHANGE_FIELDS[field];
                                    const text = (v) => (named ? changeValueText(field, v, lang) : show(v));
                                    return (
                                      <tr key={field}>
                                        <td className={cn("pe-6", !named && "font-mono")}>{named ? named.label[lang] : field}</td>
                                        <td className="text-muted max-w-xs truncate pe-6" title={text(before)}>
                                          {text(before)}
                                        </td>
                                        <td className="text-ink max-w-xs truncate" title={text(after)}>
                                          {text(after)}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            )}
                            <p className="text-muted text-[12px]" dir="ltr">
                              {[r.entityType && `${r.entityType}${r.entityId ? ` ${r.entityId}` : ""}`, r.ip, r.userAgent].filter(Boolean).join(" · ")}
                            </p>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}
      </Panel>
    </>
  );
}
