"use client";

import { useState } from "react";
import { useFormatter, useLocale, useNow, useTranslations } from "next-intl";
import { AlertCircle, Check, ClipboardCheck, X } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { pick, priceText } from "../catalogue-ui";
import { useApproveService, useRejectService, useServiceReviews } from "../hooks/use-catalogue";

const TEXT = ["nameEn", "nameAr", "descriptionEn", "descriptionAr"];
const AR = new Set(["nameAr", "descriptionAr"]);

/** Partners -> Services to review: partners' new services, and new names or descriptions on live ones. */
export function ServiceReviewsView() {
  const t = useTranslations("catalogue.reviews");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canDecide = can("companies.manage");
  const { data, isPending, isError, error, refetch } = useServiceReviews();
  const [tab, setTab] = useState("");
  const reviews = (data?.reviews ?? []).filter((r) => !tab || r.kind === tab);
  const counts = data?.counts ?? { waiting: 0, new: 0, changes: 0 };

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="mb-4">
        <StatusTabs
          label={t("tabs")}
          value={tab}
          onChange={setTab}
          options={[
            { value: "", label: t("all", { count: counts.waiting }) },
            { value: "new", label: t("new", { count: counts.new }) },
            { value: "changes", label: t("changes", { count: counts.changes }) },
          ]}
        />
      </div>
      {isPending ? (
        <Panel className="grid h-40 place-items-center">
          <Spinner label={tc("loading")} />
        </Panel>
      ) : isError ? (
        <Panel>
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        </Panel>
      ) : reviews.length === 0 ? (
        <Panel>
          <StateMessage icon={ClipboardCheck} title={t("empty")} description={t("emptyText")} />
        </Panel>
      ) : (
        <div className="flex flex-col gap-4">
          {reviews.map((r) => (
            <ReviewCard key={r.id} review={r} canDecide={canDecide} />
          ))}
        </div>
      )}
    </>
  );
}

