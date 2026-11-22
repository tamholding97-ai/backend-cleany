"use client";

import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, Boxes, FileUp, FolderTree, MapPin, Package, Pencil, Plus, ShieldCheck, Star, Tags, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PRODUCT_UNIT_NAMES, PRODUCT_UNITS } from "@cleany/rules/shop";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { ImagePicker } from "@/components/ui/image-picker";
import { controlClass, Input, Select } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Switch } from "@/components/ui/switch";
import { Table, Td, Th } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { savePicture } from "@/services/attachments.service";
import { companyShopService } from "@/services/company-shop.service";
import { shopService } from "@/services/shop.service";
import { BranchesDialog, StoreCategoriesDialog, StoreStatusBanner, useStoreSubcategories } from "./mart-dialogs";
import { GalleryEditor, ImportDialog, ModerateDialog, ReviewBadges, ReviewNote, SizesPanel } from "./mart-products";

// Cleany Shop -> Products & stock: the products by category, in English and Arabic, with a picture, the price, the
// stock and its low-stock line. Stock changes (a count, a delivery, damage) are written down with a note; orders and
// cancelled orders change it by themselves. The same screen is a partner shop's company dashboard → Shop (C170):
// its own shops' products through the Companies API (CompanyProductsView), without the categories (Cleany's list).
// Cleany Mart (step 1): a product can be in one of its shop's subcategories; the company dashboard also shows where
// each of its shops stands (setup, active…) and keeps its branches and own categories (mart-dialogs.js).
// Step 2 (mart-products.js): a product's brand, unit, SKU, barcode, warnings, safety data sheet and limit per order; its
// sizes and packs; more photos; each branch's stock; importing a file; Cleany's review (approve, turn down, hide).

const TABS = ["all", "low", "out", "inactive"];
/** The main dashboard: a shop's new products waiting for Cleany, and the ones Cleany hid; a company: both in one tab */
const ADMIN_TABS = [...TABS, "review", "hidden"];
const COMPANY_TABS = [...TABS, "review"];
const STOCK_TONE = { in: "success", low: "warning", out: "danger" };
const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);

/** The main dashboard's: every shop's products (the Dashboard API) */
export function ProductsView() {
  const { can } = useAuth();
  const api = {
    key: "shop",
    admin: true,
    manage: can("shop.manage"),
    service: shopService,
    stores: shopService.stores,
    savePhoto: ({ id, current, choice }) => savePicture({ ownerType: "shop_product", ownerId: id, purpose: "photo", current, choice }),
  };
  return <Products api={api} />;
}

/** A partner shop's company dashboard → Shop: its own shops' products (the Companies API) */
export function CompanyProductsView() {
  const api = {
    key: "companyShop",
    admin: false,
    manage: true,
    service: companyShopService,
    stores: companyShopService.stores,
    savePhoto: ({ id, current, choice }) => (choice?.file ? companyShopService.uploadPhoto({ id, file: choice.file }) : choice?.remove && current ? companyShopService.removePhoto(id) : null),
  };
  return <Products api={api} />;
}

