"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, Pencil, Plus, Trash2, Truck, X } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { shopService } from "@/services/shop.service";

// Cleany Shop -> Delivery & drivers: the delivery fee and the free-delivery amount, free delivery on every order,
// "free in 2-3 days", the most of one product per order, how many orders a delivery window takes and the days without
// delivery; the next 7 days' windows with their orders; and the drivers with their van and phone. Each shop has its
// own settings (C170: `?store=lulu`); the drivers are Cleany's shop's (a partner shop delivers with its own team).
// Cleany Mart (step 3): the fee by distance (the fee covers so many km from the branch, each km more adds so much) and
// delivering now ("arriving in 20–40 min").

const SLOT_LABEL = { w10: "10–14", w14: "14–18", w18: "18–21" };

export function DeliveryView() {
  const t = useTranslations("shop.delivery");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const { can } = useAuth();
  const manage = can("shop.manage");
  const locale = useLocale();
  const router = useRouter();
  const store = useSearchParams().get("store") || "cleany";
  const stores = useQuery({ queryKey: ["shop", "stores"], queryFn: shopService.stores });
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: ["shop", "settings", store], queryFn: () => shopService.settings(store) });
  const shopPicker = (stores.data?.length ?? 0) > 1 && (
    <Select aria-label={t("shop")} value={store} onChange={(e) => router.replace(e.target.value === "cleany" ? "/shop/delivery" : `/shop/delivery?store=${e.target.value}`)} className="w-56">
      {stores.data.map((x) => (
        <option key={x.key} value={x.key}>
          {locale === "ar" ? x.nameAr || x.nameEn : x.nameEn}
        </option>
      ))}
    </Select>
  );
  const save = useMutation({
    mutationFn: (body) => shopService.saveSettings({ store, ...body }),
    onSuccess: (fresh) => {
      queryClient.setQueryData(["shop", "settings", store], fresh);
      toast.success(t("saved"));
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  if (isPending)
    return (
      <>
        <PageHeader title={t("title")} description={t("description")} actions={shopPicker} />
        <div className="grid h-64 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      </>
    );
  if (isError)
    return (
      <>
        <PageHeader title={t("title")} description={t("description")} actions={shopPicker} />
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
      </>
    );

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} actions={shopPicker} />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="flex flex-col gap-4">
          <DeliverySettingsForm key={store} data={data} manage={manage} onSave={(body) => save.mutate(body)} saving={save.isPending} />
        </div>
        {store === "cleany" ? (
          <Drivers manage={manage} />
        ) : (
          <Panel className="p-5">
            <h2 className="text-ink text-[15px] font-semibold">{t("partnerTeamTitle")}</h2>
            <p className="text-muted mt-1 text-[12.5px]">{t("partnerTeamText")}</p>
          </Panel>
        )}
      </div>
    </>
  );
}

const asForm = (settings) => Object.fromEntries(Object.entries(settings).map(([k, x]) => [k, typeof x === "number" ? String(x) : x]));

/**
 * A shop's delivery settings (GET …/shop/settings: `data`): the fee (by distance), delivering now, free delivery, the
 * most of one product; the windows' capacity and the days without delivery, with the next 7 days' windows. Cleany's
 * team (Shop → Delivery) and, Mart step 5, the shop's own company (Shop → Delivery). `onSave(body)`: the settings to save.
 */
