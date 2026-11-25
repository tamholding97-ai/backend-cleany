"use client";

import { useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertTriangle, ArrowRight, Fingerprint, Pencil, Plus, Store, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { controlClass } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { partnersService } from "@/services/partners.service";
import { useConfirm } from "@/components/ui/confirm";
import {
  useAddDocument,
  useAddNote,
  useRemoveDocument,
  useTimeline,
  useTransfers,
} from "../hooks/use-partners";
import { DocumentDateDialog, DOCUMENT_MANAGE, DocumentNumberDialog, ReviewDialog } from "./partner-documents-view";
import { EXPIRING_KINDS, ExpiryBadge, LicenceNumber, useDay } from "./document-expiry";
import {
  AgreementPdfButton,
  AgreementReader,
  Fact,
  FileList,
  pct,
  pickName,
  PrivateImage,
  PROFILE_TONE,
  Quote,
  TimelineList,
  useKitLabel,
} from "../partners-ui";
import { ListingPanel } from "./listing-panel";
import { CompanyPromotionsPanel } from "./promotions-admin";
import { TransfersTable } from "./transfers-table";
import { WalletHistory } from "@/features/wallet/wallet-history";
import { adminWalletHistory } from "@/services/wallet-history.service";

// The tabs of a company page (Partners -> Applications and Companies): its application, documents, agreement,
// profile, services, wallet, logins and timeline.

/** A panel with a title; `flush`: its content (a table) runs to the panel's edges */
const Section = ({ title, actions, children, flush = false }) => (
  <Panel>
    <PanelHeader title={title} actions={actions} className={flush ? "border-b-0" : undefined} />
    {flush ? children : <div className="p-5">{children}</div>}
  </Panel>
);

const hours = (kit, h, t) =>
  h?.days ? `${kit("days", h.days)} · ${h.from ?? "?"}–${h.to ?? "?"}` : t("notSet");

// ---------------------------------------------------------------- the application

export function ApplicationTab({ detail, actions }) {
  const t = useTranslations("partners.page");
  const tf = useTranslations("partnerFields");
  const locale = useLocale();
  const format = useFormatter();
  const kit = useKitLabel();
  const a = detail.application;
  const f = a.fields;
  const names = (list) =>
    list.map((x) => pickName(locale, x.nameEn, x.nameAr)).join(locale === "ar" ? "، " : ", ");
  const date = (v) =>
    v ? format.dateTime(new Date(v), { dateStyle: "medium", timeStyle: "short" }) : null;
  const s = detail.company.partnerStatus;
  // Cleany Mart step 6: a company that only runs a shop has no services, areas or hours: its shops instead
  const shopOnly = detail.company.offersServices === false;

  return (
    <div className="flex flex-col gap-5">
      {a.request && (s === "info_required" || s === "under_review") && (
        <div className="flex flex-col gap-3">
          <Quote tone="warning" who={t("asked")} when={date(a.request.at)}>
            {a.request.message}
          </Quote>
          {a.reply && new Date(a.reply.at) > new Date(a.request.at) && (
            <Quote who={t("replied")} when={date(a.reply.at)}>
              {a.reply.message}
            </Quote>
          )}
        </div>
      )}
      {a.declined && (
        <Quote tone="danger" who={t("declinedWhy")} when={date(a.declined.at)}>
          {a.declined.message || t("noReason")}
        </Quote>
      )}
      {a.gaps.length > 0 && s === "draft" && (
        <p className="bg-warning-soft/60 text-warning flex items-start gap-2 rounded-xl px-4 py-3 text-[13.5px]">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t("gaps", { list: a.gaps.map((g) => (tf.has(g) ? tf(g) : g)).join(", ") })}
        </p>
      )}

      <Section title={t("companySection")}>
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          <Fact label={tf("legalName")}>{f.legalName}</Fact>
          <Fact label={tf("nameEn")} dir="ltr">
            {f.nameEn}
          </Fact>
          <Fact label={tf("nameAr")} dir="rtl">
            {f.nameAr}
          </Fact>
          <Fact label={tf("crNumber")} dir="ltr">
            {f.crNumber}
          </Fact>
          <Fact label={tf("companyType")}>{kit("companyTypes", f.companyType)}</Fact>
          <Fact label={tf("city")}>{kit("cities", f.city)}</Fact>
          <Fact label={tf("address")} className="sm:col-span-2">
            {f.address}
          </Fact>
          <Fact label={tf("website")} dir="ltr">
            {f.website && (
              <a
                href={/^https?:\/\//.test(f.website) ? f.website : `https://${f.website}`}
                target="_blank"
                rel="noreferrer"
                className="text-brand hover:underline"
              >
                {f.website}
              </a>
            )}
          </Fact>
        </dl>
      </Section>

      <Section title={t("contactSection")}>
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <Fact label={tf("contactName")}>{f.contactName}</Fact>
          <Fact label={tf("contactTitle")}>{f.contactTitle}</Fact>
          <Fact label={tf("contactPhone")} dir="ltr">
            {f.contactPhone && (
              <a
                href={`tel:${f.contactPhone.replace(/\s+/g, "")}`}
                className="text-brand hover:underline"
              >
                {f.contactPhone}
              </a>
            )}
          </Fact>
          <Fact label={tf("contactEmail")} dir="ltr">
            {f.contactEmail && (
              <a href={`mailto:${f.contactEmail}`} className="text-brand break-all hover:underline">
                {f.contactEmail}
              </a>
            )}
          </Fact>
          <Fact label={tf("contactQid")} dir="ltr">
            {f.contactQid}
          </Fact>
        </dl>
      </Section>

      {shopOnly && (
        <Section title={t("shopsSection")}>
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <Fact label={t("shopsLabel")}>
              {(detail.shops ?? [])
                .map((x) => `${pickName(locale, x.nameEn, x.nameAr)} · ${pct(x.commissionPct)}`)
                .join(locale === "ar" ? "، " : ", ") || null}
            </Fact>
            <Fact label={t("sentOn")}>{date(detail.company.submittedAt)}</Fact>
            <Fact label={t("termsAccepted")}>{detail.company.termsVersion ? t("termsVersion", { version: detail.company.termsVersion }) : null}</Fact>
          </dl>
        </Section>
      )}
      {!shopOnly && (
      <Section
        title={t("servicesSection")}
        actions={
          actions.canChangeCategories && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => actions.open({ kind: "categories" })}
            >
              <Pencil className="size-4" aria-hidden />
              {t("changeCategories")}
            </Button>
          )
        }
      >
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          <Fact label={tf("categories")}>
            {detail.categories.length ? names(detail.categories) : null}
          </Fact>
          <Fact label={tf("servicesOther")} dir="auto">
            {f.servicesOther}
          </Fact>
        </dl>
      </Section>
      )}

      {!shopOnly && (
      <Section title={t("operationsSection")}>
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          <Fact label={tf("areas")} className="sm:col-span-2">
            {detail.areas.length ? names(detail.areas) : null}
          </Fact>
          <Fact label={tf("employees")}>{kit("employees", f.employees)}</Fact>
          <Fact label={tf("hours")}>{hours(kit, f.hours, t)}</Fact>
          <Fact label={tf("emergency")}>{kit("emergency", f.emergency)}</Fact>
          <Fact label={t("sentOn")}>
            {[
              date(detail.company.submittedAt),
              detail.company.source !== "dashboard" ? t(`source.${detail.company.source}`) : null,
            ]
              .filter(Boolean)
              .join(" · ") || null}
          </Fact>
        </dl>
      </Section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- documents

export function DocumentsTab({ detail }) {
  const t = useTranslations("partners.page");
  const kit = useKitLabel();
  const { can } = useAuth();
  const errorMessage = useErrorMessage();
  const [confirm, confirmDialog] = useConfirm();
  const remove = useRemoveDocument();
  // Cleany Mart step 6: the team adds a company's documents too (a company it added itself, or ones sent another way)
  const manage = can("applications.manage") || can("shop.add");
  // Delivery 7: the CR certificate's and the trade licence's dates, and the renewals the company sends
  const dates = DOCUMENT_MANAGE.some((p) => can(p));
  const [dating, setDating] = useState(null);
  const [numbering, setNumbering] = useState(null);
  const id = detail.company.id;
  return (
    <Section title={t("documentsTitle")} actions={manage && <AddDocument companyId={id} />}>
      <Renewals detail={detail} canReview={dates} />
      <FileList
        files={detail.application.documents}
        load={partnersService.file}
        kindLabel={(f) => kit("docKinds", f.kind)}
        empty={<p className="text-muted text-sm">{t("noDocuments")}</p>}
        extra={(f) => (
          <>
            {/* After delivery 8: the trade licence's number */}
            {f.kind === "trade" && <LicenceNumber number={f.number} className="text-muted me-1 text-[12.5px]" />}
            {EXPIRING_KINDS.includes(f.kind) && <ExpiryBadge doc={f} className="me-1" />}
            {dates && EXPIRING_KINDS.includes(f.kind) && (
              <Button variant="ghost" size="sm" onClick={() => setDating(f)}>
                {f.expiresOn ? t("changeDate") : t("addDate")}
              </Button>
            )}
            {dates && f.kind === "trade" && (
              <Button variant="ghost" size="sm" onClick={() => setNumbering(f)}>
                {f.number ? t("changeNumber") : t("addNumber")}
              </Button>
            )}
            {manage && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t("removeDocument", { name: f.name })}
                  title={t("removeDocument", { name: f.name })}
                  disabled={remove.isPending}
                  onClick={async () => {
                    const ok = await confirm({
                      title: t("removeDocumentTitle"),
                      description: t("removeDocumentText", { name: f.name }),
                      confirmLabel: t("removeDocumentButton"),
                    });
                    if (!ok) return;
                    remove.mutate(
                      { id, documentId: f.id },
                      {
                        onSuccess: () => toast.success(t("documentRemoved")),
                        onError: (err) => toast.error(errorMessage(err)),
                      },
                    );
                  }}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
            )}
          </>
        )}
      />
      {dating && <DocumentDateDialog companyId={id} doc={dating} kindLabel={kit("docKinds", dating.kind)} onClose={() => setDating(null)} />}
      {numbering && <DocumentNumberDialog companyId={id} doc={numbering} kindLabel={kit("docKinds", numbering.kind)} onClose={() => setNumbering(null)} />}
      {confirmDialog}
    </Section>
  );
}

/** Delivery 7: a renewal the company sent (to review), or the last one turned down (its note), above the documents */
function Renewals({ detail, canReview }) {
  const t = useTranslations("partners.page");
  const kit = useKitLabel();
  const day = useDay();
  const format = useFormatter();
  const [reviewing, setReviewing] = useState(null);
  const shown = (detail.expiring ?? []).filter((e) => e.renewal);
  if (!shown.length) return null;
  return (
    <div className="mb-4 flex flex-col gap-2">
      {shown.map((e) => {
        const r = e.renewal;
        const sent = format.dateTime(new Date(r.createdAt), { dateStyle: "medium" });
        return (
          <div key={r.id} className={cn("flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3", r.status === "pending" ? "border-warning/40 bg-warning-soft/40" : "border-line")}>
            <div className="min-w-0 flex-1">
              <p className="text-ink text-sm font-medium">
                {r.status === "pending" ? t("renewalWaiting", { kind: kit("docKinds", e.kind) }) : t("renewalRejected", { kind: kit("docKinds", e.kind) })}
              </p>
              <p className="text-muted text-[12.5px]">
                {r.status === "pending" ? t("renewalSent", { date: sent, until: day(r.expiresOn) }) : t("renewalWhy", { note: r.note ?? "" })}
              </p>
            </div>
            {r.status === "pending" && canReview && (
              <Button
                size="sm"
                onClick={() =>
                  setReviewing({ id: r.id, kind: e.kind, name: r.name, mimeType: r.mimeType, createdAt: r.createdAt, expiresOn: r.expiresOn, number: r.number, company: detail.company, current: e.current })
                }
              >
                {t("reviewRenewal")}
              </Button>
            )}
          </div>
        );
      })}
      {reviewing && <ReviewDialog item={reviewing} onClose={() => setReviewing(null)} />}
    </div>
  );
}

/** A document's kind (the CR certificate and the trade licence: their last valid day too), then its file: uploaded at once */
function AddDocument({ companyId }) {
  const t = useTranslations("partners.page");
  const kit = useKitLabel();
  const errorMessage = useErrorMessage();
  const add = useAddDocument();
  const [kind, setKind] = useState("cr");
  const [expiresOn, setExpiresOn] = useState("");
  // After delivery 8: the trade licence's number (optional)
  const [number, setNumber] = useState("");
  const kinds = ["cr", "trade", "profile", "license", "other"];
  const dated = EXPIRING_KINDS.includes(kind);
  const ready = !dated || /^\d{4}-\d{2}-\d{2}$/.test(expiresOn);
  return (
    <span className="flex flex-wrap items-center gap-2">
      <select
        aria-label={t("documentKind")}
        className={cn(controlClass, "h-8 w-auto py-0 text-[13px]")}
        value={kind}
        onChange={(e) => setKind(e.target.value)}
      >
        {kinds.map((k) => (
          <option key={k} value={k}>
            {kit("docKinds", k)}
          </option>
        ))}
      </select>
      {dated && (
        <input
          type="date"
          aria-label={t("documentExpires")}
          title={t("documentExpires")}
          min="2000-01-01"
          max="2100-12-31"
          dir="ltr"
          className={cn(controlClass, "h-8 w-auto py-0 text-[13px]")}
          value={expiresOn}
          onChange={(e) => setExpiresOn(e.target.value)}
        />
      )}
      {kind === "trade" && (
        <input
          type="text"
          aria-label={t("documentNumber")}
          placeholder={t("documentNumber")}
          maxLength={40}
          dir="ltr"
          autoComplete="off"
          className={cn(controlClass, "h-8 w-44 py-0 text-[13px]")}
          value={number}
          onChange={(e) => setNumber(e.target.value)}
        />
      )}
      <label
        title={ready ? undefined : t("documentExpiresFirst")}
        className={cn(
          "border-line text-ink hover:bg-paper inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium",
          (add.isPending || !ready) && "pointer-events-none opacity-60",
        )}
      >
        {add.isPending ? <Spinner label={t("addDocument")} /> : <Plus className="size-4" aria-hidden />}
        {t("addDocument")}
        <input
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            add.mutate(
              { id: companyId, kind, file, ...(dated ? { expiresOn } : {}), ...(kind === "trade" && number.trim() ? { number: number.trim() } : {}) },
              {
                onSuccess: () => (toast.success(t("documentAdded")), setExpiresOn(""), setNumber("")),
                onError: (err) => toast.error(errorMessage(err)),
              },
            );
          }}
        />
      </label>
    </span>
  );
}

