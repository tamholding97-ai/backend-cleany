"use client";

import { useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { ArrowRight, Check, Clock, Lock, Mail, Phone, Send, X } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Select, controlClass } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { DocumentUpload } from "@/features/company-partner/components/document-upload";
import { useApplication, useApplicationOptions, useCompanyTimeline, useReplyToCleany } from "@/features/company-partner/hooks/use-company-partner";
import { pickName, Quote, StageBar, TimelineList } from "@/features/partners/partners-ui";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";

const linkButton = "inline-flex h-10 items-center gap-2 rounded-[var(--radius-control)] px-4 text-sm font-semibold transition-colors";
const primaryLink = cn(linkButton, "btn-champ text-[#1e1914]");
const secondaryLink = cn(linkButton, "border border-line bg-surface text-ink hover:bg-paper font-medium");

/**
 * Until Cleany activates the company: where its application stands, what to do now (apply, answer Cleany, sign
 * the agreement, add funds, build the profile), the steps to go live, and what happened so far.
 */
export function GettingStartedView() {
  const t = useTranslations("company.gettingStarted");
  const tco = useTranslations("company");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { account } = useCompanyAuth();
  const { data: application, isPending } = useApplication();
  const { data: options } = useApplicationOptions();
  const { data: timeline } = useCompanyTimeline();
  const { company, checklist } = account;

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          {isPending || !application ? (
            <Panel className="grid h-48 place-items-center">
              <Spinner label={tc("loading")} />
            </Panel>
          ) : (
            <NowPanel application={application} account={account} />
          )}
          <Panel>
            <PanelHeader title={t("steps")} description={t(`state.${checklist.declined ? "declined" : checklist.suspended ? "suspended" : checklist.ready ? "ready" : checklist.activated ? "active" : "pending"}`)} />
            <div className="p-6">
              <Steps account={account} />
            </div>
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <Panel className="p-5">
            <p className="text-muted text-[11px] font-semibold tracking-[0.16em] uppercase">{t("yourCompany")}</p>
            <p className="font-display mt-1 text-lg font-bold">{pickName(locale, company.nameEn, company.nameAr) || tco("unnamed")}</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13.5px]">
              <dt className="text-muted">{t("ref")}</dt>
              <dd dir="ltr" className="text-end rtl:text-start">
                {company.ref}
              </dd>
              <dt className="text-muted">{t("application")}</dt>
              <dd className="text-end rtl:text-start">{tco(`partnerStatus.${company.partnerStatus}`)}</dd>
              <dt className="text-muted">{t("account")}</dt>
              <dd className="text-end rtl:text-start">{tco(`accountStatus.${company.accountStatus}`)}</dd>
            </dl>
          </Panel>
          {options?.team && (
            <Panel className="p-5">
              <p className="text-brand text-[11px] font-semibold tracking-[0.16em] uppercase">{t("helpTitle")}</p>
              <p className="mt-1.5 text-[14px] leading-6">{t("help")}</p>
              <div className="mt-3 flex flex-col gap-1.5 text-[13.5px]">
                <a href={`mailto:${options.team.email}`} className="text-brand inline-flex items-center gap-2 hover:underline" dir="ltr">
                  <Mail className="size-4" aria-hidden />
                  {options.team.email}
                </a>
                <a href={`tel:${options.team.phone.replace(/\s+/g, "")}`} className="text-brand inline-flex items-center gap-2 hover:underline" dir="ltr">
                  <Phone className="size-4" aria-hidden />
                  {options.team.phone}
                </a>
              </div>
            </Panel>
          )}
          {timeline?.events?.length > 0 && (
            <Panel>
              <PanelHeader title={t("historyTitle")} />
              <div className="p-5">
                <TimelineList events={timeline.events.slice(0, 8)} />
              </div>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}

/** Where the application stands now, and what the company can do about it */
function NowPanel({ application: a, account }) {
  const t = useTranslations("company.gettingStarted");
  const tco = useTranslations("company");
  const locale = useLocale();
  const format = useFormatter();
  const s = a.status;
  const { checklist } = account;
  const date = (v) => (v ? format.dateTime(new Date(v), { dateStyle: "medium", timeStyle: "short" }) : null);
  const started = Boolean(a.application.legalName || a.application.nameEn || a.documents.length);
  const info = a.info ? (locale === "ar" ? a.info.ar : a.info.en) : t("draftInfo");
  const isOwner = account.user.role === "owner";

  let body = null;
  if (s === "draft")
    body = (
      <>
        {started && a.gaps.length > 0 && <p className="text-muted text-[13.5px]">{t("stillMissing", { count: a.gaps.length })}</p>}
        <div>
          <Link href="/company/getting-started/application" className={primaryLink}>
            {t(started ? "continueApplication" : "startApplication")}
            <ArrowRight className="size-4 rtl:rotate-180" aria-hidden />
          </Link>
        </div>
      </>
    );
  else if (s === "declined")
    body = (
      <>
        {a.declined?.message && (
          <Quote tone="danger" who={t("fromCleany")} when={date(a.declined.at)}>
            {a.declined.message}
          </Quote>
        )}
        <div>
          <Link href="/company/getting-started/application" className={primaryLink}>
            {t("applyAgain")}
            <ArrowRight className="size-4 rtl:rotate-180" aria-hidden />
          </Link>
        </div>
      </>
    );
  else if (s === "info_required") body = <ReplyForm application={a} />;
  else if (s === "contract_sent" || s === "corrections_required")
    body = (
      <div>
        <Link href="/company/documents" className={primaryLink}>
          {t("signAgreement")}
          <ArrowRight className="size-4 rtl:rotate-180" aria-hidden />
        </Link>
      </div>
    );
  else if (s === "contract_verified" || s === "profile_creation")
    body = (
      <div className="flex flex-wrap gap-2">
        {!checklist.funded && (
          <Link href="/company/wallet" className={primaryLink}>
            {t("addFunds", { amount: formatMoney(checklist.needed, locale) })}
          </Link>
        )}
        <Link href="/company/services" className={checklist.funded ? primaryLink : secondaryLink}>
          {t("addServices")}
        </Link>
        <Link href="/company/profile" className={secondaryLink}>
          {t("completeProfile")}
        </Link>
      </div>
    );
  else if (s === "approved" && !checklist.funded && isOwner)
    body = (
      <div>
        <Link href="/company/wallet" className={secondaryLink}>
          {t("addFundsEarly", { amount: formatMoney(checklist.needed, locale) })}
        </Link>
      </div>
    );
  else if (s === "active" && !checklist.activated && !checklist.funded)
    body = (
      <div>
        <Link href="/company/wallet" className={primaryLink}>
          {t("addFunds", { amount: formatMoney(checklist.needed, locale) })}
        </Link>
      </div>
    );
  else if (["submitted", "under_review"].includes(s))
    body = (
      <div>
        <Link href="/company/getting-started/application" className={secondaryLink}>
          {t("viewApplication")}
        </Link>
      </div>
    );

  return (
    <Panel className="p-6">
      <p className="text-brand text-[11px] font-semibold tracking-[0.16em] uppercase">{t("now")}</p>
      <h2 className="font-display mt-1 text-xl font-bold">{tco(`partnerStatus.${s}`)}</h2>
      <div className="mt-3 max-w-xl">
        <StageBar stage={a.stage} declined={s === "declined"} />
      </div>
      <p className="mt-3 max-w-2xl text-[14.5px] leading-7">{s === "active" && !checklist.activated ? t("waitingActivation") : info}</p>
      {body && <div className="mt-4 flex flex-col gap-3">{body}</div>}
    </Panel>
  );
}

/** Cleany asked for more information: the company answers, with documents if it has them */
function ReplyForm({ application: a }) {
  const t = useTranslations("company.gettingStarted.reply");
  const td = useTranslations("company.documents");
  const format = useFormatter();
  const errorMessage = useCompanyErrorMessage();
  const reply = useReplyToCleany();
  const [message, setMessage] = useState("");
  const [attached, setAttached] = useState([]);
  const [kind, setKind] = useState("license");
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (!message.trim()) return setError(t("required"));
    try {
      // (answered, this form goes away: wait for the answer rather than a callback)
      await reply.mutateAsync({ message: message.trim(), documentIds: attached.map((d) => d.id) });
      toast.success(t("sent"));
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      {a.request && (
        <Quote tone="warning" who={t("fromCleany")} when={a.request.at ? format.dateTime(new Date(a.request.at), { dateStyle: "medium", timeStyle: "short" }) : null}>
          {a.request.message}
        </Quote>
      )}
      <Field label={t("label")} htmlFor="reply-message" error={error}>
        <textarea id="reply-message" rows={4} maxLength={2000} className={cn(controlClass, "h-auto min-h-24 py-2 leading-relaxed")} value={message} onChange={(e) => setMessage(e.target.value)} dir="auto" />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="reply-kind" className="text-muted text-[13px]">
          {t("attach")}
        </label>
        <Select id="reply-kind" value={kind} onChange={(e) => setKind(e.target.value)} className="h-9 w-56 text-[13px]">
          {["license", "other", "profile", "cr"].map((k) => (
            <option key={k} value={k}>
              {td(`kinds.${k}`)}
            </option>
          ))}
        </Select>
        <DocumentUpload kind={kind} multiple={kind === "license" || kind === "other"} label={t("choose")} onUploaded={(doc) => setAttached((list) => [...list, doc])} />
      </div>
      {attached.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {attached.map((d) => (
            <li key={d.id} className="bg-paper inline-flex items-center gap-1.5 rounded-full py-1 ps-3 pe-1 text-[12.5px]">
              <span dir="auto">{d.name}</span>
              <button type="button" onClick={() => setAttached((list) => list.filter((x) => x.id !== d.id))} className="text-muted hover:text-ink grid size-5 place-items-center rounded-full" aria-label={t("detach", { name: d.name })}>
                <X className="size-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button type="submit" loading={reply.isPending}>
          <Send className="size-4" aria-hidden />
          {t("send")}
        </Button>
      </div>
    </form>
  );
}

/** The steps to go live, in order: done, the next one, and the ones after */
function Steps({ account }) {
  const t = useTranslations("company.gettingStarted.step");
  const locale = useLocale();
  const { checklist, company } = account;
  const amount = formatMoney(checklist.activationAmount, locale);
  const steps = [
    { key: "applied", done: checklist.applied, href: "/company/getting-started/application" },
    { key: "documents", done: checklist.documents },
    { key: "agreement", done: checklist.agreement, href: "/company/documents" },
    { key: "funded", done: checklist.funded, href: "/company/wallet" },
    { key: "profile", done: company.partnerStatus === "active", href: "/company/profile" },
    { key: "activated", done: checklist.activated },
  ];
  const next = steps.findIndex((s) => !s.done);
  return (
    <ol className="flex flex-col">
      {steps.map((step, i) => {
        const state = step.done ? "done" : i === next ? "next" : "later";
        const Icon = state === "done" ? Check : state === "next" ? Clock : Lock;
        const values = { amount, needed: formatMoney(checklist.needed, locale) };
        return (
          <li key={step.key} className="relative flex gap-4 pb-6 last:pb-0">
            {i < steps.length - 1 && <span className={cn("absolute start-[17px] top-9 h-[calc(100%-36px)] w-px", step.done ? "bg-gold" : "bg-line")} aria-hidden />}
            <span
              className={cn(
                "grid size-9 shrink-0 place-items-center rounded-full border",
                state === "done" && "btn-champ border-transparent text-[#1e1914]",
                state === "next" && "border-brand bg-brand-soft text-brand",
                state === "later" && "border-line bg-paper text-muted",
              )}
            >
              <Icon className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 pt-1">
              <p className={cn("text-[14.5px] font-semibold", state === "later" && "text-muted")}>{t(`${step.key}.title`, values)}</p>
              <p className="text-muted mt-0.5 text-[13.5px]">{t(`${step.key}.${state === "done" ? "done" : "todo"}`, values)}</p>
              {state === "next" && step.href && (
                <Link href={step.href} className="text-brand mt-1 inline-flex items-center gap-1 text-[13px] font-semibold hover:underline">
                  {t(`${step.key}.go`)}
                  <ArrowRight className="size-3.5 rtl:rotate-180" aria-hidden />
                </Link>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
