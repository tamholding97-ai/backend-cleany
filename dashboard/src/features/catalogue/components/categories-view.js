"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, ArrowDown, ArrowUp, ChevronDown, LayoutGrid, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { DragHandle, useRowDrag } from "@/components/ui/row-drag";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { CategoryPhoto, IconChip, bothNames, iconFor } from "../catalogue-ui";
import { useCatalogue, useOrderCategories, useOrderTypes, useUpdateCategory, useUpdateType } from "../hooks/use-catalogue";
import { CategoryDialog } from "./category-dialog";
import { FamiliesPanel } from "./families-panel";
import { TypeDialog } from "./type-dialog";

/** Services & pricing -> Categories & services: the one catalogue every company offers from. */
export function CategoriesView() {
  const t = useTranslations("catalogue.categories");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canManage = can("catalogue.manage");
  const { data, isPending, isError, error, refetch } = useCatalogue();
  const order = useOrderCategories();
  const update = useUpdateCategory();
  const [open, setOpen] = useState(() => new Set());
  const [editing, setEditing] = useState(null);
  const categories = data?.categories ?? [];
  const keys = categories.map((c) => c.key);
  const saveOrder = (next) => order.mutate(next, { onError: (err) => toast.error(errorMessage(err)) });
  const drag = useRowDrag(keys, saveOrder, { disabled: !canManage || order.isPending });
  const move = (key, step) => {
    const next = [...keys];
    const i = next.indexOf(key);
    if (!next[i + step]) return;
    [next[i], next[i + step]] = [next[i + step], next[i]];
    saveOrder(next);
  };
  const toggle = (key) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <FamiliesPanel families={data?.families} canManage={canManage} />
      <Panel>
        {isPending ? (
          <div className="grid h-40 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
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
        ) : categories.length === 0 ? (
          <StateMessage icon={LayoutGrid} title={t("empty")} />
        ) : (
          <ul className="divide-line divide-y">
            {categories.map((c, i) => {
              const expanded = open.has(c.key);
              const row = drag.rowProps(c.key);
              const [name, other] = bothNames(locale, c.nameEn, c.nameAr);
              return (
                <li key={c.key} {...row} className={cn("flex flex-col", row.className)}>
                  <div className="flex flex-wrap items-center gap-3 px-5 py-3">
                    {canManage && <DragHandle {...drag.handleProps(c.key)} label={t("dragLabel", { name })} disabled={order.isPending} />}
                    <CategoryPhoto photo={c.photo} position={c.photoPosition} tint={c.tint} icon={c.icon} className="h-11 w-16" />
                    <IconChip icon={c.icon} tint={c.tint} />
                    <div className="min-w-0 flex-1">
                      <p className="text-ink font-medium">
                        {name}
                        {other && (
                          <span className="text-muted font-normal">
                            {" · "}
                            <bdi>{other}</bdi>
                          </span>
                        )}
                      </p>
                      <p className="text-muted text-[13px]">
                        {t("providers", { services: c.providers.cleanyServices, companies: c.providers.companies })}
                      </p>
                    </div>
                    <Badge tone={c.pricing === "estimate" ? "brand" : "neutral"}>{t(`pricing.${c.pricing}`)}</Badge>
                    {!c.isActive && <Badge tone="warning">{t("off")}</Badge>}
                    <Switch
                      checked={c.isActive}
                      label={t("showLabel", { name })}
                      disabled={!canManage || update.isPending}
                      onChange={(isActive) => update.mutate({ key: c.key, isActive }, { onError: (err) => toast.error(errorMessage(err)) })}
                    />
                    {canManage && (
                      <>
                        <Button variant="ghost" size="icon" onClick={() => move(c.key, -1)} disabled={i === 0 || order.isPending} aria-label={t("up", { name })}>
                          <ArrowUp className="size-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => move(c.key, 1)} disabled={i === categories.length - 1 || order.isPending} aria-label={t("down", { name })}>
                          <ArrowDown className="size-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => setEditing(c)} aria-label={t("editLabel", { name })}>
                          <Pencil className="size-4" />
                        </Button>
                      </>
                    )}
                    <Button variant="secondary" size="sm" onClick={() => toggle(c.key)} aria-expanded={expanded}>
                      {t("services", { count: c.types.length })}
                      <ChevronDown className={cn("size-4 transition-transform", expanded && "rotate-180")} aria-hidden />
                    </Button>
                  </div>
                  {expanded && <TypesTable category={c} canManage={canManage} />}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
      {editing && <CategoryDialog category={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

/** A category's services: how each is priced, how long it takes, who offers it */
function TypesTable({ category, canManage }) {
  const t = useTranslations("catalogue.types");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const order = useOrderTypes();
  const update = useUpdateType();
  const [editing, setEditing] = useState(undefined); // undefined closed · null new · a type
  const types = category.types;
  const keys = types.map((x) => x.key);
  const saveOrder = (next) => order.mutate({ categoryKey: category.key, keys: next }, { onError: (err) => toast.error(errorMessage(err)) });
  const drag = useRowDrag(keys, saveOrder, { disabled: !canManage || order.isPending });
  const num = (n) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n ?? 0);

  return (
    <div className="border-line bg-paper/40 border-t px-5 pt-2 pb-4">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="text-muted text-start text-[12px] font-semibold tracking-wide uppercase">
              {canManage && <th className="w-8" />}
              <th className="py-2 text-start font-semibold">{t("service")}</th>
              <th className="py-2 text-start font-semibold">{t("priced")}</th>
              <th className="py-2 text-start font-semibold">{t("time")}</th>
              <th className="py-2 text-start font-semibold">{t("offeredBy")}</th>
              <th className="py-2 text-end font-semibold">{t("on")}</th>
              {canManage && <th className="w-10" />}
            </tr>
          </thead>
          <tbody className="divide-line divide-y">
            {types.map((x) => {
              const row = drag.rowProps(x.key);
              const Icon = iconFor(x.icon);
              const [name, other] = bothNames(locale, x.nameEn, x.nameAr);
              return (
                <tr key={x.key} {...row} className={cn("align-middle", row.className)}>
                  {canManage && (
                    <td className="py-2">
                      <DragHandle {...drag.handleProps(x.key)} label={t("dragLabel", { name })} disabled={order.isPending} />
                    </td>
                  )}
                  <td className="py-2.5">
                    <span className="flex items-center gap-2.5">
                      <Icon className="text-muted size-4 shrink-0" aria-hidden />
                      <span>
                        <span className="text-ink block font-medium">{name}</span>
                        <span className="text-muted block text-[12.5px]">
                          <bdi>{other}</bdi>
                        </span>
                      </span>
                    </span>
                  </td>
                  <td className="py-2.5">
                    <Badge tone={x.pricing === "estimate" ? "brand" : "neutral"}>{t(`pricing.${x.pricing}`)}</Badge>
                  </td>
                  <td className="text-muted py-2.5 text-[13px]">
                    {x.pricing === "estimate" ? (
                      <>
                        <span className="text-ink block">{t("minHours", { hours: num(x.minHours) })}</span>
                        {t("model", { base: num(x.baseHours), room: num(x.roomHours), bath: num(x.bathHours) })}
                        {x.sqmPerHour ? ` · ${t("bySize", { sqm: num(x.sqmPerHour) })}` : ""}
                      </>
                    ) : (
                      t("quoteTime")
                    )}
                  </td>
                  <td className="py-2.5">{t("companies", { count: x.offeredBy })}</td>
                  <td className="py-2.5 text-end">
                    <Switch
                      checked={x.isActive}
                      label={t("showLabel", { name })}
                      disabled={!canManage || update.isPending}
                      onChange={(isActive) => update.mutate({ key: x.key, isActive }, { onError: (err) => toast.error(errorMessage(err)) })}
                    />
                  </td>
                  {canManage && (
                    <td className="py-2.5 text-end">
                      <Button variant="ghost" size="icon" onClick={() => setEditing(x)} aria-label={t("editLabel", { name })}>
                        <Pencil className="size-4" />
                      </Button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {canManage && (
        <Button variant="secondary" size="sm" className="mt-3" onClick={() => setEditing(null)}>
          <Plus className="size-4" aria-hidden />
          {t("add")}
        </Button>
      )}
      {editing !== undefined && <TypeDialog category={category} type={editing} onClose={() => setEditing(undefined)} />}
    </div>
  );
}
