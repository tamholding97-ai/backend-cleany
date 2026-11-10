"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, ArrowLeftRight, Lock, Pencil, Plus, Sparkles, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Switch } from "@/components/ui/switch";
import { fromField, pick, priceText } from "@/features/catalogue/catalogue-ui";
import { ServicePriceDialog } from "@/features/catalogue/components/service-price-dialog";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { useRemoveServicePhoto, useUploadServicePhoto } from "@/features/company-partner/hooks/use-company-partner";
import {
  useCompanyServices,
  useCompanyWallets,
  useCreateCompanyService,
  useRemoveCompanyService,
  useSaveCompanyMaterials,
  useUpdateCompanyService,
} from "../hooks/use-company-services";
import { MoveMoneyDialog } from "./move-money-dialog";

/**
 * The company's Services & prices: per category it works in, the catalogue's services with the company's own
 * service and price for each. A category is open while its wallet holds money: closed, it is read-only and
 * its services don't show in the app until money is moved into it (the owner moves money).
 */
export function CompanyServicesView() {
  const t = useTranslations("company.services");
  const tc = useTranslations("common");
  const errorMessage = useCompanyErrorMessage();
  const { data, isPending, isError, error, refetch } = useCompanyServices();
  const { data: wallets } = useCompanyWallets();
  const [moving, setMoving] = useState(null); // { to } or {}

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {isPending ? (
        <Panel className="grid h-40 place-items-center">
          <Spinner label={tc("loading")} />
        </Panel>
      ) : isError ? (
        <Panel>
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        </Panel>
      ) : (
        <div className="flex flex-col gap-5">
          <SummaryPanel data={data} wallets={wallets} onMove={() => setMoving({})} />
          {data.categories.length === 0 ? (
            <Panel>
              <StateMessage icon={Sparkles} title={t("noCategories")} description={t("noCategoriesText")} />
            </Panel>
          ) : (
            data.categories.map((c) => <CategoryPanel key={c.key} category={c} needsWallet={data.company.kind !== "cleany"} canMove={Boolean(wallets?.canMove)} onMove={() => setMoving({ to: c.key })} />)
          )}
        </div>
      )}
      {moving && wallets && <MoveMoneyDialog wallets={wallets} initialTo={moving.to} onClose={() => setMoving(null)} />}
    </>
  );
}

