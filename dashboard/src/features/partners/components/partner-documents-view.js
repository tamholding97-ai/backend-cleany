"use client";

import { useEffect, useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, CalendarClock, FileCheck2, Hash, Search } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass, Input, Select } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { partnersService } from "@/services/partners.service";
import { usePartnerDocuments, useReviewDocument, useSetDocumentDate, useSetLicenceNumber } from "../hooks/use-partners";
import { FilePreviewDialog, pickName, useKitLabel } from "../partners-ui";
import { ExpiryBadge, ExpiryDialog, LICENCE_NUMBER_RE, LicenceNumber, LicenceNumberDialog, useDay } from "./document-expiry";

// Partners -> Documents (delivery 7, part 2): the partner companies' CR certificates and trade licences. Renewals to
// review (the company sent the renewed one: approved, it becomes the one in force; rejected, the company reads why),
// the ones expiring within 30 days, the expired ones (nothing changes by itself: the team decides, from the company's
// page) and the ones without a date (the team adds it). dashboard-api/src/modules/partners/documents.ts

const TABS = ["review", "expiring", "expired", "missing"];
/** Who reviews a renewal and sets a date */
export const DOCUMENT_MANAGE = ["applications.manage", "companies.manage", "shop.add"];

export function PartnerDocumentsView() {
  const t = useTranslations("partners.documents");
  const tc = useTranslations("common");
  const kit = useKitLabel();
  const locale = useLocale();
  const day = useDay();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const manage = DOCUMENT_MANAGE.some((p) => can(p));
  const [tab, setTab] = useState("review");
  const [kind, setKind] = useState("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [file, setFile] = useState(null);
  const [reviewing, setReviewing] = useState(null);
  const [dating, setDating] = useState(null);
  const [numbering, setNumbering] = useState(null);
  // The search applies a moment after typing stops
  useEffect(() => {
    const id = setTimeout(() => (setQ(search.trim()), setPage(1)), 350);
    return () => clearTimeout(id);
  }, [search]);
  const { data, isPending, isError, error, refetch } = usePartnerDocuments({ tab, kind: kind || undefined, q: q || undefined, page, pageSize });
  const rows = data?.items ?? [];

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Panel>
        <div className="border-line flex flex-wrap items-center gap-3 border-b px-5 py-3">
          <StatusTabs
            label={t("tabsLabel")}
            value={tab}
            onChange={(s) => (setTab(s), setPage(1))}
            options={TABS.map((s) => ({ value: s, label: `${t(`tabs.${s}`)}${data?.counts?.[s] !== undefined ? ` ${data.counts[s]}` : ""}` }))}
          />
          <div className="ms-auto flex flex-wrap items-center gap-2">
            <label className="relative">
              <span className="sr-only">{t("search")}</span>
              <Search className="text-muted pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2" aria-hidden />
              <Input className="h-9 w-56 ps-8 text-[13px]" placeholder={t("search")} value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
            <Select aria-label={t("kind")} className="w-48" value={kind} onChange={(e) => (setKind(e.target.value), setPage(1))}>
              <option value="">{t("allKinds")}</option>
              <option value="cr">{kit("docKinds", "cr")}</option>
              <option value="trade">{kit("docKinds", "trade")}</option>
            </Select>
          </div>
        </div>
        {isPending ? (
          <div className="grid h-64 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : rows.length === 0 ? (
          <StateMessage icon={FileCheck2} title={t(`empty.${tab}`)} description={t(`emptyText.${tab}`)} />
        ) : (
          <>
            <Table dense>
              <thead>
                <tr>
                  <Th>{t("company")}</Th>
                  <Th>{t("document")}</Th>
                  <Th>{tab === "review" ? t("newDate") : t("lastDay")}</Th>
                  {tab === "review" && <Th>{t("inForce")}</Th>}
                  <Th className="text-end">
                    <span className="sr-only">{t("actions")}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <Td>
                      <Link href={`/companies/${r.company.id}`} className="text-brand-strong font-medium hover:underline">
                        {pickName(locale, r.company.nameEn, r.company.nameAr)}
                      </Link>
                      <p className="text-muted text-[12px]">
                        <bdi>{r.company.ref}</bdi>
                        {r.company.accountStatus === "suspended" && ` · ${t("suspended")}`}
                      </p>
                    </Td>
                    <Td>
                      <p className="text-ink">{kit("docKinds", r.kind)}</p>
                      <button type="button" className="text-muted max-w-56 truncate text-start text-[12px] hover:underline" dir="auto" onClick={() => setFile({ ...r, kindLabel: kit("docKinds", r.kind) })}>
                        {r.name}
                      </button>
                      {/* After delivery 8: the trade licence's number */}
                      {r.kind === "trade" && <LicenceNumber number={r.number} className="text-muted block text-[12px]" />}
                      {tab === "review" && <p className="text-muted text-[12px]">{t("sentOn", { date: format.dateTime(new Date(r.createdAt), { dateStyle: "medium" }) })}</p>}
                    </Td>
                    <Td>
                      {/* (an expired one's badge says its day) */}
                      {r.expiresOn && r.expiry !== "expired" && <p className="text-ink tabular-nums">{day(r.expiresOn)}</p>}
                      {tab !== "review" && <ExpiryBadge doc={r} className="mt-0.5" />}
                    </Td>
                    {tab === "review" && (
                      <Td>{r.current ? <ExpiryBadge doc={r.current} /> : <span className="text-muted text-[13px]">{t("noneInForce")}</span>}</Td>
                    )}
                    <Td className="text-end">
                      <div className="flex justify-end gap-1.5">
                        <Button variant="ghost" size="sm" onClick={() => setFile({ ...r, kindLabel: kit("docKinds", r.kind) })}>
                          {t("open")}
                        </Button>
                        {manage &&
                          (tab === "review" ? (
                            <Button size="sm" onClick={() => setReviewing(r)}>
                              {t("review")}
                            </Button>
                          ) : (
                            <>
                              <Button variant="secondary" size="sm" onClick={() => setDating(r)}>
                                <CalendarClock className="size-4" aria-hidden />
                                {r.expiresOn ? t("changeDate") : t("addDate")}
                              </Button>
                              {r.kind === "trade" && (
                                <Button variant="secondary" size="sm" onClick={() => setNumbering(r)}>
                                  <Hash className="size-4" aria-hidden />
                                  {r.number ? t("changeNumber") : t("addNumber")}
                                </Button>
                              )}
                            </>
                          ))}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}
      </Panel>
      {file && <FilePreviewDialog file={file} load={partnersService.file} onClose={() => setFile(null)} />}
      {reviewing && <ReviewDialog item={reviewing} onClose={() => setReviewing(null)} />}
      {dating && <DocumentDateDialog companyId={dating.company.id} doc={dating} kindLabel={kit("docKinds", dating.kind)} onClose={() => setDating(null)} />}
      {numbering && <DocumentNumberDialog companyId={numbering.company.id} doc={numbering} kindLabel={kit("docKinds", numbering.kind)} onClose={() => setNumbering(null)} />}
    </>
  );
}

/** After delivery 8: a trade licence's number, added or corrected by the team (or removed: not known) */
export function DocumentNumberDialog({ companyId, doc, kindLabel, onClose }) {
  const t = useTranslations("partners.documents");
  const errorMessage = useErrorMessage();
  const setNumber = useSetLicenceNumber();
  return (
    <LicenceNumberDialog
      title={doc.number ? t("changeNumberTitle", { kind: kindLabel }) : t("addNumberTitle", { kind: kindLabel })}
      description={t("numberText")}
      initial={doc.number ?? ""}
      clearable
      errorMessage={errorMessage}
      onClose={onClose}
      onSave={async (number) => {
        await setNumber.mutateAsync({ companyId, docId: doc.id, number });
        toast.success(number ? t("numberSaved") : t("numberCleared"));
        onClose();
      }}
    />
  );
}

/** A CR certificate's or trade licence's date, added or corrected by the team (any day from 2000; or not known) */
export function DocumentDateDialog({ companyId, doc, kindLabel, onClose }) {
  const t = useTranslations("partners.documents");
  const errorMessage = useErrorMessage();
  const setDate = useSetDocumentDate();
  return (
    <ExpiryDialog
      title={doc.expiresOn ? t("changeDateTitle", { kind: kindLabel }) : t("addDateTitle", { kind: kindLabel })}
      description={t("dateText")}
      initial={doc.expiresOn ?? ""}
      min="2000-01-01"
      clearable
      errorMessage={errorMessage}
      onClose={onClose}
      onSave={async (expiresOn) => {
        await setDate.mutateAsync({ companyId, docId: doc.id, expiresOn });
        toast.success(expiresOn ? t("dateSaved") : t("dateCleared"));
        onClose();
      }}
    />
  );
}

/**
 * A renewal to review: the file the company sent and its date (correct it as the document shows it), the one in force.
 * Approve: it becomes the one in force. Reject: the company reads why and sends it again. `item`: { id, kind, name,
 * mimeType, createdAt, expiresOn, number, company: { id, nameEn, nameAr }, current }. After delivery 8, a trade
 * licence's number too (correct it, or add it).
 */
export function ReviewDialog({ item, onClose }) {
  const t = useTranslations("partners.documents");
  const tc = useTranslations("common");
  const kit = useKitLabel();
  const locale = useLocale();
  const day = useDay();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const review = useReviewDocument();
  const [expiresOn, setExpiresOn] = useState(item.expiresOn ?? "");
  const [number, setNumber] = useState(item.number ?? "");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState({});
  const [file, setFile] = useState(null);
  const kind = kit("docKinds", item.kind);
  const decide = (decision) => {
    if (decision === "reject" && !note.trim()) return setErrors({ note: t("noteRequired") });
    if (decision === "approve" && !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) return setErrors({ expiresOn: t("dateRequired") });
    const no = number.trim().replace(/\s+/g, " ");
    if (decision === "approve" && item.kind === "trade" && no && !LICENCE_NUMBER_RE.test(no)) return setErrors({ number: t("numberInvalid") });
    setErrors({});
    const changes = decision === "reject" ? { note: note.trim() } : { ...(expiresOn !== item.expiresOn ? { expiresOn } : {}), ...(item.kind === "trade" && no && no !== (item.number ?? "") ? { number: no } : {}) };
    review.mutate(
      { companyId: item.company.id, docId: item.id, decision, ...changes },
      {
        onSuccess: () => {
          toast.success(decision === "approve" ? t("approved") : t("rejected"));
          onClose();
        },
        onError: (err) =>
          err.code?.startsWith("EXPIRY_")
            ? setErrors({ expiresOn: errorMessage(err) })
            : err.code?.startsWith("NUMBER_")
              ? setErrors({ number: errorMessage(err) })
              : toast.error(errorMessage(err)),
      },
    );
  };
  return (
    <Dialog open onClose={onClose} title={t("reviewTitle", { kind })} description={pickName(locale, item.company.nameEn, item.company.nameAr)} closeLabel={tc("close")}>
      <div className="flex flex-col gap-4">
        <div className="border-line flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-ink truncate text-sm font-medium" dir="auto">
              {item.name}
            </p>
            <p className="text-muted text-[12.5px]">{t("sentOn", { date: format.dateTime(new Date(item.createdAt), { dateStyle: "medium" }) })}</p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setFile({ ...item, kindLabel: kind })}>
            {t("open")}
          </Button>
        </div>
        <p className="text-muted text-[13px]">
          {item.current?.expiresOn ? t("currentUntil", { date: day(item.current.expiresOn) }) : item.current ? t("currentNoDate") : t("noneInForce")}
        </p>
        <Field label={t("newDate")} htmlFor="rv-date" error={errors.expiresOn} hint={t("newDateHint")}>
          <Input id="rv-date" type="date" min="2000-01-01" max="2100-12-31" dir="ltr" value={expiresOn} onChange={(e) => (setExpiresOn(e.target.value), setErrors({}))} aria-invalid={!!errors.expiresOn} />
        </Field>
        {item.kind === "trade" && (
          <Field label={t("newNumber")} htmlFor="rv-number" error={errors.number} hint={t("newNumberHint")}>
            <Input id="rv-number" maxLength={40} dir="ltr" autoComplete="off" value={number} onChange={(e) => (setNumber(e.target.value), setErrors({}))} aria-invalid={!!errors.number} />
          </Field>
        )}
        <Field label={t("note")} htmlFor="rv-note" error={errors.note} hint={t("noteHint")}>
          <textarea id="rv-note" rows={3} maxLength={500} className={cn(controlClass, "resize-y")} value={note} onChange={(e) => (setNote(e.target.value), setErrors({}))} dir="auto" aria-invalid={!!errors.note} />
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={review.isPending} onClick={() => decide("reject")}>
            {t("reject")}
          </Button>
          <Button disabled={review.isPending} onClick={() => decide("approve")}>
            {review.isPending && <Spinner label={t("approve")} />}
            {t("approve")}
          </Button>
        </div>
      </div>
      {file && <FilePreviewDialog file={file} load={partnersService.file} onClose={() => setFile(null)} />}
    </Dialog>
  );
}