// ---------------------------------------------------------------- the agreement

const AGREEMENT_TONE = {
  sent: "warning",
  signed: "brand",
  corrections: "warning",
  verified: "success",
  void: "neutral",
};

/** The agreement's steps, shown with it */
const AGREEMENT_STEPS = ["startVerification", "verify", "corrections", "sendAgain", "sendUpdate"];

/**
 * Cleany Mart step 6: an updated agreement in progress (the one in force stays until it's verified), and the Cleany
 * Mart annex for a company that runs a shop: in force, or needed before its shops can be made active (a draft's
 * wording waits for Cleany's approval).
 */
function AnnexNote({ detail }) {
  const ta = useTranslations("partners.agreement");
  const locale = useLocale();
  const g = detail.agreement;
  const shops = (detail.shops ?? []).filter((s) => s.status !== "closed");
  const names = shops.map((s) => pickName(locale, s.nameEn, s.nameAr)).join(locale === "ar" ? "، " : ", ");
  // The agreement waiting for its signature or Cleany's check already has the annex
  const pending = g && g.status !== "verified" && Boolean(g.document?.annex);
  const lines = [];
  if (g?.update) lines.push({ tone: "brand", text: ta("updateInProgress") });
  if (shops.length && detail.annex?.inForce) lines.push({ tone: "success", text: ta("annexInForce", { shops: names }) });
  if (shops.length && detail.annex?.needed)
    lines.push({
      tone: pending ? "brand" : "warning",
      text: ta(pending ? "annexPending" : detail.can?.sendUpdate ? "annexNeeded" : "annexNeededFirst", { shops: names }),
    });
  if (shops.length && detail.annex?.draft && !detail.annex?.inForce) lines.push({ tone: "warning", text: ta("annexDraft") });
  if (!lines.length) return null;
  return (
    <ul className="mt-4 flex flex-col gap-2">
      {lines.map((l) => (
        <li
          key={l.text}
          className={cn(
            "flex items-start gap-2 rounded-lg px-3 py-2 text-[13px]",
            l.tone === "warning" && "bg-warning-soft text-warning",
            l.tone === "success" && "bg-success-soft text-success",
            l.tone === "brand" && "bg-brand-soft text-brand-strong",
          )}
        >
          {l.tone === "warning" ? (
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          ) : (
            <Store className="mt-0.5 size-4 shrink-0" aria-hidden />
          )}
          <span>{l.text}</span>
        </li>
      ))}
    </ul>
  );
}

