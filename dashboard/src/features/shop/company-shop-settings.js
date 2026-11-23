"use client";

import { useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { ImagePicker } from "@/components/ui/image-picker";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { companyShopService } from "@/services/company-shop.service";
import { DeliverySettingsForm } from "./delivery-view";
import { StorePicker } from "./mart-dialogs";

// Cleany Mart, step 5 (docs/mart/README.md), a partner shop's company dashboard -> Shop: what the app shows of its shop
// (names, lines, offer, tags, delivery time, smallest order, hours, logo and cover) and its delivery settings, changed
// by its owner or a manager, live at once (the Companies API: shop/profile.ts). And its branches, for the logins kept
// to some of them (Users) and the drivers who deliver from some (Team).

const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);
const KEY = "companyShop";

/** Every one of the company's shops' branches -> { branches: [{ id, nameEn, nameAr, main, store, storeEn, storeAr }], several, isPending } */
export function useCompanyBranches(enabled = true) {
  const stores = useQuery({ queryKey: [KEY, "my-stores"], queryFn: companyShopService.myStores, enabled });
  const list = stores.data ?? [];
  const lists = useQueries({ queries: list.map((s) => ({ queryKey: [KEY, "branches", s.key], queryFn: () => companyShopService.branches(s.key), enabled })) });
  const branches = lists.flatMap((q, i) => (q.data ?? []).map((b) => ({ ...b, store: list[i].key, storeEn: list[i].nameEn, storeAr: list[i].nameAr })));
  return { branches, several: list.length > 1, isPending: enabled && (stores.isPending || lists.some((q) => q.isPending)) };
}

/** Branches to tick (with the shop's name when the company has several) */
export function BranchPicker({ branches, several, value, onChange, disabled = false, label }) {
  const locale = useLocale();
  return (
    <fieldset disabled={disabled} className="flex flex-col gap-1.5" aria-label={label}>
      {branches.map((b) => (
        <label key={b.id} className="text-ink inline-flex cursor-pointer items-center gap-2 text-[13.5px]">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={value.includes(b.id)} onChange={(e) => onChange(e.target.checked ? [...value, b.id] : value.filter((x) => x !== b.id))} />
          {several ? `${pick(locale, b.storeEn, b.storeAr)} · ` : ""}
          {pick(locale, b.nameEn, b.nameAr)}
        </label>
      ))}
    </fieldset>
  );
}

/** The names of these branches ("Al Sadd, Lusail") */
export function useBranchNames() {
  const locale = useLocale();
  return (list) => (list ?? []).map((b) => pick(locale, b.nameEn, b.nameAr)).join(", ");
}