function ReviewCard({ review: r, canDecide }) {
  const t = useTranslations("catalogue.reviews");
  const tp = useTranslations("servicePrice.prices");
  const locale = useLocale();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const errorMessage = useErrorMessage();
  const approve = useApproveService();
  const [rejecting, setRejecting] = useState(false);
  const s = r.service;
  // A partner's photo waits for the team like its text (customers see the current one meanwhile)
  const photo = (r.kind === "new" ? (r.pendingPhoto ?? s.photo) : s.photo)?.urls?.small;
  const newPhoto = r.kind === "changes" ? r.pendingPhoto?.urls?.small : null;
  const changed = r.kind === "changes" ? TEXT.filter((k) => s.pendingChanges?.[k] !== undefined) : [];
  const onError = (err) => {
    toast.error(errorMessage(err));
  };

  return (
    <Panel>
      <div className="flex flex-wrap items-start gap-3 px-5 pt-4">
        <div className="min-w-0 flex-1">
          <p className="text-muted text-[12px] font-semibold tracking-[0.12em] uppercase">
            {pick(locale, r.company.nameEn, r.company.nameAr)} · <bdi>{r.company.ref}</bdi>
          </p>
          <p className="text-ink mt-1 text-[15px] font-semibold">
            {pick(locale, s.nameEn, s.nameAr)}
            <span className="text-muted font-normal"> · {pick(locale, r.category.nameEn, r.category.nameAr)}</span>
          </p>
          <p className="text-muted text-[13px]">
            {t("asType", { name: pick(locale, r.type.nameEn, r.type.nameAr) })}
            {r.submittedAt && ` · ${t("sent", { when: format.relativeTime(new Date(r.submittedAt), now) })}`}
          </p>
        </div>
        <Badge tone={r.kind === "new" ? "brand" : "neutral"}>{t(`kind.${r.kind}`)}</Badge>
        <Badge tone={r.categoryOpen ? "success" : "warning"}>{r.categoryOpen ? t("open") : t("closed")}</Badge>
      </div>

      <div className="px-5 py-4">
        {r.kind === "new" ? (
          <div className="flex flex-wrap gap-4">
            {photo && (
              // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
              <img src={photo} alt="" className="size-24 rounded-xl object-cover" />
            )}
            <dl className="grid min-w-0 flex-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              {TEXT.map((k) => (
                <div key={k}>
                  <dt className="text-muted text-[12px]">{t(`fields.${k}`)}</dt>
                  <dd className="text-ink" dir={AR.has(k) ? "rtl" : "ltr"} lang={AR.has(k) ? "ar" : undefined}>
                    {s[k] || <span className="text-muted">–</span>}
                  </dd>
                </div>
              ))}
              <div>
                <dt className="text-muted text-[12px]">{t("price")}</dt>
                <dd className="text-ink">{priceText(tp, locale, s)}</dd>
              </div>
              {s.minHours !== null && (
                <div>
                  <dt className="text-muted text-[12px]">{t("minHours")}</dt>
                  <dd className="text-ink">{s.minHours}</dd>
                </div>
              )}
            </dl>
          </div>
        ) : (
          <div className="border-line overflow-hidden rounded-xl border">
            <table className="w-full text-sm">
              <thead className="bg-paper text-muted text-[12px] font-semibold tracking-wide uppercase">
                <tr>
                  <th className="px-3 py-2 text-start font-semibold">{t("field")}</th>
                  <th className="px-3 py-2 text-start font-semibold">{t("now")}</th>
                  <th className="px-3 py-2 text-start font-semibold">{t("waiting")}</th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {newPhoto && (
                  <tr className="align-top">
                    <td className="text-muted px-3 py-2 whitespace-nowrap">{t("fields.photo")}</td>
                    <td className="px-3 py-2">
                      {photo ? (
                        // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
                        <img src={photo} alt="" className="size-20 rounded-lg object-cover opacity-60" />
                      ) : (
                        <span className="text-muted">–</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {/* eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address */}
                      <img src={newPhoto} alt="" className="size-20 rounded-lg object-cover" />
                    </td>
                  </tr>
                )}
                {changed.map((k) => (
                  <tr key={k} className="align-top">
                    <td className="text-muted px-3 py-2 whitespace-nowrap">{t(`fields.${k}`)}</td>
                    <td className="text-muted px-3 py-2 line-through decoration-1" dir={AR.has(k) ? "rtl" : "ltr"}>
                      {s[k] || "–"}
                    </td>
                    <td className="text-ink px-3 py-2" dir={AR.has(k) ? "rtl" : "ltr"}>
                      {s.pendingChanges[k] || "–"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {canDecide && (
        <div className="border-line flex flex-wrap justify-end gap-2 border-t px-5 py-3">
          <Button variant="secondary" onClick={() => setRejecting(true)}>
            <X className="size-4" aria-hidden />
            {t("reject")}
          </Button>
          <Button
            loading={approve.isPending}
            onClick={async () => {
              // (decided, this card leaves the list: wait for the answer rather than a callback)
              try {
                await approve.mutateAsync({ id: r.id, submittedAt: r.submittedAt });
                toast.success(t(r.kind === "new" ? "approved" : "changesApproved"));
              } catch (err) {
                onError(err);
              }
            }}
          >
            <Check className="size-4" aria-hidden />
            {r.kind === "new" ? t("approve") : t("approveChanges")}
          </Button>
        </div>
      )}
      {rejecting && <RejectDialog review={r} onClose={() => setRejecting(false)} />}
    </Panel>
  );
}

function RejectDialog({ review, onClose }) {
  const t = useTranslations("catalogue.reviews");
  const locale = useLocale();
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const reject = useRejectService();
  const [note, setNote] = useState("");
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (!note.trim()) return setError(t("noteRequired"));
    try {
      await reject.mutateAsync({ id: review.id, submittedAt: review.submittedAt, note: note.trim() });
    } catch (err) {
      return setError(errorMessage(err));
    }
    toast.success(t(review.kind === "new" ? "rejected" : "changesRejected"));
    onClose();
  };
  return (
    <Dialog open onClose={onClose} title={t(review.kind === "new" ? "rejectTitle" : "rejectChangesTitle")} description={t(review.kind === "new" ? "rejectText" : "rejectChangesText", { company: pick(locale, review.company.nameEn, review.company.nameAr) })} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label={t("note")} htmlFor="reject-note" hint={t("noteHint")} error={error}>
          <textarea id="reject-note" rows={4} maxLength={500} className={cn(controlClass, "h-auto min-h-24 py-2 leading-relaxed")} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" className="bg-danger hover:bg-danger/90" loading={reject.isPending}>
            {t("reject")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
