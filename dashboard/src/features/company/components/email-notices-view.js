"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertCircle, MailX } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Switch } from "@/components/ui/switch";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { companyAuthService } from "@/services/company-auth.service";

// Cleany Mart, after delivery 8: Email notices. The shop notices this login also gets by email (the ones its role covers:
// GET /me/emails, with their words in the page's language), each on or off. The bell and the Team app get them all.

const KEY = ["company-email-notices"];
const GROUPS = ["shopOrders", "stock"];

export function EmailNoticesView() {
  const t = useTranslations("company.emailNotices");
  const tn = useTranslations("company.nav.items");
  const tc = useTranslations("common");
  const errorMessage = useCompanyErrorMessage();
  const { user } = useCompanyAuth();
  const queryClient = useQueryClient();
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: KEY, queryFn: companyAuthService.emails });
  const set = useMutation({
    mutationFn: ({ key, enabled }) => companyAuthService.setEmail(key, enabled),
    onSuccess: (next, { enabled, title }) => {
      queryClient.setQueryData(KEY, next);
      toast.success(t(enabled ? "turnedOn" : "turnedOff", { kind: title }));
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const items = data?.items ?? [];

  return (
    <>
      <PageHeader title={tn("emailNotices")} description={t("description", { email: data?.email ?? user.email })} />
      {isPending ? (
        <Panel className="grid h-40 place-items-center">
          <Spinner label={tc("loading")} />
        </Panel>
      ) : isError ? (
        <Panel>
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        </Panel>
      ) : !items.length ? (
        <Panel>
          <StateMessage icon={MailX} title={t("noneTitle")} description={t("noneText")} />
        </Panel>
      ) : (
        <div className="flex max-w-3xl flex-col gap-5">
          {user.branches?.length > 0 && <p className="text-muted text-[13px]">{t("branches")}</p>}
          {GROUPS.map((group) => {
            const list = items.filter((i) => i.area === group);
            if (!list.length) return null;
            return (
              <Panel key={group}>
                <PanelHeader title={t(`groups.${group}`)} />
                <ul className="divide-line divide-y">
                  {list.map((i) => (
                    <li key={i.key} className="flex items-center justify-between gap-4 px-5 py-3.5">
                      <div className="min-w-0">
                        <p className="text-ink text-[14px] font-medium">{i.title}</p>
                        <p className="text-muted text-[13px]">{i.description}</p>
                      </div>
                      <Switch
                        checked={i.enabled}
                        label={i.title}
                        disabled={set.isPending && set.variables?.key === i.key}
                        onChange={(enabled) => set.mutate({ key: i.key, enabled, title: i.title })}
                      />
                    </li>
                  ))}
                </ul>
              </Panel>
            );
          })}
        </div>
      )}
    </>
  );
}
