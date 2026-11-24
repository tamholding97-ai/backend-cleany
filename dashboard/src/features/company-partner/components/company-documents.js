"use client";

import { useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { FileText, RefreshCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { ExpiryBadge, ExpiryDialog, LICENCE_NUMBER_RE, LicenceNumber, LicenceNumberDialog, nextDay, qatarToday, useDay } from "@/features/partners/components/document-expiry";
import { FileList, FilePreviewDialog } from "@/features/partners/partners-ui";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { cn } from "@/lib/cn";
import { companyPartnerService } from "@/services/company-partner.service";
import { useAddDocumentDate, useAddLicenceNumber, useApplicationOptions, useCompanyDocuments, useRenewDocument } from "../hooks/use-company-partner";

// Documents & agreement -> Your documents (delivery 7, part 2). The CR certificate and the trade licence carry their
// last valid day: the company is reminded 30 and 7 days before and on the day, and sends the renewed one here with its
// new date. Cleany's team reviews it; the one in force stays until then (turned down: the reason shows here, send it
// again). One sent before the dates came in has none: the company adds it once. After delivery 8, the trade licence's
// number the same way (with the licence or its renewal, or added once). partner-api/src/modules/partner/documents.ts

const MAX_MB = 10;

export function CompanyDocumentsPanel() {
  const t = useTranslations("company.documents");
  const locale = useLocale();
  const { data, isPending } = useCompanyDocuments();
  const { data: options } = useApplicationOptions();
  if (isPending || !data) return null;
  const label = (kind) => {
    const d = options?.documents?.find((x) => x.kind === kind);
    return d ? (locale === "ar" ? d.ar || d.en : d.en) : t(`kinds.${kind}`);
  };
  return (
    <Panel>
      <PanelHeader title={t("title")} description={t("expiringText")} />
      <div className="flex flex-col gap-5 p-5">
        <div className="grid gap-3 md:grid-cols-2">
          {data.expiring.map((e) => (
            <ExpiringCard key={e.kind} entry={e} label={label(e.kind)} />
          ))}
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-ink text-[13px] font-medium">{t("inForce")}</p>
          <FileList
            files={data.documents}
            load={companyPartnerService.file}
            kindLabel={(f) => label(f.kind)}
            extra={(f) => (
              <>
                {f.kind === "trade" && <LicenceNumber number={f.number} className="text-muted me-2 text-[12.5px]" />}
                {f.expiry ? <ExpiryBadge doc={f} /> : null}
              </>
            )}
            empty={<p className="text-muted text-sm">{t("none")}</p>}
          />
        </div>
      </div>
    </Panel>
  );
}

/** A CR certificate or trade licence: the one in force and its date, the renewal sent, what to do next */
function ExpiringCard({ entry: e, label }) {
  const t = useTranslations("company.documents");
  const errorMessage = useCompanyErrorMessage();
  const day = useDay();
  const format = useFormatter();
  const addDate = useAddDocumentDate();
  const addNumber = useAddLicenceNumber();
  const [renewing, setRenewing] = useState(false);
  const [dating, setDating] = useState(false);
  const [numbering, setNumbering] = useState(false);
  const [file, setFile] = useState(null);
  const c = e.current;
  const r = e.renewal;
  const urgent = c && (c.expiry === "expired" || c.expiry === "expiring") && r?.status !== "pending";
  return (
    <div className={cn("flex flex-col gap-3 rounded-xl border p-4", urgent ? (c.expiry === "expired" ? "border-danger/40" : "border-warning/50") : "border-line")}>
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-ink text-sm font-semibold">{label}</p>
          {c ? (
            <button type="button" className="text-muted max-w-full truncate text-start text-[12.5px] hover:underline" dir="auto" onClick={() => setFile({ ...c, kindLabel: label })}>
              {c.name}
            </button>
          ) : (
            <p className="text-muted text-[12.5px]">{t("notSent")}</p>
          )}
        </div>
        {c && <ExpiryBadge doc={c} />}
      </div>
      {c?.expiresOn && c.expiry !== "expired" && <p className="text-muted text-[12.5px]">{t("validUntil", { date: day(c.expiresOn) })}</p>}
      {c?.expiry === "missing" && <p className="text-muted text-[12.5px]">{t("dateMissingText")}</p>}
      {/* After delivery 8: the trade licence's number */}
      {e.kind === "trade" && c && <LicenceNumber number={c.number} />}

      {r?.status === "pending" && (
        <div className="bg-brand-soft/50 rounded-lg px-3 py-2 text-[12.5px]">
          <p className="text-ink font-medium">{t("renewalPending")}</p>
          <p className="text-muted">
            {t("renewalPendingText", { date: format.dateTime(new Date(r.createdAt), { dateStyle: "medium" }), until: day(r.expiresOn) })}{" "}
            <button type="button" className="text-brand-strong font-medium hover:underline" onClick={() => setFile({ ...r, kindLabel: label })}>
              {t("open")}
            </button>
          </p>
        </div>
      )}
      {r?.status === "rejected" && (
        <div className="bg-danger-soft/60 rounded-lg px-3 py-2 text-[12.5px]">
          <p className="text-danger font-medium">{t("renewalRejected")}</p>
          {r.note && (
            <p className="text-ink" dir="auto">
              “{r.note}”
            </p>
          )}
          <p className="text-muted">{t("renewalRejectedText")}</p>
        </div>
      )}

      <div className="mt-auto flex flex-wrap gap-2">
        {e.can.renew && (
          <Button size="sm" variant={urgent || r?.status === "rejected" ? "primary" : "secondary"} onClick={() => setRenewing(true)}>
            {c ? <RefreshCcw className="size-4" aria-hidden /> : <Upload className="size-4" aria-hidden />}
            {r?.status === "pending" ? t("sendAgain") : c ? t("renew") : t("send")}
          </Button>
        )}
        {e.can.addDate && (
          <Button size="sm" variant="ghost" onClick={() => setDating(true)}>
            {t("addDate")}
          </Button>
        )}
        {e.can.addNumber && (
          <Button size="sm" variant="ghost" onClick={() => setNumbering(true)}>
            {t("addNumber")}
          </Button>
        )}
      </div>
      {renewing && <RenewDialog kind={e.kind} label={label} current={c} onClose={() => setRenewing(false)} />}
      {numbering && (
        <LicenceNumberDialog
          title={t("addNumberTitle", { kind: label })}
          description={t("addNumberText")}
          errorMessage={errorMessage}
          onClose={() => setNumbering(false)}
          onSave={async (number) => {
            await addNumber.mutateAsync({ id: c.id, number });
            toast.success(t("numberAdded"));
            setNumbering(false);
          }}
        />
      )}
      {dating && (
        <ExpiryDialog
          title={t("addDateTitle", { kind: label })}
          description={t("addDateText")}
          min={nextDay(qatarToday())}
          errorMessage={errorMessage}
          onClose={() => setDating(false)}
          onSave={async (expiresOn) => {
            await addDate.mutateAsync({ id: c.id, expiresOn });
            toast.success(t("dateAdded"));
            setDating(false);
          }}
        />
      )}
      {file && <FilePreviewDialog file={file} load={companyPartnerService.file} onClose={() => setFile(null)} />}
    </div>
  );
}

/** The renewed document, with its new last valid day (after today; a trade licence: its number too): Cleany's team reviews it */
function RenewDialog({ kind, label, current, onClose }) {
  const t = useTranslations("company.documents");
  const tc = useTranslations("common");
  const errorMessage = useCompanyErrorMessage();
  const renew = useRenewDocument();
  const [file, setFile] = useState(null);
  const [expiresOn, setExpiresOn] = useState("");
  // After delivery 8: the trade licence's number (it usually stays the same: the one in force's to start with)
  const [number, setNumber] = useState(current?.number ?? "");
  const [errors, setErrors] = useState({});
  const min = nextDay(qatarToday());
  const numbered = kind === "trade";
  const submit = (ev) => {
    ev.preventDefault();
    const x = {};
    if (!file) x.file = t("fileRequired");
    else if (file.size > MAX_MB * 1024 * 1024) x.file = t("tooLarge", { name: file.name });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) x.expiresOn = t("dateRequired");
    else if (expiresOn < min) x.expiresOn = t("datePassed");
    const no = number.trim().replace(/\s+/g, " ");
    if (numbered && no && !LICENCE_NUMBER_RE.test(no)) x.number = t("numberInvalid");
    setErrors(x);
    if (Object.keys(x).length) return;
    renew.mutate(
      { kind, file, expiresOn, ...(numbered && no ? { number: no } : {}) },
      {
        onSuccess: () => {
          toast.success(t("renewalSent"));
          onClose();
        },
        onError: (err) => {
          if (err.code?.startsWith("EXPIRY_")) setErrors({ expiresOn: errorMessage(err) });
          else if (err.code?.startsWith("NUMBER_")) setErrors({ number: errorMessage(err) });
          else if (err.code?.startsWith("FILE_")) setErrors({ file: errorMessage(err) });
          else toast.error(errorMessage(err));
        },
      },
    );
  };
  return (
    <Dialog open onClose={onClose} title={t("renewTitle", { kind: label })} description={t("renewText")} closeLabel={tc("close")}>
      <form noValidate className="flex flex-col gap-4" onSubmit={submit}>
        <Field label={t("file")} htmlFor="rn-file" error={errors.file} hint={t("fileHint")}>
          <label
            htmlFor="rn-file"
            className={cn("border-line hover:bg-paper flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-[13px]", errors.file && "border-danger")}
          >
            <FileText className="text-muted size-4 shrink-0" aria-hidden />
            <span className={cn("min-w-0 flex-1 truncate", file ? "text-ink" : "text-muted")}>{file ? file.name : t("chooseFile")}</span>
          </label>
          <input
            id="rn-file"
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(e2) => {
              const chosen = e2.target.files?.[0] ?? null;
              e2.target.value = "";
              if (chosen) (setFile(chosen), setErrors((x) => ({ ...x, file: undefined })));
            }}
          />
        </Field>
        <Field label={t("newDate")} htmlFor="rn-date" error={errors.expiresOn} hint={t("newDateHint")}>
          <Input id="rn-date" type="date" min={min} max="2100-12-31" dir="ltr" value={expiresOn} onChange={(e2) => (setExpiresOn(e2.target.value), setErrors((x) => ({ ...x, expiresOn: undefined })))} aria-invalid={!!errors.expiresOn} />
        </Field>
        {numbered && (
          <Field label={t("newNumber")} htmlFor="rn-number" error={errors.number} hint={t("newNumberHint")}>
            <Input id="rn-number" maxLength={40} dir="ltr" autoComplete="off" value={number} onChange={(e2) => (setNumber(e2.target.value), setErrors((x) => ({ ...x, number: undefined })))} aria-invalid={!!errors.number} />
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={renew.isPending}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={renew.isPending}>
            {renew.isPending && <Spinner label={t("sendForReview")} />}
            {t("sendForReview")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
