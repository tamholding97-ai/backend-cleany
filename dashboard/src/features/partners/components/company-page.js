"use client";

import { useState } from "react";
import { useFormatter, useLocale, useNow, useTranslations } from "next-intl";
import { AlertCircle, Check, CircleCheck, CircleDashed, Clock, Mail, Pencil, Phone } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass, Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { useAuth } from "@/features/auth/auth-provider";
import { ChangeLogTab } from "@/features/change-log/change-log-view";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { useCancelEmailChange, useChangeEmail, useCompany } from "../hooks/use-partners";
import { ACCOUNT_TONE, CompanyLogo, PARTNER_TONE, pickName, StageBar } from "../partners-ui";
import { ActionButtons, useCompanyActions } from "./company-actions";
import {
  AgreementTab,
  ApplicationTab,
  DocumentsTab,
  LoginsTab,
  ProfileTab,
  ServicesTab,
  TimelineTab,
  WalletTab,
} from "./company-tabs";

const TABS = [
  "application",
  "documents",
  "agreement",
  "profile",
  "services",
  "wallet",
  "logins",
  "changeLog",
  "timeline",
];

/**
 * A partner company's page for Cleany's team, from Partners -> Applications (`from` applications) or Companies:
 * where it stands and the next step on the side, everything about it in tabs.
 */
export function CompanyPage({ id, from }) {
  const t = useTranslations();
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, refetch } = useCompany(id);
  const listHref = from === "companies" ? "/companies" : "/applications";
  const listLabel = t(`nav.items.${from === "companies" ? "companies" : "applications"}`);

  if (isPending)
    return (
      <div className="grid h-64 place-items-center">
        <Spinner label={t("common.loading")} />
      </div>
    );
  if (isError) {
    const missing = error?.code === "COMPANY_NOT_FOUND";
    return (
      <>
        <Breadcrumbs
          items={[{ label: listLabel, href: listHref }, { label: t("partners.page.title") }]}
          label={t("common.breadcrumb")}
        />
        <StateMessage
          icon={AlertCircle}
          title={missing ? t("partners.page.notFound") : t("partners.page.loadFailed")}
          description={missing ? undefined : errorMessage(error)}
          action={
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => router.push(listHref)}>
                {t("partners.page.back", { list: listLabel })}
              </Button>
              {!missing && <Button onClick={() => refetch()}>{t("common.retry")}</Button>}
            </div>
          }
        />
      </>
    );
  }
  return <Loaded detail={data} listHref={listHref} listLabel={listLabel} />;
}