export function DeliverySettingsForm({ data, manage, onSave, saving, onCancel }) {
  const t = useTranslations("shop.delivery");
  const tc = useTranslations("common");
  const format = useFormatter();
  const [v, setV] = useState(() => asForm(data.settings));
  const [closedDay, setClosedDay] = useState("");
  useEffect(() => setV(asForm(data.settings)), [data]);
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const changed = JSON.stringify(v) !== JSON.stringify(asForm(data.settings));
  const returnDays = v.returnDays ?? "7";
  const valid =
    ["fee", "freeOver", "maxPerProduct", "feeBaseKm", "feePerKm"].every((k) => v[k] !== "" && Number(v[k]) >= 0) &&
    Number(v.maxPerProduct) >= 1 &&
    Number(v.feeBaseKm) <= 100 &&
    Number(v.feePerKm) <= 100 &&
    returnDays !== "" &&
    Number.isInteger(Number(returnDays)) &&
    Number(returnDays) >= 0 &&
    Number(returnDays) <= 30;
  const dayLabel = (day) => format.dateTime(new Date(`${day}T00:00:00Z`), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const submit = () =>
    onSave({
      fee: Number(v.fee),
      feeBaseKm: Number(v.feeBaseKm) || 0,
      feePerKm: Number(v.feePerKm) || 0,
      deliverNow: v.deliverNow,
      freeOver: Number(v.freeOver),
      freeAll: v.freeAll,
      standardDays: Number(v.standardDays),
      maxPerProduct: Number(v.maxPerProduct),
      capacity: Number(v.capacity) || 0,
      closedDays: v.closedDays,
      returnDays: Number(returnDays),
    });

  return (
    <>
      <Panel className="p-5">
        <h2 className="text-ink text-[15px] font-semibold">{t("money")}</h2>
        <fieldset disabled={!manage} className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label={t("fee")} htmlFor="sd-fee">
            <Input id="sd-fee" type="number" min="0" step="1" value={v.fee} onChange={set("fee")} />
          </Field>
          <Field label={t("freeOver")} htmlFor="sd-free" hint={t("freeOverHint")}>
            <Input id="sd-free" type="number" min="0" step="1" value={v.freeOver} onChange={set("freeOver")} />
          </Field>
          <Field label={t("feeBaseKm")} htmlFor="sd-basekm" hint={t("feeBaseKmHint")}>
            <Input id="sd-basekm" type="number" min="0" max="100" step="0.5" value={v.feeBaseKm} onChange={set("feeBaseKm")} />
          </Field>
          <Field label={t("feePerKm")} htmlFor="sd-perkm" hint={t("feePerKmHint")}>
            <Input id="sd-perkm" type="number" min="0" max="100" step="0.5" value={v.feePerKm} onChange={set("feePerKm")} />
          </Field>
          <div className="flex items-center justify-between gap-3 sm:col-span-2">
            <div>
              <p className="text-ink text-[13.5px]">{t("deliverNow")}</p>
              <p className="text-muted text-[12px]">{t("deliverNowText")}</p>
            </div>
            <Switch checked={v.deliverNow} onChange={(on) => setV((x) => ({ ...x, deliverNow: on }))} label={t("deliverNow")} disabled={!manage} />
          </div>
          <div className="flex items-center justify-between gap-3 sm:col-span-2">
            <div>
              <p className="text-ink text-[13.5px]">{t("freeAll")}</p>
              <p className="text-muted text-[12px]">{t("freeAllText")}</p>
            </div>
            <Switch checked={v.freeAll} onChange={(on) => setV((x) => ({ ...x, freeAll: on }))} label={t("freeAll")} disabled={!manage} />
          </div>
          <Field label={t("standardDays")} htmlFor="sd-std" hint={t("standardHint")}>
            <Select id="sd-std" value={v.standardDays} onChange={set("standardDays")}>
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <option key={d} value={String(d)}>
                  {t("daysOn", { count: d })}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("maxPerProduct")} htmlFor="sd-max">
            <Input id="sd-max" type="number" min="1" max="99" step="1" value={v.maxPerProduct} onChange={set("maxPerProduct")} />
          </Field>
          <Field label={t("returnDays")} htmlFor="sd-returns" hint={t("returnDaysHint")}>
            <Input id="sd-returns" type="number" min="0" max="30" step="1" value={returnDays} onChange={set("returnDays")} />
          </Field>
        </fieldset>
      </Panel>

      <Panel className="p-5">
        <h2 className="text-ink text-[15px] font-semibold">{t("windows")}</h2>
        <p className="text-muted text-[12.5px]">{t("windowsText")}</p>
        <fieldset disabled={!manage} className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label={t("capacity")} htmlFor="sd-cap" hint={t("capacityHint")}>
            <Input id="sd-cap" type="number" min="0" step="1" value={v.capacity} onChange={set("capacity")} />
          </Field>
          <Field label={t("closedDays")} htmlFor="sd-closed" hint={t("closedHint")}>
            <div className="flex gap-2">
              <Input id="sd-closed" type="date" value={closedDay} onChange={(e) => setClosedDay(e.target.value)} />
              <Button
                variant="secondary"
                disabled={!closedDay || v.closedDays.includes(closedDay)}
                onClick={() => (setV((x) => ({ ...x, closedDays: [...x.closedDays, closedDay].sort() })), setClosedDay(""))}
              >
                {t("addDay")}
              </Button>
            </div>
          </Field>
        </fieldset>
        {v.closedDays.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {v.closedDays.map((d) => (
              <li key={d} className="bg-paper border-line flex items-center gap-1 rounded-full border py-0.5 ps-3 pe-1 text-[13px]">
                {dayLabel(d)}
                {manage && (
                  <button type="button" aria-label={t("removeDay", { day: dayLabel(d) })} className="hover:bg-ink/5 rounded-full p-1" onClick={() => setV((x) => ({ ...x, closedDays: x.closedDays.filter((y) => y !== d) }))}>
                    <X className="size-3.5" aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-muted">
                <th className="py-1.5 text-start font-medium">{t("nextDays")}</th>
                {data.slots.map((s) => (
                  <th key={s.id} className="py-1.5 text-center font-medium tabular-nums" dir="ltr">
                    {SLOT_LABEL[s.id]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.days.map((d) => (
                <tr key={d.day} className="border-line border-t">
                  <td className="text-ink py-2">{dayLabel(d.day)}</td>
                  {d.slots.map((s) => (
                    <td key={s.id} className="py-2 text-center">
                      <span className={cn("inline-flex min-w-16 justify-center rounded-full px-2 py-0.5 text-[12px]", s.open ? "bg-success-soft text-success" : "bg-ink/5 text-muted")}>
                        {s.open ? t("orders", { count: s.orders }) : t(`why.${s.why}`)}
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      {manage && (
        <div className="border-line bg-paper/95 sticky bottom-0 z-10 flex justify-end gap-2 rounded-2xl border px-4 py-3 backdrop-blur">
          <Button variant="secondary" disabled={!onCancel && (!changed || saving)} onClick={() => (onCancel ? onCancel() : setV(asForm(data.settings)))}>
            {tc("cancel")}
          </Button>
          <Button disabled={!changed || !valid} loading={saving} onClick={submit}>
            {tc("save")}
          </Button>
        </div>
      )}
    </>
  );
}

function Drivers({ manage }) {
  const t = useTranslations("shop.delivery");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [confirm, confirmDialog] = useConfirm();
  const [editing, setEditing] = useState(null);
  const { data, isPending, isError, error } = useQuery({ queryKey: ["shop", "drivers"], queryFn: shopService.drivers });
  const remove = useMutation({
    mutationFn: shopService.removeDriver,
    onSuccess: () => (toast.success(t("driverRemoved")), queryClient.invalidateQueries({ queryKey: ["shop", "drivers"] })),
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <Panel>
      <div className="border-line flex items-center justify-between gap-3 border-b px-5 py-3">
        <h2 className="text-ink text-[15px] font-semibold">{t("drivers")}</h2>
        {manage && (
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus className="size-4" aria-hidden />
            {t("addDriver")}
          </Button>
        )}
      </div>
      {isPending ? (
        <div className="grid h-32 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} />
      ) : data.length === 0 ? (
        <StateMessage icon={Truck} title={t("noDrivers")} description={manage ? t("noDriversHint") : undefined} />
      ) : (
        <ul>
          {data.map((d) => (
            <li key={d.id} className={cn("border-line flex items-center gap-3 border-b px-5 py-3 last:border-b-0", !d.active && "opacity-60")}>
              <div className="min-w-0 flex-1">
                <p className="text-ink flex items-center gap-2 font-medium">
                  {d.name}
                  {!d.active && <Badge>{t("off")}</Badge>}
                  {d.outNow > 0 && <Badge tone="warning">{t("outNow", { count: d.outNow })}</Badge>}
                </p>
                <p className="text-muted text-[12.5px]">
                  <span dir="ltr">{d.phone}</span>
                  {d.vanPlate && ` · ${t("van", { plate: d.vanPlate })}`} · {t("delivered", { count: d.delivered })}
                </p>
                <p className="text-muted text-[12.5px]">
                  {d.staff ? (d.staff.employeeId ? <span dir="ltr">{t("employee", { id: d.staff.employeeId })}</span> : t("noLogin")) : t("noTeamMember")}
                </p>
              </div>
              {manage && (
                <>
                  <Button size="sm" variant="ghost" aria-label={t("editDriver", { name: d.name })} onClick={() => setEditing(d)}>
                    <Pencil className="size-4" aria-hidden />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-danger"
                    aria-label={t("removeDriver", { name: d.name })}
                    loading={remove.isPending && remove.variables === d.id}
                    onClick={async () => {
                      if (await confirm({ title: t("removeDriver", { name: d.name }), description: t("removeDriverText"), confirmLabel: t("remove") })) remove.mutate(d.id);
                    }}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <DriverDialog driver={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {confirmDialog}
    </Panel>
  );
}

function DriverDialog({ driver, onClose }) {
  const t = useTranslations("shop.delivery");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [v, setV] = useState({ name: driver?.name ?? "", phone: driver?.phone ?? "", vanPlate: driver?.vanPlate ?? "", active: driver?.active ?? true, staffId: driver?.staff?.id ?? null });
  const team = useQuery({ queryKey: ["shop", "drivers", "team"], queryFn: shopService.driverTeam });
  const member = (team.data ?? []).find((m) => m.id === v.staffId) ?? (driver?.staff?.id === v.staffId ? driver?.staff : null);
  const save = useMutation({
    mutationFn: () => (driver ? shopService.saveDriver({ id: driver.id, ...v }) : shopService.createDriver(v)),
    onSuccess: () => {
      toast.success(t("driverSaved"));
      queryClient.invalidateQueries({ queryKey: ["shop", "drivers"] });
      queryClient.invalidateQueries({ queryKey: ["shop", "drivers", "team"] });
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const ready = v.name.trim() && /^\+?[0-9 ]{6,20}$/.test(v.phone.trim());
  return (
    <Dialog open onClose={onClose} title={driver ? t("editDriver", { name: driver.name }) : t("addDriver")} closeLabel={tc("close")}>
      <form noValidate className="grid gap-3" onSubmit={(e) => (e.preventDefault(), ready && save.mutate())}>
        <Field label={t("driverName")} htmlFor="dd-name">
          <Input id="dd-name" maxLength={80} value={v.name} onChange={set("name")} />
        </Field>
        <Field label={t("phone")} htmlFor="dd-phone" hint={t("phoneHint")}>
          <Input id="dd-phone" type="tel" maxLength={20} value={v.phone} onChange={set("phone")} dir="ltr" />
        </Field>
        <Field label={t("vanPlate")} htmlFor="dd-plate">
          <Input id="dd-plate" maxLength={20} value={v.vanPlate} onChange={set("vanPlate")} dir="ltr" />
        </Field>
        <Field label={t("teamMember")} htmlFor="dd-staff" hint={t("teamMemberHint")}>
          <Select id="dd-staff" value={v.staffId ?? ""} onChange={(e) => setV((x) => ({ ...x, staffId: e.target.value || null }))}>
            <option value="">{t("noTeamMember")}</option>
            {(team.data ?? []).map((m) => (
              <option key={m.id} value={m.id} disabled={Boolean(m.driverId && m.driverId !== driver?.id)}>
                {[m.name, m.employeeId, m.driverId && m.driverId !== driver?.id ? t("takenBy") : null].filter(Boolean).join(" · ")}
              </option>
            ))}
          </Select>
        </Field>
        {member && (
          <p className="bg-paper text-ink -mt-1 rounded-lg px-3 py-2 text-[13px]">
            {member.employeeId ? (
              <span dir="ltr" className="font-medium">
                {t("employee", { id: member.employeeId })}
              </span>
            ) : (
              <>
                <span className="font-medium">{t("noLogin")}</span>
                <span className="text-muted block">{t("noLoginHint")}</span>
              </>
            )}
          </p>
        )}
        <div className="text-ink flex items-center gap-2 text-[13px]">
          <Switch checked={v.active} onChange={(on) => setV((x) => ({ ...x, active: on }))} label={t("active")} />
          {t("active")}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={!ready} loading={save.isPending}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
