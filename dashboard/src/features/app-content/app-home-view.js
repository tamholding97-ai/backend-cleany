"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, ArrowDown, ArrowUp, Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { controlClass, Input, Select } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { DragHandle, useRowDrag } from "@/components/ui/row-drag";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Switch } from "@/components/ui/switch";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { appContentService } from "@/services/app-content.service";

// Customer app -> Home & pop-up: which categories the app's Home (and Search's Browse categories) shows and in what
// order (drag, or the arrows), the next free times pop-up's rules, the Shop switches, and Home's brand line and welcome
// texts. Saved together; the app reads them at GET /api/v1/app/config.

const TEXTS = [
  ["brandLine", 80],
  ["welcomeTitle", 60],
  ["welcomeText", 200],
  ["martTitle", 40],
  ["martIntro", 160],
];

const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);

/** A text's box: two lines for the longer ones */
function TextBox({ long, ...props }) {
  return long ? (
    <textarea rows={2} className={cn(controlClass, "h-auto min-h-16 py-2")} {...props} />
  ) : (
    <Input {...props} />
  );
}

export function AppHomeView() {
  const t = useTranslations("appHome");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ["app-home"],
    queryFn: appContentService.home,
  });
  const [v, setV] = useState(null);
  useEffect(() => {
    if (data) setV(structuredClone(data.home));
  }, [data]);
  const save = useMutation({
    mutationFn: appContentService.saveHome,
    onSuccess: (fresh) => {
      queryClient.setQueryData(["app-home"], fresh);
      toast.success(t("saved"));
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const keys = v?.categories.map((c) => c.key) ?? [];
  const drag = useRowDrag(
    keys,
    (next) =>
      setV((x) => ({ ...x, categories: next.map((k) => x.categories.find((c) => c.key === k)) })),
    { disabled: save.isPending },
  );

  if (isPending || (!v && !isError))
    return (
      <>
        <PageHeader title={t("title")} description={t("description")} />
        <div className="grid h-64 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      </>
    );
  if (isError)
    return (
      <>
        <PageHeader title={t("title")} description={t("description")} />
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
      </>
    );

  const name = (key) => {
    const c = data.categories.find((x) => x.key === key);
    return c ? pick(locale, c.nameEn, c.nameAr) : key;
  };
  const move = (i, by) =>
    setV((x) => {
      const list = [...x.categories];
      const [item] = list.splice(i, 1);
      list.splice(i + by, 0, item);
      return { ...x, categories: list };
    });
  const setCat = (key, visible) =>
    setV((x) => ({
      ...x,
      categories: x.categories.map((c) => (c.key === key ? { ...c, visible } : c)),
    }));
  const setPopup = (k) => (e) => {
    const value = e?.target ? e.target.value : e;
    setV((x) => ({
      ...x,
      nextAvailable: {
        ...x.nextAvailable,
        [k]: ["everyDays", "aheadDays", "max"].includes(k) ? Number(value) : value,
      },
    }));
  };
  const changed = JSON.stringify(v) !== JSON.stringify(data.home);
  const none = !v.categories.some((c) => c.visible);
  const n = v.nextAvailable;

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel>
            <div className="border-line border-b px-5 py-3">
              <h2 className="text-ink text-[15px] font-semibold">{t("categories")}</h2>
              <p className="text-muted text-[12.5px]">{t("categoriesText")}</p>
            </div>
            <ul>
              {v.categories.map((c, i) => {
                const cat = data.categories.find((x) => x.key === c.key);
                return (
                  <li
                    key={c.key}
                    {...drag.rowProps(c.key)}
                    className={cn(
                      "border-line flex items-center gap-3 border-b px-5 py-2.5 last:border-b-0",
                      drag.rowProps(c.key).className,
                      !c.visible && "bg-paper/40",
                    )}
                  >
                    <DragHandle
                      label={t("drag", { name: name(c.key) })}
                      {...drag.handleProps(c.key)}
                    />
                    <span className="text-muted w-6 text-[12px] tabular-nums">{i + 1}</span>
                    <span
                      className={cn(
                        "flex-1 text-[13.5px]",
                        c.visible ? "text-ink font-medium" : "text-muted line-through",
                      )}
                    >
                      {name(c.key)}
                      {cat && !cat.active && (
                        <span className="text-warning ms-2 text-[12px] no-underline">
                          {t("inactive")}
                        </span>
                      )}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t("up")}
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp className="size-4" aria-hidden />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t("down")}
                      disabled={i === v.categories.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown className="size-4" aria-hidden />
                    </Button>
                    <Button
                      size="sm"
                      variant={c.visible ? "secondary" : "ghost"}
                      onClick={() => setCat(c.key, !c.visible)}
                    >
                      {c.visible ? (
                        <Eye className="size-4" aria-hidden />
                      ) : (
                        <EyeOff className="size-4" aria-hidden />
                      )}
                      {t(c.visible ? "shown" : "hidden")}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </Panel>

          <Panel>
            <div className="border-line border-b px-5 py-3">
              <h2 className="text-ink text-[15px] font-semibold">{t("texts")}</h2>
              <p className="text-muted text-[12.5px]">{t("textsText")}</p>
            </div>
            <div className="flex flex-col gap-4 p-5">
              {TEXTS.map(([k, max]) => (
                <div key={k} className="grid gap-3 sm:grid-cols-2">
                  <Field label={`${t(`textNames.${k}`)} · English`} htmlFor={`home-${k}-en`}>
                    <TextBox
                      long={max > 100}
                      id={`home-${k}-en`}
                      dir="ltr"
                      maxLength={max}
                      value={v.texts[k].en}
                      onChange={(e) =>
                        setV((x) => ({
                          ...x,
                          texts: { ...x.texts, [k]: { ...x.texts[k], en: e.target.value } },
                        }))
                      }
                    />
                  </Field>
                  <Field label={`${t(`textNames.${k}`)} · العربية`} htmlFor={`home-${k}-ar`}>
                    <TextBox
                      long={max > 100}
                      id={`home-${k}-ar`}
                      dir="rtl"
                      lang="ar"
                      maxLength={max}
                      value={v.texts[k].ar}
                      onChange={(e) =>
                        setV((x) => ({
                          ...x,
                          texts: { ...x.texts, [k]: { ...x.texts[k], ar: e.target.value } },
                        }))
                      }
                    />
                  </Field>
                </div>
              ))}
            </div>
          </Panel>
        </div>

        <div className="flex flex-col gap-4">
          <Panel className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-ink text-[15px] font-semibold">{t("popup")}</h2>
                <p className="text-muted text-[12.5px]">{t("popupText")}</p>
              </div>
              <Switch
                checked={n.enabled}
                onChange={(on) => setPopup("enabled")(on)}
                label={t("popup")}
              />
            </div>
            <div className={cn("mt-4 grid gap-3", !n.enabled && "pointer-events-none opacity-50")}>
              <Field label={t("when")} htmlFor="ah-when">
                <Select id="ah-when" value={n.when} onChange={setPopup("when")}>
                  {["open", "browse"].map((k) => (
                    <option key={k} value={k}>
                      {t(`whenOptions.${k}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("who")} htmlFor="ah-who">
                <Select id="ah-who" value={n.who} onChange={setPopup("who")}>
                  {["no_upcoming", "all"].map((k) => (
                    <option key={k} value={k}>
                      {t(`whoOptions.${k}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t("every")} htmlFor="ah-every">
                  <Select
                    id="ah-every"
                    value={String(n.everyDays)}
                    onChange={setPopup("everyDays")}
                  >
                    {[1, 3, 7].map((d) => (
                      <option key={d} value={d}>
                        {t("days", { count: d })}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t("ahead")} htmlFor="ah-ahead">
                  <Select
                    id="ah-ahead"
                    value={String(n.aheadDays)}
                    onChange={setPopup("aheadDays")}
                  >
                    {[3, 7, 14].map((d) => (
                      <option key={d} value={d}>
                        {t("days", { count: d })}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t("max")} htmlFor="ah-max">
                  <Select id="ah-max" value={String(n.max ?? 4)} onChange={setPopup("max")}>
                    {[2, 3, 4, 6].map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            </div>
          </Panel>

          <Panel className="flex flex-col gap-3 p-5">
            <h2 className="text-ink text-[15px] font-semibold">{t("shop")}</h2>
            <div className="flex items-center justify-between gap-3">
              <span className="text-ink text-[13.5px]">{t("shopTab")}</span>
              <Switch
                checked={v.shop.enabled}
                onChange={(on) => setV((x) => ({ ...x, shop: { ...x.shop, enabled: on } }))}
                label={t("shopTab")}
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-ink text-[13.5px]">{t("shopBanner")}</span>
              <Switch
                checked={v.shop.homeBanner}
                onChange={(on) => setV((x) => ({ ...x, shop: { ...x.shop, homeBanner: on } }))}
                label={t("shopBanner")}
              />
            </div>
            <p className="text-muted text-[12px]">{t("shopText")}</p>
          </Panel>
        </div>
      </div>

      <div className="border-line bg-paper/95 sticky bottom-0 z-10 mt-4 flex flex-wrap items-center justify-end gap-2 rounded-2xl border px-4 py-3 backdrop-blur">
        {none && <p className="text-danger me-auto text-[13px]">{t("noCategory")}</p>}
        <Button
          variant="secondary"
          disabled={!changed || save.isPending}
          onClick={() => setV(structuredClone(data.home))}
        >
          {tc("cancel")}
        </Button>
        <Button disabled={!changed || none} loading={save.isPending} onClick={() => save.mutate(v)}>
          {tc("save")}
        </Button>
      </div>
    </>
  );
}
