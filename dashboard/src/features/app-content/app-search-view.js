"use client";

import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ArrowDown, ArrowUp, Plus, SearchX, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { appContentService } from "@/services/app-content.service";

// Customer app -> Search: the popular searches the app's Search screen suggests (English and Arabic, in order), and
// what customers search: the most searched words, and the ones that found nothing (a service or product people want,
// or words to add to a product's search words).

const MAX = 12;

export function AppSearchView() {
  const t = useTranslations("appSearch");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [days, setDays] = useState(30);
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: ["search-settings", days], queryFn: () => appContentService.search({ days }), placeholderData: keepPreviousData });
  const [list, setList] = useState(null);
  useEffect(() => {
    if (data && list === null) setList(data.popular);
  }, [data, list]);
  const save = useMutation({
    mutationFn: () => appContentService.saveSearch({ popular: list.map((p) => ({ en: p.en.trim(), ar: p.ar.trim() })) }),
    onSuccess: (fresh) => {
      setList(fresh.popular);
      queryClient.invalidateQueries({ queryKey: ["search-settings"] });
      toast.success(t("saved"));
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  if (isPending || (!isError && list === null))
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
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
      </>
    );

  const changed = JSON.stringify(list) !== JSON.stringify(data.popular);
  const valid = list.every((p) => p.en.trim());
  const set = (i, k, v) => setList((l) => l.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  const move = (i, by) =>
    setList((l) => {
      const next = [...l];
      const [x] = next.splice(i, 1);
      next.splice(i + by, 0, x);
      return next;
    });
  const when = (iso) => format.dateTime(new Date(iso), { day: "numeric", month: "short" });

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel>
          <div className="border-line border-b px-5 py-3">
            <h2 className="text-ink text-[15px] font-semibold">{t("popular")}</h2>
            <p className="text-muted text-[12.5px]">{t("popularText")}</p>
          </div>
          <ul className="flex flex-col gap-2 p-4">
            {list.map((p, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="text-muted w-5 text-[12px] tabular-nums">{i + 1}</span>
                <Input aria-label={t("english")} value={p.en} maxLength={60} onChange={(e) => set(i, "en", e.target.value)} dir="ltr" placeholder={t("english")} />
                <Input aria-label={t("arabic")} value={p.ar} maxLength={60} onChange={(e) => set(i, "ar", e.target.value)} dir="rtl" placeholder={t("arabic")} />
                <Button size="sm" variant="ghost" aria-label={t("up")} disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp className="size-4" aria-hidden />
                </Button>
                <Button size="sm" variant="ghost" aria-label={t("down")} disabled={i === list.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown className="size-4" aria-hidden />
                </Button>
                <Button size="sm" variant="ghost" className="text-danger" aria-label={t("remove")} onClick={() => setList((l) => l.filter((_, j) => j !== i))}>
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </li>
            ))}
            {list.length === 0 && <p className="text-muted text-[13px]">{t("none")}</p>}
          </ul>
          <div className="border-line flex flex-wrap items-center gap-2 border-t px-4 py-3">
            <Button size="sm" variant="secondary" disabled={list.length >= MAX} onClick={() => setList((l) => [...l, { en: "", ar: "" }])}>
              <Plus className="size-4" aria-hidden />
              {t("add")}
            </Button>
            <span className="text-muted text-[12px]">{t("max", { count: MAX })}</span>
            <div className="ms-auto flex gap-2">
              <Button variant="secondary" disabled={!changed || save.isPending} onClick={() => setList(data.popular)}>
                {tc("cancel")}
              </Button>
              <Button disabled={!changed || !valid} loading={save.isPending} onClick={() => save.mutate()}>
                {tc("save")}
              </Button>
            </div>
          </div>
        </Panel>

        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-muted text-[13px]">{t("totals", { searches: data.searches, people: data.people })}</p>
            <Select aria-label={t("period")} value={String(days)} onChange={(e) => setDays(Number(e.target.value))} className="w-44">
              {[7, 30, 90].map((d) => (
                <option key={d} value={d}>
                  {t("lastDays", { count: d })}
                </option>
              ))}
            </Select>
          </div>
          <Panel>
            <h2 className="text-ink border-line border-b px-5 py-3 text-[15px] font-semibold">{t("top")}</h2>
            {data.top.length === 0 ? (
              <p className="text-muted px-5 py-4 text-[13px]">{t("noSearches")}</p>
            ) : (
              <Table dense>
                <thead>
                  <tr>
                    <Th>{t("words")}</Th>
                    <Th className="text-end">{t("people")}</Th>
                    <Th className="text-end">{t("searches")}</Th>
                    <Th className="text-end">{t("results")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.top.map((r) => (
                    <tr key={r.query}>
                      <Td dir="auto">{r.query}</Td>
                      <Td className="text-end tabular-nums">{r.people}</Td>
                      <Td className="text-end tabular-nums">{r.searches}</Td>
                      <Td className={r.results ? "text-end tabular-nums" : "text-danger text-end tabular-nums"}>{r.results}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Panel>
          <Panel>
            <div className="border-line border-b px-5 py-3">
              <h2 className="text-ink text-[15px] font-semibold">{t("noResults")}</h2>
              <p className="text-muted text-[12.5px]">{t("noResultsText")}</p>
            </div>
            {data.noResults.length === 0 ? (
              <StateMessage icon={SearchX} title={t("allFound")} />
            ) : (
              <Table dense>
                <thead>
                  <tr>
                    <Th>{t("words")}</Th>
                    <Th className="text-end">{t("people")}</Th>
                    <Th className="text-end">{t("last")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.noResults.map((r) => (
                    <tr key={r.query}>
                      <Td dir="auto">{r.query}</Td>
                      <Td className="text-end tabular-nums">{r.people}</Td>
                      <Td className="text-muted text-end">{when(r.lastAt)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
