"use client";

import { useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, CircleCheck, FileSignature, Fingerprint, Hourglass, PenLine } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { AgreementPdfButton, AgreementReader, Fact, FileList, pct, PrivateImage, Quote } from "@/features/partners/partners-ui";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { companyPartnerService } from "@/services/company-partner.service";
import { useAgreement, useApplication, useApplicationOptions, useSignAgreement } from "../hooks/use-company-partner";
import { SignaturePad } from "./signature-pad";

/** A Qatari IBAN, checked as the API checks it (QA, 2 check digits, 4 letters, 21 letters or digits, mod 97) */
export function isQatarIban(value) {
  const iban = value.replace(/[\s-]+/g, "").toUpperCase();
  if (!/^QA[0-9]{2}[A-Z]{4}[A-Z0-9]{21}$/.test(iban)) return false;
  let rest = 0;
  for (const ch of iban.slice(4) + iban.slice(0, 4)) {
    const n = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const digit of n) rest = (rest * 10 + Number(digit)) % 97;
  }
  return rest === 1;
}

/** Documents & agreement: the Cleany Partnership Agreement (read, fill in, sign online; then in force) and the documents sent */
export function DocumentsView() {
  const t = useTranslations("company.agreement");
  const tc = useTranslations("common");
  const errorMessage = useCompanyErrorMessage();
  const { data, isPending, isError, error, refetch } = useAgreement();

  return (
    <>
      <PageHeader title={t("pageTitle")} description={t("pageDescription")} />
      <div className="flex flex-col gap-5">
        {isPending ? (
          <Panel className="grid h-48 place-items-center">
            <Spinner label={tc("loading")} />
          </Panel>
        ) : isError ? (
          <Panel>
            <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
          </Panel>
        ) : !data.agreement ? (
          <Panel>
            <StateMessage icon={FileSignature} title={t("noneTitle")} description={t(data.partnerStatus === "approved" ? "noneApproved" : "noneYet")} />
          </Panel>
        ) : data.agreement.canSign ? (
          <SignAgreement agreement={data.agreement} />
        ) : (
          <SignedAgreement agreement={data.agreement} history={data.history} />
        )}
        <DocumentsPanel />
      </div>
    </>
  );
}

function Terms({ terms }) {
  const t = useTranslations("company.agreement");
  const format = useFormatter();
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
      <Fact label={t("commission")}>{pct(terms.commissionPct)}</Fact>
      <Fact label={t("settlement")}>{t("days", { count: terms.settlementDays })}</Fact>
      <Fact label={t("notice")}>{t("days", { count: terms.noticeDays })}</Fact>
      <Fact label={t("term")}>{t("months", { count: terms.termMonths })}</Fact>
      <Fact label={t("start")}>{format.dateTime(new Date(`${terms.startDate}T00:00:00`), { dateStyle: "long" })}</Fact>
    </dl>
  );
}

const FIELDS = [
  ["signatoryName", 100],
  ["signatoryTitle", 80],
  ["legalName", 160],
  ["crNumber", 20],
  ["address", 300],
  ["bankName", 100],
  ["accountName", 160],
  ["iban", 40],
  ["swift", 20],
];

