"use client";

import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { CheckCircle2, Download, Eye, EyeOff, FileUp, ImagePlus, Layers, Plus, Unlink, X, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass, Select } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Table, Td, Th } from "@/components/ui/table";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { shopService } from "@/services/shop.service";

// Cleany Mart, step 2, in Products & stock (both dashboards): where a product stands with Cleany's review (badges, a
// note in its form), its more photos, its sizes and packs, importing a file of products, and (the main dashboard)
// Cleany's review: approve or turn down a shop's new product, hide any product, with a note its company sees.

const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);
export const GALLERY_MAX = 5;

/** The Dashboard API's wording for the team, the Companies API's for a company */
function useShopError(api) {
  const team = useErrorMessage();
  const company = useCompanyErrorMessage();
  return api.admin ? team : company;
}

/** In the list: waiting for Cleany, turned down, hidden by Cleany */
export function ReviewBadges({ p }) {
  const t = useTranslations("shop.products.review");
  return (
    <>
      {p.review?.status === "pending" && <Badge tone="warning">{t("pending")}</Badge>}
      {p.review?.status === "rejected" && <Badge tone="danger">{t("rejected")}</Badge>}
      {p.cleanyHidden?.hidden && <Badge tone="danger">{t("hidden")}</Badge>}
    </>
  );
}

/** In the product's form: what Cleany decided, with its note */
export function ReviewNote({ p, admin }) {
  const t = useTranslations("shop.products.review");
  const lines = [];
  if (p.review?.status === "pending") lines.push(["warning", admin ? t("pendingAdmin") : t("pendingText")]);
  if (p.review?.status === "rejected") lines.push(["danger", p.review.note ? t("rejectedWhy", { note: p.review.note }) : t("rejectedText")]);
  if (p.cleanyHidden?.hidden) lines.push(["danger", p.cleanyHidden.note ? t("hiddenWhy", { note: p.cleanyHidden.note }) : t("hiddenText")]);
  if (!lines.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {lines.map(([tone, text]) => (
        <p key={text} role="status" className={cn("rounded-xl px-3 py-2 text-[13px]", tone === "danger" ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning")}>
          {text}
        </p>
      ))}
    </div>
  );
}

/** Up to 5 more photos after the main picture: added and removed at once */
export function GalleryEditor({ api, product }) {
  const t = useTranslations("shop.products.gallery");
  const errorMessage = useShopError(api);
  const queryClient = useQueryClient();
  const input = useRef(null);
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: [api.key, "product", product.id] });
    queryClient.invalidateQueries({ queryKey: [api.key, "products"] });
  };
  const add = useMutation({
    mutationFn: (file) => api.service.addGalleryPhoto({ id: product.id, file }),
    onSuccess: () => (refresh(), toast.success(t("added"))),
    onError: (err) => toast.error(errorMessage(err)),
  });
  const drop = useMutation({
    mutationFn: (photoId) => api.service.removeGalleryPhoto({ id: product.id, photoId }),
    onSuccess: () => (refresh(), toast.success(t("removed"))),
    onError: (err) => toast.error(errorMessage(err)),
  });
  const list = product.gallery ?? [];
  return (
    <div>
      <p className="text-ink mb-1.5 text-[13px] font-medium">{t("title")}</p>
      <div className="flex flex-wrap gap-2">
        {list.map((g) => (
          <div key={g.id} className="bg-paper relative size-20 overflow-hidden rounded-lg">
            {/* eslint-disable-next-line @next/next/no-img-element -- a stored WebP picture */}
            {g.urls?.small && <img src={g.urls.small} alt="" className="h-full w-full object-cover" />}
            <button
              type="button"
              aria-label={t("remove")}
              title={t("remove")}
              disabled={drop.isPending}
              onClick={() => drop.mutate(g.id)}
              className="absolute end-1 top-1 grid size-6 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80 disabled:opacity-50"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
        ))}
        {list.length < GALLERY_MAX && (
          <button
            type="button"
            aria-label={t("add")}
            title={t("add")}
            disabled={add.isPending}
            onClick={() => input.current?.click()}
            className="border-line text-muted hover:text-ink hover:border-ink/30 grid size-20 place-items-center rounded-lg border border-dashed"
          >
            {add.isPending ? <Spinner label={t("add")} /> : <ImagePlus className="size-5" aria-hidden />}
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) add.mutate(file);
        }}
      />
      <p className="text-muted mt-1 text-[12px]">{t("hint", { max: GALLERY_MAX })}</p>
    </div>
  );
}

