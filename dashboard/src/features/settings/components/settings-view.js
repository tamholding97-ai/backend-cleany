"use client";

import { useTranslations } from "next-intl";
import { AlertCircle } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useSettings } from "../hooks/use-settings";
import { SettingsForm } from "./settings-form";

export function SettingsView() {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, refetch } = useSettings();

  return (
    <>
      <PageHeader title={t("settings.title")} description={t("settings.description")} />
      <Panel className="max-w-3xl">
        <PanelHeader title={t("settings.general")} />
        {isPending ? (
          <div className="grid h-48 place-items-center">
            <Spinner label={t("common.loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("settings.loadFailed")}
            description={errorMessage(error)}
            action={<Button variant="secondary" onClick={() => refetch()}>{t("common.retry")}</Button>}
          />
        ) : (
          <SettingsForm settings={data} />
        )}
      </Panel>
    </>
  );
}
