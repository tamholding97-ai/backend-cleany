"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { AlertCircle, AlertTriangle, BellOff } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { Tooltip } from "@/components/ui/tooltip";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useBroadcasts } from "../hooks/use-notifications";
import { ComposePanel } from "./compose-panel";
import { NotificationTypesPanel } from "./notification-types-panel";
import { TestPushPanel } from "./test-push-panel";
import { DeliveryStatus } from "./delivery-status";

const dateFormat = {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
};

export function NotificationsView() {
  const t = useTranslations("notificationsPage");
  const ts = useTranslations("members.segments");
  const tc = useTranslations("common");
  const format = useFormatter();
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const open = (b) => router.push(`/notifications/${b.id}`);
  const { page, setPage, pageSize, setPageSize } = usePagination("broadcasts");
  const { data, isPending, isError, error, refetch } = useBroadcasts({ page, pageSize });

  const audienceText = (b) =>
    b.audience.type === "all"
      ? t("audience.all")
      : b.audience.type === "segment"
        ? t("audience.segmentNamed", { name: ts(`${b.audience.segment}.label`) })
        : t("audience.memberNamed", { name: b.audience.member?.name ?? "" });

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      {data && !data.pushConfigured && (
        <div
          role="status"
          className="bg-warning-soft text-warning mb-4 flex items-start gap-3 rounded-[var(--radius-panel)] border border-[#efd08f] px-4 py-3 text-sm"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{t("pushNotConfigured")}</p>
        </div>
      )}

      <div className="flex flex-col gap-5">
        <NotificationTypesPanel />
        <ComposePanel />
        <TestPushPanel />

        <Panel>
          <PanelHeader title={t("history.title")} description={t("history.description")} />
          {isPending ? (
            <div className="grid h-40 place-items-center">
              <Spinner label={tc("loading")} />
            </div>
          ) : isError ? (
            <StateMessage
              icon={AlertCircle}
              title={t("history.loadFailed")}
              description={errorMessage(error)}
              action={
                <Button variant="secondary" onClick={() => refetch()}>
                  {tc("retry")}
                </Button>
              }
            />
          ) : data.items.length === 0 ? (
            <StateMessage icon={BellOff} title={t("history.empty")} />
          ) : (
            <>
              <Table dense className="min-w-[900px]">
                <thead>
                  <tr>
                    <Th>{t("history.columns.sent")}</Th>
                    <Th>{t("history.columns.message")}</Th>
                    <Th>{t("history.columns.audience")}</Th>
                    <Th className="text-end">{t("history.columns.recipients")}</Th>
                    <Th>{t("history.columns.delivery")}</Th>
                    <Th>{t("history.columns.sentBy")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((b) => {
                    const title = locale === "ar" ? b.titleAr : b.titleEn;
                    const body = locale === "ar" ? b.bodyAr : b.bodyEn;
                    return (
                      <tr
                        key={b.id}
                        tabIndex={0}
                        aria-label={t("history.openMessage", { title })}
                        onClick={() => open(b)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            open(b);
                          }
                        }}
                        className="hover:bg-paper/50 focus-visible:bg-paper/50 cursor-pointer focus-visible:outline-none"
                      >
                        <Td className="text-muted text-[13px] whitespace-nowrap">
                          {format.dateTime(new Date(b.createdAt), dateFormat)}
                        </Td>
                        {/* One line each, cut with "…"; the full text shows on hover */}
                        <Td className="max-w-md">
                          <Tooltip content={title} wide onlyIfTruncated>
                            <p className="truncate font-medium">{title}</p>
                          </Tooltip>
                          <Tooltip content={body} wide onlyIfTruncated>
                            <p className="text-muted truncate text-[13px]">{body}</p>
                          </Tooltip>
                        </Td>
                        <Td className="text-[13px]">
                          <p>{audienceText(b)}</p>
                          <p className="text-muted text-xs">{b.type?.name}</p>
                        </Td>
                        <Td className="text-end tabular-nums">{format.number(b.recipients)}</Td>
                        <Td className="text-[13px] whitespace-nowrap">
                          <DeliveryStatus broadcast={b} />
                        </Td>
                        <Td className="text-muted text-[13px] whitespace-nowrap">
                          {b.sentBy?.name ?? "—"}
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
              <Pagination
                page={page}
                pageSize={pageSize}
                total={data.total}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            </>
          )}
        </Panel>
      </div>
    </>
  );
}