function Loading({ isPending, isError, error, refetch, children }) {
  const tc = useTranslations("common");
  const errorMessage = useCompanyErrorMessage();
  if (isPending)
    return (
      <div className="grid h-48 place-items-center">
        <Spinner label={tc("loading")} />
      </div>
    );
  if (isError) return <StateMessage icon={AlertCircle} title={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />;
  return children;
}

// ---------------------------------------------------------------- the shop's profile

/** Shop -> Shop profile: what the app shows of the shop, and its logo and cover */
export function ShopProfileDialog({ stores, initialStore, onClose }) {
  const t = useTranslations("shop.profile");
  const tc = useTranslations("common");
  const [store, setStore] = useState(initialStore || stores[0]?.key || "");
  const q = useQuery({ queryKey: [KEY, "profile", store], queryFn: () => companyShopService.storeProfile(store), enabled: Boolean(store) });
  return (
    <Dialog open onClose={onClose} title={t("title")} description={t("text")} closeLabel={tc("close")} wide>
      {stores.length > 1 && (
        <div className="mb-4">
          <StorePicker stores={stores} value={store} onChange={setStore} />
        </div>
      )}
      <Loading {...q}>{q.data && <ProfileForm key={store} data={q.data} onDone={onClose} />}</Loading>
    </Dialog>
  );
}

const asList = (text) =>
  text
    .split(/[,،]/)
    .map((x) => x.trim())
    .filter(Boolean);

function ProfileForm({ data, onDone }) {
  const t = useTranslations("shop.profile");
  const tc = useTranslations("common");
  const errorMessage = useCompanyErrorMessage();
  const queryClient = useQueryClient();
  const [v, setV] = useState(() => ({
    nameEn: data.nameEn,
    nameAr: data.nameAr,
    taglineEn: data.taglineEn,
    taglineAr: data.taglineAr,
    promoEn: data.promoEn,
    promoAr: data.promoAr,
    tagsEn: data.tagsEn.join(", "),
    tagsAr: data.tagsAr.join("، "),
    etaMin: data.etaMin == null ? "" : String(data.etaMin),
    etaMax: data.etaMax == null ? "" : String(data.etaMax),
    minOrder: String(data.minOrder),
    opensAt: data.opensAt ?? "",
    closesAt: data.closesAt ?? "",
  }));
  const [logo, setLogo] = useState({});
  const [cover, setCover] = useState({});
  const [error, setError] = useState(null);
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: async () => {
      let fresh = await companyShopService.saveStoreProfile({
        key: data.key,
        nameEn: v.nameEn.trim(),
        nameAr: v.nameAr.trim(),
        taglineEn: v.taglineEn.trim(),
        taglineAr: v.taglineAr.trim(),
        promoEn: v.promoEn.trim(),
        promoAr: v.promoAr.trim(),
        tagsEn: asList(v.tagsEn),
        tagsAr: asList(v.tagsAr),
        etaMin: v.etaMin === "" ? null : Number(v.etaMin),
        etaMax: v.etaMax === "" ? null : Number(v.etaMax),
        minOrder: Number(v.minOrder) || 0,
        opensAt: v.opensAt || null,
        closesAt: v.closesAt || null,
      });
      for (const [purpose, choice, current] of [
        ["logo", logo, data.logo],
        ["cover", cover, data.cover],
      ]) {
        if (choice.file) fresh = await companyShopService.saveStorePicture({ key: data.key, purpose, file: choice.file });
        else if (choice.remove && current) fresh = await companyShopService.saveStorePicture({ key: data.key, purpose, remove: true });
      }
      return fresh;
    },
    onSuccess: (fresh) => {
      queryClient.setQueryData([KEY, "profile", data.key], fresh);
      queryClient.invalidateQueries({ queryKey: [KEY, "my-stores"] });
      toast.success(t("saved"));
      onDone();
    },
    onError: (err) => setError(errorMessage(err)),
  });
  const valid = v.nameEn.trim() && (v.etaMin === "") === (v.etaMax === "") && (v.opensAt === "") === (v.closesAt === "") && asList(v.tagsEn).length <= 8 && asList(v.tagsAr).length <= 8;
  const picture = (p) => (p ? { id: "current", urls: p } : null);
  return (
    <form noValidate onSubmit={(e) => (e.preventDefault(), valid && save.mutate())} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
        <ImagePicker label={t("logo")} hint={t("logoHint")} current={picture(data.logo)} value={logo} onChange={setLogo} aspect="aspect-square" width="w-32" />
        <ImagePicker label={t("cover")} hint={t("coverHint")} current={picture(data.cover)} value={cover} onChange={setCover} aspect="aspect-[3/1]" width="w-full" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("nameEn")} htmlFor="sp-name-en">
          <Input id="sp-name-en" dir="ltr" maxLength={80} value={v.nameEn} onChange={set("nameEn")} />
        </Field>
        <Field label={t("nameAr")} htmlFor="sp-name-ar">
          <Input id="sp-name-ar" dir="rtl" maxLength={80} value={v.nameAr} onChange={set("nameAr")} />
        </Field>
        <Field label={t("taglineEn")} htmlFor="sp-tag-en">
          <Input id="sp-tag-en" dir="ltr" maxLength={120} value={v.taglineEn} onChange={set("taglineEn")} />
        </Field>
        <Field label={t("taglineAr")} htmlFor="sp-tag-ar">
          <Input id="sp-tag-ar" dir="rtl" maxLength={120} value={v.taglineAr} onChange={set("taglineAr")} />
        </Field>
        <Field label={t("promoEn")} htmlFor="sp-promo-en" hint={t("promoHint")}>
          <Input id="sp-promo-en" dir="ltr" maxLength={40} value={v.promoEn} onChange={set("promoEn")} />
        </Field>
        <Field label={t("promoAr")} htmlFor="sp-promo-ar">
          <Input id="sp-promo-ar" dir="rtl" maxLength={40} value={v.promoAr} onChange={set("promoAr")} />
        </Field>
        <Field label={t("tagsEn")} htmlFor="sp-tags-en" hint={t("tagsHint")}>
          <Input id="sp-tags-en" dir="ltr" value={v.tagsEn} onChange={set("tagsEn")} />
        </Field>
        <Field label={t("tagsAr")} htmlFor="sp-tags-ar">
          <Input id="sp-tags-ar" dir="rtl" value={v.tagsAr} onChange={set("tagsAr")} />
        </Field>
        <Field label={t("eta")} htmlFor="sp-eta-min" hint={t("etaHint")}>
          <div className="flex items-center gap-2">
            <Input id="sp-eta-min" type="number" min="0" max="1440" inputMode="numeric" aria-label={t("etaMin")} value={v.etaMin} onChange={set("etaMin")} />
            <span className="text-muted">–</span>
            <Input type="number" min="0" max="1440" inputMode="numeric" aria-label={t("etaMax")} value={v.etaMax} onChange={set("etaMax")} />
          </div>
        </Field>
        <Field label={t("minOrder")} htmlFor="sp-min">
          <Input id="sp-min" type="number" min="0" step="1" inputMode="decimal" value={v.minOrder} onChange={set("minOrder")} />
        </Field>
        <Field label={t("hours")} htmlFor="sp-opens" hint={t("hoursHint")} className="sm:col-span-2">
          <div className="flex items-center gap-2">
            <Input id="sp-opens" type="time" aria-label={t("opensAt")} value={v.opensAt} onChange={set("opensAt")} className="w-36" />
            <span className="text-muted">–</span>
            <Input type="time" aria-label={t("closesAt")} value={v.closesAt} onChange={set("closesAt")} className="w-36" />
          </div>
        </Field>
      </div>
      <p className="text-muted text-[12.5px]">{t("fee", { pct: data.commissionPct })}</p>
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onDone}>
          {tc("cancel")}
        </Button>
        <Button type="submit" disabled={!valid} loading={save.isPending}>
          {tc("save")}
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- its delivery settings

