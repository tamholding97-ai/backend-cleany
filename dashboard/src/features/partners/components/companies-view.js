"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, Building2, CircleCheck, CircleDashed, Search } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { AddCompanyButton } from "./add-company";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { useCompanies } from "../hooks/use-partners";
import { ACCOUNT_TONE, CompanyLogo, pct, pickName, PROFILE_TONE } from "../partners-ui";

const TABS = ["all", "ready", "profiles", "active", "waiting", "suspended"];

/** Partners -> Companies: partner companies whose agreement is verified, with what each still needs. */
export function CompaniesView() {
  const t = useTranslations("partners.companies");
  const ta = useTranslations("partners.account");
  const tp = useTranslations("partners.profileStatus");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const q = useDebouncedValue(search.trim(), 300);
  const { data, isPending, isError, error, refetch, isFetching } = useCompanies({ tab, q, page, pageSize });
  const counts = data?.counts ?? Object.fromEntries(TABS.map((k) => [k, 0]));
  const rows = data?.companies ?? [];

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} actions={<AddCompanyButton />} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <StatusTabs label={t("tabs")} value={tab} onChange={(k) => (setTab(k), setPage(1))} options={TABS.map((k) => ({ value: k, label: t(`tab.${k}`, { count: counts[k] }), tooltip: t(`tabHint.${k}`) }))} />
        <div className="relative w-full sm:w-80">
          <Search className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
          <Input value={search} onChange={(e) => (setSearch(e.target.value), setPage(1))} placeholder={t("search")} aria-label={t("search")} className="ps-9" />
        </div>
      </div>

      <Panel>
        {isPending ? (
          <div className="grid h-40 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : rows.length === 0 ? (
          <StateMessage icon={Building2} title={q ? t("noMatch") : t(`empty.${tab}`)} description={q ? undefined : t("emptyText")} />
        ) : (
          <Table className={isFetching ? "opacity-70 transition-opacity" : undefined}>
            <thead>
              <tr>
                <Th>{t("company")}</Th>
                <Th>{t("account")}</Th>
                <Th className="max-md:hidden">{t("profile")}</Th>
                <Th className="max-lg:hidden">{t("services")}</Th>
                <Th className="text-end">{t("balance")}</Th>
                <Th className="max-lg:hidden text-end">{t("fee")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => {
                const name = pickName(locale, c.nameEn, c.nameAr) || c.legalName;
                const go = () => router.push(`/companies/${c.id}`);
                return (
                  <tr key={c.id} tabIndex={0} onClick={go} onKeyDown={(e) => e.key === "Enter" && go()} className="hover:bg-paper/60 focus-visible:bg-paper/60 cursor-pointer outline-none">
                    <Td>
                      <span className="flex items-center gap-3">
                        <CompanyLogo src={c.logo} name={name} className="size-9" />
                        <span className="min-w-0">
                          <span className="text-ink block truncate font-medium">{name}</span>
                          <span className="text-muted flex items-center gap-1.5 text-[12.5px]">
                            <bdi>{c.ref}</bdi>
                            <span aria-hidden>·</span>
                            <span className={cn("inline-flex items-center gap-1", c.visible ? "text-success" : "text-muted")}>
                              {c.visible ? <CircleCheck className="size-3.5" aria-hidden /> : <CircleDashed className="size-3.5" aria-hidden />}
                              {c.visible ? t("visible") : t("hidden")}
                            </span>
                          </span>
                        </span>
                      </span>
                    </Td>
                    <Td>
                      <span className="flex flex-col items-start gap-1">
                        <Badge tone={c.ready ? "brand" : ACCOUNT_TONE[c.accountStatus]} dot>
                          {c.ready ? t("ready") : ta(c.accountStatus)}
                        </Badge>
                        {c.accountStatus === "pending" && !c.ready && c.needed > 0 && <span className="text-muted text-[12px]">{t("needs", { amount: formatMoney(c.needed, locale) })}</span>}
                        {c.pendingTransfers > 0 && <span className="text-warning text-[12px]">{t("transfers", { count: c.pendingTransfers })}</span>}
                      </span>
                    </Td>
                    <Td className="max-md:hidden">
                      <Badge tone={PROFILE_TONE[c.profileStatus]}>{tp(c.profileStatus)}</Badge>
                    </Td>
                    <Td className="text-muted max-lg:hidden">{t("liveOf", { live: c.liveServices, categories: c.categories })}</Td>
                    <Td className="text-end tabular-nums whitespace-nowrap">{formatMoney(c.balance, locale)}</Td>
                    <Td className="text-muted max-lg:hidden text-end tabular-nums">{c.commissionPct === null ? "—" : pct(c.commissionPct)}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        {data?.companies?.length > 0 && <Pagination page={page} pageSize={pageSize} total={data.total ?? 0} onPageChange={setPage} onPageSizeChange={(n) => (setPageSize(n), setPage(1))} />}
      </Panel>
    </>
  );
}
