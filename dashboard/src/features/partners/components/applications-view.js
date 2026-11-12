"use client";

import { useState } from "react";
import { useFormatter, useLocale, useNow, useTranslations } from "next-intl";
import { AlertCircle, FileSignature, Search, Settings2 } from "lucide-react";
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
import { useApplications } from "../hooks/use-partners";
import { CompanyLogo, PARTNER_TONE, pickName } from "../partners-ui";
import { PartnerSettingsDialog } from "./partner-settings-dialog";

/** Partners -> Applications: companies that applied, until their agreement is verified; the team's turn first. */
export function ApplicationsView() {
  const t = useTranslations("partners.applications");
  const ts = useTranslations("partners.status");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const [tab, setTab] = useState("waiting");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const q = useDebouncedValue(search.trim(), 300);
  const [settings, setSettings] = useState(false);
  const { data, isPending, isError, error, refetch, isFetching } = useApplications({ tab, q, page, pageSize });
  const counts = data?.counts ?? { waiting: 0, company: 0, declined: 0, all: 0 };
  const rows = data?.applications ?? [];
  const when = (v) => (v ? format.relativeTime(new Date(v), now) : "—");

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <>
            <Button variant="secondary" onClick={() => setSettings(true)}>
              <Settings2 className="size-4" aria-hidden />
              {t("settings")}
            </Button>
            <AddCompanyButton />
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <StatusTabs
          label={t("tabs")}
          value={tab}
          onChange={(k) => (setTab(k), setPage(1))}
          options={["waiting", "company", "declined", "all"].map((k) => ({
            value: k,
            label: t(`tab.${k}`, { count: counts[k] }),
            tooltip: t(`tabHint.${k}`),
          }))}
        />
        <div className="relative w-full sm:w-80">
          <Search
            className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            value={search}
            onChange={(e) => (setSearch(e.target.value), setPage(1))}
            placeholder={t("search")}
            aria-label={t("search")}
            className="ps-9"
          />
        </div>
      </div>

      <Panel>
        {isPending ? (
          <div className="grid h-40 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("loadFailed")}
            description={errorMessage(error)}
            action={
              <Button variant="secondary" onClick={() => refetch()}>
                {tc("retry")}
              </Button>
            }
          />
        ) : rows.length === 0 ? (
          <StateMessage
            icon={FileSignature}
            title={q ? t("noMatch") : t(`empty.${tab}`)}
            description={q ? undefined : t("emptyText")}
          />
        ) : (
          <Table className={isFetching ? "opacity-70 transition-opacity" : undefined}>
            <thead>
              <tr>
                <Th>{t("company")}</Th>
                <Th>{t("status")}</Th>
                <Th className="max-md:hidden">{t("contact")}</Th>
                <Th className="max-lg:hidden">{t("categories")}</Th>
                <Th>{t("since")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const name = pickName(locale, a.nameEn, a.nameAr) || a.legalName || t("unnamed");
                return (
                  <tr
                    key={a.id}
                    tabIndex={0}
                    onClick={() => router.push(`/applications/${a.id}`)}
                    onKeyDown={(e) => e.key === "Enter" && router.push(`/applications/${a.id}`)}
                    className="hover:bg-paper/60 focus-visible:bg-paper/60 cursor-pointer outline-none"
                  >
                    <Td>
                      <span className="flex items-center gap-3">
                        <CompanyLogo src={a.logo} name={name} className="size-9" />
                        <span className="min-w-0">
                          <span className="text-ink block truncate font-medium">{name}</span>
                          <span className="text-muted block text-[12.5px]">
                            <bdi>{a.ref}</bdi>
                            {a.legalName && a.legalName !== name && (
                              <>
                                {" · "}
                                <bdi>{a.legalName}</bdi>
                              </>
                            )}
                          </span>
                        </span>
                      </span>
                    </Td>
                    <Td>
                      <span className="flex flex-col items-start gap-1">
                        <Badge tone={PARTNER_TONE[a.partnerStatus]} dot>
                          {ts(a.partnerStatus)}
                        </Badge>
                        {a.invited ? (
                          <span className="text-muted text-[12px]">{t("invited")}</span>
                        ) : (
                          a.waitingFor && (
                            <span className="text-muted text-[12px]">
                              {t(`waitingFor.${a.waitingFor}`)}
                            </span>
                          )
                        )}
                      </span>
                    </Td>
                    <Td className="max-md:hidden">
                      <span className="text-ink block">{a.contactName || "—"}</span>
                      <span className="text-muted block text-[12.5px]">
                        <bdi dir="ltr">{a.contactEmail}</bdi>
                      </span>
                    </Td>
                    <Td className="text-muted max-lg:hidden">
                      {t("categoryCount", { count: a.categories.length })}
                    </Td>
                    <Td className="text-muted whitespace-nowrap">
                      <span className="text-ink block">
                        {when(a.partnerStatusAt ?? a.submittedAt)}
                      </span>
                      {a.submittedAt && (
                        <span className="block text-[12px]">
                          {t("sent", {
                            when: format.dateTime(new Date(a.submittedAt), { dateStyle: "medium" }),
                          })}
                        </span>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        {data?.applications?.length > 0 && <Pagination page={page} pageSize={pageSize} total={data.total ?? 0} onPageChange={setPage} onPageSizeChange={(n) => (setPageSize(n), setPage(1))} />}
      </Panel>
      {settings && <PartnerSettingsDialog onClose={() => setSettings(false)} />}
    </>
  );
}