/** Shop -> Delivery: the fee, free delivery, delivering now, the windows and the days without delivery */
export function CompanyDeliveryDialog({ stores, initialStore, onClose }) {
  const t = useTranslations("shop.delivery");
  const tc = useTranslations("common");
  const errorMessage = useCompanyErrorMessage();
  const queryClient = useQueryClient();
  const [store, setStore] = useState(initialStore || stores[0]?.key || "");
  const q = useQuery({ queryKey: [KEY, "settings", store], queryFn: () => companyShopService.settings(store), enabled: Boolean(store) });
  const save = useMutation({
    mutationFn: (body) => companyShopService.saveSettings({ store, ...body }),
    onSuccess: (fresh) => {
      queryClient.setQueryData([KEY, "settings", store], fresh);
      toast.success(t("saved"));
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <Dialog open onClose={onClose} title={t("companyTitle")} description={t("companyText")} closeLabel={tc("close")} wide="xl">
      {stores.length > 1 && (
        <div className="mb-4">
          <StorePicker stores={stores} value={store} onChange={setStore} />
        </div>
      )}
      <Loading {...q}>
        {q.data && (
          <div className="flex flex-col gap-4">
            <DeliverySettingsForm key={store} data={q.data} manage onSave={(body) => save.mutate(body)} saving={save.isPending} onCancel={onClose} />
          </div>
        )}
      </Loading>
    </Dialog>
  );
}
