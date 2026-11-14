"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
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
import { useAuth } from "@/features/auth/auth-provider";
import { ListingPanel } from "@/features/partners/components/listing-panel";
import { useErrorMessage } from "@/hooks/use-error-message";
import { formatMoney } from "@/lib/money";
import { bothNames, fromField, pick, priceText } from "../catalogue-ui";
import {
  useCleanyServices,
  useCreateCleanyService,
  useDeleteCleanyService,
  useRefreshCatalogue,
  useSaveCleanyMaterials,
  useUpdateCleanyService,
} from "../hooks/use-catalogue";
import { ServicePriceDialog } from "./service-price-dialog";

/** Services & pricing -> Cleany's services: what Cleany offers from the catalogue, at its own prices (live at once). */
export function CleanyServicesView() {
  const t = useTranslations("catalogue.cleany");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canManage = can("catalogue.manage");
  const { data, isPending, isError, error, refetch } = useCleanyServices();

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {isPending ? (
        <Panel className="grid h-40 place-items-center">
          <Spinner label={tc("loading")} />
        </Panel>
      ) : isError ? (
        <Panel>
          <StateMessage
            icon={AlertCircle}
            title={t("loadFailed")}
            description={errorMessage(error)}
            action={
              <Button variant="secondary" onClick={() => refetch()}>
                {tc("retry")}
              </Button>
            }
          />
        </Panel>
      ) : (
        <div className="flex flex-col gap-5">
          <MaterialsPanel value={data.company.materialsPerHour} canManage={canManage} />
          <ListingPanel companyId={data.company.id} />
          {data.categories.map((c) => (
            <CategoryPanel key={c.key} category={c} canManage={canManage} />
          ))}
        </div>
      )}
    </>
  );
}

