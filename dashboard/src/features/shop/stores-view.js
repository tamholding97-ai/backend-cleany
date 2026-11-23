"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, FolderTree, MapPin, Pencil, Plus, Store, Trash2, Truck } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { ImagePicker } from "@/components/ui/image-picker";
import { Input, Select } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Switch } from "@/components/ui/switch";
import { Table, Td, Th } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { savePicture } from "@/services/attachments.service";
import { shopService } from "@/services/shop.service";
import { CategoriesDialog } from "./mart-categories";
import { BranchesDialog, STATUS_TONE, StoreStatusDialog } from "./mart-dialogs";
import { branchBody, companyBody, companyErrors, EMPTY_BRANCH, EMPTY_COMPANY, FirstBranchFields, NEW_COMPANY, NewCompanyFields, uploadDocuments } from "./new-shop-company";

// Cleany Shop -> Shops (C170): the shops in the app's Shop tab, in the order shown. Cleany's own shop and partner
// shops such as Lulu, each run by one partner company: it accepts the shop's orders and delivers them with its own
// team in the Team app, and Cleany's fee (a share of the products) comes from its wallet when it accepts one.
// Cleany Mart (step 1): each shop's status is Cleany's to set (setup -> active once it's ready -> suspended or closed,
// with a reason its company sees), and its branches (mart-dialogs.js) and own categories (mart-categories.js: step 3,
// each shop's own; Cleany's team can hide a partner shop's category from the app) are kept here too.
// Mart step 6: Add shop can add its company too (the super admin: shop.add; new-shop-company.js), and its first branch.

/** The Dashboard API's Mart calls, for the shared dialogs */
const martApi = { key: "shop", ...shopService };

const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);
const tagsText = (list) => (list ?? []).join(", ");
const tagsList = (text) =>
  text
    .split(/[,،]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 8);

