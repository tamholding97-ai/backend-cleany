"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, ArrowDown, ArrowUp, EyeOff, Pencil, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { CLEANY_STORE } from "@cleany/rules/shop";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { ImagePicker } from "@/components/ui/image-picker";
import { controlClass, Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Switch } from "@/components/ui/switch";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { StorePicker } from "./mart-dialogs";

// Cleany Mart, step 3 (docs/mart/README.md): each shop's own categories, shared by the main dashboard (Cleany Shop:
// any shop, through the Dashboard API; Cleany's team keeps Cleany's own shop's and can hide a partner shop's category
// from the app with a note) and a partner's company dashboard (Shop: its own shops, through the Companies API). A shop
// adds its categories, names them in English and Arabic, gives each an icon, colour and photo for the app's tile, puts
// them in order and switches them on or off (off: it and its products leave the app), with subcategories under them.
//
// `api`: { key, categories(store), createCategory(body), saveCategory({ id, ...body }), removeCategory(id),
//   orderCategories({ store, ids }), saveCategoryPhoto({ id, current, choice }), moderateCategory?({ id, action, note }),
//   createSubcategory(body), removeSubcategory(id) }

const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);
const TINT = /^#[0-9a-f]{6}$/i;

/** A shop's categories (the product form's category and subcategory, the list's filter) */
export function useShopCategories(api, store) {
  return useQuery({ queryKey: [api.key, "categories", store], queryFn: () => api.categories(store), enabled: Boolean(store) });
}

/** The app's tile: the photo, or the colour with the first letter */
function Tile({ c, locale }) {
  return (
    <div className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg text-[15px] font-semibold text-white" style={{ backgroundColor: TINT.test(c.tint ?? "") ? c.tint : "#80612f" }} aria-hidden>
      {c.photo?.urls?.small ? (
        // eslint-disable-next-line @next/next/no-img-element -- a stored WebP picture
        <img src={c.photo.urls.small} alt="" className="h-full w-full object-cover" />
      ) : (
        pick(locale, c.nameEn, c.nameAr).slice(0, 1).toUpperCase()
      )}
    </div>
  );
}

export function CategoriesDialog({ api, stores, initialStore, manage = true, admin = false, onClose }) {
  const t = useTranslations("shop.mart");
  const tc = useTranslations("common");
  const [store, setStore] = useState(initialStore ?? stores?.[0]?.key ?? "");
  const list = useShopCategories(api, store);
  return (
    <Dialog open onClose={onClose} title={t("categories")} description={t("categoriesText")} closeLabel={tc("close")} wide>
      <div className="mb-3">
        <StorePicker stores={stores} value={store} onChange={setStore} />
      </div>
      {list.isPending ? (
        <div className="grid h-40 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : list.isError ? (
        <StateMessage icon={AlertCircle} title={t("loadFailed")} />
      ) : (
        <CategoriesList key={store} api={api} store={store} categories={list.data} manage={manage} moderate={admin && store !== CLEANY_STORE && Boolean(api.moderateCategory)} />
      )}
      <div className="mt-4 flex justify-end">
        <Button variant="secondary" onClick={onClose}>
          {tc("close")}
        </Button>
      </div>
    </Dialog>
  );
}