function SummaryPanel({ data, wallets, onMove }) {
  const t = useTranslations("company.services");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useCompanyErrorMessage();
  const save = useSaveCompanyMaterials();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState(null);
  const cleany = data.company.kind === "cleany";
  const submit = (e) => {
    e.preventDefault();
    const n = fromField(draft);
    if (n === null || Number.isNaN(n) || n < 0 || n > 100) return setError(t("materialsInvalid"));
    save.mutate(n, {
      onSuccess: () => {
        toast.success(t("materialsSaved"));
        setEditing(false);
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };
  return (
    <Panel className="flex flex-wrap items-center gap-x-8 gap-y-4 p-5">
      {!cleany && wallets && (
        <div>
          <p className="text-muted flex items-center gap-1.5 text-[12px] font-semibold tracking-[0.12em] uppercase">
            <Wallet className="size-3.5" aria-hidden />
            {t("main")}
          </p>
          <p className="font-display mt-1 text-xl font-bold tabular-nums">{formatMoney(wallets.main.balance, locale)}</p>
          {wallets.pendingDeposits.count > 0 && <p className="text-muted text-[12.5px]">{t("pending", { amount: formatMoney(wallets.pendingDeposits.amount, locale) })}</p>}
        </div>
      )}
      <div>
        <p className="text-muted text-[12px] font-semibold tracking-[0.12em] uppercase">{t("materials")}</p>
        <p className="mt-1 text-[15px] font-semibold">{t("materialsValue", { price: formatMoney(data.company.materialsPerHour, locale) })}</p>
      </div>
      <div className="ms-auto flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={() => {
            setDraft(String(data.company.materialsPerHour));
            setError(null);
            setEditing(true);
          }}
        >
          <Pencil className="size-4" aria-hidden />
          {t("editMaterials")}
        </Button>
        {!cleany && wallets?.canMove && (
          <Button onClick={onMove}>
            <ArrowLeftRight className="size-4" aria-hidden />
            {t("move")}
          </Button>
        )}
      </div>
      {editing && (
        <Dialog open onClose={() => setEditing(false)} title={t("materials")} description={t("materialsText")} closeLabel={tc("close")}>
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <Field label={t("materialsLabel")} htmlFor="co-materials" error={error}>
              <Input id="co-materials" inputMode="decimal" dir="ltr" value={draft} onChange={(e) => setDraft(e.target.value)} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditing(false)}>
                {tc("cancel")}
              </Button>
              <Button type="submit" loading={save.isPending}>
                {tc("save")}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </Panel>
  );
}

/** Where a service stands, for the company */
function StatusBadge({ service, open }) {
  const t = useTranslations("company.services.status");
  if (service.reviewStatus === "pending") return <Badge tone="brand">{t("waiting")}</Badge>;
  if (service.reviewStatus === "rejected") return <Badge tone="danger">{t("rejected")}</Badge>;
  if (!service.isActive) return <Badge>{t("off")}</Badge>;
  if (!open) return <Badge tone="warning">{t("hidden")}</Badge>;
  return (
    <Badge tone="success" dot>
      {t("live")}
    </Badge>
  );
}

function CategoryPanel({ category, needsWallet, canMove, onMove }) {
  const t = useTranslations("company.services");
  const tp = useTranslations("servicePrice.prices");
  const locale = useLocale();
  const errorMessage = useCompanyErrorMessage();
  const create = useCreateCompanyService();
  const update = useUpdateCompanyService();
  const remove = useRemoveCompanyService();
  const uploadPhoto = useUploadServicePhoto();
  const removePhoto = useRemoveServicePhoto();
  const [confirm, confirmDialog] = useConfirm();
  const [editing, setEditing] = useState(null); // { type, service }
  const { open } = category;
  /** The photo shown in the form: a new one waiting for Cleany, else the one customers see */
  const pickerPhoto = (s) => {
    const p = s?.pendingPhoto ?? s?.photo;
    return p ? { urls: p } : null;
  };
  const name = pick(locale, category.nameEn, category.nameAr);
  const num = (n) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);
  const stop = async (x) => {
    if (!(await confirm({ title: t("removeTitle", { name: pick(locale, x.service.nameEn, x.service.nameAr) }), description: t("removeText"), confirmLabel: t("remove") }))) return;
    remove.mutate(x.service.id, { onSuccess: () => toast.success(t("removed")), onError: (err) => toast.error(errorMessage(err)) });
  };

  return (
    <Panel>
      <PanelHeader
        title={name}
        description={needsWallet ? t("categoryBalance", { balance: formatMoney(category.balance, locale) }) : t("alwaysOpen")}
        actions={
          <div className="flex items-center gap-2">
            {!category.isActive && <Badge tone="warning">{t("categoryOff")}</Badge>}
            {needsWallet && (open ? <Badge tone="success">{t("open")}</Badge> : <Badge tone="warning">{t("closed")}</Badge>)}
            {needsWallet && canMove && (
              <Button variant="secondary" size="sm" onClick={onMove}>
                <ArrowLeftRight className="size-4" aria-hidden />
                {t("moveHere")}
              </Button>
            )}
          </div>
        }
      />
      {!open && (
        <div className="bg-warning-soft/60 border-line flex flex-wrap items-center gap-3 border-b px-5 py-3 text-[13.5px]">
          <Lock className="text-warning size-4 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1">{canMove ? t("closedText") : t("closedTextManager")}</p>
          {canMove && (
            <Button size="sm" onClick={onMove}>
              {t("openIt")}
            </Button>
          )}
        </div>
      )}
      <div className={cn("overflow-x-auto", !open && "pointer-events-none opacity-55 select-none")} aria-disabled={!open || undefined}>
        <table className="w-full min-w-[760px] table-fixed text-sm">
          <colgroup>
            <col />
            <col className="w-[19%]" />
            <col className="w-[10%]" />
            <col className="w-[15%]" />
            <col className="w-[8%]" />
            <col className="w-32" />
          </colgroup>
          <thead>
            <tr className="text-muted text-[12px] font-semibold tracking-wide uppercase">
              <th className="px-5 py-2.5 text-start font-semibold">{t("service")}</th>
              <th className="px-3 py-2.5 text-start font-semibold">{t("price")}</th>
              <th className="px-3 py-2.5 text-start font-semibold">{t("minHours")}</th>
              <th className="px-3 py-2.5 text-start font-semibold">{t("statusTitle")}</th>
              <th className="px-3 py-2.5 text-end font-semibold">{t("on")}</th>
              <th className="px-5" />
            </tr>
          </thead>
          <tbody className="divide-line border-line divide-y border-t">
            {category.types.map((x) => {
              const s = x.service;
              const shown = s ? pick(locale, s.nameEn, s.nameAr) : pick(locale, x.nameEn, x.nameAr);
              return (
                <tr key={x.key} className={cn("align-middle", !s && "bg-paper/40")}>
                  <td className="px-5 py-3">
                    <span className="text-ink block font-medium">{shown}</span>
                    {s?.pendingChanges && <span className="text-brand-strong block text-[12.5px]">{t("textWaiting")}</span>}
                    {s?.pendingPhoto && s.reviewStatus === "approved" && <span className="text-brand-strong block text-[12.5px]">{t("photoWaiting")}</span>}
                    {s?.reviewStatus === "rejected" && s.reviewNote && <span className="text-danger block text-[12.5px]">{t("note", { note: s.reviewNote })}</span>}
                    {!x.isActive && <span className="text-warning block text-[12.5px]">{t("typeOff")}</span>}
                  </td>
                  <td className="px-3 py-3">{s ? priceText(tp, locale, s) : <span className="text-muted">{t("notOffered")}</span>}</td>
                  <td className="text-muted px-3 py-3">{s && (s.priceType === "hourly" || s.priceType === "fixed") ? t("hours", { hours: num(s.minHours ?? x.minHours ?? 0) }) : "–"}</td>
                  <td className="px-3 py-3">{s && <StatusBadge service={s} open={open} />}</td>
                  <td className="px-3 py-3 text-end">
                    {s && (
                      <Switch
                        checked={s.isActive}
                        label={t("onLabel", { name: shown })}
                        disabled={!open || update.isPending}
                        onChange={(isActive) => update.mutate({ id: s.id, isActive }, { onError: (err) => toast.error(errorMessage(err)) })}
                      />
                    )}
                  </td>
                  <td className="px-5 py-3 text-end whitespace-nowrap">
                    {s ? (
                      <>
                        <Button variant="ghost" size="icon" disabled={!open} onClick={() => setEditing({ type: x, service: s })} aria-label={t("editLabel", { name: shown })}>
                          <Pencil className="size-4" />
                        </Button>
                        <Button variant="ghost" size="icon" disabled={!open} className="text-danger hover:bg-danger-soft" onClick={() => stop(x)} aria-label={t("removeLabel", { name: shown })}>
                          <Trash2 className="size-4" />
                        </Button>
                      </>
                    ) : (
                      x.isActive && (
                        <Button variant="secondary" size="sm" disabled={!open} onClick={() => setEditing({ type: x, service: null })}>
                          <Plus className="size-4" aria-hidden />
                          {t("offer")}
                        </Button>
                      )
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editing && (
        <ServicePriceDialog
          type={editing.type}
          service={editing.service}
          reviewed={needsWallet}
          withPhoto
          photoCurrent={pickerPhoto(editing.service)}
          photoHint={editing.service?.pendingPhoto ? t("photoHintWaiting") : needsWallet ? t("photoHintReviewed") : undefined}
          savePhoto={(saved, choice) => (choice.file ? uploadPhoto.mutateAsync({ id: saved.id, file: choice.file }) : removePhoto.mutateAsync(saved.id))}
          errorMessage={errorMessage}
          onClose={() => setEditing(null)}
          onSave={(body) => (editing.service ? update.mutateAsync({ id: editing.service.id, ...body }) : create.mutateAsync({ typeKey: editing.type.key, ...body }))}
        />
      )}
      {confirmDialog}
    </Panel>
  );
}
