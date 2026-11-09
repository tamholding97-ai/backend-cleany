"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { CheckCircle2, Smartphone, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useTestPush } from "../hooks/use-notifications";
import { MemberPicker } from "./member-picker";

/** Sends a test push to one member's phones (not saved in their inbox) and shows what Firebase said per phone. */
export function TestPushPanel() {
  const t = useTranslations("notificationsPage.test");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const test = useTestPush();
  const [member, setMember] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const send = () => {
    setError(null);
    setResult(null);
    test.mutate(member.id, { onSuccess: setResult, onError: (err) => setError(errorMessage(err)) });
  };

  return (
    <Panel>
      <PanelHeader title={t("title")} description={t("description")} />
      <div className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t("member")} htmlFor="test-push-member" className="min-w-72 flex-1">
            <MemberPicker id="test-push-member" value={member} onChange={setMember} />
          </Field>
          <Button onClick={send} disabled={!member} loading={test.isPending}>
            <Smartphone className="size-4" aria-hidden />
            {t("send")}
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        {result &&
          (!result.pushConfigured ? (
            <p className="text-warning text-sm">{t("notConfigured")}</p>
          ) : result.devices.length === 0 ? (
            <p className="text-muted text-sm">{t("noDevices")}</p>
          ) : (
            <ul className="border-line divide-line divide-y rounded-lg border text-sm">
              {result.devices.map((d) => (
                <li key={d.deviceId} className="flex flex-wrap items-start gap-3 px-3 py-2.5">
                  {d.outcome === "sent" ? (
                    <CheckCircle2 className="text-success mt-0.5 size-4 shrink-0" aria-hidden />
                  ) : (
                    <XCircle className="text-danger mt-0.5 size-4 shrink-0" aria-hidden />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-ink font-medium">
                      {d.platform === "ios" ? "iPhone" : "Android"} {d.osVersion ?? ""} · {t("app", { version: d.appVersion ?? "?" })}
                    </p>
                    <p className="text-muted text-xs">{t("lastSeen", { date: format.dateTime(new Date(d.lastSeenAt), { dateStyle: "medium", timeStyle: "short" }) })}</p>
                    <p className={d.outcome === "sent" ? "text-success" : "text-danger"}>{t(`outcome.${d.outcome}`)}</p>
                    {d.error && (
                      <p className="text-muted mt-0.5 font-mono text-xs break-all" dir="ltr">
                        {d.error}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ))}
      </div>
    </Panel>
  );
}