/** The agreement to sign: its terms, its text, the company's details and the signature */
function SignAgreement({ agreement: g }) {
  const t = useTranslations("company.agreement");
  const tf = useTranslations("partnerFields");
  const format = useFormatter();
  const errorMessage = useCompanyErrorMessage();
  const sign = useSignAgreement();
  const [v, setV] = useState(() => Object.fromEntries(FIELDS.map(([k]) => [k, g.details[k] ?? ""])));
  const [signature, setSignature] = useState(null);
  const [accept, setAccept] = useState(false);
  const [errors, setErrors] = useState({});
  const set = (key) => (e) => {
    setV((s) => ({ ...s, [key]: e.target.value }));
    setErrors((x) => ({ ...x, [key]: undefined }));
  };

  const submit = async (e) => {
    e.preventDefault();
    const x = {};
    for (const [k] of FIELDS) if (k !== "swift" && !v[k].trim()) x[k] = t("required");
    if (v.crNumber.trim() && !/^[0-9]{3,12}(\/[0-9]{1,4})?$/.test(v.crNumber.trim())) x.crNumber = t("badCr");
    if (v.iban.trim() && !isQatarIban(v.iban)) x.iban = t("badIban");
    if (v.swift.trim() && !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v.swift.trim().toUpperCase())) x.swift = t("badSwift");
    if (!signature) x.signature = t("signFirst");
    if (!accept) x.accept = t("acceptFirst");
    setErrors(x);
    if (Object.keys(x).length) return;
    try {
      // (signed, this form gives way to the signed agreement: wait for the answer rather than a callback)
      await sign.mutateAsync({ ...Object.fromEntries(FIELDS.map(([k]) => [k, v[k].trim()])), signature, accept: true });
    } catch (err) {
      if (err.code === "IBAN_INVALID") setErrors({ iban: errorMessage(err) });
      else if (err.code === "SIGNATURE_INVALID") setErrors({ signature: errorMessage(err) });
      else toast.error(errorMessage(err));
      return;
    }
    toast.success(t("signedToast"));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const input = (k, extra = {}) => (
    <Field label={tf(k)} htmlFor={`sg-${k}`} error={errors[k]} hint={extra.hint}>
      <Input id={`sg-${k}`} maxLength={FIELDS.find(([f]) => f === k)[1]} value={v[k]} onChange={set(k)} aria-invalid={!!errors[k]} {...extra.props} />
    </Field>
  );

  return (
    <>
      <Panel>
        <PanelHeader
          title={t(g.update ? "updateTitle" : "readyTitle")}
          description={t(g.status === "corrections" ? "correctionsText" : g.update ? "updateText" : "readyText")}
          actions={
            <Badge tone="warning" dot>
              {t(`status.${g.status}`)}
            </Badge>
          }
        />
        <div className="flex flex-col gap-4 p-5">
          <Terms terms={g.terms} />
          {g.message && <Quote who={t("messageFromCleany", { when: format.dateTime(new Date(g.sentAt), { dateStyle: "medium" }) })}>{g.message}</Quote>}
          {g.corrections && (
            <Quote tone="warning" who={t("correctionsFromCleany")}>
              {g.corrections.note}
            </Quote>
          )}
        </div>
      </Panel>

      <Panel>
        <PanelHeader title={t("readTitle")} description={t("readText")} />
        <div className="p-5">
          <AgreementReader document={g.document} />
        </div>
      </Panel>

      <Panel>
        <PanelHeader title={t("signTitle")} description={t("signText")} />
        <form onSubmit={submit} noValidate className="flex flex-col gap-5 p-5">
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="text-ink mb-3 text-sm font-semibold">{t("signatory")}</legend>
            {input("signatoryName")}
            {input("signatoryTitle")}
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="text-ink mb-3 text-sm font-semibold">{t("company")}</legend>
            {input("legalName", { hint: t("legalHint") })}
            {input("crNumber", { props: { dir: "ltr", inputMode: "numeric" } })}
            <div className="sm:col-span-2">{input("address")}</div>
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="text-ink mb-1 text-sm font-semibold">{t("bank")}</legend>
            <p className="text-muted -mt-1 mb-2 text-[13px] sm:col-span-2">{t("bankHint")}</p>
            {input("bankName")}
            {input("accountName")}
            {input("iban", { hint: t("ibanHint"), props: { dir: "ltr", className: "tracking-wide uppercase", placeholder: "QA00 XXXX 0000 0000 0000 0000 0000 0" } })}
            {input("swift", { hint: t("swiftHint"), props: { dir: "ltr", className: "tracking-wide uppercase" } })}
          </fieldset>
          <div>
            <SignaturePad label={tf("signature")} hint={t("signHere")} clearLabel={t("clear")} invalid={!!errors.signature} onChange={(png) => {
                setSignature(png);
                setErrors((x) => ({ ...x, signature: undefined }));
              }} />
            {errors.signature && (
              <p role="alert" className="text-danger mt-1.5 text-[13px]">
                {errors.signature}
              </p>
            )}
          </div>
          <label className="border-line flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 text-[13.5px]">
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-brand)]" checked={accept} onChange={(e) => {
                setAccept(e.target.checked);
                setErrors((x) => ({ ...x, accept: undefined }));
              }} />
            <span>{t("accept")}</span>
          </label>
          {errors.accept && (
            <p role="alert" className="text-danger -mt-3 text-[13px]">
              {errors.accept}
            </p>
          )}
          <div>
            <Button type="submit" loading={sign.isPending}>
              <PenLine className="size-4" aria-hidden />
              {t("signButton")}
            </Button>
          </div>
        </form>
      </Panel>
    </>
  );
}