function Loaded({ detail, listHref, listLabel }) {
  const t = useTranslations("partners.page");
  const tc = useTranslations("common");
  const ts = useTranslations("partners.status");
  const ta = useTranslations("partners.account");
  const locale = useLocale();
  const actions = useCompanyActions(detail);
  const [tab, setTab] = useState(() =>
    ["contract_submitted", "contract_review", "contract_sent", "corrections_required"].includes(
      detail.company.partnerStatus,
    )
      ? "agreement"
      : detail.company.profileStatus === "in_review" ||
          detail.company.profileStatus === "changes_in_review"
        ? "profile"
        : "application",
  );
  const c = detail.company;
  const name = pickName(locale, c.nameEn, c.nameAr) || c.legalName || t("unnamed");
  const other = locale === "ar" ? c.nameEn : c.nameAr;
  const counts = {
    documents: detail.application.documents.length,
    services: detail.services.offered,
    logins: detail.logins.length,
  };
  // Cleany Mart step 6: a company that only runs a shop has no services profile
  const shopOnly = c.offersServices === false;
  const tabs = shopOnly ? TABS.filter((k) => k !== "profile" && k !== "services") : TABS;

  return (
    <>
      <Breadcrumbs
        items={[{ label: listLabel, href: listHref }, { label: name }]}
        label={tc("breadcrumb")}
      />
      <div className="mb-5 flex flex-wrap items-start gap-4">
        <CompanyLogo
          src={c.logo}
          name={name}
          color={c.color}
          className="size-14 rounded-2xl text-base"
        />
        <div className="min-w-0 flex-1">
          <h1 className="text-ink text-xl font-semibold">
            {name}
            {other && other !== name && (
              <span
                className="text-muted ms-2 text-base font-normal"
                dir={locale === "ar" ? "ltr" : "rtl"}
              >
                {other}
              </span>
            )}
          </h1>
          <p className="text-muted mt-0.5 text-sm">
            <bdi>{c.ref}</bdi>
            {c.legalName && c.legalName !== name && (
              <>
                {" · "}
                <bdi>{c.legalName}</bdi>
              </>
            )}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge tone={PARTNER_TONE[c.partnerStatus]} dot>
              {ts(c.partnerStatus)}
            </Badge>
            {shopOnly && <Badge tone="neutral">{t("shopOnly")}</Badge>}
            {(c.accountStatus !== "pending" ||
              ["contract_verified", "profile_creation", "profile_review", "active"].includes(
                c.partnerStatus,
              )) && <Badge tone={ACCOUNT_TONE[c.accountStatus]}>{ta(c.accountStatus)}</Badge>}
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium",
                detail.visible ? "bg-success-soft text-success" : "bg-ink/6 text-muted",
              )}
            >
              {detail.visible ? (
                <CircleCheck className="size-3.5" aria-hidden />
              ) : (
                <CircleDashed className="size-3.5" aria-hidden />
              )}
              {detail.visible ? t("visible") : t("notVisible")}
            </span>
          </div>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 xl:order-1">
          <div
            role="tablist"
            aria-label={t("tabs")}
            className="scrollbar-none mb-5 flex gap-1 overflow-x-auto shadow-[inset_0_-1px_0_var(--color-line)]"
          >
            {tabs.map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={cn(
                  "shrink-0 border-b-2 px-3 py-2.5 text-[13.5px] font-semibold whitespace-nowrap transition-colors",
                  tab === k
                    ? "border-brand text-ink"
                    : "text-muted hover:text-ink border-transparent",
                )}
              >
                {t(`tab.${k}`)}
                {counts[k] !== undefined && (
                  <span className="text-muted ms-1.5 text-[12px] font-medium tabular-nums">
                    {counts[k]}
                  </span>
                )}
              </button>
            ))}
          </div>
          {tab === "application" && <ApplicationTab detail={detail} actions={actions} />}
          {tab === "documents" && <DocumentsTab detail={detail} />}
          {tab === "agreement" && <AgreementTab detail={detail} actions={actions} />}
          {tab === "profile" && <ProfileTab detail={detail} actions={actions} />}
          {tab === "services" && <ServicesTab detail={detail} />}
          {tab === "wallet" && <WalletTab detail={detail} />}
          {tab === "logins" && <LoginsTab detail={detail} />}
          {tab === "changeLog" && <ChangeLogTab detail={detail} />}
          {tab === "timeline" && <TimelineTab detail={detail} />}
        </div>

        <aside className="flex flex-col gap-5 xl:order-2">
          <StandingPanel detail={detail} actions={actions} />
          <ContactPanel detail={detail} />
        </aside>
      </div>
      {actions.dialogs}
    </>
  );
}

