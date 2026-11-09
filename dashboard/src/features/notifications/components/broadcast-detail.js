"use client";

import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useRouter } from "@/i18n/navigation";
import { useBroadcast } from "../hooks/use-notifications";
import { DeliveryStatus } from "./delivery-status";

const dateFormat = { dateStyle: "medium", timeStyle: "short" };

/** One sent message in full, in both languages, with who got it and how it was delivered. */
export function BroadcastDetail({ id }) {
  const t = useTranslations("notificationsPage");
  const ts = useTranslations("members.segments");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const { data: b, isPending, isError, error, refetch } = useBroadcast(id);

  // Back to the list where it was left (page, scroll); straight to the list when opened directly
  const back = () => (window.history.length > 1 ? router.back() : router.push("/notifications"));

  const audience = !b
    ? ""
    : b.audience.type === "all"
      ? t("audience.all")
      : b.audience.type === "segment"
        ? t("audience.segmentNamed", { name: ts(`${b.audience.segment}.label`) })
        : `${b.audience.member?.name ?? ""} · ${b.audience.member?.email ?? ""}`;

  return (
    <>
      <div className="mb-4">
        <Button variant="ghost" size="sm" onClick={back} className="-ms-2" tooltip={t("detail.backTooltip")}>
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
          {t("detail.back")}
        </Button>
      </div>

      {isPending ? (
        <Panel className="grid h-64 place-items-center">
          <Spinner label={tc("loading")} />
        </Panel>
      ) : isError ? (
        <Panel>
          <StateMessage
            icon={AlertCircle}
            title={error?.code === "NOTIFICATION_NOT_FOUND" ? t("detail.notFound") : t("detail.loadFailed")}
            description={error?.code === "NOTIFICATION_NOT_FOUND" ? undefined : errorMessage(error)}
            action={
              error?.code === "NOTIFICATION_NOT_FOUND" ? (
                <Button variant="secondary" onClick={() => router.push("/notifications")}>{t("detail.back")}</Button>
              ) : (
                <Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>
              )
            }
          />
        </Panel>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
          <div className="flex flex-col gap-5">
            <Panel>
              <PanelHeader title={t("detail.english")} />
              <div className="px-5 py-4" dir="ltr" lang="en">
                <h1 className="break-words text-lg font-semibold">{b.titleEn}</h1>
                <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-ink/85">{b.bodyEn}</p>
              </div>
            </Panel>
            <Panel>
              <PanelHeader title={t("detail.arabic")} />
              <div className="px-5 py-4" dir="rtl" lang="ar">
                <h2 className="break-words text-lg font-semibold">{b.titleAr}</h2>
                <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-ink/85">{b.bodyAr}</p>
              </div>
            </Panel>
          </div>

          <Panel className="h-fit">
            <PanelHeader title={t("detail.details")} />
            <dl className="flex flex-col gap-4 px-5 py-4 text-sm">
              <div>
                <dt className="text-xs text-muted">{t("detail.sentAt")}</dt>
                <dd>{format.dateTime(new Date(b.createdAt), dateFormat)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t("detail.sentBy")}</dt>
                <dd>{b.sentBy?.name ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t("detail.audience")}</dt>
                <dd className="break-words">{audience}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t("detail.recipients")}</dt>
                <dd className="tabular-nums">{format.number(b.recipients)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t("detail.delivery")}</dt>
                <dd>
                  <DeliveryStatus broadcast={b} />
                </dd>
              </div>
              {b.finishedAt && (
                <div>
                  <dt className="text-xs text-muted">{t("detail.finishedAt")}</dt>
                  <dd>{format.dateTime(new Date(b.finishedAt), dateFormat)}</dd>
                </div>
              )}
            </dl>
          </Panel>
        </div>
      )}
    </>
  );
}