function CategoriesList({ api, store, categories, manage, moderate }) {
  const t = useTranslations("shop.mart");
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [confirm, confirmDialog] = useConfirm();
  const [editing, setEditing] = useState(null);
  const [fresh, setFresh] = useState({ nameEn: "", nameAr: "" });
  const refresh = () => queryClient.invalidateQueries({ queryKey: [api.key] });
  const failed = (err) => toast.error(errorMessage(err));
  const add = useMutation({
    mutationFn: () => api.createCategory({ store, nameEn: fresh.nameEn.trim(), nameAr: fresh.nameAr.trim() }),
    onSuccess: (c) => {
      toast.success(t("categoryAdded"));
      setFresh({ nameEn: "", nameAr: "" });
      setEditing(c.id);
      refresh();
    },
    onError: failed,
  });
  const order = useMutation({ mutationFn: (ids) => api.orderCategories({ store, ids }), onSuccess: refresh, onError: failed });
  const toggle = useMutation({ mutationFn: ({ id, active }) => api.saveCategory({ id, active }), onSuccess: refresh, onError: failed });
  const remove = useMutation({
    mutationFn: (id) => api.removeCategory(id),
    onSuccess: () => {
      toast.success(t("categoryRemoved"));
      refresh();
    },
    onError: failed,
  });
  const move = (i, d) => {
    const ids = categories.map((c) => c.id);
    const [id] = ids.splice(i, 1);
    ids.splice(i + d, 0, id);
    order.mutate(ids);
  };

  return (
    <div className="flex flex-col gap-3">
      {!categories.length && <p className="text-muted text-[13px]">{t("noCategories")}</p>}
      <ul className="flex flex-col gap-2">
        {categories.map((c, i) => (
          <li key={c.id} className={cn("border-line rounded-xl border p-3", (!c.active || c.cleanyHidden) && "bg-paper/60")}>
            {editing === c.id ? (
              <CategoryForm api={api} c={c} onDone={() => (setEditing(null), refresh())} />
            ) : (
              <CategoryRow
                api={api}
                c={c}
                manage={manage}
                moderate={moderate}
                first={i === 0}
                last={i === categories.length - 1}
                busy={order.isPending}
                onMove={(d) => move(i, d)}
                onToggle={(active) => toggle.mutate({ id: c.id, active })}
                onEdit={() => setEditing(c.id)}
                onRemove={async () => {
                  if (await confirm({ title: t("removeCategory"), description: t("removeCategoryText", { name: c.nameEn }), confirmLabel: t("delete") })) remove.mutate(c.id);
                }}
                onChanged={refresh}
              />
            )}
          </li>
        ))}
      </ul>
      {manage && (
        <form
          noValidate
          className="border-line flex flex-wrap items-end gap-2 rounded-xl border border-dashed p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (fresh.nameEn.trim()) add.mutate();
          }}
        >
          <Field label={t("newCategory")} htmlFor="mc-new-en" className="min-w-52 flex-1">
            <Input id="mc-new-en" maxLength={60} value={fresh.nameEn} onChange={(e) => setFresh((x) => ({ ...x, nameEn: e.target.value }))} dir="ltr" placeholder="Floor Care" />
          </Field>
          <Field label={t("nameAr")} htmlFor="mc-new-ar" className="min-w-48 flex-1">
            <Input id="mc-new-ar" maxLength={60} value={fresh.nameAr} onChange={(e) => setFresh((x) => ({ ...x, nameAr: e.target.value }))} dir="rtl" placeholder="العناية بالأرضيات" />
          </Field>
          <Button type="submit" variant="secondary" disabled={!fresh.nameEn.trim()} loading={add.isPending}>
            <Plus className="size-4" aria-hidden />
            {t("addCategory")}
          </Button>
        </form>
      )}
      {confirmDialog}
    </div>
  );
}