/** Signed: with Cleany to verify, or in force */
function SignedAgreement({ agreement: g, history }) {
  const t = useTranslations("company.agreement");
  const tf = useTranslations("partnerFields");
  const format = useFormatter();
  const errorMessage = useCompanyErrorMessage();
  const pdfName = (status) => `Cleany-Partnership-Agreement${status === "verified" ? "-verified" : ""}.pdf`;
  const onPdfError = (error) => toast.error(errorMessage(error));
  const date = (v) => (v ? format.dateTime(new Date(v), { dateStyle: "medium", timeStyle: "short" }) : null);
  const verified = g.status === "verified";
  const d = g.details;
  return (
    <>
      <Panel>
        <PanelHeader
          title={t(verified ? "inForceTitle" : "checkingTitle")}
          description={verified ? t("inForceText", { when: date(g.verifiedAt) }) : t(g.update ? "checkingUpdateText" : "checkingText", { when: date(g.signedAt) })}
          actions={
            <Badge tone={verified ? "success" : "brand"} dot>
              {t(`status.${g.status}`)}
            </Badge>
          }
        />
        <div className="flex flex-col gap-5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className={verified ? "text-success flex items-center gap-2 text-sm font-medium" : "text-brand-strong flex items-center gap-2 text-sm font-medium"}>
              {verified ? <CircleCheck className="size-4" aria-hidden /> : <Hourglass className="size-4" aria-hidden />}
              {[t("signedOn", { when: date(g.signedAt) }), g.signedBy].filter(Boolean).join(" · ")}
            </div>
            {g.signedAt && (
              <AgreementPdfButton
                load={() => companyPartnerService.agreementPdf(g.id)}
                filename={pdfName(g.status)}
                onError={onPdfError}
                label={t(verified ? "downloadVerified" : "downloadSigned")}
              />
            )}
          </div>
          <Terms terms={g.terms} />
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
            <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              <Fact label={tf("signatoryName")}>{[d.signatoryName, d.signatoryTitle].filter(Boolean).join(" · ")}</Fact>
              <Fact label={tf("legalName")}>{d.legalName}</Fact>
              <Fact label={tf("crNumber")} dir="ltr">
                {d.crNumber}
              </Fact>
              <Fact label={tf("address")}>{d.address}</Fact>
              <Fact label={tf("bankName")}>{d.bankName}</Fact>
              <Fact label={tf("accountName")}>{d.accountName}</Fact>
              <Fact label={tf("iban")} dir="ltr">
                <span className="tracking-wide tabular-nums">{d.iban}</span>
              </Fact>
              <Fact label={tf("swift")} dir="ltr">
                <span className="tracking-wide">{d.swift}</span>
              </Fact>
            </dl>
            <div>
              <p className="text-muted mb-1.5 text-[12px] font-medium tracking-wide uppercase">{tf("signature")}</p>
              <div className="border-line rounded-xl border bg-white p-2">
                {g.signature ? <PrivateImage id={g.signature.id} load={companyPartnerService.file} alt={tf("signature")} className="h-28 w-full object-contain" /> : <p className="text-muted p-4 text-sm">—</p>}
              </div>
            </div>
          </div>
          <p className="text-muted flex items-start gap-2 text-[12.5px]">
            <Fingerprint className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {t("keptAsSigned")}
          </p>
        </div>
      </Panel>
      <Panel>
        <PanelHeader title={t("readTitle")} />
        <div className="p-5">
          <AgreementReader document={g.document} />
        </div>
      </Panel>
      {history.length > 0 && (
        <Panel>
          <PanelHeader title={t("history")} />
          <ul className="divide-line divide-y px-5 text-sm">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                <Badge>{t(`status.${h.status}`)}</Badge>
                <span className="text-ink">{t("historyTerms", { pct: pct(h.terms.commissionPct), days: h.terms.settlementDays })}</span>
                <span className="text-muted ms-auto text-[12.5px]">{date(h.sentAt)}</span>
                {h.signedAt && <AgreementPdfButton load={() => companyPartnerService.agreementPdf(h.id)} filename={pdfName(h.status)} onError={onPdfError} variant="ghost" />}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

/** The documents the company sent with its application (read only: it applied on the website) */
function DocumentsPanel() {
  const t = useTranslations("company.documents");
  const locale = useLocale();
  const { data: app } = useApplication();
  const { data: options } = useApplicationOptions();
  if (!app || !options) return null;
  const label = (kind) => {
    const d = options.documents.find((x) => x.kind === kind);
    return d ? (locale === "ar" ? d.ar || d.en : d.en) : kind;
  };
  return (
    <Panel>
      <PanelHeader title={t("title")} description={t("lockedText")} />
      <div className="p-5">
        <FileList files={app.documents} load={companyPartnerService.file} kindLabel={(f) => label(f.kind)} empty={<p className="text-muted text-sm">{t("none")}</p>} />
      </div>
    </Panel>
  );
}
