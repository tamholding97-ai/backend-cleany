"use client";

import { useEffect, useState } from "react";
import { useFormatter, useLocale, useNow, useTranslations } from "next-intl";
import {
  AlertCircle,
  Download,
  ExternalLink,
  FileText,
  ImageIcon,
  Lock,
  StickyNote,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/cn";
import { initials } from "@/lib/initials";
import { formatMoney } from "@/lib/money";
import { saveBlob } from "@/lib/save-file";

// What the partner program's pages share, Cleany's team's (Partners) and the companies' (Getting started,
// Documents & agreement, Company profile, Wallet): status colours, a company's logo, private files (documents,
// signatures, transfer slips: fetched signed in, never by address), the agreement's text and the timeline.

/** The partner kit's statuses: whose turn it is, by colour */
export const PARTNER_TONE = {
  draft: "neutral",
  submitted: "brand",
  under_review: "brand",
  info_required: "warning",
  approved: "success",
  contract_sent: "warning",
  contract_submitted: "brand",
  contract_review: "brand",
  corrections_required: "warning",
  contract_verified: "success",
  profile_creation: "neutral",
  profile_review: "brand",
  active: "success",
  declined: "danger",
};
export const ACCOUNT_TONE = { pending: "warning", active: "success", suspended: "danger" };
export const PROFILE_TONE = {
  draft: "neutral",
  in_review: "brand",
  published: "success",
  changes_in_review: "brand",
};
export const TRANSFER_TONE = {
  pending: "warning",
  successful: "success",
  failed: "danger",
  refunded: "neutral",
};

/** English or Arabic, whichever the page shows (the other when one is empty) */
export const pickName = (locale, en, ar) => (locale === "ar" ? ar || en : en || ar);

/** A label from the partner kit's lists (messages partnerKit.<list>.<key>), or the key itself */
export function useKitLabel() {
  const t = useTranslations("partnerKit");
  return (list, key) => (key && t.has(`${list}.${key}`) ? t(`${list}.${key}`) : (key ?? null));
}

/** "1.2 MB" */
export function fileSize(bytes, locale) {
  const n = Number(bytes) || 0;
  const [value, unit] =
    n >= 1024 * 1024 ? [n / (1024 * 1024), "MB"] : [Math.max(1, Math.round(n / 1024)), "KB"];
  return `${new Intl.NumberFormat(locale === "ar" ? "ar-u-nu-latn" : "en-US", { maximumFractionDigits: 1 }).format(value)} ${unit}`;
}

/** The company's logo, or its initials on its colour */
export function CompanyLogo({ src, name, color, className }) {
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
      <img
        src={src}
        alt=""
        className={cn(
          "border-line bg-surface size-10 shrink-0 rounded-xl border object-cover",
          className,
        )}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-10 shrink-0 place-items-center rounded-xl text-[13px] font-bold",
        !color && "bg-brand-soft text-brand-strong",
        className,
      )}
      style={color ? { backgroundColor: `${color}22`, color } : undefined}
    >
      {initials(name || "?")}
    </span>
  );
}

/** One fact on a page: a small label over its value */
/**
 * A label and its value. The value stays on the page's side, under its label; it reads in its own direction (a
 * <bdi>: an English name or a CR number on an Arabic page reads left to right, its full stop at its end). `dir`
 * sets that direction; with `block` the whole value takes it instead (a long text in the other language, on its side).
 */
export function Fact({ label, children, dir, block = false, className }) {
  const empty = children === null || children === undefined || children === "";
  const isolate = !block && (dir || typeof children === "string");
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-muted text-[12px] font-medium tracking-wide uppercase">{label}</dt>
      <dd className="text-ink mt-0.5 text-sm break-words" dir={block ? dir : undefined}>
        {empty ? (
          <span className="text-muted">—</span>
        ) : isolate ? (
          <bdi dir={dir}>{children}</bdi>
        ) : (
          children
        )}
      </dd>
    </div>
  );
}