export function AgreementTab({ detail, actions }) {
  const t = useTranslations("partners.page");
  const ta = useTranslations("partners.agreement");
  const tf = useTranslations("partnerFields");
  const format = useFormatter();
  const g = detail.agreement;
  const date = (v, time = true) =>
    v
      ? format.dateTime(
          new Date(v),
          time ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "long" },
        )
      : null;
  const sendButton = actions.actions.find(
    (x) => x.key === "sendAgreement" || x.key === "sendAgain",
  );
  const errorMessage = useErrorMessage();
  const pdfName = (status) =>
    `Cleany-Partnership-Agreement-${detail.company.ref}${status === "verified" ? "-verified" : ""}.pdf`;
  const onPdfError = (error) => toast.error(errorMessage(error));

  if (!g)
    return (
      <Panel>
        <StateMessage
          icon={Fingerprint}
          title={ta("none")}
          description={ta(detail.company.partnerStatus === "approved" ? "noneApproved" : "noneYet")}
          action={sendButton && <Button onClick={sendButton.onClick}>{sendButton.label}</Button>}
        />
      </Panel>
    );

  const d = g.details;
  return (
    <div className="flex flex-col gap-5">
      <Section
        title={ta("title", { version: g.version })}
        actions={
          <span className="flex items-center gap-2">
            <Badge tone={AGREEMENT_TONE[g.status]} dot>
              {ta(`status.${g.status}`)}
            </Badge>
            {actions.canChangeTerms && (
              <Button variant="secondary" size="sm" onClick={() => actions.open({ kind: "terms" })}>
                <Pencil className="size-4" aria-hidden />
                {ta("changeTerms")}
              </Button>
            )}
          </span>
        }
      >
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
          <Fact label={ta("commission")}>{pct(g.terms.commissionPct)}</Fact>
          <Fact label={ta("settlement")}>{ta("days", { count: g.terms.settlementDays })}</Fact>
          <Fact label={ta("notice")}>{ta("days", { count: g.terms.noticeDays })}</Fact>
          <Fact label={ta("term")}>{ta("months", { count: g.terms.termMonths })}</Fact>
          <Fact label={ta("start")}>{date(`${g.terms.startDate}T00:00:00`, false)}</Fact>
        </dl>
        {g.status === "verified" &&
          (detail.company.commissionPct !== g.terms.commissionPct ||
            detail.company.settlementDays !== g.terms.settlementDays) && (
            <p className="text-muted mt-3 text-[13px]">
              {ta("nowTerms", {
                pct: pct(detail.company.commissionPct),
                days: detail.company.settlementDays,
              })}
            </p>
          )}
        <p className="text-muted mt-4 text-[13px]">
          {[ta("sent", { when: date(g.sentAt) }), g.sentBy].filter(Boolean).join(" · ")}
        </p>
        {g.message && (
          <div className="mt-2">
            <Quote who={ta("messageSent")}>{g.message}</Quote>
          </div>
        )}
        {g.corrections && (
          <div className="mt-3">
            <Quote tone="warning" who={ta("correctionsAsked")} when={date(g.corrections.at)}>
              {g.corrections.note}
            </Quote>
          </div>
        )}
        <AnnexNote detail={detail} />
        {actions.actions.some((x) => AGREEMENT_STEPS.includes(x.key)) && (
          <div className="mt-4 flex flex-wrap gap-2">
            {actions.actions
              .filter((x) => AGREEMENT_STEPS.includes(x.key))
              .map((x) => (
                <Button
                  key={x.key}
                  variant={x.primary ? "primary" : "secondary"}
                  disabled={actions.busy}
                  onClick={x.onClick}
                >
                  {x.label}
                </Button>
              ))}
          </div>
        )}
      </Section>

      {g.signedAt && (
        <Section
          title={ta("signedTitle")}
          actions={
            <AgreementPdfButton
              load={() => partnersService.agreementPdf(detail.company.id, g.id)}
              filename={pdfName(g.status)}
              onError={onPdfError}
            />
          }
        >
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
            <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              <Fact label={tf("signatoryName")}>
                {[d.signatoryName, d.signatoryTitle].filter(Boolean).join(" · ")}
              </Fact>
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
              <p className="text-muted mb-1.5 text-[12px] font-medium tracking-wide uppercase">
                {tf("signature")}
              </p>
              <div className="border-line rounded-xl border bg-white p-2">
                {g.signature ? (
                  <PrivateImage
                    id={g.signature.id}
                    load={partnersService.file}
                    alt={ta("signatureOf", { name: d.signatoryName ?? "" })}
                    className="h-28 w-full object-contain"
                  />
                ) : (
                  <p className="text-muted p-4 text-sm">—</p>
                )}
              </div>
              <p className="text-muted mt-2 text-[12.5px]">
                {[ta("signedOn", { when: date(g.signedAt) }), g.signedBy]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {g.signedIp && (
                <p className="text-muted text-[12px]" dir="ltr">
                  IP {g.signedIp}
                </p>
              )}
            </div>
          </div>
          {g.documentHash && (
            <p className="text-muted mt-4 flex items-start gap-2 text-[12px]">
              <Fingerprint className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>
                {ta("fingerprint")}{" "}
                <code className="text-ink/80 font-mono break-all" dir="ltr">
                  {g.documentHash}
                </code>
              </span>
            </p>
          )}
          {g.verifiedAt && (
            <p className="text-success mt-3 text-[13px] font-medium">
              {[ta("verifiedOn", { when: date(g.verifiedAt) }), g.verifiedBy]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </Section>
      )}

      <Section title={ta("text")}>
        <AgreementReader document={g.document} />
      </Section>

      {detail.agreementHistory.length > 0 && (
        <Section title={ta("history")}>
          <ul className="divide-line divide-y text-sm">
            {detail.agreementHistory.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                <Badge tone={AGREEMENT_TONE[h.status]}>{ta(`status.${h.status}`)}</Badge>
                <span className="text-ink">
                  {ta("historyTerms", {
                    pct: pct(h.terms.commissionPct),
                    days: h.terms.settlementDays,
                  })}
                </span>
                <span className="text-muted ms-auto text-[12.5px]">
                  {ta("sent", { when: date(h.sentAt) })}
                </span>
                {h.signedAt && (
                  <AgreementPdfButton
                    load={() => partnersService.agreementPdf(detail.company.id, h.id)}
                    filename={pdfName(h.status)}
                    onError={onPdfError}
                    variant="ghost"
                  />
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the profile

const PICTURE = ({ picture, label, wide }) => (
  <div>
    <p className="text-muted mb-1.5 text-[12px] font-medium tracking-wide uppercase">{label}</p>
    {picture?.medium || picture?.small ? (
      // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
      <img
        src={picture.medium ?? picture.small}
        alt=""
        className={cn(
          "border-line rounded-xl border object-cover",
          wide ? "aspect-[12/7] w-full max-w-72" : "size-24",
        )}
      />
    ) : (
      <span
        className={cn(
          "border-line bg-paper text-muted grid place-items-center rounded-xl border border-dashed text-[12px]",
          wide ? "aspect-[12/7] w-full max-w-72" : "size-24",
        )}
      >
        —
      </span>
    )}
  </div>
);

const PROFILE_KEYS = [
  "nameEn",
  "nameAr",
  "taglineEn",
  "taglineAr",
  "aboutEn",
  "aboutAr",
  "color",
  "website",
  "areas",
  "hours",
  "emergency",
];
const AR_KEYS = new Set(["nameAr", "taglineAr", "aboutAr"]);

export function ProfileTab({ detail, actions }) {
  const t = useTranslations("partners.page");
  const tp = useTranslations("partners.profileStatus");
  const tf = useTranslations("partnerFields");
  const tr = useTranslations("partners.profile");
  const locale = useLocale();
  const format = useFormatter();
  const kit = useKitLabel();
  const p = detail.profile;
  const live = p.live;
  const areaName = (k) => {
    const a = detail.areas.find((x) => x.key === k);
    return a ? pickName(locale, a.nameEn, a.nameAr) : k;
  };
  const show = (key, value) => {
    if (
      value === null ||
      value === undefined ||
      value === "" ||
      (Array.isArray(value) && !value.length)
    )
      return <span className="text-muted">—</span>;
    if (key === "areas") return value.map(areaName).join(locale === "ar" ? "، " : ", ");
    if (key === "hours") return hours(kit, value, t);
    if (key === "emergency") return kit("emergency", value);
    if (key === "color")
      return (
        <span className="inline-flex items-center gap-2" dir="ltr">
          <span className="border-line size-4 rounded border" style={{ backgroundColor: value }} />
          {value}
        </span>
      );
    return value;
  };
  const date = (v) =>
    v ? format.dateTime(new Date(v), { dateStyle: "medium", timeStyle: "short" }) : null;
  const reviewButtons = actions.actions.filter((x) =>
    ["publishProfile", "returnProfile", "publishChanges", "returnChanges"].includes(x.key),
  );
  const changed = p.pending ? Object.keys(p.pending.changes) : [];

  return (
    <div className="flex flex-col gap-5">
      <Panel className="flex flex-wrap items-center gap-3 p-5">
        <Badge tone={PROFILE_TONE[p.status]} dot>
          {tp(p.status)}
        </Badge>
        <span className="text-muted text-[13px]">
          {p.sentAt
            ? tr("sentAt", { when: date(p.sentAt) })
            : p.reviewedAt
              ? tr("reviewedAt", { when: date(p.reviewedAt) })
              : detail.company.publishedAt
                ? tr("publishedAt", { when: date(detail.company.publishedAt) })
                : tr("notSent")}
        </span>
        {reviewButtons.length > 0 && (
          <span className="ms-auto flex flex-wrap gap-2">
            {reviewButtons.map((x) => (
              <Button
                key={x.key}
                variant={x.primary ? "primary" : "secondary"}
                disabled={actions.busy}
                onClick={x.onClick}
              >
                {x.label}
              </Button>
            ))}
          </span>
        )}
        {p.note && (
          <div className="w-full">
            <Quote tone="warning" who={tr("lastNote")}>
              {p.note}
            </Quote>
          </div>
        )}
        {p.gaps.length > 0 && (p.status === "draft" || p.status === "in_review") && (
          <p className="text-warning w-full text-[13px]">
            {tr("gaps", { list: p.gaps.map((g) => tr(`gap.${g}`)).join(", ") })}
          </p>
        )}
      </Panel>

      {p.pending && (
        <Section title={tr("waitingTitle")}>
          {changed.length > 0 && (
            <div className="border-line overflow-hidden rounded-xl border">
              <table className="w-full table-fixed text-sm">
                <thead className="bg-paper text-muted text-[12px] font-semibold tracking-wide uppercase">
                  <tr>
                    <th className="w-36 px-3 py-2 text-start font-semibold">{tr("field")}</th>
                    <th className="px-3 py-2 text-start font-semibold">{tr("now")}</th>
                    <th className="px-3 py-2 text-start font-semibold">{tr("waiting")}</th>
                  </tr>
                </thead>
                <tbody className="divide-line divide-y">
                  {changed.map((k) => (
                    <tr key={k} className="align-top">
                      <td className="text-muted px-3 py-2">{tf.has(k) ? tf(k) : k}</td>
                      <td
                        className="text-muted px-3 py-2 break-words line-through decoration-1"
                        dir={AR_KEYS.has(k) ? "rtl" : "auto"}
                      >
                        {show(k, live[k])}
                      </td>
                      <td
                        className="text-ink px-3 py-2 break-words"
                        dir={AR_KEYS.has(k) ? "rtl" : "auto"}
                      >
                        {show(k, p.pending.changes[k])}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {(p.pending.logo || p.pending.cover) && (
            <div className="mt-4 flex flex-wrap gap-6">
              {p.pending.logo && (
                <>
                  <PICTURE picture={p.pictures.logo} label={tr("logoNow")} />
                  <ArrowRight className="text-muted mt-12 size-4 rtl:rotate-180" aria-hidden />
                  <PICTURE picture={p.pending.logo} label={tr("logoWaiting")} />
                </>
              )}
              {p.pending.cover && (
                <>
                  <PICTURE picture={p.pictures.cover} label={tr("coverNow")} wide />
                  <PICTURE picture={p.pending.cover} label={tr("coverWaiting")} wide />
                </>
              )}
            </div>
          )}
        </Section>
      )}

      <Section
        title={tr(
          p.status === "published" || p.status === "changes_in_review" ? "liveTitle" : "draftTitle",
        )}
      >
        <div className="flex flex-wrap gap-6">
          <PICTURE picture={p.pictures.logo} label={tf("logo")} />
          <div className="min-w-0 flex-1">
            <PICTURE picture={p.pictures.cover} label={tf("cover")} wide />
          </div>
        </div>
        <dl className="mt-5 grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {PROFILE_KEYS.map((k) => (
            <Fact
              key={k}
              label={tf(k)}
              dir={AR_KEYS.has(k) ? "rtl" : undefined}
              block
              className={k.startsWith("about") ? "sm:col-span-1" : undefined}
            >
              <span className={k.startsWith("about") ? "whitespace-pre-line" : undefined}>
                {show(k, live[k])}
              </span>
            </Fact>
          ))}
        </dl>
      </Section>
      <ListingPanel companyId={detail.company.id} />
      {/* Paid promotion (25 November 2026): a partner's only */}
      <CompanyPromotionsPanel companyId={detail.company.id} />
    </div>
  );
}

// ---------------------------------------------------------------- services

const SERVICE_STATUS = (s) =>
  s.waiting
    ? ["brand", "waiting"]
    : s.reviewStatus === "rejected"
      ? ["danger", "rejected"]
      : !s.isActive
        ? ["neutral", "off"]
        : s.live
          ? ["success", "live"]
          : ["warning", "hidden"];

export function ServicesTab({ detail }) {
  const t = useTranslations("partners.page");
  const ts = useTranslations("partners.serviceStatus");
  const tp = useTranslations("servicePrice.prices");
  const locale = useLocale();
  const { services } = detail;
  const catName = (key) => {
    const c = detail.categories.find((x) => x.key === key);
    return c ? pickName(locale, c.nameEn, c.nameAr) : key;
  };
  return (
    <Section
      flush
      title={t("servicesTitle", { offered: services.offered, live: services.live })}
      actions={
        services.waiting > 0 && (
          <Link
            href="/service-reviews"
            className="text-brand inline-flex items-center gap-1 text-[13px] font-semibold hover:underline"
          >
            {t("toReview", { count: services.waiting })}
            <ArrowRight className="size-4 rtl:rotate-180" aria-hidden />
          </Link>
        )
      }
    >
      {services.list.length === 0 ? (
        <p className="text-muted border-line border-t p-5 text-sm">{t("noServices")}</p>
      ) : (
        <div>
          <Table>
            <thead>
              <tr>
                <Th>{t("service")}</Th>
                <Th className="max-sm:hidden">{t("category")}</Th>
                <Th>{t("price")}</Th>
                <Th>{t("serviceStatus")}</Th>
              </tr>
            </thead>
            <tbody>
              {services.list.map((s) => {
                const [tone, key] = SERVICE_STATUS(s);
                return (
                  <tr key={s.id}>
                    <Td className="text-ink font-medium">{pickName(locale, s.nameEn, s.nameAr)}</Td>
                    <Td className="text-muted max-sm:hidden">{catName(s.categoryKey)}</Td>
                    <Td className="whitespace-nowrap">
                      {tp(s.priceType, { price: formatMoney(s.price ?? 0, locale) })}
                    </Td>
                    <Td>
                      <Badge tone={tone}>{ts(key)}</Badge>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </div>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------- the wallet

export function WalletTab({ detail }) {
  const errorMessage = useErrorMessage();
  const t = useTranslations("partners.page");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { can } = useAuth();
  const format = useFormatter();
  const w = detail.wallets;
  const canSee = can("wallets.view");
  const { data, isPending } = useTransfers(
    { status: "all", companyId: detail.company.id },
    { enabled: canSee },
  );
  const catName = (key) => {
    const c = detail.categories.find((x) => x.key === key);
    return c ? pickName(locale, c.nameEn, c.nameAr) : key;
  };
  const tile = (key, label, value, sub) => (
    <div key={key} className="border-line rounded-xl border p-4">
      <p className="text-muted text-[12px] font-semibold tracking-wide uppercase">{label}</p>
      <p className="font-display mt-1 text-lg font-bold tabular-nums">
        {formatMoney(value, locale)}
      </p>
      {sub && <p className="text-muted text-[12px]">{sub}</p>}
    </div>
  );
  return (
    <div className="flex flex-col gap-5">
      <Section title={t("walletsTitle")}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tile(
            "total",
            t("walletTotal"),
            w.total,
            detail.checklist.activated
              ? null
              : t("activationAmount", {
                  amount: formatMoney(detail.checklist.activationAmount, locale),
                }),
          )}
          {tile(
            "main",
            t("walletMain"),
            w.main,
            w.pendingTransfers ? t("pendingTransfers", { count: w.pendingTransfers }) : null,
          )}
          {w.categories.map((c) =>
            tile(
              c.key,
              pickName(locale, c.nameEn, c.nameAr),
              c.balance,
              c.balance > 0 ? t("open") : t("closed"),
            ),
          )}
          {w.other.map((c) => tile(`other-${c.key}`, catName(c.key), c.balance, t("notTheirs")))}
        </div>
      </Section>
      {w.cards && (
        <Section title={t("cardsTitle")}>
          <p className="text-muted mb-3 text-[13px]">{t("cardsText")}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {tile("cards-now", t("cardsPayableNow"), w.cards.payableNow, null)}
            {tile(
              "cards-coming",
              t("cardsComing"),
              w.cards.coming,
              w.cards.nextAt
                ? t("cardsNext", {
                    date: format.dateTime(new Date(w.cards.nextAt), {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    }),
                  })
                : null,
            )}
            {tile(
              "cards-paid",
              t("cardsPaidOut"),
              w.cards.paidOut,
              t("cardsOrders", { count: w.cards.orders }),
            )}
          </div>
        </Section>
      )}
      <Section title={t("transfersTitle")} flush>
        {!canSee ? (
          <p className="text-muted border-line border-t p-5 text-sm">
            {t("transfersNoPermission")}
          </p>
        ) : isPending ? (
          <div className="border-line border-t p-5">
            <Spinner label={tc("loading")} />
          </div>
        ) : !data?.transfers.length ? (
          <p className="text-muted border-line border-t p-5 text-sm">{t("noTransfers")}</p>
        ) : (
          <TransfersTable transfers={data.transfers} showCompany={false} />
        )}
      </Section>
      {canSee && (
        <Section title={t("historyTitle")}>
          <WalletHistory
            service={adminWalletHistory(detail.company.id)}
            wallets={[...new Set([...w.categories.map((c) => c.key), ...w.other.map((c) => c.key)])].map((key) => {
              const c = detail.categories.find((x) => x.key === key);
              return { key, nameEn: c?.nameEn ?? key, nameAr: c?.nameAr ?? key };
            })}
            errorMessage={errorMessage}
            adjust={can("wallets.manage")}
          />
        </Section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- logins

export function LoginsTab({ detail }) {
  const t = useTranslations("partners.page");
  const format = useFormatter();
  return (
    <Section title={t("loginsTitle")} flush>
      <div>
        <Table>
          <thead>
            <tr>
              <Th>{t("login")}</Th>
              <Th>{t("role")}</Th>
              <Th>{t("loginStatus")}</Th>
              <Th className="max-sm:hidden">{t("lastActive")}</Th>
            </tr>
          </thead>
          <tbody>
            {detail.logins.map((u) => (
              <tr key={u.id}>
                <Td>
                  <span className="text-ink block font-medium">{u.name || "—"}</span>
                  <span className="text-muted block text-[12.5px]" dir="ltr">
                    {u.email}
                  </span>
                </Td>
                <Td>{t(`roles.${u.role}`)}</Td>
                <Td>
                  <Badge
                    tone={
                      u.status === "active"
                        ? "success"
                        : u.status === "invited"
                          ? "brand"
                          : "warning"
                    }
                  >
                    {t(`loginStatuses.${u.status}`)}
                  </Badge>
                </Td>
                <Td className="text-muted max-sm:hidden">
                  {u.lastActiveAt
                    ? format.dateTime(new Date(u.lastActiveAt), { dateStyle: "medium" })
                    : "—"}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- the timeline

export function TimelineTab({ detail }) {
  const t = useTranslations("partners.page");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canNote = can("applications.manage") || can("companies.manage");
  const { data, isPending, isError, error } = useTimeline(detail.company.id);
  const addNote = useAddNote();
  const [text, setText] = useState("");
  const [noteError, setNoteError] = useState(null);
  const submit = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    addNote.mutate(
      { id: detail.company.id, text: text.trim() },
      {
        onSuccess: () => {
          setText("");
          setNoteError(null);
        },
        onError: (err) => setNoteError(errorMessage(err)),
      },
    );
  };
  const categoryName = (key) => {
    const c = detail.categories.find((x) => x.key === key);
    return c ? pickName(locale, c.nameEn, c.nameAr) : key;
  };
  return (
    <Section title={t("timelineTitle")}>
      {canNote && (
        <form onSubmit={submit} className="mb-6 flex flex-col gap-2">
          <label htmlFor="team-note" className="text-ink text-sm font-medium">
            {t("note")}
          </label>
          <textarea
            id="team-note"
            rows={2}
            maxLength={2000}
            placeholder={t("notePlaceholder")}
            className={cn(controlClass, "h-auto min-h-16 py-2 leading-relaxed")}
            value={text}
            onChange={(e) => setText(e.target.value)}
            dir="auto"
          />
          {noteError && (
            <p role="alert" className="text-danger text-[13px]">
              {noteError}
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <p className="text-muted text-[12.5px]">{t("noteHint")}</p>
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              loading={addNote.isPending}
              disabled={!text.trim()}
            >
              {t("addNote")}
            </Button>
          </div>
        </form>
      )}
      {isPending ? (
        <Spinner label={tc("loading")} />
      ) : isError ? (
        <p className="text-danger text-sm">{errorMessage(error)}</p>
      ) : (
        <TimelineList events={data.events} team categoryName={categoryName} />
      )}
    </Section>
  );
}
