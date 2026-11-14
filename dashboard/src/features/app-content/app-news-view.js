"use client";

import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, Megaphone, Pencil, Pin, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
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
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { appContentService } from "@/services/app-content.service";
import { savePicture } from "@/services/attachments.service";
import { bookingsService } from "@/services/bookings.service";

// Customer app -> Offers & news: what the app shows behind the bell. Each item: offer, news or tip, a title and text
// in English and Arabic, a picture, an optional link (a category, a company or a web page), the days it shows, pinned
// first. A draft is only seen here; published, it shows from its start until its end.

const STAGES = ["all", "live", "scheduled", "draft", "ended"];
const TONE = { live: "success", scheduled: "brand", draft: "neutral", ended: "neutral" };
const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);
/** An ISO time as the value of an <input type="datetime-local"> (the browser's time) */
const toLocal = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromLocal = (v) => (v ? new Date(v).toISOString() : null);

export function AppNewsView() {
  const t = useTranslations("appNews");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [confirm, confirmDialog] = useConfirm();
  const [stage, setStage] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [editing, setEditing] = useState(null);
  const query = { stage, page, pageSize };
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: ["app-updates", query], queryFn: () => appContentService.updates(query), placeholderData: keepPreviousData });
  const remove = useMutation({
    mutationFn: appContentService.removeUpdate,
    onSuccess: () => {
      toast.success(t("deleted"));
      queryClient.invalidateQueries({ queryKey: ["app-updates"] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const when = (iso) => format.dateTime(new Date(iso), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus className="size-4" aria-hidden />
            {t("add")}
          </Button>
        }
      />
      <Panel>
        <div className="border-line border-b px-5 py-3">
          <StatusTabs
            label={t("stageLabel")}
            value={stage}
            onChange={(s) => {
              setStage(s);
              setPage(1);
            }}
            options={STAGES.map((s) => ({ value: s, label: `${t(`stages.${s}`)}${data?.counts?.[s] !== undefined ? ` ${data.counts[s]}` : ""}` }))}
          />
        </div>
        {isPending ? (
          <div className="grid h-64 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : data.items.length === 0 ? (
          <StateMessage icon={Megaphone} title={stage === "all" ? t("empty") : t("emptyStage")} description={stage === "all" ? t("emptyHint") : undefined} />
        ) : (
          <>
            <ul>
              {data.items.map((u) => (
                <li key={u.id} className="border-line flex gap-4 border-b px-5 py-4 last:border-b-0">
                  <div className="bg-paper h-20 w-32 shrink-0 overflow-hidden rounded-lg">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a stored WebP picture */}
                    {u.photo?.urls?.small && <img src={u.photo.urls.small} alt="" className="h-full w-full object-cover" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="brand">{t(`kinds.${u.kind}`)}</Badge>
                      <Badge tone={TONE[u.stage]} dot>
                        {t(`stages.${u.stage}`)}
                      </Badge>
                      {u.pinned && <Pin className="text-brand size-4" aria-label={t("pinned")} />}
                    </div>
                    <p className="text-ink mt-1 font-semibold">{pick(locale, u.titleEn, u.titleAr)}</p>
                    <p className="text-muted line-clamp-2 text-[13px]" dir="auto">
                      {pick(locale, u.bodyEn, u.bodyAr)}
                    </p>
                    <p className="text-muted mt-1 text-[12px]">
                      {u.endsAt ? t("showsFromTo", { from: when(u.startsAt), to: when(u.endsAt) }) : t("showsFrom", { from: when(u.startsAt) })}
                      {u.link && ` · ${t(`linkKinds.${u.link.kind}`)}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => setEditing(u)}>
                      <Pencil className="size-4" aria-hidden />
                      {t("edit")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-danger"
                      loading={remove.isPending && remove.variables === u.id}
                      onClick={async () => {
                        if (await confirm({ title: t("deleteTitle"), description: t("deleteText", { title: pick(locale, u.titleEn, u.titleAr) }), confirmLabel: t("delete") })) remove.mutate(u.id);
                      }}
                    >
                      <Trash2 className="size-4" aria-hidden />
                      {t("delete")}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}
      </Panel>
      {editing && <UpdateDialog item={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {confirmDialog}
    </>
  );
}

function UpdateDialog({ item, onClose }) {
  const t = useTranslations("appNews");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const choices = useQuery({ queryKey: ["bookings", "filters"], queryFn: bookingsService.filters, staleTime: 5 * 60_000 });
  const [v, setV] = useState(() => ({
    kind: item?.kind ?? "offer",
    titleEn: item?.titleEn ?? "",
    titleAr: item?.titleAr ?? "",
    bodyEn: item?.bodyEn ?? "",
    bodyAr: item?.bodyAr ?? "",
    linkKind: item?.link?.kind ?? "none",
    linkValue: item?.link?.value ?? "",
    buttonEn: item?.buttonEn ?? "",
    buttonAr: item?.buttonAr ?? "",
    companyId: item?.company?.id ?? "",
    startsAt: toLocal(item?.startsAt ?? new Date().toISOString()),
    endsAt: toLocal(item?.endsAt),
    status: item?.status ?? "draft",
    pinned: item?.pinned ?? false,
  }));
  const [photo, setPhoto] = useState({});
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  // A category's page or "Book now": the offer may be from one company
  const byCategory = v.linkKind === "category" || v.linkKind === "book";
  const save = useMutation({
    mutationFn: async (status) => {
      const body = {
        kind: v.kind,
        titleEn: v.titleEn.trim(),
        titleAr: v.titleAr.trim(),
        bodyEn: v.bodyEn.trim(),
        bodyAr: v.bodyAr.trim(),
        link: v.linkKind === "none" || !v.linkValue.trim() ? null : { kind: v.linkKind, value: v.linkValue.trim() },
        buttonEn: v.linkKind === "none" ? "" : v.buttonEn.trim(),
        buttonAr: v.linkKind === "none" ? "" : v.buttonAr.trim(),
        companyId: byCategory && v.companyId ? v.companyId : null,
        startsAt: fromLocal(v.startsAt) ?? undefined,
        endsAt: fromLocal(v.endsAt),
        status,
        pinned: v.pinned,
      };
      const saved = item ? await appContentService.saveUpdate({ id: item.id, ...body }) : await appContentService.createUpdate(body);
      await savePicture({ ownerType: "app_update", ownerId: saved.id, purpose: "photo", current: item?.photo ?? null, choice: photo });
      return saved;
    },
    onSuccess: (saved) => {
      toast.success(t(saved.status === "published" ? "published" : "savedDraft"));
      queryClient.invalidateQueries({ queryKey: ["app-updates"] });
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const ready = v.titleEn.trim().length > 0 && (v.linkKind === "none" || v.linkValue.trim().length > 0);
  return (
    <Dialog open onClose={onClose} title={item ? t("editTitle") : t("addTitle")} closeLabel={tc("close")} wide>
      <form noValidate className="flex flex-col gap-4" onSubmit={(e) => e.preventDefault()}>
        <div className="grid gap-4 md:grid-cols-[auto_minmax(0,1fr)]">
          <ImagePicker label={t("photo")} hint={t("photoHint")} current={item?.photo ?? null} value={photo} onChange={setPhoto} aspect="aspect-[16/9]" width="w-60" />
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("kind")} htmlFor="an-kind">
                <Select id="an-kind" value={v.kind} onChange={set("kind")}>
                  {["offer", "news", "tip"].map((k) => (
                    <option key={k} value={k}>
                      {t(`kinds.${k}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex items-end justify-between gap-2 pb-1.5">
                <span className="text-ink text-[13px]">{t("pinFirst")}</span>
                <Switch checked={v.pinned} onChange={(on) => setV((x) => ({ ...x, pinned: on }))} label={t("pinFirst")} />
              </div>
            </div>
            <Field label={t("titleEn")} htmlFor="an-ten">
              <Input id="an-ten" maxLength={120} value={v.titleEn} onChange={set("titleEn")} dir="ltr" />
            </Field>
            <Field label={t("titleAr")} htmlFor="an-tar">
              <Input id="an-tar" maxLength={120} value={v.titleAr} onChange={set("titleAr")} dir="rtl" />
            </Field>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label={t("bodyEn")} htmlFor="an-ben">
            <textarea id="an-ben" rows={4} maxLength={2000} className={cn(controlClass, "h-auto min-h-24 py-2")} value={v.bodyEn} onChange={set("bodyEn")} dir="ltr" />
          </Field>
          <Field label={t("bodyAr")} htmlFor="an-bar">
            <textarea id="an-bar" rows={4} maxLength={2000} className={cn(controlClass, "h-auto min-h-24 py-2")} value={v.bodyAr} onChange={set("bodyAr")} dir="rtl" />
          </Field>
        </div>
        <div className="grid gap-3 md:grid-cols-[200px_minmax(0,1fr)]">
          <Field label={t("link")} htmlFor="an-lk">
            <Select id="an-lk" value={v.linkKind} onChange={(e) => setV((x) => ({ ...x, linkKind: e.target.value, linkValue: "" }))}>
              {["none", "category", "book", "company", "url"].map((k) => (
                <option key={k} value={k}>
                  {t(`linkKinds.${k}`)}
                </option>
              ))}
            </Select>
          </Field>
          {byCategory || v.linkKind === "company" ? (
            <Field label={t(`linkKinds.${v.linkKind}`)} htmlFor="an-lv">
              <Select id="an-lv" value={v.linkValue} onChange={set("linkValue")}>
                <option value="">{t("choose")}</option>
                {(byCategory ? (choices.data?.categories ?? []).map((c) => [c.key, c]) : (choices.data?.companies ?? []).map((c) => [c.id, c])).map(([value, c]) => (
                  <option key={value} value={value}>
                    {pick(locale, c.nameEn, c.nameAr)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : v.linkKind === "url" ? (
            <Field label={t("linkKinds.url")} htmlFor="an-lu">
              <Input id="an-lu" type="url" placeholder="https://" value={v.linkValue} onChange={set("linkValue")} dir="ltr" />
            </Field>
          ) : (
            <div />
          )}
        </div>
        {v.linkKind !== "none" && (
          <div className={cn("grid gap-3", byCategory ? "md:grid-cols-3" : "md:grid-cols-2")}>
            {byCategory && (
              <Field label={t("company")} htmlFor="an-co" hint={t("companyHint")}>
                <Select id="an-co" value={v.companyId} onChange={set("companyId")}>
                  <option value="">{t("anyCompany")}</option>
                  {(choices.data?.companies ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {pick(locale, c.nameEn, c.nameAr)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label={t("buttonEn")} htmlFor="an-ben2" hint={t("buttonHint")}>
              <Input id="an-ben2" maxLength={30} value={v.buttonEn} onChange={set("buttonEn")} dir="ltr" />
            </Field>
            <Field label={t("buttonAr")} htmlFor="an-bar2">
              <Input id="an-bar2" maxLength={30} value={v.buttonAr} onChange={set("buttonAr")} dir="rtl" />
            </Field>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("startsAt")} htmlFor="an-from">
            <Input id="an-from" type="datetime-local" value={v.startsAt} onChange={set("startsAt")} />
          </Field>
          <Field label={t("endsAt")} htmlFor="an-to" hint={t("endsHint")}>
            <Input id="an-to" type="datetime-local" value={v.endsAt} min={v.startsAt || undefined} onChange={set("endsAt")} />
          </Field>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button variant="secondary" disabled={!ready} loading={save.isPending && save.variables === "draft"} onClick={() => save.mutate("draft")}>
            {item?.status === "published" ? t("unpublish") : t("saveDraft")}
          </Button>
          <Button disabled={!ready} loading={save.isPending && save.variables === "published"} onClick={() => save.mutate("published")}>
            {item?.status === "published" ? t("savePublished") : t("publish")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