/** Its other sizes and packs (one product in the app, a choice of sizes), adding one, leaving them */
export function SizesPanel({ api, product, onAddSize }) {
  const t = useTranslations("shop.products");
  const locale = useLocale();
  const format = useFormatter();
  const errorMessage = useShopError(api);
  const queryClient = useQueryClient();
  const [confirm, confirmDialog] = useConfirm();
  const leave = useMutation({
    mutationFn: () => api.service.saveProduct({ id: product.id, leaveGroup: true }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.key] });
      toast.success(t("sizes.left"));
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const sizes = product.variants ?? [];
  return (
    <div className="border-line rounded-xl border p-3">
      <div className="flex items-center gap-2">
        <Layers className="text-muted size-4 shrink-0" aria-hidden />
        <p className="text-ink text-[13px] font-medium">{t("sizes.title")}</p>
        <Button size="sm" variant="secondary" className="ms-auto" onClick={onAddSize}>
          <Plus className="size-4" aria-hidden />
          {t("sizes.add")}
        </Button>
      </div>
      {sizes.length ? (
        <ul className="mt-2 flex flex-wrap gap-2">
          {sizes.map((s) => (
            <li key={s.id} className={cn("bg-paper text-ink rounded-lg px-2.5 py-1 text-[12px]", !s.active && "opacity-60")}>
              <span className="font-medium">{pick(locale, s.sizeEn, s.sizeAr) || s.nameEn}</span>
              <span className="text-muted">
                {" "}
                · {format.number(s.price, { style: "currency", currency: "QAR" })} · {t("inStock", { count: s.stock })}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted mt-1 text-[12px]">{t("sizes.none")}</p>
      )}
      {sizes.length > 0 && (
        <Button
          size="sm"
          variant="ghost"
          className="text-muted mt-1.5 -ms-2"
          loading={leave.isPending}
          onClick={async () => {
            if (await confirm({ title: t("sizes.leaveTitle"), description: t("sizes.leaveText", { name: pick(locale, product.nameEn, product.nameAr) }), confirmLabel: t("sizes.leave") })) leave.mutate();
          }}
        >
          <Unlink className="size-4" aria-hidden />
          {t("sizes.leave")}
        </Button>
      )}
      {confirmDialog}
    </div>
  );
}

/** The main dashboard: Cleany approves or turns down a shop's new product, or hides any product, with a note */
export function ModerateDialog({ product, onClose }) {
  const t = useTranslations("shop.products");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const act = useMutation({
    mutationFn: (action) => shopService.moderate({ id: product.id, action, note: note.trim() }),
    onSuccess: (_, action) => {
      toast.success(t(`moderate.done.${action}`));
      queryClient.invalidateQueries({ queryKey: ["shop"] });
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const status = product.review?.status ?? "approved";
  const hidden = product.cleanyHidden?.hidden ?? false;
  const busy = (action) => act.isPending && act.variables === action;
  return (
    <Dialog open onClose={onClose} title={t("moderate.title", { name: pick(locale, product.nameEn, product.nameAr) })} description={t("moderate.text")} closeLabel={tc("close")}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="text-muted">{pick(locale, product.store?.nameEn, product.store?.nameAr)}</span>
          <Badge tone={status === "approved" ? "success" : status === "pending" ? "warning" : "danger"} dot>
            {t(`review.status.${status}`)}
          </Badge>
          {hidden && <Badge tone="danger">{t("review.hidden")}</Badge>}
        </div>
        {(product.review?.note || product.cleanyHidden?.note) && <p className="text-muted text-[13px]">{t("moderate.lastNote", { note: product.cleanyHidden?.note || product.review.note })}</p>}
        <Field label={t("moderate.note")} htmlFor="mo-note" hint={t("moderate.noteHint")}>
          <textarea id="mo-note" rows={3} maxLength={500} className={cn(controlClass, "h-auto min-h-20 py-2")} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          {hidden ? (
            <Button variant="secondary" loading={busy("show")} disabled={act.isPending} onClick={() => act.mutate("show")}>
              <Eye className="size-4" aria-hidden />
              {t("moderate.show")}
            </Button>
          ) : (
            <Button variant="secondary" loading={busy("hide")} disabled={act.isPending} onClick={() => act.mutate("hide")}>
              <EyeOff className="size-4" aria-hidden />
              {t("moderate.hide")}
            </Button>
          )}
          {status === "pending" && (
            <Button variant="danger" loading={busy("reject")} disabled={act.isPending} onClick={() => act.mutate("reject")}>
              <XCircle className="size-4" aria-hidden />
              {t("moderate.reject")}
            </Button>
          )}
          {status !== "approved" && (
            <Button loading={busy("approve")} disabled={act.isPending} onClick={() => act.mutate("approve")}>
              <CheckCircle2 className="size-4" aria-hidden />
              {t("moderate.approve")}
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}

/** Many products at once from an Excel or CSV file: the template, the file checked (nothing saved), then imported */
export function ImportDialog({ api, stores, initialStore, onClose }) {
  const t = useTranslations("shop.products");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useShopError(api);
  const queryClient = useQueryClient();
  const [store, setStore] = useState(initialStore || stores[0]?.key || "cleany");
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const template = useMutation({ mutationFn: () => api.service.importTemplate(), onError: (err) => toast.error(errorMessage(err)) });
  const check = useMutation({ mutationFn: () => api.service.importProducts({ store, apply: false, file }), onSuccess: setPreview, onError: (err) => toast.error(errorMessage(err)) });
  const apply = useMutation({
    mutationFn: () => api.service.importProducts({ store, apply: true, file }),
    onSuccess: (r) => {
      toast.success(t("import.done", { create: r.summary.create, update: r.summary.update }));
      queryClient.invalidateQueries({ queryKey: [api.key] });
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const s = preview?.summary;
  const fine = s ? s.create + s.update : 0;
  return (
    <Dialog open onClose={onClose} title={t("import.title")} description={t("import.text")} closeLabel={tc("close")} wide>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-3">
          {stores.length > 1 && (
            <Field label={t("shop")} htmlFor="im-store" className="min-w-56 flex-1">
              <Select id="im-store" value={store} onChange={(e) => (setStore(e.target.value), setPreview(null))}>
                {stores.map((x) => (
                  <option key={x.key} value={x.key}>
                    {pick(locale, x.nameEn, x.nameAr)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Button variant="secondary" loading={template.isPending} onClick={() => template.mutate()}>
            <Download className="size-4" aria-hidden />
            {t("import.template")}
          </Button>
        </div>
        <Field label={t("import.file")} htmlFor="im-file" hint={t("import.fileHint")}>
          <input
            id="im-file"
            type="file"
            accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className={cn(controlClass, "py-1.5")}
            onChange={(e) => (setFile(e.target.files?.[0] ?? null), setPreview(null))}
          />
        </Field>
        {preview && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              <Badge>{t("import.rows", { count: s.rows })}</Badge>
              <Badge tone="success">{t("import.create", { count: s.create })}</Badge>
              <Badge tone="brand">{t("import.update", { count: s.update })}</Badge>
              {s.errors > 0 && <Badge tone="danger">{t("import.errors", { count: s.errors })}</Badge>}
            </div>
            {s.errors > 0 && <p className="text-muted text-[13px]">{t("import.errorsLeftOut")}</p>}
            <div className="border-line max-h-80 overflow-auto rounded-lg border">
              <Table dense>
                <thead>
                  <tr>
                    <Th>{t("import.line")}</Th>
                    <Th>{t("sku")}</Th>
                    <Th>{t("product")}</Th>
                    <Th>{t("import.action")}</Th>
                    <Th>{t("import.details")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r) => {
                    const state = r.errors.length ? "error" : r.action;
                    return (
                      <tr key={r.line}>
                        <Td className="tabular-nums">{r.line}</Td>
                        <Td className="font-mono text-[12px]" dir="ltr">
                          {r.sku || "—"}
                        </Td>
                        <Td>
                          {r.nameEn || "—"}
                          {r.sizeEn && <span className="text-muted"> · {r.sizeEn}</span>}
                        </Td>
                        <Td>
                          <Badge tone={state === "error" ? "danger" : state === "create" ? "success" : "brand"}>{t(`import.actions.${state}`)}</Badge>
                        </Td>
                        <Td className="text-[12px]" dir="ltr">
                          {r.errors.map((e) => (
                            <p key={e} className="text-danger">
                              {e}
                            </p>
                          ))}
                          {r.notes.map((n) => (
                            <p key={n} className="text-muted">
                              {n}
                            </p>
                          ))}
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </div>
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          {preview ? (
            <Button disabled={!fine} loading={apply.isPending} onClick={() => apply.mutate()}>
              {t("import.apply", { count: fine })}
            </Button>
          ) : (
            <Button disabled={!file} loading={check.isPending} onClick={() => check.mutate()}>
              <FileUp className="size-4" aria-hidden />
              {t("import.check")}
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
