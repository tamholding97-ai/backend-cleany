"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, ArrowDown, ArrowUp, CheckCircle2, CircleDashed, MapPin, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass, Input, Select } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Switch } from "@/components/ui/switch";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";

// Cleany Mart, step 1 (docs/mart/README.md), shared by the main dashboard (Cleany Shop -> Shops: any shop, through the
// Dashboard API) and a partner's company dashboard (Shop: its own shops, through the Companies API): a shop's branches
// (where it delivers from: an order goes to the first branch whose delivery areas cover the address's area), its own
// categories (chosen from Cleany's list, in its order, some hidden) with its subcategories, and where it stands
// (setup · active · suspended · closed, and what it still needs before it can be active).
//
// `api`: { key, areas(), branches(store), createBranch(body), saveBranch({ id, ...body }), removeBranch(id),
//   storeCategories(store), saveStoreCategories({ store, categories }), createSubcategory(body), saveSubcategory({ id, ...body }),
//   removeSubcategory(id) }

const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);
export const STATUS_TONE = { setup: "neutral", active: "success", suspended: "warning", closed: "danger" };

/** Which shop a dialog works on, when there are several */
function StorePicker({ stores, value, onChange }) {
  const t = useTranslations("shop.mart");
  const locale = useLocale();
  if (!stores || stores.length < 2) return null;
  return (
    <Select aria-label={t("shop")} value={value} onChange={(e) => onChange(e.target.value)} className="w-56">
      {stores.map((s) => (
        <option key={s.key} value={s.key}>
          {pick(locale, s.nameEn, s.nameAr)}
        </option>
      ))}
    </Select>
  );
}

// ---------------------------------------------------------------- where a shop stands

/** What a shop still needs before it can be active (readiness: { ready, missing, checks }) */
export function ReadinessList({ readiness }) {
  const t = useTranslations("shop.mart");
  if (!readiness) return null;
  const checks = Object.entries(readiness.checks).filter(([, v]) => v !== null);
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
      {checks.map(([k, ok]) => (
        <li key={k} className={cn("flex items-center gap-1.5 text-[13px]", ok ? "text-success" : "text-muted")}>
          {ok ? <CheckCircle2 className="size-4" aria-hidden /> : <CircleDashed className="size-4" aria-hidden />}
          {t(`ready.${k}`)}
        </li>
      ))}
    </ul>
  );
}