function Products({ api }) {
  const t = useTranslations("shop.products");
  const tm = useTranslations("shop.mart");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const manage = api.manage;
  const [tab, setTab] = useState("all");
  const [category, setCategory] = useState("");
  const [store, setStore] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [editing, setEditing] = useState(null);
  const [stockFor, setStockFor] = useState(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [martOpen, setMartOpen] = useState(null);
  const [moderating, setModerating] = useState(null);
  const tabs = api.admin ? ADMIN_TABS : COMPANY_TABS;
  const query = { stock: tab, store, category, q: q.trim(), page, pageSize };
  const mine = useQuery({ queryKey: [api.key, "my-stores"], queryFn: companyShopService.myStores, enabled: !api.admin });
  const martApi = { key: api.key, ...api.service };
  const cats = useQuery({ queryKey: [api.key, "categories"], queryFn: api.service.categories });
  const stores = useQuery({ queryKey: [api.key, "stores"], queryFn: api.stores });
  const several = (stores.data?.length ?? 0) > 1;
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: [api.key, "products", query], queryFn: () => api.service.products(query), placeholderData: keepPreviousData });
  const money = (n) => format.number(n, { style: "currency", currency: "QAR" });

  return (
    <>
      <PageHeader
        title={t("title")}
        description={api.admin ? t("description") : t("companyDescription")}
        actions={
          manage && (
            <>
              {api.admin && (
                <Button variant="secondary" onClick={() => setCategoriesOpen(true)}>
                  <Tags className="size-4" aria-hidden />
                  {t("categories")}
                </Button>
              )}
              {!api.admin && (
                <>
                  <Button variant="secondary" onClick={() => setMartOpen("branches")}>
                    <MapPin className="size-4" aria-hidden />
                    {tm("branches")}
                  </Button>
                  <Button variant="secondary" onClick={() => setMartOpen("categories")}>
                    <FolderTree className="size-4" aria-hidden />
                    {tm("categories")}
                  </Button>
                </>
              )}
              <Button variant="secondary" onClick={() => setMartOpen("import")}>
                <FileUp className="size-4" aria-hidden />
                {t("import.button")}
              </Button>
              <Button onClick={() => setEditing("new")}>
                <Plus className="size-4" aria-hidden />
                {t("add")}
              </Button>
            </>
          )
        }
      />
      {!api.admin && <StoreStatusBanner stores={mine.data} />}
      <Panel>
        <div className="border-line flex flex-wrap items-center gap-3 border-b px-5 py-3">
          <StatusTabs
            label={t("stockLabel")}
            value={tab}
            onChange={(s) => {
              setTab(s);
              setPage(1);
            }}
            options={tabs.map((s) => ({ value: s, label: `${t(`tabs.${s === "review" && !api.admin ? "reviewCompany" : s}`)}${data?.counts?.[s] !== undefined ? ` ${data.counts[s]}` : ""}` }))}
          />
          <div className="ms-auto flex flex-wrap gap-2">
            {several && (
              <Select aria-label={t("shop")} value={store} onChange={(e) => (setStore(e.target.value), setPage(1))} className="w-48">
                <option value="">{t("allShops")}</option>
                {stores.data.map((x) => (
                  <option key={x.key} value={x.key}>
                    {pick(locale, x.nameEn, x.nameAr)}
                  </option>
                ))}
              </Select>
            )}
            <Select aria-label={t("category")} value={category} onChange={(e) => (setCategory(e.target.value), setPage(1))} className="w-48">
              <option value="">{t("allCategories")}</option>
              {(cats.data ?? []).map((c) => (
                <option key={c.key} value={c.key}>
                  {pick(locale, c.nameEn, c.nameAr)}
                </option>
              ))}
            </Select>
            <Input type="search" aria-label={tc("searchList")} placeholder={t("search")} value={q} onChange={(e) => (setQ(e.target.value), setPage(1))} className="w-56" />
          </div>
        </div>
        {isPending ? (
          <div className="grid h-64 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : data.items.length === 0 ? (
          <StateMessage icon={Package} title={tab === "all" && !q && !category ? t("empty") : t("noMatch")} description={tab === "all" && !q && !category && manage ? t("emptyHint") : undefined} />
        ) : (
          <>
            <Table dense>
              <thead>
                <tr>
                  <Th>{t("product")}</Th>
                  {several && <Th>{t("shop")}</Th>}
                  <Th>{t("category")}</Th>
                  <Th className="text-end">{t("price")}</Th>
                  <Th>{t("stock")}</Th>
                  <Th className="text-end">{t("sold")}</Th>
                  <Th>
                    <span className="sr-only">{tc("actions")}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((p) => (
                  <tr key={p.id} className={cn(!p.active && "opacity-60")}>
                    <Td>
                      <div className="flex items-center gap-3">
                        <div className="bg-paper size-11 shrink-0 overflow-hidden rounded-lg">
                          {/* eslint-disable-next-line @next/next/no-img-element -- a stored WebP picture */}
                          {p.photo?.urls?.small && <img src={p.photo.urls.small} alt="" className="h-full w-full object-cover" />}
                        </div>
                        <div className="min-w-0">
                          <p className="text-ink flex flex-wrap items-center gap-1.5 font-medium">
                            {pick(locale, p.nameEn, p.nameAr)}
                            {p.bestSeller && <Star className="text-warning size-3.5 fill-current" aria-label={t("bestSeller")} />}
                            <ReviewBadges p={p} />
                          </p>
                          <p className="text-muted text-[12px]">
                            {[pick(locale, p.sizeEn, p.sizeAr), pick(locale, p.brandEn, p.brandAr), p.sku && t("skuShort", { sku: p.sku })].filter(Boolean).join(" · ")}
                            {!p.active && ` · ${t("hiddenInApp")}`}
                          </p>
                        </div>
                      </div>
                    </Td>
                    {several && <Td className="text-muted">{pick(locale, p.store.nameEn, p.store.nameAr)}</Td>}
                    <Td className="text-muted">{pick(locale, p.category.nameEn, p.category.nameAr)}</Td>
                    <Td className="text-end tabular-nums">
                      {p.wasPrice && <span className="text-muted me-1.5 text-[12px] line-through">{money(p.wasPrice)}</span>}
                      {money(p.price)}
                    </Td>
                    <Td>
                      <Badge tone={STOCK_TONE[p.stockState]} dot>
                        {p.stockState === "out" ? t("outOfStock") : t("inStock", { count: p.stock })}
                      </Badge>
                    </Td>
                    <Td className="text-end tabular-nums">{p.sold}</Td>
                    <Td>
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" variant="secondary" onClick={() => setStockFor(p)}>
                          <Boxes className="size-4" aria-hidden />
                          {t("stock")}
                        </Button>
                        {api.admin && manage && (
                          <Button size="sm" variant="ghost" onClick={() => setModerating(p)} aria-label={t("moderate.buttonNamed", { name: p.nameEn })} tooltip={t("moderate.button")}>
                            <ShieldCheck className={cn("size-4", (p.review?.status === "pending" || p.cleanyHidden?.hidden) && "text-warning")} aria-hidden />
                          </Button>
                        )}
                        {manage && (
                          <Button size="sm" variant="ghost" onClick={() => setEditing(p)} aria-label={t("editNamed", { name: p.nameEn })}>
                            <Pencil className="size-4" aria-hidden />
                          </Button>
                        )}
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
      {editing && (
        <ProductDialog
          key={editing === "new" ? "new" : editing.sizeOf ? `size-${editing.sizeOf.id}` : editing.id}
          api={api}
          item={editing === "new" || editing.sizeOf ? null : editing}
          sizeOf={editing.sizeOf ?? null}
          categories={cats.data ?? []}
          stores={stores.data ?? []}
          defaultStore={store}
          onAddSize={(p) => setEditing({ sizeOf: p })}
          onClose={() => setEditing(null)}
        />
      )}
      {stockFor && <StockDialog api={api} product={stockFor} manage={manage} onClose={() => setStockFor(null)} />}
      {categoriesOpen && <CategoriesDialog categories={cats.data ?? []} onClose={() => setCategoriesOpen(false)} />}
      {martOpen === "branches" && <BranchesDialog api={martApi} stores={stores.data ?? []} initialStore={store || undefined} onClose={() => setMartOpen(null)} />}
      {martOpen === "categories" && <StoreCategoriesDialog api={martApi} stores={stores.data ?? []} initialStore={store || undefined} onClose={() => setMartOpen(null)} />}
      {martOpen === "import" && <ImportDialog api={api} stores={stores.data ?? []} initialStore={store || undefined} onClose={() => setMartOpen(null)} />}
      {moderating && <ModerateDialog product={moderating} onClose={() => setModerating(null)} />}
    </>
  );
}

/** A product's form: `item` to change one, `sizeOf` to add another size or pack of one (its details filled in) */
function ProductDialog({ api, item, sizeOf, categories, stores, defaultStore, onAddSize, onClose }) {
  const t = useTranslations("shop.products");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [confirm, confirmDialog] = useConfirm();
  // A changed product's sizes, more photos and Cleany's review: from the product itself
  const detail = useQuery({ queryKey: [api.key, "product", item?.id], queryFn: () => api.service.product(item.id), enabled: Boolean(item) });
  const full = detail.data ?? item;
  const from = item ?? sizeOf;
  const [v, setV] = useState(() => ({
    store: from?.store.key ?? (defaultStore || stores[0]?.key || "cleany"),
    wasPrice: item?.wasPrice ? String(item.wasPrice) : "",
    category: from?.category.key ?? categories[0]?.key ?? "",
    subcategory: from?.subcategory?.id ?? "",
    nameEn: from?.nameEn ?? "",
    nameAr: from?.nameAr ?? "",
    sizeEn: item?.sizeEn ?? "",
    sizeAr: item?.sizeAr ?? "",
    price: item ? String(item.price) : "",
    stock: "0",
    lowStock: String(from?.lowStock ?? 5),
    descEn: from?.descEn ?? "",
    descAr: from?.descAr ?? "",
    howEn: from?.howEn ?? "",
    howAr: from?.howAr ?? "",
    searchWords: from?.searchWords ?? "",
    bestSeller: item?.bestSeller ?? false,
    usedByTeam: from?.usedByTeam ?? false,
    active: item?.active ?? true,
    // Cleany Mart step 2
    sku: item?.sku ?? "",
    barcode: item?.barcode ?? "",
    brandEn: from?.brandEn ?? "",
    brandAr: from?.brandAr ?? "",
    unit: from?.unit ?? "piece",
    maxPerOrder: item?.maxPerOrder ? String(item.maxPerOrder) : "",
    warningEn: from?.warningEn ?? "",
    warningAr: from?.warningAr ?? "",
    sdsUrl: from?.sdsUrl ?? "",
  }));
  const [photo, setPhoto] = useState({});
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const done = (message) => {
    toast.success(message);
    queryClient.invalidateQueries({ queryKey: [api.key] });
    onClose();
  };
  // The shop's subcategories in the chosen category (Cleany Mart)
  const storeCats = useStoreSubcategories({ key: api.key, storeCategories: api.service.storeCategories }, v.store);
  const subs = (storeCats.data?.categories ?? []).find((c) => c.key === v.category)?.subcategories ?? [];
  const save = useMutation({
    mutationFn: async () => {
      const body = {
        category: v.category,
        subcategory: v.subcategory || null,
        nameEn: v.nameEn.trim(),
        nameAr: v.nameAr.trim(),
        sizeEn: v.sizeEn.trim(),
        sizeAr: v.sizeAr.trim(),
        price: Number(v.price),
        wasPrice: v.wasPrice.trim() === "" ? null : Number(v.wasPrice),
        lowStock: Number(v.lowStock) || 0,
        descEn: v.descEn.trim(),
        descAr: v.descAr.trim(),
        howEn: v.howEn.trim(),
        howAr: v.howAr.trim(),
        searchWords: v.searchWords.trim(),
        bestSeller: v.bestSeller,
        usedByTeam: v.usedByTeam,
        active: v.active,
        sku: v.sku.trim(),
        barcode: v.barcode.trim(),
        brandEn: v.brandEn.trim(),
        brandAr: v.brandAr.trim(),
        unit: v.unit,
        maxPerOrder: v.maxPerOrder.trim() === "" ? null : Number(v.maxPerOrder),
        warningEn: v.warningEn.trim(),
        warningAr: v.warningAr.trim(),
        sdsUrl: v.sdsUrl.trim(),
      };
      const saved = item
        ? await api.service.saveProduct({ id: item.id, ...body })
        : await api.service.createProduct({ ...body, store: v.store, stock: Number(v.stock) || 0, ...(sizeOf ? { variantOf: sizeOf.id } : {}) });
      await api.savePhoto({ id: saved.id, current: item?.photo ?? null, choice: photo });
      return saved;
    },
    onSuccess: () => done(t(item ? "saved" : "added")),
    onError: (err) => toast.error(errorMessage(err)),
  });
  const remove = useMutation({ mutationFn: () => api.service.removeProduct(item.id), onSuccess: () => done(t("deleted")), onError: (err) => toast.error(errorMessage(err)) });
  const limit = v.maxPerOrder.trim();
  const ready =
    v.nameEn.trim() &&
    v.category &&
    Number(v.price) > 0 &&
    (v.wasPrice.trim() === "" || Number(v.wasPrice) > Number(v.price)) &&
    (v.sdsUrl.trim() === "" || /^https:\/\/\S+$/i.test(v.sdsUrl.trim())) &&
    (limit === "" || (Number.isInteger(Number(limit)) && Number(limit) >= 1 && Number(limit) <= 999)) &&
    /^[0-9A-Za-z-]*$/.test(v.barcode.trim());
  const area = (k, dir, max = 2000) => <textarea id={`sp-${k}`} rows={3} maxLength={max} className={cn(controlClass, "h-auto min-h-20 py-2")} value={v[k]} onChange={set(k)} dir={dir} />;
  const unitName = (u) => PRODUCT_UNIT_NAMES[u]?.[locale === "ar" ? "ar" : "en"] ?? u;

  return (
    <Dialog
      open
      onClose={onClose}
      title={item ? t("editTitle") : sizeOf ? t("addSizeTitle", { name: pick(locale, sizeOf.nameEn, sizeOf.nameAr) }) : t("addTitle")}
      description={sizeOf ? t("sizes.hint") : undefined}
      closeLabel={tc("close")}
      wide
    >
      <form noValidate className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), ready && save.mutate())}>
        {item && <ReviewNote p={full} admin={api.admin} />}
        <div className="grid gap-4 md:grid-cols-[auto_minmax(0,1fr)]">
          <ImagePicker label={t("photo")} hint={t("photoHint")} current={item?.photo ?? null} value={photo} onChange={setPhoto} aspect="aspect-square" width="w-44" />
          <div className="grid gap-3">
            {stores.length > 1 && (
              <Field label={t("shop")} htmlFor="sp-store" hint={item || sizeOf ? t("shopFixed") : undefined}>
                <Select id="sp-store" value={v.store} onChange={set("store")} disabled={Boolean(item || sizeOf)}>
                  {stores.map((x) => (
                    <option key={x.key} value={x.key}>
                      {pick(locale, x.nameEn, x.nameAr)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("category")} htmlFor="sp-cat">
                <Select id="sp-cat" value={v.category} onChange={(e) => setV((x) => ({ ...x, category: e.target.value, subcategory: "" }))}>
                  {categories.map((c) => (
                    <option key={c.key} value={c.key}>
                      {pick(locale, c.nameEn, c.nameAr)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("subcategory")} htmlFor="sp-sub" hint={subs.length ? undefined : t("noSubcategories")}>
                <Select id="sp-sub" value={v.subcategory} onChange={set("subcategory")} disabled={!subs.length}>
                  <option value="">{t("noSubcategory")}</option>
                  {subs.map((x) => (
                    <option key={x.id} value={x.id}>
                      {pick(locale, x.nameEn, x.nameAr)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("nameEn")} htmlFor="sp-nen">
                <Input id="sp-nen" maxLength={100} value={v.nameEn} onChange={set("nameEn")} dir="ltr" />
              </Field>
              <Field label={t("nameAr")} htmlFor="sp-nar">
                <Input id="sp-nar" maxLength={100} value={v.nameAr} onChange={set("nameAr")} dir="rtl" />
              </Field>
              <Field label={t("sizeEn")} htmlFor="sp-sen" hint={t("sizeHint")}>
                <Input id="sp-sen" maxLength={40} value={v.sizeEn} onChange={set("sizeEn")} dir="ltr" />
              </Field>
              <Field label={t("sizeAr")} htmlFor="sp-sar">
                <Input id="sp-sar" maxLength={40} value={v.sizeAr} onChange={set("sizeAr")} dir="rtl" />
              </Field>
              <Field label={t("brandEn")} htmlFor="sp-ben">
                <Input id="sp-ben" maxLength={60} value={v.brandEn} onChange={set("brandEn")} dir="ltr" />
              </Field>
              <Field label={t("brandAr")} htmlFor="sp-bar">
                <Input id="sp-bar" maxLength={60} value={v.brandAr} onChange={set("brandAr")} dir="rtl" />
              </Field>
            </div>
          </div>
        </div>
        {item && full && (
          <div className="grid gap-3 md:grid-cols-2">
            <GalleryEditor api={api} product={full} />
            <SizesPanel api={api} product={full} onAddSize={() => onAddSize(full)} />
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label={t("sku")} htmlFor="sp-sku" hint={t("skuHint")}>
            <Input id="sp-sku" maxLength={60} value={v.sku} onChange={set("sku")} dir="ltr" />
          </Field>
          <Field label={t("barcode")} htmlFor="sp-barcode">
            <Input id="sp-barcode" maxLength={40} inputMode="numeric" value={v.barcode} onChange={set("barcode")} dir="ltr" />
          </Field>
          <Field label={t("unit")} htmlFor="sp-unit">
            <Select id="sp-unit" value={v.unit} onChange={set("unit")}>
              {PRODUCT_UNITS.map((u) => (
                <option key={u} value={u}>
                  {unitName(u)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("maxPerOrder")} htmlFor="sp-max" hint={t("maxPerOrderHint")}>
            <Input id="sp-max" type="number" min="1" max="999" step="1" inputMode="numeric" value={v.maxPerOrder} onChange={set("maxPerOrder")} />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label={t("priceQar")} htmlFor="sp-price">
            <Input id="sp-price" type="number" min="0.5" step="0.5" inputMode="decimal" value={v.price} onChange={set("price")} />
          </Field>
          <Field label={t("wasPrice")} htmlFor="sp-was" hint={t("wasPriceHint")}>
            <Input id="sp-was" type="number" min="0.5" step="0.5" inputMode="decimal" value={v.wasPrice} onChange={set("wasPrice")} />
          </Field>
          {!item && (
            <Field label={t("openingStock")} htmlFor="sp-stock">
              <Input id="sp-stock" type="number" min="0" step="1" inputMode="numeric" value={v.stock} onChange={set("stock")} />
            </Field>
          )}
          <Field label={t("lowStock")} htmlFor="sp-low" hint={t("lowStockHint")}>
            <Input id="sp-low" type="number" min="0" step="1" inputMode="numeric" value={v.lowStock} onChange={set("lowStock")} />
          </Field>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label={t("descEn")} htmlFor="sp-descEn">
            {area("descEn", "ltr")}
          </Field>
          <Field label={t("descAr")} htmlFor="sp-descAr">
            {area("descAr", "rtl")}
          </Field>
          <Field label={t("howEn")} htmlFor="sp-howEn">
            {area("howEn", "ltr")}
          </Field>
          <Field label={t("howAr")} htmlFor="sp-howAr">
            {area("howAr", "rtl")}
          </Field>
          <Field label={t("warningEn")} htmlFor="sp-warningEn" hint={t("warningHint")}>
            {area("warningEn", "ltr", 1000)}
          </Field>
          <Field label={t("warningAr")} htmlFor="sp-warningAr">
            {area("warningAr", "rtl", 1000)}
          </Field>
        </div>
        <Field label={t("sdsUrl")} htmlFor="sp-sds" hint={t("sdsHint")}>
          <Input id="sp-sds" type="url" maxLength={500} value={v.sdsUrl} onChange={set("sdsUrl")} dir="ltr" placeholder="https://" />
        </Field>
        <Field label={t("searchWords")} htmlFor="sp-sw" hint={t("searchWordsHint")}>
          <Input id="sp-sw" maxLength={300} value={v.searchWords} onChange={set("searchWords")} />
        </Field>
        <div className="flex flex-wrap gap-6">
          <div className="text-ink flex items-center gap-2 text-[13px]">
            <Switch checked={v.bestSeller} onChange={(on) => setV((x) => ({ ...x, bestSeller: on }))} label={t("bestSeller")} />
            {t("bestSeller")}
          </div>
          {api.admin && (
            <div className="text-ink flex items-center gap-2 text-[13px]">
              <Switch checked={v.usedByTeam} onChange={(on) => setV((x) => ({ ...x, usedByTeam: on }))} label={t("usedByTeam")} />
              {t("usedByTeam")}
            </div>
          )}
          <div className="text-ink flex items-center gap-2 text-[13px]">
            <Switch checked={v.active} onChange={(on) => setV((x) => ({ ...x, active: on }))} label={t("showInApp")} />
            {t("showInApp")}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {item && (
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
            {tc("save")}
          </Button>
        </div>
      </form>
      {confirmDialog}
    </Dialog>
  );
}

function StockDialog({ api, product, manage, onClose }) {
  const t = useTranslations("shop.products");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const { data, isPending } = useQuery({ queryKey: [api.key, "product", product.id], queryFn: () => api.service.product(product.id) });
  const [v, setV] = useState({ reason: "received", qty: "", note: "", branch: "" });
  // A shop with branches keeps each one's stock (the main one unless another is chosen)
  const branches = data?.branches ?? [];
  const branch = v.branch || branches.find((b) => b.main)?.id || "";
  const save = useMutation({
    mutationFn: () => api.service.moveStock({ id: product.id, reason: v.reason, qty: Number(v.qty), note: v.note.trim(), ...(branch ? { branch } : {}) }),
    onSuccess: (fresh) => {
      toast.success(t("stockSaved", { count: fresh.stock }));
      queryClient.setQueryData([api.key, "product", product.id], fresh);
      queryClient.invalidateQueries({ queryKey: [api.key, "products"] });
      setV({ reason: v.reason, qty: "", note: "", branch: v.branch });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const p = data ?? product;
  const ready = v.qty !== "" && Number.isInteger(Number(v.qty)) && Number(v.qty) >= 0;
  return (
    <Dialog open onClose={onClose} title={t("stockTitle", { name: pick(locale, p.nameEn, p.nameAr) })} closeLabel={tc("close")}>
      <div className="flex flex-col gap-4">
        <p className="text-ink text-[15px]">
          {t("nowInStock")} <span className="font-semibold tabular-nums">{p.stock}</span>
          <span className="text-muted text-[13px]"> · {t("lowFrom", { count: p.lowStock })}</span>
        </p>
        {branches.length > 1 && (
          <ul className="flex flex-wrap gap-2" aria-label={t("branchStock")}>
            {branches.map((b) => (
              <li key={b.id} className={cn("bg-paper text-ink rounded-lg px-2.5 py-1 text-[13px]", !b.active && "opacity-60")}>
                {b.main ? t("mainBranch", { name: pick(locale, b.nameEn, b.nameAr) }) : pick(locale, b.nameEn, b.nameAr)}
                <span className="ms-1.5 font-semibold tabular-nums">{b.stock}</span>
              </li>
            ))}
          </ul>
        )}
        {manage && (
          <form noValidate className="grid gap-3 sm:grid-cols-[1fr_110px]" onSubmit={(e) => (e.preventDefault(), ready && save.mutate())}>
            {branches.length > 1 && (
              <Field label={t("branch")} htmlFor="st-branch" className="sm:col-span-2">
                <Select id="st-branch" value={branch} onChange={(e) => setV((x) => ({ ...x, branch: e.target.value }))}>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.main ? t("mainBranch", { name: pick(locale, b.nameEn, b.nameAr) }) : pick(locale, b.nameEn, b.nameAr)} · {b.stock}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label={t("change")} htmlFor="st-reason">
              <Select id="st-reason" value={v.reason} onChange={(e) => setV((x) => ({ ...x, reason: e.target.value }))}>
                {["received", "count", "damaged"].map((r) => (
                  <option key={r} value={r}>
                    {t(`reasons.${r}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={v.reason === "count" ? t("onShelf") : t("qty")} htmlFor="st-qty">
              <Input id="st-qty" type="number" min="0" step="1" inputMode="numeric" value={v.qty} onChange={(e) => setV((x) => ({ ...x, qty: e.target.value }))} />
            </Field>
            <Field label={t("note")} htmlFor="st-note" className="sm:col-span-2">
              <Input id="st-note" maxLength={300} value={v.note} onChange={(e) => setV((x) => ({ ...x, note: e.target.value }))} />
            </Field>
            <div className="flex justify-end sm:col-span-2">
              <Button type="submit" disabled={!ready} loading={save.isPending}>
                {t("saveStock")}
              </Button>
            </div>
          </form>
        )}
        <div>
          <h3 className="text-ink mb-2 text-[13px] font-semibold">{t("history")}</h3>
          {isPending ? (
            <Spinner label={tc("loading")} />
          ) : !data?.moves?.length ? (
            <p className="text-muted text-[13px]">{t("noHistory")}</p>
          ) : (
            <ul className="border-line divide-line max-h-72 divide-y overflow-y-auto rounded-lg border">
              {data.moves.map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-3 py-2 text-[13px]">
                  <span className={cn("w-12 font-semibold tabular-nums", m.change > 0 ? "text-success" : "text-danger")}>
                    {m.change > 0 ? "+" : ""}
                    {m.change}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="text-ink">{t(`reasons.${m.reason}`)}</span>
                    {m.order && <span className="text-muted"> · {m.order.ref}</span>}
                    {m.branch && <span className="text-muted"> · {pick(locale, m.branch.nameEn, m.branch.nameAr)}</span>}
                    {m.note && <span className="text-muted"> · {m.note}</span>}
                    <span className="text-muted block text-[12px]">
                      {format.dateTime(new Date(m.at), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })}
                      {m.by && ` · ${m.by}`}
                    </span>
                  </span>
                  <span className="text-muted tabular-nums">{m.stockAfter}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function CategoriesDialog({ categories, onClose }) {
  const t = useTranslations("shop.products");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [confirm, confirmDialog] = useConfirm();
  const [rows, setRows] = useState(() => categories.map((c) => ({ ...c })));
  const [photos, setPhotos] = useState({});
  const [fresh, setFresh] = useState({ nameEn: "", nameAr: "" });
  // Cleany Mart: Cleany's list is what every shop chooses its categories from (cleaning products, tools and equipment)
  const add = useMutation({
    mutationFn: () => shopService.createCategory({ nameEn: fresh.nameEn.trim(), nameAr: fresh.nameAr.trim() }),
    onSuccess: (c) => {
      setRows((list) => [...list, { ...c }]);
      setFresh({ nameEn: "", nameAr: "" });
      queryClient.invalidateQueries({ queryKey: ["shop"] });
      toast.success(t("categoryAdded"));
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const drop = useMutation({
    mutationFn: (key) => shopService.removeCategory(key),
    onSuccess: (_, key) => {
      setRows((list) => list.filter((r) => r.key !== key));
      queryClient.invalidateQueries({ queryKey: ["shop"] });
      toast.success(t("categoryDeleted"));
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const save = useMutation({
    mutationFn: async () => {
      for (const r of rows) {
        if (!/^#[0-9a-f]{6}$/i.test(r.tint ?? "")) throw new Error(t("tintInvalid"));
        const c = categories.find((x) => x.key === r.key);
        if (c && (c.nameEn !== r.nameEn || c.nameAr !== r.nameAr || c.descEn !== r.descEn || c.descAr !== r.descAr || c.active !== r.active || c.icon !== r.icon || c.tint !== r.tint))
          await shopService.saveCategory({ key: r.key, nameEn: r.nameEn.trim(), nameAr: r.nameAr.trim(), descEn: r.descEn.trim(), descAr: r.descAr.trim(), active: r.active, icon: r.icon, tint: r.tint.toLowerCase() });
        if (c && photos[r.key] && (photos[r.key].file || photos[r.key].remove)) await savePicture({ ownerType: "shop_category", ownerId: c.id, purpose: "photo", current: c.photo ?? null, choice: photos[r.key] });
      }
    },
    onSuccess: () => {
      toast.success(t("categoriesSaved"));
      queryClient.invalidateQueries({ queryKey: ["shop"] });
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const set = (key, k, value) => setRows((list) => list.map((r) => (r.key === key ? { ...r, [k]: value } : r)));
  return (
    <Dialog open onClose={onClose} title={t("categories")} description={t("categoriesText")} closeLabel={tc("close")} wide>
      <ul className="flex flex-col gap-3">
        {rows.map((r) => (
          <li key={r.key} className={cn("border-line grid gap-2 rounded-xl border p-3 sm:grid-cols-2", !r.active && "bg-paper/50")}>
            <Input aria-label={t("nameEn")} value={r.nameEn} maxLength={60} onChange={(e) => set(r.key, "nameEn", e.target.value)} dir="ltr" />
            <Input aria-label={t("nameAr")} value={r.nameAr} maxLength={60} onChange={(e) => set(r.key, "nameAr", e.target.value)} dir="rtl" />
            <Input aria-label={t("descEn")} value={r.descEn} maxLength={300} onChange={(e) => set(r.key, "descEn", e.target.value)} dir="ltr" />
            <Input aria-label={t("descAr")} value={r.descAr} maxLength={300} onChange={(e) => set(r.key, "descAr", e.target.value)} dir="rtl" />
            <div className="grid items-start gap-3 sm:col-span-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
              <ImagePicker label={t("categoryPhoto")} current={r.photo ?? null} value={photos[r.key] ?? {}} onChange={(choice) => setPhotos((x) => ({ ...x, [r.key]: choice }))} aspect="aspect-[4/3]" width="w-40" />
              <div className="grid content-start gap-3 sm:grid-cols-2">
                <Field label={t("categoryIcon")} htmlFor={`sc-icon-${r.key}`}>
                  <Input id={`sc-icon-${r.key}`} maxLength={40} value={r.icon ?? ""} onChange={(e) => set(r.key, "icon", e.target.value.toLowerCase())} dir="ltr" />
                </Field>
                <Field label={t("categoryTint")} htmlFor={`sc-tint-${r.key}`}>
                  <div className="flex items-center gap-2">
                    <input type="color" aria-label={t("categoryTint")} value={/^#[0-9a-f]{6}$/i.test(r.tint ?? "") ? r.tint : "#80612f"} onChange={(e) => set(r.key, "tint", e.target.value)} className="border-line h-10 w-12 shrink-0 cursor-pointer rounded-lg border bg-transparent p-1" />
                    <Input id={`sc-tint-${r.key}`} className="font-mono" maxLength={7} value={r.tint ?? ""} onChange={(e) => set(r.key, "tint", e.target.value)} dir="ltr" />
                  </div>
                </Field>
              </div>
            </div>
            <div className="text-muted flex items-center gap-2 text-[13px] sm:col-span-2">
              <Switch checked={r.active} onChange={(on) => set(r.key, "active", on)} label={t("showInApp")} />
              {t("showInApp")} · {t("productsCount", { count: r.products })}
              {r.products === 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-danger ms-auto"
                  loading={drop.isPending && drop.variables === r.key}
                  onClick={async () => {
                    if (await confirm({ title: t("deleteCategory"), description: t("deleteCategoryText", { name: r.nameEn }), confirmLabel: t("delete") })) drop.mutate(r.key);
                  }}
                >
                  <Trash2 className="size-4" aria-hidden />
                  {t("delete")}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <div className="border-line mt-3 flex flex-wrap items-end gap-2 rounded-xl border border-dashed p-3">
        <Field label={t("newCategory")} htmlFor="sc-new-en" hint={t("newCategoryHint")} className="min-w-56 flex-1">
          <Input id="sc-new-en" maxLength={60} value={fresh.nameEn} onChange={(e) => setFresh((x) => ({ ...x, nameEn: e.target.value }))} dir="ltr" placeholder="Floor Care" />
        </Field>
        <Input aria-label={t("nameAr")} maxLength={60} value={fresh.nameAr} onChange={(e) => setFresh((x) => ({ ...x, nameAr: e.target.value }))} dir="rtl" placeholder="العناية بالأرضيات" className="min-w-48 flex-1" />
        <Button variant="secondary" disabled={!fresh.nameEn.trim()} loading={add.isPending} onClick={() => add.mutate()}>
          <Plus className="size-4" aria-hidden />
          {t("addCategory")}
        </Button>
      </div>
      {confirmDialog}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          {tc("cancel")}
        </Button>
        <Button disabled={rows.some((r) => !r.nameEn.trim())} loading={save.isPending} onClick={() => save.mutate()}>
          {tc("save")}
        </Button>
      </div>
    </Dialog>
  );
}
