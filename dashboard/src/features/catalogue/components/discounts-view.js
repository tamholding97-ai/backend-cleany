"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { BadgePercent, Sunrise } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { fromField } from "../catalogue-ui";
import { useDiscounts, useSaveDiscounts } from "../hooks/use-catalogue";

const DAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"];
const WINDOWS = ["morning", "afternoon", "evening"];

/** Services & pricing -> Offers & discounts: the platform's discounts (one per visit, the largest). */
export function DiscountsView() {
  const t = useTranslations("catalogue.discounts");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const { data } = useDiscounts();
  const save = useSaveDiscounts();
  const [v, setV] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (data) setV({ firstBooking: { ...data.firstBooking, pct: String(data.firstBooking.pct) }, morning: { ...data.morning, pct: String(data.morning.pct) } });
  }, [data]);

  const submit = (e) => {
    e.preventDefault();
    setError(null);
    const first = fromField(v.firstBooking.pct);
    const morning = fromField(v.morning.pct);
    if ([first, morning].some((n) => n === null || Number.isNaN(n) || n < 0 || n > 90)) return setError(t("pctInvalid"));
    if (v.morning.enabled && !v.morning.days.length) return setError(t("daysRequired"));
    save.mutate(
      { firstBooking: { enabled: v.firstBooking.enabled, pct: first }, morning: { ...v.morning, pct: morning } },
      { onSuccess: () => toast.success(t("saved")), onError: (err) => setError(errorMessage(err)) },
    );
  };
  const setFirst = (patch) => setV((s) => ({ ...s, firstBooking: { ...s.firstBooking, ...patch } }));
  const setMorning = (patch) => setV((s) => ({ ...s, morning: { ...s.morning, ...patch } }));

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {!v ? (
        <Panel className="grid h-40 place-items-center">
          <Spinner label={tc("loading")} />
        </Panel>
      ) : (
        <form onSubmit={submit} noValidate className="flex max-w-3xl flex-col gap-5">
          <Panel>
            <PanelHeader
              title={
                <span className="flex items-center gap-2">
                  <BadgePercent className="text-brand size-4" aria-hidden />
                  {t("first.title")}
                </span>
              }
              description={t("first.description")}
              actions={<Switch checked={v.firstBooking.enabled} onChange={(enabled) => setFirst({ enabled })} label={t("first.toggle")} />}
            />
            <div className={cn("p-5", !v.firstBooking.enabled && "opacity-50")}>
              <Field label={t("pct")} htmlFor="first-pct" className="max-w-40">
                <Input id="first-pct" inputMode="decimal" dir="ltr" value={v.firstBooking.pct} onChange={(e) => setFirst({ pct: e.target.value })} disabled={!v.firstBooking.enabled} />
              </Field>
            </div>
          </Panel>

          <Panel>
            <PanelHeader
              title={
                <span className="flex items-center gap-2">
                  <Sunrise className="text-brand size-4" aria-hidden />
                  {t("morning.title")}
                </span>
              }
              description={t("morning.description")}
              actions={<Switch checked={v.morning.enabled} onChange={(enabled) => setMorning({ enabled })} label={t("morning.toggle")} />}
            />
            <div className={cn("flex flex-col gap-4 p-5", !v.morning.enabled && "opacity-50")}>
              <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
                <Field label={t("pct")} htmlFor="morning-pct">
                  <Input id="morning-pct" inputMode="decimal" dir="ltr" value={v.morning.pct} onChange={(e) => setMorning({ pct: e.target.value })} disabled={!v.morning.enabled} />
                </Field>
                <Field label={t("morning.window")} htmlFor="morning-window">
                  <Select id="morning-window" value={v.morning.window} onChange={(e) => setMorning({ window: e.target.value })} disabled={!v.morning.enabled}>
                    {WINDOWS.map((w) => (
                      <option key={w} value={w}>
                        {t(`windows.${w}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <fieldset disabled={!v.morning.enabled}>
                <legend className="text-ink mb-2 text-sm font-medium">{t("morning.days")}</legend>
                <div className="flex flex-wrap gap-2">
                  {DAYS.map((d) => {
                    const on = v.morning.days.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setMorning({ days: on ? v.morning.days.filter((x) => x !== d) : DAYS.filter((x) => x === d || v.morning.days.includes(x)) })}
                        className={cn("h-9 rounded-full border px-3.5 text-[13px] font-semibold transition-colors", on ? "border-brand bg-brand-soft text-brand-strong" : "border-line text-muted hover:bg-paper")}
                      >
                        {t(`dayNames.${d}`)}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            </div>
          </Panel>

          <p className="text-muted text-[13px]">{t("rule")}</p>
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <div className="flex justify-end">
            <Button type="submit" loading={save.isPending}>
              {tc("save")}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