/** A message someone wrote (the team's request, the company's reply), quoted */
export function Quote({ who, when, children, tone = "neutral" }) {
  return (
    <figure
      className={cn(
        "rounded-xl border px-4 py-3",
        tone === "warning"
          ? "border-warning/30 bg-warning-soft/50"
          : tone === "danger"
            ? "border-danger/25 bg-danger-soft/50"
            : "border-line bg-paper/60",
      )}
    >
      {(who || when) && (
        <figcaption className="text-muted mb-1 text-[12px] font-semibold">
          {who}
          {who && when && " · "}
          {when}
        </figcaption>
      )}
      {/* dir="auto": a message typed in English reads left to right on an Arabic page (and the other way round) */}
      <blockquote className="text-ink text-[14px] leading-6 whitespace-pre-line" dir="auto">
        {children}
      </blockquote>
    </figure>
  );
}

// ---------------------------------------------------------------- private files

/** Loads a private file (load: id -> Blob) as an object URL, freed when the component goes */
function useBlobUrl(id, load) {
  const [state, setState] = useState({ status: "loading" });
  useEffect(() => {
    let url = null;
    let cancelled = false;
    setState({ status: "loading" });
    load(id)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setState({ status: "ready", url, type: blob.type });
      })
      .catch((error) => !cancelled && setState({ status: "error", error }));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, load]);
  return state;
}

