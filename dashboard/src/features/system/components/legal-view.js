"use client";

import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertCircle, FileText } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field } from "@/components/ui/field";
import { controlClass, Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { useLegal, usePublishLegal } from "../hooks/use-system";

/**
 * Content -> Legal pages: the Terms of use and the Privacy policy the app shows. Saving publishes a new
 * version (every version is kept); with "members accept again" on, app users who accepted an older one
 * are asked to accept the new one in the app. Partner terms: what a company accepts before sending its application on
 * the website (never shown in the app); a new version applies to the applications sent after it, nobody accepts again.
 */
export function LegalView() {
  const t = useTranslations("legal");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, refetch } = useLegal();
  const [kind, setKind] = useState("terms");

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Panel>
        <div className="border-line border-b px-5 py-3">
          <StatusTabs label={t("title")} value={kind} onChange={setKind} options={["terms", "privacy", "partner_terms"].map((k) => ({ value: k, label: t(`kinds.${k}`) }))} />
        </div>
        {isPending ? (
          <div className="grid h-48 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : (
          <Editor key={kind} doc={data.items.find((d) => d.kind === kind)} />
        )}
      </Panel>
    </>
  );
}

function Editor({ doc }) {
  const t = useTranslations("legal");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const publish = usePublishLegal();
  const [confirm, confirmDialog] = useConfirm();
  const current = doc?.current;
  // Partner terms: applicants accept the version in force when they send; nobody is asked again
  const partner = doc?.kind === "partner_terms";
  const empty = { titleEn: "", titleAr: "", bodyEn: "", bodyAr: "", requiresAcceptance: !partner, changesEn: "", changesAr: "" };
  const [v, setV] = useState(empty);
  useEffect(() => {
    // What changed is written for each new version
    setV(current ? { titleEn: current.titleEn, titleAr: current.titleAr, bodyEn: current.bodyEn, bodyAr: current.bodyAr, requiresAcceptance: !partner, changesEn: "", changesAr: "" } : empty);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset when another version is published
  }, [current?.version]);
  const set = (key) => (e) => setV((x) => ({ ...x, [key]: e.target.value }));
  const changed = !current || ["titleEn", "titleAr", "bodyEn", "bodyAr"].some((k) => v[k].trim() !== current[k]);
  const ready = v.titleEn.trim() && v.titleAr.trim() && v.bodyEn.trim() && v.bodyAr.trim();
  const next = (current?.version ?? 0) + 1;
  const textarea = cn(controlClass, "h-auto min-h-64 py-2 font-[inherit] leading-relaxed");

  const submit = async () => {
    const ok = await confirm({
      title: t("confirm.title", { version: next }),
      description: partner ? t("confirm.partner") : v.requiresAcceptance ? t("confirm.acceptAgain") : t("confirm.noAccept"),
      confirmLabel: t("publish", { version: next }),
    });
    if (!ok) return;
    publish.mutate({ kind: doc.kind, ...v }, { onSuccess: (d) => toast.success(t("published", { version: d.version })), onError: (e) => toast.error(errorMessage(e)) });
  };

  return (
    <div className="flex flex-col gap-5 p-5">
      {current && (
        <p className="text-muted flex flex-wrap items-center gap-2 text-[13px]">
          <Badge tone="brand">{t("version", { version: current.version })}</Badge>
          {t("publishedBy", { name: current.publishedBy ?? "—", when: format.dateTime(new Date(current.publishedAt), { dateStyle: "medium" }) })}
          <span>· {t(partner ? "acceptedCompanies" : "accepted", { count: current.accepted })}</span>
        </p>
      )}
      {partner && <p className="text-muted text-[13px]">{t("partnerHint")}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Field label={t("titleEn")} htmlFor="lg-title-en">
          <Input id="lg-title-en" dir="ltr" maxLength={120} value={v.titleEn} onChange={set("titleEn")} />
        </Field>
        <Field label={t("titleAr")} htmlFor="lg-title-ar">
          <Input id="lg-title-ar" dir="rtl" lang="ar" maxLength={120} value={v.titleAr} onChange={set("titleAr")} />
        </Field>
        <Field label={t("bodyEn")} htmlFor="lg-body-en" hint={t("bodyHint")}>
          <textarea id="lg-body-en" dir="ltr" rows={14} className={textarea} value={v.bodyEn} onChange={set("bodyEn")} />
        </Field>
        <Field label={t("bodyAr")} htmlFor="lg-body-ar">
          <textarea id="lg-body-ar" dir="rtl" lang="ar" rows={14} className={textarea} value={v.bodyAr} onChange={set("bodyAr")} />
        </Field>
      </div>
      {v.requiresAcceptance && current && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Field label={t("changesEn")} htmlFor="lg-changes-en" hint={t("changesHint")}>
            <textarea id="lg-changes-en" dir="ltr" rows={3} maxLength={1000} className={cn(controlClass, "h-auto min-h-20 py-2")} value={v.changesEn} onChange={set("changesEn")} />
          </Field>
          <Field label={t("changesAr")} htmlFor="lg-changes-ar">
            <textarea id="lg-changes-ar" dir="rtl" lang="ar" rows={3} maxLength={1000} className={cn(controlClass, "h-auto min-h-20 py-2")} value={v.changesAr} onChange={set("changesAr")} />
          </Field>
        </div>
      )}
      <label className={cn("flex items-start gap-2.5 text-sm", partner && "hidden")}>
        <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-brand)]" checked={v.requiresAcceptance} onChange={(e) => setV((x) => ({ ...x, requiresAcceptance: e.target.checked }))} />
        <span>
          {t("requiresAcceptance")}
          <span className="text-muted block text-[13px]">{t("requiresAcceptanceHint")}</span>
        </span>
      </label>
      <div className="flex justify-end">
        <Button onClick={submit} disabled={!ready || !changed} loading={publish.isPending}>
          {t("publish", { version: next })}
        </Button>
      </div>

      {doc?.versions.length > 0 && (
        <div>
          <h3 className="text-ink mb-2 flex items-center gap-2 text-sm font-semibold">
            <FileText className="size-4" aria-hidden />
            {t("versions")}
          </h3>
          <div className="border-line overflow-hidden rounded-xl border">
            <Table dense>
              <thead>
                <tr>
                  <Th>{t("columns.version")}</Th>
                  <Th>{t("columns.published")}</Th>
                  <Th>{t("columns.by")}</Th>
                  <Th>{t("columns.accepted")}</Th>
                  {!partner && <Th>{t("columns.acceptAgain")}</Th>}
                </tr>
              </thead>
              <tbody>
                {doc.versions.map((x) => (
                  <tr key={x.version}>
                    <Td className="font-medium">v{x.version}</Td>
                    <Td className="text-[13px]">{format.dateTime(new Date(x.publishedAt), { dateStyle: "medium", timeStyle: "short" })}</Td>
                    <Td className="text-[13px]">{x.publishedBy ?? "—"}</Td>
                    <Td className="text-[13px] tabular-nums">{format.number(x.accepted)}</Td>
                    {!partner && <Td className="text-[13px]">{x.requiresAcceptance ? t("yes") : t("no")}</Td>}
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        </div>
      )}
      {confirmDialog}
    </div>
  );
}