export function StoresView() {
  const t = useTranslations("shop.stores");
  const tm = useTranslations("shop.mart");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const manage = can("shop.manage");
  const [editing, setEditing] = useState(null);
  const [statusFor, setStatusFor] = useState(null);
  const [branchesFor, setBranchesFor] = useState(null);
  const [categoriesFor, setCategoriesFor] = useState(null);
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: ["shop", "stores"], queryFn: shopService.stores });
  const money = (n) => format.number(n, { style: "currency", currency: "QAR" });

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          manage && (
            <Button onClick={() => setEditing("new")}>
              <Plus className="size-4" aria-hidden />
              {t("add")}
            </Button>
          )
        }
      />
      <Panel>
        {isPending ? (
          <div className="grid h-64 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : (
          <Table dense>
            <thead>
              <tr>
                <Th>{t("shop")}</Th>
                <Th>{t("runBy")}</Th>
                <Th>{t("hours")}</Th>
                <Th className="text-end">{t("fee")}</Th>
                <Th className="text-end">{t("minOrder")}</Th>
                <Th className="text-end">{t("products")}</Th>
                <Th className="text-end">{t("openOrders")}</Th>
                <Th>{t("status")}</Th>
                <Th>
                  <span className="sr-only">{tc("actions")}</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {data.map((s) => (
                <tr key={s.key} className={cn(!s.live && "opacity-70")}>
                  <Td>
                    <div className="flex items-center gap-3">
                      <div className="bg-paper grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg">
                        {/* eslint-disable-next-line @next/next/no-img-element -- a stored WebP picture */}
                        {s.logo?.urls?.small ? <img src={s.logo.urls.small} alt="" className="h-full w-full object-cover" /> : <Store className="text-muted size-4" aria-hidden />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-ink font-medium">{pick(locale, s.nameEn, s.nameAr)}</p>
                        <p className="text-muted font-mono text-[12px]" dir="ltr">
                          {s.key}
                        </p>
                      </div>
                    </div>
                  </Td>
                  <Td className="text-muted">{s.cleany ? t("cleanyTeam") : s.company ? pick(locale, s.company.nameEn, s.company.nameAr) : "—"}</Td>
                  <Td className="text-muted tabular-nums">{s.opensAt ? `${s.opensAt}–${s.closesAt}` : t("allDay")}</Td>
                  <Td className="text-end tabular-nums">{s.cleany ? "—" : `${format.number(s.commissionPct)}%`}</Td>
                  <Td className="text-end tabular-nums">{s.minOrder > 0 ? money(s.minOrder) : "—"}</Td>
                  <Td className="text-end tabular-nums">{s.products}</Td>
                  <Td className="text-end tabular-nums">{s.openOrders}</Td>
                  <Td>
                    <button type="button" disabled={!manage} onClick={() => setStatusFor(s)} className="flex flex-col items-start gap-1 text-start disabled:cursor-default" aria-label={tm("changeStatus")}>
                      <Badge tone={STATUS_TONE[s.status] ?? "neutral"} dot>
                        {tm(`status.${s.status}`)}
                      </Badge>
                      <span className="text-muted text-[12px]">
                        {s.status === "setup" ? (s.readiness?.ready ? tm("readyToGo") : tm("missingCount", { n: s.readiness?.missing?.length ?? 0 })) : s.live ? (s.openNow ? t("openNow") : t("closedNow")) : s.status === "active" ? tm("companyOff") : tm("outOfApp")}
                      </span>
                    </button>
                  </Td>
                  <Td>
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" variant="secondary" onClick={() => setBranchesFor(s)} aria-label={tm("branchesOf", { name: s.nameEn })} title={tm("branches")}>
                        <MapPin className="size-4" aria-hidden />
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setCategoriesFor(s)} aria-label={tm("categoriesOf", { name: s.nameEn })} title={tm("categories")}>
                        <FolderTree className="size-4" aria-hidden />
                      </Button>
                      <Link href={`/shop/delivery?store=${s.key}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                        <Truck className="size-4" aria-hidden />
                        {t("delivery")}
                      </Link>
                      {manage && (
                        <Button size="sm" variant="ghost" onClick={() => setEditing(s)} aria-label={t("editNamed", { name: s.nameEn })}>
                          <Pencil className="size-4" aria-hidden />
                        </Button>
                      )}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
      {editing && <StoreDialog item={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {statusFor && <StoreStatusDialog store={statusFor} save={shopService.setStoreStatus} onClose={() => setStatusFor(null)} />}
      {branchesFor && <BranchesDialog api={martApi} initialStore={branchesFor.key} manage={manage} onClose={() => setBranchesFor(null)} />}
      {categoriesFor && <CategoriesDialog api={martApi} initialStore={categoriesFor.key} manage={manage} admin onClose={() => setCategoriesFor(null)} />}
    </>
  );
}

function StoreDialog({ item, onClose }) {
  const t = useTranslations("shop.stores");
  const tm = useTranslations("shop.mart");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [confirm, confirmDialog] = useConfirm();
  const { can } = useAuth();
  const tn = useTranslations("shop.stores.newCompany");
  const cleany = item?.cleany ?? false;
  const companies = useQuery({ queryKey: ["shop", "store-companies"], queryFn: shopService.storeCompanies, enabled: !cleany });
  const [v, setV] = useState(() => ({
    key: item?.key ?? "",
    companyId: item?.company?.id ?? "",
    nameEn: item?.nameEn ?? "",
    nameAr: item?.nameAr ?? "",
    taglineEn: item?.taglineEn ?? "",
    taglineAr: item?.taglineAr ?? "",
    promoEn: item?.promoEn ?? "",
    promoAr: item?.promoAr ?? "",
    tagsEn: tagsText(item?.tagsEn),
    tagsAr: tagsText(item?.tagsAr),
    etaMin: item?.etaMin == null ? "" : String(item.etaMin),
    etaMax: item?.etaMax == null ? "" : String(item.etaMax),
    minOrder: item ? String(item.minOrder) : "0",
    commissionPct: item ? String(item.commissionPct) : "",
    allDay: item ? !item.opensAt : true,
    opensAt: item?.opensAt ?? "08:00",
    closesAt: item?.closesAt ?? "22:00",
    sortOrder: String(item?.sortOrder ?? 10),
    reviewProducts: item?.reviewProducts ?? false,
    bigBrand: item?.bigBrand ?? false,
  }));
  const [logo, setLogo] = useState({});
  const [cover, setCover] = useState({});
  const [company, setCompany] = useState(EMPTY_COMPANY);
  const [files, setFiles] = useState({});
  const [branch, setBranch] = useState(EMPTY_BRANCH);
  const [errors, setErrors] = useState({});
  const mayAddCompany = !item && can("shop.add");
  const newCompany = !item && !cleany && v.companyId === NEW_COMPANY;
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const done = (message) => {
    toast.success(message);
    queryClient.invalidateQueries({ queryKey: ["shop"] });
    onClose();
  };
  const save = useMutation({
    mutationFn: async () => {
      const num = (x) => (x.trim() === "" ? null : Number(x));
      const body = {
        nameEn: v.nameEn.trim(),
        nameAr: v.nameAr.trim(),
        taglineEn: v.taglineEn.trim(),
        taglineAr: v.taglineAr.trim(),
        promoEn: v.promoEn.trim(),
        promoAr: v.promoAr.trim(),
        tagsEn: tagsList(v.tagsEn),
        tagsAr: tagsList(v.tagsAr),
        etaMin: num(v.etaMin),
        etaMax: num(v.etaMax),
        minOrder: Number(v.minOrder) || 0,
        opensAt: v.allDay ? null : v.opensAt,
        closesAt: v.allDay ? null : v.closesAt,
        sortOrder: Number(v.sortOrder) || 0,
        reviewProducts: v.reviewProducts,
        bigBrand: v.bigBrand,
        ...(cleany
          ? {}
          : { ...(newCompany ? { company: companyBody(company) } : { companyId: v.companyId }), ...(v.commissionPct.trim() === "" ? {} : { commissionPct: Number(v.commissionPct) }) }),
      };
      const first = item || cleany ? undefined : branchBody(branch);
      const saved = item
        ? await shopService.saveStore({ key: item.key, ...body })
        : await shopService.createStore({ key: v.key.trim().toLowerCase(), ...body, ...(first ? { branch: first } : {}) });
      await savePicture({ ownerType: "shop_store", ownerId: saved.uuid, purpose: "logo", current: item?.logo ?? null, choice: logo });
      await savePicture({ ownerType: "shop_store", ownerId: saved.uuid, purpose: "cover", current: item?.cover ?? null, choice: cover });
      // The new company's documents, once it exists (the shop stays added when one fails: add it from the company's page)
      const failed = newCompany && saved.company ? await uploadDocuments(saved.company.id, files) : [];
      return { saved, failed };
    },
    onSuccess: ({ failed }) => {
      if (failed.length) toast.error(tn("documentsFailed", { message: errorMessage(failed[0].error) }));
      done(newCompany ? tn("added") : t(item ? "saved" : "added"));
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const submit = () => {
    if (newCompany) {
      const e = companyErrors(company, tn, files);
      setErrors(e);
      if (Object.keys(e).length) return;
    }
    save.mutate();
  };
  const remove = useMutation({ mutationFn: () => shopService.removeStore(item.key), onSuccess: () => done(t("deleted")), onError: (err) => toast.error(errorMessage(err)) });
  const ready = v.nameEn.trim() && (cleany || v.companyId) && (item || /^[a-z][a-z0-9-]{1,39}$/.test(v.key.trim().toLowerCase()));
  const companyLocked = Boolean(item && item.orders > 0);

  return (
    <Dialog open onClose={onClose} title={item ? t("editTitle") : t("addTitle")} closeLabel={tc("close")} wide>
      <form noValidate className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), ready && submit())}>
        <div className="grid gap-4 md:grid-cols-[auto_minmax(0,1fr)]">
          <ImagePicker label={t("logo")} hint={t("logoHint")} current={item?.logo ?? null} value={logo} onChange={setLogo} aspect="aspect-square" width="w-32" />
          <ImagePicker label={t("cover")} hint={t("coverHint")} current={item?.cover ?? null} value={cover} onChange={setCover} aspect="aspect-[3/1]" width="w-full" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("key")} htmlFor="st-key" hint={item ? t("keyFixed") : t("keyHint")}>
            <Input id="st-key" maxLength={40} value={v.key} onChange={set("key")} dir="ltr" disabled={Boolean(item)} placeholder="lulu" />
          </Field>
          <Field label={t("runBy")} htmlFor="st-co" hint={cleany ? t("cleanyRunBy") : companyLocked ? t("companyLocked") : t("runByHint")}>
            {cleany ? (
              <Input id="st-co" value={t("cleanyTeam")} disabled />
            ) : (
              <Select id="st-co" value={v.companyId} onChange={set("companyId")} disabled={companyLocked}>
                <option value="">{t("chooseCompany")}</option>
                {mayAddCompany && <option value={NEW_COMPANY}>{tn("option")}</option>}
                {(companies.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {pick(locale, c.nameEn, c.nameAr)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("nameEn")} htmlFor="st-nen">
            <Input id="st-nen" maxLength={80} value={v.nameEn} onChange={set("nameEn")} dir="ltr" />
          </Field>
          <Field label={t("nameAr")} htmlFor="st-nar">
            <Input id="st-nar" maxLength={80} value={v.nameAr} onChange={set("nameAr")} dir="rtl" />
          </Field>
          <Field label={t("taglineEn")} htmlFor="st-ten">
            <Input id="st-ten" maxLength={120} value={v.taglineEn} onChange={set("taglineEn")} dir="ltr" />
          </Field>
          <Field label={t("taglineAr")} htmlFor="st-tar">
            <Input id="st-tar" maxLength={120} value={v.taglineAr} onChange={set("taglineAr")} dir="rtl" />
          </Field>
          <Field label={t("tagsEn")} htmlFor="st-gen" hint={t("tagsHint")}>
            <Input id="st-gen" value={v.tagsEn} onChange={set("tagsEn")} dir="ltr" placeholder="Cleaning, Tools" />
          </Field>
          <Field label={t("tagsAr")} htmlFor="st-gar">
            <Input id="st-gar" value={v.tagsAr} onChange={set("tagsAr")} dir="rtl" />
          </Field>
          <Field label={t("promoEn")} htmlFor="st-pen" hint={t("promoHint")}>
            <Input id="st-pen" maxLength={40} value={v.promoEn} onChange={set("promoEn")} dir="ltr" />
          </Field>
          <Field label={t("promoAr")} htmlFor="st-par">
            <Input id="st-par" maxLength={40} value={v.promoAr} onChange={set("promoAr")} dir="rtl" />
          </Field>
        </div>
        {newCompany && <NewCompanyFields value={company} onChange={setCompany} errors={errors} files={files} onFiles={setFiles} />}
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label={t("etaMin")} htmlFor="st-emin" hint={t("etaHint")}>
            <Input id="st-emin" type="number" min="0" max="1440" inputMode="numeric" value={v.etaMin} onChange={set("etaMin")} />
          </Field>
          <Field label={t("etaMax")} htmlFor="st-emax">
            <Input id="st-emax" type="number" min="0" max="1440" inputMode="numeric" value={v.etaMax} onChange={set("etaMax")} />
          </Field>
          <Field label={t("minOrderQar")} htmlFor="st-min" hint={t("minOrderHint")}>
            <Input id="st-min" type="number" min="0" step="1" inputMode="decimal" value={v.minOrder} onChange={set("minOrder")} />
          </Field>
          {!cleany && (
            <Field label={t("feePct")} htmlFor="st-fee" hint={t("feeHint")}>
              <Input id="st-fee" type="number" min="0" max="100" step="0.5" inputMode="decimal" value={v.commissionPct} onChange={set("commissionPct")} />
            </Field>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <div className="text-ink flex h-9 items-center gap-2 text-[13px]">
            <Switch checked={v.allDay} onChange={(on) => setV((x) => ({ ...x, allDay: on }))} label={t("allDay")} />
            {t("allDay")}
          </div>
          {!v.allDay && (
            <>
              <Field label={t("opensAt")} htmlFor="st-open">
                <Input id="st-open" type="time" value={v.opensAt} onChange={set("opensAt")} className="w-32" />
              </Field>
              <Field label={t("closesAt")} htmlFor="st-close">
                <Input id="st-close" type="time" value={v.closesAt} onChange={set("closesAt")} className="w-32" />
              </Field>
            </>
          )}
          <Field label={t("sortOrder")} htmlFor="st-sort" hint={t("sortHint")}>
            <Input id="st-sort" type="number" min="0" step="1" inputMode="numeric" value={v.sortOrder} onChange={set("sortOrder")} className="w-28" />
          </Field>
        </div>
        {!cleany && (
          <div className="text-ink flex items-start gap-2 text-[13px]">
            <Switch checked={v.reviewProducts} onChange={(on) => setV((x) => ({ ...x, reviewProducts: on }))} label={tm("reviewProducts")} />
            <span>
              {tm("reviewProducts")}
              <span className="text-muted block text-[12px]">{tm("reviewProductsHint")}</span>
            </span>
          </div>
        )}
        {!cleany && (
          <div className="text-ink flex items-start gap-2 text-[13px]">
            <Switch checked={v.bigBrand} onChange={(on) => setV((x) => ({ ...x, bigBrand: on }))} label={tm("bigBrand")} />
            <span>
              {tm("bigBrand")}
              <span className="text-muted block text-[12px]">{tm("bigBrandHint")}</span>
            </span>
          </div>
        )}
        {!item && !cleany && <FirstBranchFields value={branch} onChange={setBranch} />}
        {!item && <p className="text-muted text-[13px]">{tm("startsInSetup")}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {item && !cleany && (
            <Button
              variant="ghost"
              className="text-danger me-auto"
              loading={remove.isPending}
              onClick={async () => {
                if (await confirm({ title: t("deleteTitle"), description: t("deleteText", { name: item.nameEn }), confirmLabel: t("delete") })) remove.mutate();
              }}
            >
              <Trash2 className="size-4" aria-hidden />
              {t("delete")}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={!ready} loading={save.isPending}>
            {item ? tc("save") : t("add")}
          </Button>
        </div>
      </form>
      {confirmDialog}
    </Dialog>
  );
}