/** A partner's company dashboard -> Shop: each of its shops' status, why, and what's missing */
export function StoreStatusBanner({ stores }) {
  const t = useTranslations("shop.mart");
  const locale = useLocale();
  if (!stores?.length) return null;
  return (
    <div className="mb-4 flex flex-col gap-3">
      {stores.map((s) => (
        <div key={s.key} className={cn("border-line rounded-xl border bg-white p-4", s.status === "active" && s.live && "border-success/30")}>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-ink font-medium">{pick(locale, s.nameEn, s.nameAr)}</p>
            <Badge tone={STATUS_TONE[s.status] ?? "neutral"} dot>
              {t(`status.${s.status}`)}
            </Badge>
            <span className="text-muted text-[13px]">{s.live ? t("liveNow") : t(`statusText.${s.status}`)}</span>
          </div>
          {s.statusReason && s.status !== "active" && <p className="text-ink mt-2 text-[13px]">{t("reasonIs", { reason: s.statusReason })}</p>}
          {s.status === "setup" && (
            <div className="mt-3">
              <p className="text-muted mb-1.5 text-[12px] font-medium">{s.readiness.ready ? t("readyWaiting") : t("toDo")}</p>
              <ReadinessList readiness={s.readiness} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** The main dashboard: Cleany sets a shop's status (active only once it's ready), with a reason its company sees */
export function StoreStatusDialog({ store, save, onClose }) {
  const t = useTranslations("shop.mart");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState(store.status);
  const [reason, setReason] = useState(store.statusReason ?? "");
  const mutation = useMutation({
    mutationFn: () => save({ key: store.key, status, statusReason: status === "active" ? "" : reason.trim() }),
    onSuccess: () => {
      toast.success(t("statusSaved"));
      queryClient.invalidateQueries({ queryKey: ["shop"] });
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const blocked = status === "active" && store.status !== "active" && !store.readiness?.ready;
  const companyOff = store.company && !store.cleany && (store.company.partnerStatus !== "active" || store.company.accountStatus !== "active");
  return (
    <Dialog open onClose={onClose} title={t("statusTitle", { name: pick(locale, store.nameEn, store.nameAr) })} description={t("statusDescription")} closeLabel={tc("close")}>
      <div className="flex flex-col gap-4">
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="sr-only">{t("statusLabel")}</legend>
          {["setup", "active", "suspended", "closed"].map((s) => (
            <label key={s} className={cn("border-line flex cursor-pointer flex-col gap-0.5 rounded-xl border p-3", status === s && "border-ink bg-paper")}>
              <span className="flex items-center gap-2">
                <input type="radio" name="store-status" value={s} checked={status === s} onChange={() => setStatus(s)} className="accent-black" />
                <Badge tone={STATUS_TONE[s]} dot>
                  {t(`status.${s}`)}
                </Badge>
              </span>
              <span className="text-muted ps-6 text-[12px]">{t(`statusText.${s}`)}</span>
            </label>
          ))}
        </fieldset>
        <div className="bg-paper rounded-xl p-3">
          <p className="text-ink mb-2 text-[13px] font-medium">{t("readyTitle")}</p>
          <ReadinessList readiness={store.readiness} />
          {companyOff && <p className="text-warning mt-2 text-[12px]">{t("companyNotActive")}</p>}
        </div>
        {(status === "suspended" || status === "closed") && (
          <Field label={t("reason")} htmlFor="st-reason" hint={t("reasonHint")}>
            <textarea id="st-reason" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className={cn(controlClass, "h-auto py-2")} />
          </Field>
        )}
        {blocked && <p className="text-danger text-[13px]">{t("notReady")}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button disabled={blocked || status === store.status} loading={mutation.isPending} onClick={() => mutation.mutate()}>
            {tc("save")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- branches

const blankBranch = { nameEn: "", nameAr: "", area: "", address: "", lat: "", lng: "", phone: "", allAreas: true, zones: [], allDay: true, opensAt: "08:00", closesAt: "22:00", prepMinutes: "20", main: false, active: true };
const fromBranch = (b) => ({
  nameEn: b.nameEn,
  nameAr: b.nameAr ?? "",
  area: b.area?.key ?? "",
  address: b.address ?? "",
  lat: b.location ? String(b.location.lat) : "",
  lng: b.location ? String(b.location.lng) : "",
  phone: b.phone ?? "",
  allAreas: b.zones.length === 0,
  zones: b.zones.map((z) => z.key),
  allDay: !b.opensAt,
  opensAt: b.opensAt ?? "08:00",
  closesAt: b.closesAt ?? "22:00",
  prepMinutes: String(b.prepMinutes),
  main: b.main,
  active: b.active,
});

export function BranchesDialog({ api, stores, initialStore, manage = true, onClose }) {
  const t = useTranslations("shop.mart");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [confirm, confirmDialog] = useConfirm();
  const [store, setStore] = useState(initialStore ?? stores?.[0]?.key ?? "");
  const [editing, setEditing] = useState(null);
  const list = useQuery({ queryKey: [api.key, "branches", store], queryFn: () => api.branches(store), enabled: Boolean(store) });
  const areas = useQuery({ queryKey: [api.key, "areas"], queryFn: api.areas });
  const remove = useMutation({
    mutationFn: (id) => api.removeBranch(id),
    onSuccess: () => {
      toast.success(t("branchDeleted"));
      queryClient.invalidateQueries({ queryKey: [api.key] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const areaName = (a) => pick(locale, a.nameEn, a.nameAr);

  return (
    <Dialog open onClose={onClose} title={t("branches")} description={t("branchesText")} closeLabel={tc("close")} wide>
      {editing ? (
        <BranchForm api={api} store={store} item={editing === "new" ? null : editing} areas={areas.data ?? []} onDone={() => setEditing(null)} />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <StorePicker stores={stores} value={store} onChange={setStore} />
            {manage && (
              <Button className="ms-auto" onClick={() => setEditing("new")}>
                <Plus className="size-4" aria-hidden />
                {t("addBranch")}
              </Button>
            )}
          </div>
          {list.isPending ? (
            <div className="grid h-40 place-items-center">
              <Spinner label={tc("loading")} />
            </div>
          ) : list.isError ? (
            <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(list.error)} />
          ) : !list.data.length ? (
            <StateMessage icon={MapPin} title={t("noBranches")} description={t("noBranchesText")} />
          ) : (
            <ul className="flex flex-col gap-2">
              {list.data.map((b) => (
                <li key={b.id} className={cn("border-line flex flex-wrap items-start gap-3 rounded-xl border p-3", !b.active && "opacity-60")}>
                  <div className="min-w-0 flex-1">
                    <p className="text-ink flex flex-wrap items-center gap-2 font-medium">
                      {pick(locale, b.nameEn, b.nameAr)}
                      {b.main && <Badge tone="success">{t("main")}</Badge>}
                      {!b.active && <Badge tone="neutral">{t("off")}</Badge>}
                    </p>
                    <p className="text-muted text-[13px]">
                      {[b.area ? areaName(b.area) : null, b.address || null, b.phone].filter(Boolean).join(" · ") || "—"}
                    </p>
                    <p className="text-muted text-[13px]">
                      {t("deliversTo")}: {b.zones.length ? b.zones.map(areaName).join("، ") : t("allAreas")} · {b.opensAt ? `${b.opensAt}–${b.closesAt}` : t("allDay")} ·{" "}
                      {t("prepMinutesShort", { n: b.prepMinutes })}
                      {b.openOrders > 0 && ` · ${t("openOrders", { n: b.openOrders })}`}
                    </p>
                  </div>
                  {manage && (
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(b)} aria-label={t("editBranch")}>
                        <Pencil className="size-4" aria-hidden />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-danger"
                        aria-label={t("deleteBranch")}
                        loading={remove.isPending && remove.variables === b.id}
                        onClick={async () => {
                          if (await confirm({ title: t("deleteBranch"), description: t("deleteBranchText", { name: b.nameEn }), confirmLabel: t("delete") })) remove.mutate(b.id);
                        }}
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {confirmDialog}
    </Dialog>
  );
}

function BranchForm({ api, store, item, areas, onDone }) {
  const t = useTranslations("shop.mart");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [v, setV] = useState(() => (item ? fromBranch(item) : { ...blankBranch }));
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const toggleZone = (key) => setV((x) => ({ ...x, zones: x.zones.includes(key) ? x.zones.filter((z) => z !== key) : [...x.zones, key] }));
  const save = useMutation({
    mutationFn: () => {
      const pin = v.lat.trim() && v.lng.trim() ? { lat: Number(v.lat), lng: Number(v.lng) } : null;
      const body = {
        nameEn: v.nameEn.trim(),
        nameAr: v.nameAr.trim(),
        area: v.area || null,
        address: v.address.trim(),
        location: pin,
        phone: v.phone.trim(),
        zones: v.allAreas ? [] : v.zones,
        opensAt: v.allDay ? null : v.opensAt,
        closesAt: v.allDay ? null : v.closesAt,
        prepMinutes: Number(v.prepMinutes) || 0,
        main: v.main,
        active: v.active,
      };
      return item ? api.saveBranch({ id: item.id, ...body }) : api.createBranch({ store, ...body });
    },
    onSuccess: () => {
      toast.success(t(item ? "branchSaved" : "branchAdded"));
      queryClient.invalidateQueries({ queryKey: [api.key] });
      onDone();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const pinOk = (!v.lat.trim() && !v.lng.trim()) || (Number.isFinite(Number(v.lat)) && Number.isFinite(Number(v.lng)) && v.lat.trim() && v.lng.trim());
  const ready = v.nameEn.trim() && pinOk && (v.allAreas || v.zones.length > 0);

  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), ready && save.mutate())}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("nameEn")} htmlFor="br-nen">
          <Input id="br-nen" maxLength={80} value={v.nameEn} onChange={set("nameEn")} dir="ltr" placeholder="Al Sadd" />
        </Field>
        <Field label={t("nameAr")} htmlFor="br-nar">
          <Input id="br-nar" maxLength={80} value={v.nameAr} onChange={set("nameAr")} dir="rtl" />
        </Field>
        <Field label={t("area")} htmlFor="br-area">
          <Select id="br-area" value={v.area} onChange={set("area")}>
            <option value="">—</option>
            {areas.map((a) => (
              <option key={a.key} value={a.key}>
                {pick(locale, a.nameEn, a.nameAr)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("phone")} htmlFor="br-phone" hint={t("phoneHint")}>
          <Input id="br-phone" maxLength={20} inputMode="tel" value={v.phone} onChange={set("phone")} dir="ltr" placeholder="+974 4400 1234" />
        </Field>
        <Field label={t("address")} htmlFor="br-addr" className="sm:col-span-2">
          <Input id="br-addr" maxLength={300} value={v.address} onChange={set("address")} />
        </Field>
        <Field label={t("lat")} htmlFor="br-lat" hint={t("pinHint")}>
          <Input id="br-lat" inputMode="decimal" value={v.lat} onChange={set("lat")} dir="ltr" placeholder="25.2849" />
        </Field>
        <Field label={t("lng")} htmlFor="br-lng">
          <Input id="br-lng" inputMode="decimal" value={v.lng} onChange={set("lng")} dir="ltr" placeholder="51.4925" />
        </Field>
      </div>
      <div className="border-line rounded-xl border p-3">
        <div className="text-ink flex items-center gap-2 text-[13px] font-medium">
          <Switch checked={v.allAreas} onChange={(on) => setV((x) => ({ ...x, allAreas: on }))} label={t("allAreas")} />
          {t("deliversToAll")}
        </div>
        {!v.allAreas && (
          <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
            {areas.map((a) => (
              <label key={a.key} className="text-ink flex items-center gap-2 text-[13px]">
                <input type="checkbox" checked={v.zones.includes(a.key)} onChange={() => toggleZone(a.key)} className="accent-black" />
                {pick(locale, a.nameEn, a.nameAr)}
              </label>
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="text-ink flex h-9 items-center gap-2 text-[13px]">
          <Switch checked={v.allDay} onChange={(on) => setV((x) => ({ ...x, allDay: on }))} label={t("allDay")} />
          {t("allDay")}
        </div>
        {!v.allDay && (
          <>
            <Field label={t("opensAt")} htmlFor="br-open">
              <Input id="br-open" type="time" value={v.opensAt} onChange={set("opensAt")} className="w-32" />
            </Field>
            <Field label={t("closesAt")} htmlFor="br-close">
              <Input id="br-close" type="time" value={v.closesAt} onChange={set("closesAt")} className="w-32" />
            </Field>
          </>
        )}
        <Field label={t("prepMinutes")} htmlFor="br-prep" hint={t("prepHint")}>
          <Input id="br-prep" type="number" min="0" max="1440" inputMode="numeric" value={v.prepMinutes} onChange={set("prepMinutes")} className="w-28" />
        </Field>
        <div className="text-ink flex h-9 items-center gap-2 text-[13px]">
          <Switch checked={v.main} onChange={(on) => setV((x) => ({ ...x, main: on }))} label={t("main")} />
          {t("mainBranch")}
        </div>
        <div className="text-ink flex h-9 items-center gap-2 text-[13px]">
          <Switch checked={v.active} onChange={(on) => setV((x) => ({ ...x, active: on }))} label={t("branchOn")} />
          {t("branchOn")}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onDone}>
          {t("back")}
        </Button>
        <Button type="submit" disabled={!ready} loading={save.isPending}>
          {item ? tc("save") : t("addBranch")}
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- the shop's categories and subcategories

export function StoreCategoriesDialog({ api, stores, initialStore, manage = true, onClose }) {
  const t = useTranslations("shop.mart");
  const tc = useTranslations("common");
  const [store, setStore] = useState(initialStore ?? stores?.[0]?.key ?? "");
  const view = useQuery({ queryKey: [api.key, "store-categories", store], queryFn: () => api.storeCategories(store), enabled: Boolean(store) });
  return (
    <Dialog open onClose={onClose} title={t("categories")} description={t("categoriesText")} closeLabel={tc("close")} wide>
      <div className="mb-3">
        <StorePicker stores={stores} value={store} onChange={setStore} />
      </div>
      {view.isPending ? (
        <div className="grid h-40 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : view.isError ? (
        <StateMessage icon={AlertCircle} title={t("loadFailed")} />
      ) : (
        <CategoriesEditor key={store + view.dataUpdatedAt} api={api} store={store} view={view.data} manage={manage} onClose={onClose} />
      )}
    </Dialog>
  );
}

function CategoriesEditor({ api, store, view, manage, onClose }) {
  const t = useTranslations("shop.mart");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [rows, setRows] = useState(() => view.categories.map((c) => ({ ...c })));
  const [adding, setAdding] = useState("");
  const [subFor, setSubFor] = useState(null);
  const [sub, setSub] = useState({ nameEn: "", nameAr: "" });
  const refresh = () => queryClient.invalidateQueries({ queryKey: [api.key] });
  const save = useMutation({
    mutationFn: () => api.saveStoreCategories({ store, categories: rows.map((r) => ({ key: r.key, hidden: r.hidden })) }),
    onSuccess: () => {
      toast.success(t("categoriesSaved"));
      refresh();
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const addSub = useMutation({
    mutationFn: (category) => api.createSubcategory({ store, category, nameEn: sub.nameEn.trim(), nameAr: sub.nameAr.trim() }),
    onSuccess: () => {
      toast.success(t("subAdded"));
      setSub({ nameEn: "", nameAr: "" });
      setSubFor(null);
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const removeSub = useMutation({ mutationFn: (id) => api.removeSubcategory(id), onSuccess: refresh, onError: (err) => toast.error(errorMessage(err)) });
  const move = (i, d) =>
    setRows((list) => {
      const next = [...list];
      const [r] = next.splice(i, 1);
      next.splice(i + d, 0, r);
      return next;
    });
  const unchosen = view.cleany.filter((c) => !rows.some((r) => r.key === c.key));
  const dirty = JSON.stringify(rows.map((r) => [r.key, r.hidden])) !== JSON.stringify(view.categories.map((c) => [c.key, c.hidden]));

  return (
    <div className="flex flex-col gap-3">
      {!rows.length && <p className="text-muted text-[13px]">{t("noCategories")}</p>}
      <ul className="flex flex-col gap-2">
        {rows.map((r, i) => (
          <li key={r.key} className={cn("border-line rounded-xl border p-3", r.hidden && "bg-paper/60")}>
            <div className="flex flex-wrap items-center gap-2">
              {manage && (
                <div className="flex flex-col">
                  <button type="button" className="text-muted hover:text-ink disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t("moveUp")}>
                    <ArrowUp className="size-4" aria-hidden />
                  </button>
                  <button type="button" className="text-muted hover:text-ink disabled:opacity-30" disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label={t("moveDown")}>
                    <ArrowDown className="size-4" aria-hidden />
                  </button>
                </div>
              )}
              <p className="text-ink font-medium">{pick(locale, r.nameEn, r.nameAr)}</p>
              <span className="text-muted text-[12px]">{t("productsCount", { count: r.allProducts ?? 0 })}</span>
              {r.cleanyOff && <Badge tone="warning">{t("cleanyOff")}</Badge>}
              {manage && (
                <div className="ms-auto flex items-center gap-3">
                  <label className="text-muted flex items-center gap-2 text-[13px]">
                    <Switch checked={!r.hidden} onChange={(on) => setRows((list) => list.map((x) => (x.key === r.key ? { ...x, hidden: !on } : x)))} label={t("shownInApp")} />
                    {t("shownInApp")}
                  </label>
                  {!(r.allProducts > 0) && (
                    <Button size="sm" variant="ghost" aria-label={t("removeCategory")} onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))}>
                      <X className="size-4" aria-hidden />
                    </Button>
                  )}
                </div>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 ps-6">
              {r.subcategories.map((s) => (
                <span key={s.id} className="bg-paper text-ink inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px]">
                  {pick(locale, s.nameEn, s.nameAr)}
                  <span className="text-muted">({s.products})</span>
                  {manage && (
                    <button type="button" className="text-muted hover:text-danger" aria-label={t("removeSub")} onClick={() => removeSub.mutate(s.id)}>
                      <X className="size-3.5" aria-hidden />
                    </button>
                  )}
                </span>
              ))}
              {manage &&
                (subFor === r.key ? (
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Input aria-label={t("subNameEn")} placeholder={t("subNameEn")} maxLength={60} value={sub.nameEn} onChange={(e) => setSub((x) => ({ ...x, nameEn: e.target.value }))} dir="ltr" className="h-8 w-40" />
                    <Input aria-label={t("subNameAr")} placeholder={t("subNameAr")} maxLength={60} value={sub.nameAr} onChange={(e) => setSub((x) => ({ ...x, nameAr: e.target.value }))} dir="rtl" className="h-8 w-40" />
                    <Button size="sm" disabled={!sub.nameEn.trim() || dirty} loading={addSub.isPending} onClick={() => addSub.mutate(r.key)}>
                      {t("add")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setSubFor(null)}>
                      {tc("cancel")}
                    </Button>
                  </span>
                ) : (
                  <button type="button" disabled={dirty} title={dirty ? t("saveFirst") : undefined} className="text-gold hover:text-ink inline-flex items-center gap-1 text-[12px] font-medium disabled:opacity-40" onClick={() => setSubFor(r.key)}>
                    <Plus className="size-3.5" aria-hidden />
                    {t("addSub")}
                  </button>
                ))}
            </div>
          </li>
        ))}
      </ul>
      {manage && (
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label={t("addCategory")} value={adding} onChange={(e) => setAdding(e.target.value)} className="w-64">
            <option value="">{t("addCategory")}</option>
            {unchosen.map((c) => (
              <option key={c.key} value={c.key}>
                {pick(locale, c.nameEn, c.nameAr)}
              </option>
            ))}
          </Select>
          <Button
            variant="secondary"
            disabled={!adding}
            onClick={() => {
              const c = view.cleany.find((x) => x.key === adding);
              setRows((list) => [...list, { ...c, chosen: true, hidden: false, cleanyOff: false, products: 0, allProducts: 0, subcategories: [] }]);
              setAdding("");
            }}
          >
            <Plus className="size-4" aria-hidden />
            {t("add")}
          </Button>
          <div className="ms-auto flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
              {tc("save")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The product form's subcategory: the shop's subcategories in the chosen category */
export function useStoreSubcategories(api, store) {
  return useQuery({ queryKey: [api.key, "store-categories", store], queryFn: () => api.storeCategories(store), enabled: Boolean(store) });
}
