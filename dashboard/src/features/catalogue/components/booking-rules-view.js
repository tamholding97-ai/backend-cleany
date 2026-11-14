"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Calculator, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { fromField, pick } from "../catalogue-ui";
import { useBookingRules, useCatalogue, usePreview, usePreviewCompanies, useSaveBookingRules } from "../hooks/use-catalogue";

/** Services & pricing -> Booking form & rates: the rules every company's prices go through, and a price preview. */
export function BookingRulesView() {
  const t = useTranslations("catalogue.rules");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <RulesPanel />
        <PreviewPanel />
      </div>
    </>
  );
}

const ROUND = ["0.25", "0.5", "1"];

function RulesPanel() {
  const t = useTranslations("catalogue.rules");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canManage = can("catalogue.manage");
  const { data } = useBookingRules();
  const save = useSaveBookingRules();
  const [v, setV] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (data) setV({ ...Object.fromEntries(Object.entries(data).map(([k, x]) => [k, Array.isArray(x) ? x.map((r) => r.map(String)) : String(x)])) });
  }, [data]);
  if (!v) {
    return (
      <Panel className="grid h-60 place-items-center">
        <Spinner label={tc("loading")} />
      </Panel>
    );
  }
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const setRow = (i, j) => (e) => setV((s) => ({ ...s, autoWorkers: s.autoWorkers.map((r, k) => (k === i ? r.map((c, l) => (l === j ? e.target.value : c)) : r)) }));
  const submit = (e) => {
    e.preventDefault();
    setError(null);
    const body = {
      maxTypes: fromField(v.maxTypes),
      maxTypeHours: fromField(v.maxTypeHours),
      maxVisitHours: fromField(v.maxVisitHours),
      roundTo: Number(v.roundTo),
      vatRate: fromField(v.vatRate),
      materialsPerHour: fromField(v.materialsPerHour),
      autoWorkers: v.autoWorkers.map((r) => r.map(fromField)),
      confirmationNoteEn: (v.confirmationNoteEn ?? "").trim(),
      confirmationNoteAr: (v.confirmationNoteAr ?? "").trim(),
    };
    if ([body.maxTypes, body.maxTypeHours, body.maxVisitHours, body.vatRate, body.materialsPerHour, ...body.autoWorkers.flat()].some((n) => n === null || Number.isNaN(n))) {
      return setError(t("numbersRequired"));
    }
    save.mutate(body, { onSuccess: () => toast.success(t("saved")), onError: (err) => setError(errorMessage(err)) });
  };
  const fields = [
    ["maxTypes", "1"],
    ["maxTypeHours", "1"],
    ["maxVisitHours", "0.5"],
    ["vatRate", "0.01"],
    ["materialsPerHour", "0.01"],
  ];

  return (
    <Panel>
      <PanelHeader title={t("rulesTitle")} description={t("rulesDescription")} />
      <form onSubmit={submit} noValidate className="flex flex-col gap-4 p-5">
        <fieldset disabled={!canManage} className="contents">
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.map(([k]) => (
              <Field key={k} label={t(`fields.${k}`)} htmlFor={`rule-${k}`} hint={t(`hints.${k}`)}>
                <Input id={`rule-${k}`} inputMode="decimal" dir="ltr" value={v[k]} onChange={set(k)} />
              </Field>
            ))}
            <Field label={t("fields.roundTo")} htmlFor="rule-roundTo" hint={t("hints.roundTo")}>
              <Select id="rule-roundTo" value={v.roundTo} onChange={set("roundTo")} disabled={!canManage}>
                {ROUND.map((r) => (
                  <option key={r} value={r}>
                    {t(`round.${r.replace(".", "_")}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div>
            <p className="text-ink text-sm font-medium">{t("teams")}</p>
            <p className="text-muted mb-2 text-[13px]">{t("teamsHint")}</p>
            <div className="border-line overflow-hidden rounded-xl border">
              <table className="w-full text-sm">
                <thead className="bg-paper text-muted text-[12px] font-semibold tracking-wide uppercase">
                  <tr>
                    <th className="px-3 py-2 text-start font-semibold">{t("upTo")}</th>
                    <th className="px-3 py-2 text-start font-semibold">{t("team")}</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody className="divide-line divide-y">
                  {v.autoWorkers.map((r, i) => (
                    <tr key={i}>
                      <td className="px-3 py-1.5">
                        <Input aria-label={t("upToLabel", { n: i + 1 })} inputMode="decimal" dir="ltr" className="h-9" value={r[0]} onChange={setRow(i, 0)} />
                      </td>
                      <td className="px-3 py-1.5">
                        <Input aria-label={t("teamLabel", { n: i + 1 })} inputMode="numeric" dir="ltr" className="h-9" value={r[1]} onChange={setRow(i, 1)} />
                      </td>
                      <td className="px-1">
                        {canManage && v.autoWorkers.length > 1 && (
                          <Button variant="ghost" size="icon" aria-label={t("removeRow", { n: i + 1 })} onClick={() => setV((s) => ({ ...s, autoWorkers: s.autoWorkers.filter((_, k) => k !== i) }))}>
                            <Minus className="size-4" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {canManage && v.autoWorkers.length < 10 && (
              <Button variant="ghost" size="sm" className="mt-2" onClick={() => setV((s) => ({ ...s, autoWorkers: [...s.autoWorkers, ["", ""]] }))}>
                <Plus className="size-4" aria-hidden />
                {t("addRow")}
              </Button>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("fields.confirmationNoteEn")} htmlFor="rule-note-en" hint={t("hints.confirmationNote")}>
              <Input id="rule-note-en" dir="ltr" maxLength={300} value={v.confirmationNoteEn ?? ""} onChange={set("confirmationNoteEn")} />
            </Field>
            <Field label={t("fields.confirmationNoteAr")} htmlFor="rule-note-ar">
              <Input id="rule-note-ar" dir="rtl" lang="ar" maxLength={300} value={v.confirmationNoteAr ?? ""} onChange={set("confirmationNoteAr")} />
            </Field>
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        {canManage && (
          <div className="flex justify-end">
            <Button type="submit" loading={save.isPending}>
              {tc("save")}
            </Button>
          </div>
        )}
      </form>
    </Panel>
  );
}

const WINDOWS = ["morning", "afternoon", "evening"];

function PreviewPanel() {
  const t = useTranslations("catalogue.preview");
  const tp = useTranslations("servicePrice.prices");
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const { data: companiesData } = usePreviewCompanies();
  const { data: catalogue } = useCatalogue();
  const preview = usePreview();
  const companies = companiesData?.companies ?? [];
  const [v, setV] = useState({ companyId: "", category: "residential_cleaning", types: [], rooms: "3", bathrooms: "2", size: "", workers: "auto", materials: "company", date: "", window: "", firstBooking: false });
  const company = companies.find((c) => c.id === v.companyId) ?? companies[0];
  const categories = useMemo(() => (catalogue?.categories ?? []).filter((c) => !company || company.categories.includes(c.key)), [catalogue, company]);
  const category = categories.find((c) => c.key === v.category) ?? categories[0];
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const money = (n) => formatMoney(n, locale);
  const num = (n) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);
  const toggleType = (key) => setV((s) => ({ ...s, types: s.types.includes(key) ? s.types.filter((k) => k !== key) : [...s.types, key] }));
  const chosen = v.types.filter((k) => category?.types.some((x) => x.key === k));

  const run = (e) => {
    e.preventDefault();
    if (!category || !chosen.length) return;
    preview.mutate({
      companyId: company?.id,
      category: category.key,
      types: chosen,
      rooms: Number(v.rooms) || 0,
      bathrooms: Number(v.bathrooms) || 0,
      size: Number(v.size) || 0,
      workers: v.workers === "auto" ? "auto" : Number(v.workers),
      materials: v.materials,
      date: v.date || null,
      window: v.window || null,
      firstBooking: v.firstBooking,
    });
  };
  const r = preview.data;
  const typeName = (k) => {
    const x = category?.types.find((y) => y.key === k);
    return x ? pick(locale, x.nameEn, x.nameAr) : k;
  };

  return (
    <Panel>
      <PanelHeader title={t("title")} description={t("description")} />
      <form onSubmit={run} noValidate className="flex flex-col gap-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("company")} htmlFor="pv-company">
            <Select id="pv-company" value={company?.id ?? ""} onChange={(e) => setV((s) => ({ ...s, companyId: e.target.value, types: [] }))}>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(locale, c.nameEn, c.nameAr)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("category")} htmlFor="pv-category">
            <Select id="pv-category" value={category?.key ?? ""} onChange={(e) => setV((s) => ({ ...s, category: e.target.value, types: [] }))}>
              {categories.map((c) => (
                <option key={c.key} value={c.key}>
                  {pick(locale, c.nameEn, c.nameAr)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <fieldset>
          <legend className="text-ink mb-2 text-sm font-medium">{t("services")}</legend>
          <div className="flex flex-wrap gap-2">
            {(category?.types ?? []).map((x) => (
              <button
                key={x.key}
                type="button"
                aria-pressed={chosen.includes(x.key)}
                onClick={() => toggleType(x.key)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors",
                  chosen.includes(x.key) ? "border-brand bg-brand-soft text-brand-strong" : "border-line text-ink hover:bg-paper",
                )}
              >
                {pick(locale, x.nameEn, x.nameAr)}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t("rooms")} htmlFor="pv-rooms">
            <Input id="pv-rooms" inputMode="numeric" dir="ltr" value={v.rooms} onChange={set("rooms")} />
          </Field>
          <Field label={t("bathrooms")} htmlFor="pv-baths">
            <Input id="pv-baths" inputMode="numeric" dir="ltr" value={v.bathrooms} onChange={set("bathrooms")} />
          </Field>
          <Field label={t("size")} htmlFor="pv-size">
            <Input id="pv-size" inputMode="decimal" dir="ltr" value={v.size} placeholder="–" onChange={set("size")} />
          </Field>
          <Field label={t("workers")} htmlFor="pv-workers">
            <Select id="pv-workers" value={v.workers} onChange={set("workers")}>
              <option value="auto">{t("auto")}</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={String(n)}>
                  {t("workersN", { count: n })}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("materials")} htmlFor="pv-materials">
            <Select id="pv-materials" value={v.materials} onChange={set("materials")}>
              <option value="company">{t("materialsCompany")}</option>
              <option value="customer">{t("materialsCustomer")}</option>
            </Select>
          </Field>
          <Field label={t("date")} htmlFor="pv-date">
            <Input id="pv-date" type="date" dir="ltr" value={v.date} onChange={set("date")} />
          </Field>
          <Field label={t("window")} htmlFor="pv-window">
            <Select id="pv-window" value={v.window} onChange={set("window")}>
              <option value="">{t("anyTime")}</option>
              {WINDOWS.map((w) => (
                <option key={w} value={w}>
                  {t(`windows.${w}`)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={v.firstBooking} onChange={(e) => setV((s) => ({ ...s, firstBooking: e.target.checked }))} />
          {t("firstBooking")}
        </label>
        <div className="flex items-center justify-between gap-3">
          <p className="text-muted text-[13px]">{chosen.length ? null : t("chooseServices")}</p>
          <Button type="submit" loading={preview.isPending} disabled={!chosen.length}>
            <Calculator className="size-4" aria-hidden />
            {t("calculate")}
          </Button>
        </div>
      </form>

      {preview.isError && (
        <p role="alert" className="text-danger border-line border-t px-5 py-4 text-sm">
          {errorMessage(preview.error)}
        </p>
      )}
      {r && !preview.isError && (
        <div className="border-line border-t px-5 py-4">
          {r.pricing === "quote" ? (
            <p className="bg-paper rounded-lg px-4 py-3 text-sm">
              <span className="text-ink font-semibold">{t("quote")}</span> {t(`quoteReason.${r.quote ?? "asked"}`)}
            </p>
          ) : (
            <>
              <table className="w-full text-sm">
                <tbody className="divide-line divide-y">
                  {r.lines.map((l) => (
                    <tr key={l.k}>
                      <td className="py-2">
                        <span className="text-ink block font-medium">{typeName(l.k)}</span>
                        <span className="text-muted text-[12.5px]">
                          {l.rate !== null ? t("lineHourly", { hours: num(l.h), team: l.n, rate: money(l.rate) }) : t("lineFixed", { hours: num(l.h), team: l.n })}
                          {l.auto ? "" : ` · ${t("chosenHours")}`}
                        </span>
                      </td>
                      <td className="py-2 text-end tabular-nums">{money(l.amount)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td className="text-muted py-2">{t("materialsLine", { hours: num(r.hours), team: r.workers })}</td>
                    <td className="py-2 text-end tabular-nums">{money(r.materials)}</td>
                  </tr>
                  {r.discount && (
                    <tr>
                      <td className="text-success py-2">{t(`discount.${r.discount.kind}`, { pct: num(r.discount.pct) })}</td>
                      <td className="text-success py-2 text-end tabular-nums">−{money(r.discount.amount)}</td>
                    </tr>
                  )}
                  {r.vat > 0 && (
                    <tr>
                      <td className="text-muted py-2">{t("vat")}</td>
                      <td className="py-2 text-end tabular-nums">{money(r.vat)}</td>
                    </tr>
                  )}
                  <tr>
                    <td className="text-ink py-2.5 font-semibold">{t("total")}</td>
                    <td className="font-display py-2.5 text-end text-lg font-bold tabular-nums">{money(r.total)}</td>
                  </tr>
                </tbody>
              </table>
              <p className="text-muted mt-2 text-[12.5px]">
                {t("summary", { team: r.workers, hours: num(r.hours) })}
                {" · "}
                {Object.entries(r.prices)
                  .filter(([, p]) => p)
                  .map(([k, p]) => `${typeName(k)}: ${tp(p.priceType, { price: money(p.price ?? 0) })}`)
                  .join(" · ")}
              </p>
            </>
          )}
        </div>
      )}
    </Panel>
  );
}
