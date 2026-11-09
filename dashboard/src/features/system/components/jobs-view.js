"use client";

import { useFormatter, useNow, useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertCircle, Play, Timer } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useJobs, useRunJob } from "../hooks/use-system";

const TONES = { succeeded: "success", failed: "danger", running: "warning" };

/** Super Admin -> Background jobs: each job, how often it runs, its last run, and "Run now". */
export function JobsView() {
  const t = useTranslations("jobs");
  const tc = useTranslations("common");
  const format = useFormatter();
  const now = useNow({ updateInterval: 30_000 });
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, refetch } = useJobs();
  const run = useRunJob();
  const every = (m) => (m % 1440 === 0 ? t("everyDays", { count: m / 1440 }) : m % 60 === 0 ? t("everyHours", { count: m / 60 }) : t("everyMinutes", { count: m }));

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {data && !data.enabled && <p className="bg-warning-soft text-ink mb-4 rounded-xl px-4 py-3 text-sm">{t("disabled")}</p>}
      <Panel>
        {isPending ? (
          <div className="grid h-48 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : (
          <Table className="min-w-[860px]">
            <thead>
              <tr>
                <Th>{t("columns.job")}</Th>
                <Th>{t("columns.every")}</Th>
                <Th>{t("columns.lastRun")}</Th>
                <Th>{t("columns.result")}</Th>
                <Th>{t("columns.lastSuccess")}</Th>
                <Th className="w-px" />
              </tr>
            </thead>
            <tbody>
              {data.items.map((j) => (
                <tr key={j.name}>
                  <Td>
                    <p className="text-ink flex items-center gap-2 font-medium">
                      <Timer className="text-muted size-4" aria-hidden />
                      <span className="font-mono text-[13px]">{j.name}</span>
                    </p>
                    <p className="text-muted mt-0.5 max-w-md text-[12.5px]">{j.description}</p>
                  </Td>
                  <Td className="text-[13px] whitespace-nowrap">{every(j.everyMinutes)}</Td>
                  <Td className="text-[13px] whitespace-nowrap">
                    {j.lastRun ? (
                      <span title={format.dateTime(new Date(j.lastRun.startedAt), { dateStyle: "medium", timeStyle: "medium" })}>
                        {format.relativeTime(new Date(j.lastRun.startedAt), now)}
                        {j.lastRun.trigger === "manual" && <span className="text-muted"> · {t("manual")}</span>}
                      </span>
                    ) : (
                      <span className="text-muted">{t("never")}</span>
                    )}
                  </Td>
                  <Td className="max-w-80">
                    {j.lastRun ? (
                      <>
                        <Badge tone={TONES[j.lastRun.status] ?? "neutral"} dot>
                          {t(`status.${j.lastRun.status}`)}
                        </Badge>
                        {j.lastRun.error && <p className="text-danger mt-1 truncate text-[12px]" title={j.lastRun.error}>{j.lastRun.error}</p>}
                        {j.lastRun.result && !j.lastRun.error && (
                          <p className="text-muted mt-1 truncate font-mono text-[11.5px]" title={JSON.stringify(j.lastRun.result)} dir="ltr">
                            {JSON.stringify(j.lastRun.result)}
                          </p>
                        )}
                      </>
                    ) : (
                      "—"
                    )}
                    {j.failedLast24h > 0 && <p className="text-danger mt-1 text-[12px]">{t("failed24h", { count: j.failedLast24h })}</p>}
                  </Td>
                  <Td className="text-muted text-[13px] whitespace-nowrap">{j.lastSuccessAt ? format.relativeTime(new Date(j.lastSuccessAt), now) : "—"}</Td>
                  <Td>
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={run.isPending && run.variables === j.name}
                      onClick={() =>
                        run.mutate(j.name, {
                          onSuccess: (r) => (r.status === "succeeded" ? toast.success(t("ran", { name: j.name })) : toast.error(r.error ?? t("status.failed"))),
                          onError: (e) => toast.error(errorMessage(e)),
                        })
                      }
                    >
                      <Play className="size-3.5" aria-hidden />
                      {t("runNow")}
                    </Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
    </>
  );
}