function CategoryRow({ api, c, manage, moderate, first, last, busy, onMove, onToggle, onEdit, onRemove, onChanged }) {
  const t = useTranslations("shop.mart");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const [subOpen, setSubOpen] = useState(false);
  const [sub, setSub] = useState({ nameEn: "", nameAr: "" });
  const [hiding, setHiding] = useState(false);
  const [note, setNote] = useState("");
  const failed = (err) => toast.error(errorMessage(err));
  const addSub = useMutation({
    mutationFn: () => api.createSubcategory({ store: c.store, category: c.key, nameEn: sub.nameEn.trim(), nameAr: sub.nameAr.trim() }),
    onSuccess: () => {
      toast.success(t("subAdded"));
      setSub({ nameEn: "", nameAr: "" });
      setSubOpen(false);
      onChanged();
    },
    onError: failed,
  });
  const removeSub = useMutation({ mutationFn: (id) => api.removeSubcategory(id), onSuccess: onChanged, onError: failed });
  const review = useMutation({
    mutationFn: (action) => api.moderateCategory({ id: c.id, action, note: action === "hide" ? note.trim() : "" }),
    onSuccess: (_, action) => {
      toast.success(t(action === "hide" ? "categoryHidden" : "categoryShown"));
      setHiding(false);
      setNote("");
      onChanged();
    },
    onError: failed,
  });

  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5">
        {manage && (
          <div className="flex flex-col">
            <button type="button" className="text-muted hover:text-ink disabled:opacity-30" disabled={first || busy} onClick={() => onMove(-1)} aria-label={t("moveUp")}>
              <ArrowUp className="size-4" aria-hidden />
            </button>
            <button type="button" className="text-muted hover:text-ink disabled:opacity-30" disabled={last || busy} onClick={() => onMove(1)} aria-label={t("moveDown")}>
              <ArrowDown className="size-4" aria-hidden />
            </button>
          </div>
        )}
        <Tile c={c} locale={locale} />
        <div className="min-w-0">
          <p className="text-ink flex flex-wrap items-center gap-1.5 font-medium">
            {pick(locale, c.nameEn, c.nameAr)}
            {!c.active && <Badge tone="neutral">{t("off")}</Badge>}
            {c.cleanyHidden && <Badge tone="warning">{t("hiddenByCleany")}</Badge>}
          </p>
          <p className="text-muted text-[12px]">
            {t("productsCount", { count: c.allProducts ?? 0 })} · <span dir="ltr">{c.key}</span>
          </p>
        </div>
        <div className="ms-auto flex items-center gap-1.5">
          {manage && (
            <label className="text-muted me-1 flex items-center gap-2 text-[13px]">
              <Switch checked={c.active} onChange={onToggle} label={t("inApp")} />
              {t("inApp")}
            </label>
          )}
          {moderate && (
            <Button size="sm" variant="ghost" onClick={() => (c.cleanyHidden ? review.mutate("show") : setHiding((x) => !x))} loading={review.isPending} aria-label={t(c.cleanyHidden ? "showCategory" : "hideCategory")} tooltip={t(c.cleanyHidden ? "showCategory" : "hideCategory")}>
              <ShieldCheck className={cn("size-4", c.cleanyHidden && "text-warning")} aria-hidden />
            </Button>
          )}
          {manage && (
            <Button size="sm" variant="ghost" onClick={onEdit} aria-label={t("editCategoryNamed", { name: c.nameEn })} tooltip={t("editCategory")}>
              <Pencil className="size-4" aria-hidden />
            </Button>
          )}
          {manage && !(c.allProducts > 0) && (
            <Button size="sm" variant="ghost" className="text-danger" onClick={onRemove} aria-label={t("removeCategoryNamed", { name: c.nameEn })} tooltip={t("removeCategory")}>
              <Trash2 className="size-4" aria-hidden />
            </Button>
          )}
        </div>
      </div>
      {c.cleanyHidden && (
        <p className="text-warning mt-2 flex items-start gap-1.5 text-[12px]">
          <EyeOff className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {c.hiddenNote ? t("hiddenNoteIs", { note: c.hiddenNote }) : t("hiddenByCleanyText")}
        </p>
      )}
      {hiding && (
        <div className="border-line mt-2 flex flex-wrap items-end gap-2 rounded-lg border p-2.5">
          <Field label={t("hideNote")} htmlFor={`mc-note-${c.id}`} hint={t("hideNoteHint")} className="min-w-64 flex-1">
            <textarea id={`mc-note-${c.id}`} rows={2} maxLength={500} className={cn(controlClass, "h-auto min-h-14 py-2")} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <Button size="sm" variant="secondary" onClick={() => setHiding(false)}>
            {tc("cancel")}
          </Button>
          <Button size="sm" loading={review.isPending} onClick={() => review.mutate("hide")}>
            {t("hideCategory")}
          </Button>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 ps-6">
        {c.subcategories.map((s) => (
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
          (subOpen ? (
            <span className="flex flex-wrap items-center gap-1.5">
              <Input aria-label={t("subNameEn")} placeholder={t("subNameEn")} maxLength={60} value={sub.nameEn} onChange={(e) => setSub((x) => ({ ...x, nameEn: e.target.value }))} dir="ltr" className="h-8 w-40" />
              <Input aria-label={t("subNameAr")} placeholder={t("subNameAr")} maxLength={60} value={sub.nameAr} onChange={(e) => setSub((x) => ({ ...x, nameAr: e.target.value }))} dir="rtl" className="h-8 w-40" />
              <Button size="sm" disabled={!sub.nameEn.trim()} loading={addSub.isPending} onClick={() => addSub.mutate()}>
                {t("add")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSubOpen(false)}>
                {tc("cancel")}
              </Button>
            </span>
          ) : (
            <button type="button" className="text-gold hover:text-ink inline-flex items-center gap-1 text-[12px] font-medium" onClick={() => setSubOpen(true)}>
              <Plus className="size-3.5" aria-hidden />
              {t("addSub")}
            </button>
          ))}
      </div>
    </>
  );
}

/** A category's names, descriptions and the app's tile (its photo, icon and colour) */
function CategoryForm({ api, c, onDone }) {
  const t = useTranslations("shop.mart");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const [v, setV] = useState({ nameEn: c.nameEn, nameAr: c.nameAr ?? "", descEn: c.descEn ?? "", descAr: c.descAr ?? "", icon: c.icon ?? "bag", tint: c.tint ?? "#80612f" });
  const [photo, setPhoto] = useState({});
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: async () => {
      await api.saveCategory({ id: c.id, nameEn: v.nameEn.trim(), nameAr: v.nameAr.trim(), descEn: v.descEn.trim(), descAr: v.descAr.trim(), icon: v.icon.trim().toLowerCase(), tint: v.tint.toLowerCase() });
      await api.saveCategoryPhoto({ id: c.id, current: c.photo ?? null, choice: photo });
    },
    onSuccess: () => {
      toast.success(t("categorySaved"));
      onDone();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const ready = v.nameEn.trim() && TINT.test(v.tint) && /^[a-z][a-z0-9-]{0,39}$/.test(v.icon.trim().toLowerCase());
  return (
    <form noValidate className="grid gap-3" onSubmit={(e) => (e.preventDefault(), ready && save.mutate())}>
      <div className="grid gap-3 md:grid-cols-[10rem_minmax(0,1fr)]">
        <ImagePicker label={t("categoryPhoto")} hint={t("categoryPhotoHint")} current={c.photo ?? null} value={photo} onChange={setPhoto} aspect="aspect-[4/3]" width="w-40" />
        <div className="grid content-start gap-3 sm:grid-cols-2">
          <Field label={t("nameEn")} htmlFor={`mc-en-${c.id}`}>
            <Input id={`mc-en-${c.id}`} maxLength={60} value={v.nameEn} onChange={set("nameEn")} dir="ltr" />
          </Field>
          <Field label={t("nameAr")} htmlFor={`mc-ar-${c.id}`}>
            <Input id={`mc-ar-${c.id}`} maxLength={60} value={v.nameAr} onChange={set("nameAr")} dir="rtl" />
          </Field>
          <Field label={t("descEn")} htmlFor={`mc-den-${c.id}`}>
            <Input id={`mc-den-${c.id}`} maxLength={300} value={v.descEn} onChange={set("descEn")} dir="ltr" />
          </Field>
          <Field label={t("descAr")} htmlFor={`mc-dar-${c.id}`}>
            <Input id={`mc-dar-${c.id}`} maxLength={300} value={v.descAr} onChange={set("descAr")} dir="rtl" />
          </Field>
          <Field label={t("categoryIcon")} htmlFor={`mc-icon-${c.id}`} hint={t("categoryIconHint")}>
            <Input id={`mc-icon-${c.id}`} maxLength={40} value={v.icon} onChange={set("icon")} dir="ltr" />
          </Field>
          <Field label={t("categoryTint")} htmlFor={`mc-tint-${c.id}`}>
            <div className="flex items-center gap-2">
              <input type="color" aria-label={t("categoryTint")} value={TINT.test(v.tint) ? v.tint : "#80612f"} onChange={set("tint")} className="border-line h-10 w-12 shrink-0 cursor-pointer rounded-lg border bg-transparent p-1" />
              <Input id={`mc-tint-${c.id}`} className="font-mono" maxLength={7} value={v.tint} onChange={set("tint")} dir="ltr" />
            </div>
          </Field>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onDone}>
          {tc("cancel")}
        </Button>
        <Button type="submit" disabled={!ready} loading={save.isPending}>
          {tc("save")}
        </Button>
      </div>
    </form>
  );
}
