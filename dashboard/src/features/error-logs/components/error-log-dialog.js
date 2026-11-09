"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useErrorLog } from "../hooks/use-error-logs";
import { SeverityBadge } from "./severity-badge";

const timeFormat = { dateStyle: "medium", timeStyle: "medium" };

/** A label and value; nothing when the value is empty. */
function Row({ label, children, mono = false }) {
  if (children === null || children === undefined || children === "") return null;
  return (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)] gap-3 py-1.5 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className={mono ? "font-mono text-[13px] break-all" : "break-words"} dir={mono ? "ltr" : undefined}>
        {children}
      </dd>
    </div>
  );
}

function Block({ title, children }) {
  return (
    <section className="border-line border-t pt-3">
      <h3 className="text-muted mb-1 text-xs font-bold tracking-wide uppercase">{title}</h3>
      {children}
    </section>
  );
}

/** Long internal text (detail, stack trace, context): scrolls, always left-to-right. */
function Pre({ children }) {
  return (
    <pre dir="ltr" className="bg-paper/80 max-h-64 overflow-auto rounded-[var(--radius-control)] p-3 font-mono text-xs break-all whitespace-pre-wrap">
      {children}
    </pre>
  );
}

/** Everything about one error: what, where, who, device, and the internal detail / stack / context. */
export function ErrorLogDialog({ id, onClose }) {
  const t = useTranslations("errorLogs");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { data: log, isPending, isError, error } = useErrorLog(id);
  if (!id) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(log, null, 2));
      toast.success(t("detail.copied"));
    } catch {
      toast.error(t("detail.copyFailed"));
    }
  };

  return (
    <Dialog open onClose={onClose} title={t("detail.title")} closeLabel={tc("close")} wide>
      {isPending ? (
        <div className="grid h-40 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
        <p className="text-danger text-sm">{errorMessage(error)}</p>
      ) : (
        <div className="relative flex max-h-[70vh] flex-col gap-3 overflow-y-auto pe-1">
          <div className="flex flex-wrap items-center gap-2">
            <SeverityBadge severity={log.severity} />
            <span className="font-mono text-sm font-semibold" dir="ltr">
              {log.code}
            </span>
            <span className="text-muted text-sm">· {t(`sources.${log.source}`)} · {t(`categories.${log.category}`)}</span>
          </div>
          {log.message && <p className="text-sm">{log.message}</p>}

          <dl>
            <Row label={t("fields.occurredAt")}>{format.dateTime(new Date(log.occurredAt), timeFormat)}</Row>
            <Row label={t("fields.id")} mono>
              {log.id}
            </Row>
          </dl>

          {log.request && (
            <Block title={t("detail.request")}>
              <dl>
                <Row label={t("fields.endpoint")} mono>
                  {[log.request.method, log.request.path].filter(Boolean).join(" ")}
                </Row>
                <Row label={t("fields.query")} mono>
                  {log.request.query}
                </Row>
                <Row label={t("fields.statusCode")} mono>
                  {log.request.statusCode}
                </Row>
                <Row label={t("fields.apiVersion")} mono>
                  {log.request.apiVersion}
                </Row>
              </dl>
            </Block>
          )}

          <Block title={t("detail.who")}>
            <dl>
              {log.member && (
                <Row label={t("fields.member")}>
                  {log.member.name ?? "—"}
                  <span className="text-muted block text-[13px]" dir="ltr">
                    {[log.member.email, log.member.phone].filter(Boolean).join(" · ")}
                  </span>
                </Row>
              )}
              {log.admin && (
                <Row label={t("fields.admin")}>
                  {log.admin.name ?? "—"}
                  <span className="text-muted block text-[13px]" dir="ltr">
                    {log.admin.email}
                  </span>
                </Row>
              )}
              {!log.member && !log.admin && <p className="text-muted text-sm">{t("detail.anonymous")}</p>}
              <Row label={t("fields.ip")} mono>
                {log.ip}
              </Row>
              <Row label={t("fields.locale")} mono>
                {log.locale}
              </Row>
            </dl>
          </Block>

          {(log.device.platform || log.device.appVersion || log.userAgent) && (
            <Block title={t("detail.device")}>
              <dl>
                <Row label={t("fields.platform")}>{log.device.platform}</Row>
                <Row label={t("fields.appVersion")} mono>
                  {log.device.appVersion}
                </Row>
                <Row label={t("fields.osVersion")} mono>
                  {log.device.osVersion}
                </Row>
                <Row label={t("fields.deviceModel")}>{log.device.deviceModel}</Row>
                <Row label={t("fields.deviceId")} mono>
                  {log.device.deviceId}
                </Row>
                <Row label={t("fields.userAgent")} mono>
                  {log.userAgent}
                </Row>
              </dl>
            </Block>
          )}

          {log.detail && (
            <Block title={t("fields.detail")}>
              <Pre>{log.detail}</Pre>
            </Block>
          )}
          {log.stack && (
            <Block title={t("fields.stack")}>
              <Pre>{log.stack}</Pre>
            </Block>
          )}
          {log.context && Object.keys(log.context).length > 0 && (
            <Block title={t("fields.context")}>
              <Pre>{JSON.stringify(log.context, null, 2)}</Pre>
            </Block>
          )}

          <div className="bg-surface sticky bottom-0 flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={copy}>
              <Copy className="size-4" aria-hidden />
              {t("detail.copy")}
            </Button>
            <Button onClick={onClose}>{tc("close")}</Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