/** A private file shown in a dialog: a picture, or a PDF in the browser's viewer, with Download */
export function FilePreviewDialog({ file, load, onClose }) {
  const t = useTranslations("partnerFiles");
  const tc = useTranslations("common");
  const state = useBlobUrl(file.id, load);
  const isImage = (state.type ?? file.mimeType ?? "").startsWith("image/");
  return (
    <Dialog
      open
      onClose={onClose}
      title={file.name}
      description={file.kindLabel}
      closeLabel={tc("close")}
      wide="xl"
    >
      {state.status === "loading" ? (
        <div className="grid h-72 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : state.status === "error" ? (
        <p role="alert" className="text-danger flex items-center gap-2 text-sm">
          <AlertCircle className="size-4" aria-hidden />
          {t("loadFailed")}
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {isImage ? (
            // eslint-disable-next-line @next/next/no-img-element -- a private file, fetched signed in
            <img
              src={state.url}
              alt={file.name}
              className="bg-paper mx-auto max-h-[70vh] w-auto rounded-lg object-contain"
            />
          ) : (
            <iframe
              src={state.url}
              title={file.name}
              className="border-line h-[70vh] w-full rounded-lg border bg-white"
            />
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {!isImage && <p className="text-muted me-auto text-[12.5px]">{t("notShowing")}</p>}
            <a
              href={state.url}
              target="_blank"
              rel="noreferrer"
              className="border-line bg-surface text-ink hover:bg-paper inline-flex h-10 items-center gap-2 rounded-[var(--radius-control)] border px-4 text-sm font-medium"
            >
              <ExternalLink className="size-4" aria-hidden />
              {t("newTab")}
            </a>
            <a
              href={state.url}
              download={file.name}
              className="border-line bg-surface text-ink hover:bg-paper inline-flex h-10 items-center gap-2 rounded-[var(--radius-control)] border px-4 text-sm font-medium"
            >
              <Download className="size-4" aria-hidden />
              {t("download")}
            </a>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** A list of private files: each opens in the preview */
export function FileList({ files, load, kindLabel, extra, empty }) {
  const t = useTranslations("partnerFiles");
  const locale = useLocale();
  const format = useFormatter();
  const [open, setOpen] = useState(null);
  if (!files.length) return empty ?? null;
  return (
    <>
      <ul className="divide-line border-line divide-y rounded-xl border">
        {files.map((f) => {
          const Icon = (f.mimeType ?? "").startsWith("image/") ? ImageIcon : FileText;
          return (
            <li key={f.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="bg-paper text-muted grid size-9 shrink-0 place-items-center rounded-lg">
                <Icon className="size-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-ink truncate text-sm font-medium" dir="auto">
                  {f.name}
                </p>
                <p className="text-muted text-[12.5px]">
                  {[
                    kindLabel?.(f),
                    fileSize(f.sizeBytes, locale),
                    f.createdAt && format.dateTime(new Date(f.createdAt), { dateStyle: "medium" }),
                    f.uploadedBy,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setOpen({ ...f, kindLabel: kindLabel?.(f) })}
                >
                  {t("open")}
                </Button>
                {extra?.(f)}
              </div>
            </li>
          );
        })}
      </ul>
      {open && <FilePreviewDialog file={open} load={load} onClose={() => setOpen(null)} />}
    </>
  );
}

/** A private picture (a signature), fetched signed in */
export function PrivateImage({ id, load, alt, className }) {
  const state = useBlobUrl(id, load);
  if (state.status !== "ready")
    return (
      <span className={cn("bg-paper block animate-pulse rounded-lg", className)} aria-hidden />
    );
  // eslint-disable-next-line @next/next/no-img-element -- a private file, fetched signed in
  return <img src={state.url} alt={alt} className={className} />;
}

// ---------------------------------------------------------------- the agreement

/** The Cleany Partnership Agreement's text (as the API filled it in), in one language */
export function AgreementText({ document, lang, className }) {
  if (!document) return null;
  const say = (b) => (lang === "ar" ? b.ar || b.en : b.en);
  return (
    <article
      dir={lang === "ar" ? "rtl" : "ltr"}
      lang={lang}
      className={cn("text-ink text-[14px] leading-7", className)}
    >
      <h3 className="font-display text-center text-lg font-bold">{say(document.title)}</h3>
      <p className="mt-3">{say(document.parties)}</p>
      <ol className="mt-4 flex flex-col gap-3">
        {document.clauses.map((c, i) => (
          <li key={i}>
            <p className="font-semibold">
              {i + 1}. {say(c.h)}
            </p>
            <p className="text-ink/90">{say(c.p)}</p>
          </li>
        ))}
      </ol>
      {document.annex && (
        // Cleany Mart step 6: the Cleany Mart annex, for a company that runs a shop
        <section className="border-line mt-5 border-t pt-4">
          <h4 className="font-display text-center text-base font-bold">{say(document.annex.title)}</h4>
          <p className="mt-2">{say(document.annex.intro)}</p>
          <ol className="mt-3 flex flex-col gap-3">
            {document.annex.clauses.map((c, i) => (
              <li key={i}>
                <p className="font-semibold">
                  {i + 1}. {say(c.h)}
                </p>
                <p className="text-ink/90">{say(c.p)}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
      {document.signNote && <p className="text-muted mt-4 text-[13px]">{say(document.signNote)}</p>}
    </article>
  );
}

/**
 * Downloads the signed agreement as a PDF: `load()` answers the file (the Dashboard API's, or the Companies API's),
 * `onError(error)` says what went wrong.
 */
export function AgreementPdfButton({ load, filename, onError, label, variant = "secondary", size = "sm", className }) {
  const t = useTranslations("partnerAgreement");
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      saveBlob(await load(), filename);
    } catch (error) {
      onError?.(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant={variant} size={size} loading={busy} onClick={download} className={className}>
      {!busy && <Download className="size-4" aria-hidden />}
      {label ?? t("downloadPdf")}
    </Button>
  );
}

/** The agreement's text with a switch between English and Arabic (both are the agreement) */
export function AgreementReader({ document, className }) {
  const t = useTranslations("partnerAgreement");
  const locale = useLocale();
  const [lang, setLang] = useState(locale === "ar" ? "ar" : "en");
  return (
    <div className={className}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-muted text-[12.5px]">{t("bothLanguages")}</p>
        <div role="tablist" aria-label={t("language")} className="bg-paper flex rounded-full p-0.5">
          {["en", "ar"].map((l) => (
            <button
              key={l}
              type="button"
              role="tab"
              aria-selected={lang === l}
              onClick={() => setLang(l)}
              className={cn(
                "h-7 rounded-full px-3 text-[12.5px] font-semibold",
                lang === l ? "bg-surface text-ink shadow-sm" : "text-muted",
              )}
            >
              {l === "en" ? "English" : "العربية"}
            </button>
          ))}
        </div>
      </div>
      <div className="border-line bg-paper/40 max-h-[460px] overflow-y-auto rounded-xl border p-5">
        <AgreementText document={document} lang={lang} />
      </div>
    </div>
  );
}

/** "15 %" */
export const pct = (value) =>
  `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(Number(value) || 0)}%`;

// ---------------------------------------------------------------- the timeline

const EVENT_TONE = {
  approved: "success",
  agreement_verified: "success",
  profile_published: "success",
  changes_published: "success",
  activated: "success",
  shop_added: "success",
  deposit_confirmed: "success",
  payout_sent: "success",
  reinstated: "success",
  declined: "danger",
  suspended: "danger",
  deposit_rejected: "danger",
  info_requested: "warning",
  agreement_corrections: "warning",
  profile_returned: "warning",
  changes_returned: "warning",
};

/**
 * Everything that happened to a company, newest first. `team`: Cleany's team reads it (its own notes in it).
 * `categoryName(key)` names categories in "categories changed".
 */
export function TimelineList({ events, team = false, categoryName }) {
  const t = useTranslations("partnerEvents");
  const tf = useTranslations("partnerFields");
  const locale = useLocale();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const money = (v) => formatMoney(v ?? 0, locale);
  const field = (k) => (tf.has(k) ? tf(k) : k);
  const cat = (k) => categoryName?.(k) ?? k;
  const day = (v) => format.dateTime(new Date(`${v}T12:00:00`), { dateStyle: "medium" });

  const detail = (e) => {
    const d = e.data ?? {};
    // Cleany Mart step 6: a step of an updated agreement (the one in force stays until it's verified)
    const update = (line) =>
      d.update ? [t("details.update"), line].filter(Boolean).join(" · ") : line;
    switch (e.kind) {
      case "agreement_sent":
        return update(
          d.commissionPct !== undefined
            ? t("details.terms", { pct: pct(d.commissionPct), days: d.settlementDays ?? 0 })
            : null,
        );
      case "agreement_verified":
        return update(
          d.commissionPct !== undefined
            ? t("details.terms", { pct: pct(d.commissionPct), days: d.settlementDays ?? 0 })
            : null,
        );
      case "agreement_signed":
        return update(
          d.signatory
            ? t(d.again ? "details.signedAgain" : "details.signedBy", { name: d.signatory })
            : null,
        );
      case "agreement_review_started":
      case "agreement_corrections":
        return update(null);
      case "shop_added":
        return d.nameEn
          ? t("details.shop", { name: d.nameEn, pct: pct(d.commissionPct ?? 0) })
          : null;
      case "terms_changed":
        return d.before && d.after
          ? t("details.termsChanged", {
              from: pct(d.before.commissionPct),
              to: pct(d.after.commissionPct),
              fromDays: d.before.settlementDays,
              toDays: d.after.settlementDays,
            })
          : null;
      case "categories_changed":
        return [
          d.added?.length ? t("details.added", { list: d.added.map(cat).join(", ") }) : null,
          d.removed?.length ? t("details.removed", { list: d.removed.map(cat).join(", ") }) : null,
        ]
          .filter(Boolean)
          .join(" · ");
      case "deposit_sent":
      case "deposit_confirmed":
      case "deposit_rejected":
        return [d.amount !== undefined ? money(d.amount) : null, d.ref].filter(Boolean).join(" · ");
      case "payout_sent":
        return [d.amount !== undefined ? money(d.amount) : null, d.ref, d.reference].filter(Boolean).join(" · ");
      case "document_added":
      case "document_removed":
        return [d.name, d.expiresOn ? t("details.validUntil", { date: day(d.expiresOn) }) : null, d.number ? t("details.licenceNo", { number: d.number }) : null].filter(Boolean).join(" · ") || null;
      // Delivery 7: documents that expire (after delivery 8: a trade licence's number too)
      case "document_renewal_sent":
      case "document_renewed":
      case "document_renewal_rejected":
        return [d.name, d.expiresOn ? t("details.validUntil", { date: day(d.expiresOn) }) : null, d.number ? t("details.licenceNo", { number: d.number }) : null].filter(Boolean).join(" · ") || null;
      case "document_number_set":
        return [d.name, d.number ? t("details.licenceNo", { number: d.number }) : t("details.noNumber")].filter(Boolean).join(" · ");
      case "document_date_set":
        return [d.name, d.expiresOn ? t("details.validUntil", { date: day(d.expiresOn) }) : t("details.noDate")].filter(Boolean).join(" · ");
      case "info_replied":
        return d.documents?.length
          ? t("details.attached", { list: d.documents.map((x) => x.name).join(", ") })
          : null;
      case "user_invited":
        return d.email
          ? t("details.invited", { email: d.email, role: t(`roles.${d.role ?? "manager"}`) })
          : null;
      case "changes_sent":
      case "changes_published":
        return (
          [
            ...(d.fields ?? []).map(field),
            d.logo ? field("logo") : null,
            d.cover ? field("cover") : null,
          ]
            .filter(Boolean)
            .join(", ") || null
        );
      case "email_change_requested":
      case "contact_email_changed":
        return d.to ? t("details.emailChange", { from: d.from || "—", to: d.to }) : null;
      case "email_change_cancelled":
      case "invited":
        return d.to ?? d.email ?? null;
      case "reinstated":
        return d.active === undefined
          ? null
          : t(d.active ? "details.activeAgain" : "details.backToPending");
      default:
        return null;
    }
  };

  if (!events.length)
    return <p className="text-muted px-1 py-6 text-center text-sm">{t("empty")}</p>;
  return (
    <ol className="flex flex-col">
      {events.map((e, i) => {
        const note = e.kind === "note";
        const tone = EVENT_TONE[e.kind];
        const line = detail(e);
        return (
          <li key={e.id} className="relative flex gap-3 pb-5 last:pb-0">
            {i < events.length - 1 && (
              <span
                className="bg-line absolute start-[11px] top-7 h-[calc(100%-24px)] w-px"
                aria-hidden
              />
            )}
            <span
              className={cn(
                "mt-1 grid size-6 shrink-0 place-items-center rounded-full border-2",
                note
                  ? "border-gold bg-gold/15 text-gold"
                  : tone === "success"
                    ? "border-success bg-success-soft"
                    : tone === "danger"
                      ? "border-danger bg-danger-soft"
                      : tone === "warning"
                        ? "border-warning bg-warning-soft"
                        : "border-line bg-paper",
              )}
              aria-hidden
            >
              {note && <StickyNote className="size-3" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-ink text-sm font-semibold">
                {t.has(`kinds.${e.kind}`) ? t(`kinds.${e.kind}`) : e.kind}
                {note && team && (
                  <span className="text-gold ms-2 inline-flex items-center gap-1 align-middle text-[11px] font-semibold tracking-wide uppercase">
                    <Lock className="size-3" aria-hidden />
                    {t("teamOnly")}
                  </span>
                )}
              </p>
              <p className="text-muted text-[12.5px]">
                {[
                  e.actor?.type === "admin" && !team ? t("cleany") : e.actor?.name,
                  format.relativeTime(new Date(e.createdAt), now),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                <time className="sr-only" dateTime={e.createdAt}>
                  {format.dateTime(new Date(e.createdAt), {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </time>
              </p>
              {line && <p className="text-ink/80 mt-0.5 text-[13px]">{line}</p>}
              {e.message && (
                <p
                  className={cn(
                    "mt-1.5 rounded-lg px-3 py-2 text-[13.5px] leading-6 whitespace-pre-line",
                    note ? "bg-gold/10" : "bg-paper",
                  )}
                  dir="auto"
                >
                  {e.message}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** The partner kit's ten stages as a bar, with where the company is */
export function StageBar({ stage, declined = false }) {
  const t = useTranslations("partnerKit");
  const current = Math.max(0, Math.min(10, stage || 0));
  return (
    <div>
      <div className="flex gap-1" aria-hidden>
        {Array.from({ length: 10 }, (_, i) => (
          <span
            key={i}
            className={cn(
              "h-1.5 flex-1 rounded-full",
              declined ? "bg-danger/30" : i < current ? "btn-champ" : "bg-line",
            )}
          />
        ))}
      </div>
      <p className="text-muted mt-2 text-[12.5px]">
        {declined
          ? t("declinedStage")
          : current
            ? t("stageOf", { n: current, name: t(`stages.${current}`) })
            : t("notSent")}
      </p>
    </div>
  );
}