function MaterialsPanel({ value, canManage }) {
  const t = useTranslations("catalogue.cleany.materials");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const save = useSaveCleanyMaterials();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState(null);
  const submit = (e) => {
    e.preventDefault();
    const n = fromField(draft);
    if (n === null || Number.isNaN(n) || n < 0 || n > 100) return setError(t("invalid"));
    save.mutate(n, {
      onSuccess: () => {
        toast.success(t("saved"));
        setEditing(false);
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };
  return (
    <Panel>
      <PanelHeader
        title={t("title")}
        description={t("description", { price: formatMoney(value, locale) })}
        actions={
          canManage && (
            <Button
              variant="secondary"
              onClick={() => {
                setDraft(String(value));
                setError(null);
                setEditing(true);
              }}
            >
              <Pencil className="size-4" aria-hidden />
              {t("edit")}
            </Button>
          )
        }
        className="border-b-0"
      />
      {editing && (
        <Dialog open onClose={() => setEditing(false)} title={t("title")} description={t("dialog")} closeLabel={tc("close")}>
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <Field label={t("label")} htmlFor="materials" error={error}>
              <Input id="materials" inputMode="decimal" dir="ltr" value={draft} onChange={(e) => setDraft(e.target.value)} />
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

function CategoryPanel({ category, canManage }) {
  const t = useTranslations("catalogue.cleany");
  const tp = useTranslations("servicePrice.prices");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const create = useCreateCleanyService();
  const update = useUpdateCleanyService();
  const remove = useDeleteCleanyService();
  const refresh = useRefreshCatalogue();
  const [confirm, confirmDialog] = useConfirm();
  const [editing, setEditing] = useState(null); // { type, service }
  const offered = category.types.filter((x) => x.service).length;
  const num = (n) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);

  const stop = async (x) => {
    const ok = await confirm({ title: t("stopTitle", { name: pick(locale, x.service.nameEn, x.service.nameAr) }), description: t("stopText"), confirmLabel: t("stop") });
    if (!ok) return;
    remove.mutate(x.service.id, { onSuccess: () => toast.success(t("stopped")), onError: (err) => toast.error(errorMessage(err)) });
  };

  return (
    <Panel>
      <PanelHeader
        title={bothNames(locale, category.nameEn, category.nameAr).filter(Boolean).join(" · ")}
        description={t("offered", { count: offered, total: category.types.length })}
        actions={!category.isActive && <Badge tone="warning">{t("categoryOff")}</Badge>}
      />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] table-fixed text-sm">
          <colgroup>
            <col />
            <col className="w-[22%]" />
            <col className="w-[12%]" />
            <col className="w-[9%]" />
            <col className="w-32" />
          </colgroup>
          <thead>
            <tr className="text-muted text-[12px] font-semibold tracking-wide uppercase">
              <th className="px-5 py-2.5 text-start font-semibold">{t("service")}</th>
              <th className="px-3 py-2.5 text-start font-semibold">{t("price")}</th>
              <th className="px-3 py-2.5 text-start font-semibold">{t("minHours")}</th>
              <th className="px-3 py-2.5 text-end font-semibold">{t("on")}</th>
              <th className="px-5" />
            </tr>
          </thead>
          <tbody className="divide-line border-line divide-y border-t">
            {category.types.map((x) => {
              const s = x.service;
              const photo = s?.photo?.urls?.small;
              const name = s ? pick(locale, s.nameEn, s.nameAr) : pick(locale, x.nameEn, x.nameAr);
              const typeName = pick(locale, x.nameEn, x.nameAr);
              return (
                <tr key={x.key} className={s ? undefined : "bg-paper/40"}>
                  <td className="px-5 py-3">
                    <span className="flex items-center gap-3">
                      {photo ? (
                        // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
                        <img src={photo} alt="" className="size-10 shrink-0 rounded-lg object-cover" />
                      ) : (
                        <span className="bg-paper text-muted grid size-10 shrink-0 place-items-center rounded-lg">
                          <Sparkles className="size-4" aria-hidden />
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="text-ink block font-medium">{name}</span>
                        {name !== typeName && <span className="text-muted block text-[12.5px]">{t("asType", { name: typeName })}</span>}
                        {!x.isActive && <Badge tone="warning">{t("typeOff")}</Badge>}
                      </span>
                    </span>
                  </td>
                  <td className="px-3 py-3">{s ? priceText(tp, locale, s) : <span className="text-muted">{t("notOffered")}</span>}</td>
                  <td className="text-muted px-3 py-3">{s && (s.priceType === "hourly" || s.priceType === "fixed") ? t("hours", { hours: num(s.minHours ?? x.minHours ?? 0) }) : "–"}</td>
                  <td className="px-3 py-3 text-end">
                    {s && (
                      <Switch
                        checked={s.isActive}
                        label={t("showLabel", { name })}
                        disabled={!canManage || update.isPending}
                        onChange={(isActive) => update.mutate({ id: s.id, isActive }, { onError: (err) => toast.error(errorMessage(err)) })}
                      />
                    )}
                  </td>
                  <td className="px-5 py-3 text-end whitespace-nowrap">
                    {canManage &&
                      (s ? (
                        <>
                          <Button variant="ghost" size="icon" onClick={() => setEditing({ type: x, service: s })} aria-label={t("editLabel", { name })}>
                            <Pencil className="size-4" />
                          </Button>
                          <Button variant="ghost" size="icon" className="text-danger hover:bg-danger-soft" onClick={() => stop(x)} aria-label={t("stopLabel", { name })}>
                            <Trash2 className="size-4" />
                          </Button>
                        </>
                      ) : (
                        <Button variant="secondary" size="sm" onClick={() => setEditing({ type: x, service: null })}>
                          <Plus className="size-4" aria-hidden />
                          {t("offer")}
                        </Button>
                      ))}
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
          withPhoto
          errorMessage={errorMessage}
          onPhotoSaved={refresh}
          onClose={() => setEditing(null)}
          onSave={(body) => (editing.service ? update.mutateAsync({ id: editing.service.id, ...body }) : create.mutateAsync({ typeKey: editing.type.key, ...body }))}
        />
      )}
      {confirmDialog}
    </Panel>
  );
}