/** Where the company stands: the kit's stage, what the company reads, the activation checklist and the next step */
function StandingPanel({ detail, actions }) {
  const t = useTranslations("partners.page");
  const tk = useTranslations("partners.checklist");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const locale = useLocale();
  const c = detail.company;
  const k = detail.checklist;
  const steps = [
    ["applied", k.applied],
    ["documents", k.documents],
    ["agreement", k.agreement],
    ["funded", k.funded],
    ["activated", k.activated],
  ];
  const next = steps.findIndex(([, done]) => !done);
  return (
    <Panel className="p-5">
      <p className="text-muted text-[12px] font-semibold tracking-[0.14em] uppercase">
        {t("standing")}
      </p>
      <div className="mt-3">
        <StageBar stage={detail.stage} declined={c.partnerStatus === "declined"} />
      </div>
      {c.partnerStatusAt && (
        <p className="text-muted mt-1 text-[12.5px]">
          {t("statusSince", { when: format.relativeTime(new Date(c.partnerStatusAt), now) })}
        </p>
      )}
      {detail.info && (
        <div className="bg-paper/70 mt-3 rounded-xl px-3.5 py-2.5">
          <p className="text-muted text-[11.5px] font-semibold tracking-wide uppercase">
            {t("companyReads")}
          </p>
          <p className="text-ink mt-0.5 text-[13px] leading-6">
            {locale === "ar" ? detail.info.ar : detail.info.en}
          </p>
        </div>
      )}
      {c.accountStatus === "suspended" && c.suspendReason && (
        <p className="bg-danger-soft/60 text-danger mt-3 rounded-xl px-3.5 py-2.5 text-[13px]">
          {t("suspendedBecause", { reason: c.suspendReason })}
        </p>
      )}

      <ol className="mt-4 flex flex-col gap-2.5">
        {steps.map(([key, done], i) => (
          <li key={key} className="flex items-start gap-2.5 text-[13.5px]">
            <span
              className={cn(
                "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full",
                done
                  ? "btn-champ text-[#1e1914]"
                  : i === next
                    ? "border-brand bg-brand-soft text-brand border"
                    : "border-line bg-paper text-muted border",
              )}
            >
              {done ? (
                <Check className="size-3" aria-hidden />
              ) : i === next ? (
                <Clock className="size-3" aria-hidden />
              ) : null}
            </span>
            <span className={cn(done || i === next ? "text-ink" : "text-muted")}>
              {tk(key, { amount: formatMoney(k.activationAmount, locale) })}
              {key === "funded" && !done && (
                <span className="text-muted block text-[12px]">
                  {tk("fundedNow", {
                    balance: formatMoney(k.balance, locale),
                    needed: formatMoney(k.needed, locale),
                  })}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
      {k.ready && (
        <p className="bg-brand-soft/60 text-brand-strong mt-4 rounded-xl px-3.5 py-2.5 text-[13px] font-medium">
          {t("readyToActivate")}
        </p>
      )}

      {actions.actions.length > 0 ? (
        <div className="border-line mt-5 border-t pt-4">
          <p className="text-muted mb-2.5 text-[12px] font-semibold tracking-[0.14em] uppercase">
            {t("nextStep")}
          </p>
          <ActionButtons actions={actions.actions} busy={actions.busy} />
        </div>
      ) : (
        <p className="text-muted border-line mt-5 border-t pt-4 text-[13px]">
          {t(detail.company.partnerStatus === "draft" ? "notSentYet" : "nothingToDo")}
        </p>
      )}
    </Panel>
  );
}

function ContactPanel({ detail }) {
  const t = useTranslations("partners.page");
  const te = useTranslations("partners.emailChange");
  const format = useFormatter();
  const { can } = useAuth();
  const errorMessage = useErrorMessage();
  const cancel = useCancelEmailChange();
  const change = useChangeEmail();
  const [dialog, setDialog] = useState(false);
  const f = detail.application.fields;
  const c = detail.company;
  const pending = detail.emailChange;
  const canChange = can("applications.manage") || can("companies.manage");
  const sendAgain = () =>
    change.mutate(
      { id: c.id, email: pending.email, reason: pending.reason ?? undefined },
      { onSuccess: () => toast.success(te("sentAgain", { email: pending.email })), onError: (err) => toast.error(errorMessage(err)) },
    );
  const stop = () =>
    cancel.mutate({ id: c.id }, { onSuccess: () => toast.success(te("cancelled")), onError: (err) => toast.error(errorMessage(err)) });
  return (
    <Panel className="p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-muted text-[12px] font-semibold tracking-[0.14em] uppercase">
          {t("contact")}
        </p>
        {canChange && (
          <Button variant="ghost" size="sm" onClick={() => setDialog(true)}>
            <Pencil className="size-3.5" aria-hidden />
            {te("button")}
          </Button>
        )}
      </div>
      {pending && (
        <div className="bg-warning-soft/50 mt-3 rounded-xl px-3.5 py-3 text-[13px]">
          <p className="text-ink font-medium">{te(pending.expired ? "expiredTitle" : "waitingTitle")}</p>
          <p className="text-muted mt-0.5 break-all" dir="ltr">
            {pending.email}
          </p>
          <p className="text-muted mt-1 text-[12.5px]">
            {[
              te("asked", { when: format.dateTime(new Date(pending.requestedAt), { dateStyle: "medium", timeStyle: "short" }) }),
              pending.requestedBy,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {canChange && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" loading={change.isPending} onClick={sendAgain}>
                {te("sendAgain")}
              </Button>
              <Button size="sm" variant="ghost" loading={cancel.isPending} onClick={stop}>
                {te("cancel")}
              </Button>
            </div>
          )}
        </div>
      )}
      {dialog && <ChangeEmailDialog detail={detail} onClose={() => setDialog(false)} />}
      <p className="text-ink mt-2 font-semibold">{f.contactName || "—"}</p>
      {f.contactTitle && <p className="text-muted text-[13px]">{f.contactTitle}</p>}
      <div className="mt-3 flex flex-col gap-1.5 text-[13.5px]">
        {f.contactPhone && (
          <a
            href={`tel:${f.contactPhone.replace(/\s+/g, "")}`}
            className="text-brand inline-flex items-center gap-2 hover:underline"
            dir="ltr"
          >
            <Phone className="size-4" aria-hidden />
            {f.contactPhone}
          </a>
        )}
        {f.contactEmail && (
          <a
            href={`mailto:${f.contactEmail}`}
            className="text-brand inline-flex items-center gap-2 break-all hover:underline"
            dir="ltr"
          >
            <Mail className="size-4 shrink-0" aria-hidden />
            {f.contactEmail}
          </a>
        )}
      </div>
      <dl className="border-line mt-4 grid grid-cols-2 gap-3 border-t pt-4 text-[13px]">
        <div>
          <dt className="text-muted text-[11.5px] font-medium tracking-wide uppercase">
            {t("joined")}
          </dt>
          <dd className="text-ink">
            {c.createdAt ? format.dateTime(new Date(c.createdAt), { dateStyle: "medium" }) : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-muted text-[11.5px] font-medium tracking-wide uppercase">
            {t("from")}
          </dt>
          <dd className="text-ink">{t(`source.${c.source}`)}</dd>
        </div>
        <div>
          <dt className="text-muted text-[11.5px] font-medium tracking-wide uppercase">
            {t("language")}
          </dt>
          <dd className="text-ink">{c.lang === "ar" ? "العربية" : "English"}</dd>
        </div>
        {c.activatedAt && (
          <div>
            <dt className="text-muted text-[11.5px] font-medium tracking-wide uppercase">
              {t("activated")}
            </dt>
            <dd className="text-ink">
              {[format.dateTime(new Date(c.activatedAt), { dateStyle: "medium" }), c.activatedBy]
                .filter(Boolean)
                .join(" · ")}
            </dd>
          </div>
        )}
      </dl>
    </Panel>
  );
}

/** Change the contact email: the new address gets a link, and the change happens when it's confirmed */
function ChangeEmailDialog({ detail, onClose }) {
  const t = useTranslations("partners.emailChange");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const change = useChangeEmail();
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState(null);
  const current = detail.application.fields.contactEmail;
  const loginToo = detail.logins.some((u) => u.email.toLowerCase() === (current ?? "").toLowerCase());
  const submit = (e) => {
    e.preventDefault();
    const value = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return setError(t("invalid"));
    if (value === (current ?? "").toLowerCase()) return setError(t("same"));
    change.mutate(
      { id: detail.company.id, email: value, reason: reason.trim() || undefined },
      {
        onSuccess: () => {
          toast.success(t("sent", { email: value }));
          onClose();
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };
  return (
    <Dialog open onClose={onClose} title={t("title")} description={t("text")} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="bg-paper/70 rounded-xl px-3.5 py-2.5 text-[13px]">
          <span className="text-muted">{t("current")} </span>
          <span className="text-ink break-all" dir="ltr">
            {current || "—"}
          </span>
          {loginToo && <p className="text-muted mt-1 text-[12.5px]">{t("loginToo")}</p>}
        </div>
        <Field label={t("new")} htmlFor="new-contact-email" error={error}>
          <Input id="new-contact-email" type="email" dir="ltr" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={t("reason")} htmlFor="email-change-reason" hint={t("reasonHint")}>
          <textarea
            id="email-change-reason"
            rows={2}
            maxLength={500}
            className={cn(controlClass, "h-auto min-h-16 py-2 leading-relaxed")}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            dir="auto"
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" loading={change.isPending}>
            {t("send")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
