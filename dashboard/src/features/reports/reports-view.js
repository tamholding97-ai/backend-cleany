"use client";

import { useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, Download } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { saveBlob } from "@/lib/save-file";

// Reports: bookings, revenue, payments, order fees and wallets over a period, against the period before; a timeline
// (one measure at a time), the breakdowns and, for Cleany's team, each company and Cleany Shop. The same page serves
// a company's own Reports (`company`: no company filter, no other companies, no shop). Tables download as CSV.

const PRESETS = ["thisMonth", "lastMonth", "last30", "last90", "thisYear", "custom"];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Qatar" });
const shift = (day, n) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
function presetRange(p) {
  const t = today();
  if (p === "lastMonth") {
    const first = `${t.slice(0, 7)}-01`;
    const end = shift(first, -1);
    return { from: `${end.slice(0, 7)}-01`, to: end };
  }
  if (p === "last30") return { from: shift(t, -29), to: t };
  if (p === "last90") return { from: shift(t, -89), to: t };
  if (p === "thisYear") return { from: `${t.slice(0, 4)}-01-01`, to: t };
  return { from: `${t.slice(0, 7)}-01`, to: t };
}

/** A CSV made here (Excel reads UTF-8 with its mark; Arabic included) */
function downloadCsv(name, header, rows) {
  const cell = (v) => {
    const s = v === null || v === undefined ? "" : String(v);
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const text = "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  saveBlob(new Blob([text], { type: "text/csv;charset=utf-8" }), `${name}.csv`);
}

export function Change({ now, before, invert = false }) {
  const t = useTranslations("reports");
  if (!before) return <span className="text-muted text-[12px]">{now ? t("new") : "—"}</span>;
  const pct = Math.round(((now - before) / Math.abs(before)) * 100);
  const good = invert ? pct < 0 : pct > 0;
  return (
    <span className={cn("text-[12px] font-semibold", pct === 0 ? "text-muted" : good ? "text-success" : "text-danger")}>
      {pct > 0 ? "▲" : pct < 0 ? "▼" : ""} {Math.abs(pct)}% <span className="text-muted font-normal">{t("vsBefore")}</span>
    </span>
  );
}

export function Kpi({ label, value, now, before, note, invert }) {
  return (
    <Panel className="px-4 py-3.5">
      <p className="text-muted text-[12.5px]">{label}</p>
      <p className="text-ink text-[26px] leading-tight font-semibold tabular-nums">{value}</p>
      <div className="flex flex-wrap items-center gap-x-2">
        <Change now={now} before={before} invert={invert} />
        {note && <span className="text-muted text-[12px]">{note}</span>}
      </div>
    </Panel>
  );
}

/** One measure over time: bars from the baseline, a tooltip per bar (`counts`: the measures that are numbers, not money) */
export function Timeline({ data, measure, step, money, counts = ["received", "completed"] }) {
  const t = useTranslations("reports");
  const format = useFormatter();
  const max = Math.max(...data.map((d) => d[measure]), 0) || 1;
  const label = (k, short) =>
    step === "day"
      ? format.dateTime(new Date(`${k}T12:00:00`), short ? { day: "numeric", month: "short" } : { weekday: "short", day: "numeric", month: "short" })
      : format.dateTime(new Date(`${k}-15T12:00:00`), { month: short ? "short" : "long", year: "numeric" });
  const show = (v) => (counts.includes(measure) ? format.number(v) : money(v));
  const ticks = [0, Math.floor((data.length - 1) / 2), data.length - 1].filter((v, i, a) => a.indexOf(v) === i);
  return (
    <div>
      <div className="relative flex h-48 items-end gap-[2px]" role="img" aria-label={t("timelineAria")}>
        {[0.25, 0.5, 0.75].map((f) => (
          <div key={f} className="border-line/70 pointer-events-none absolute inset-x-0 border-t border-dashed" style={{ bottom: `${f * 100}%` }} aria-hidden />
        ))}
        {data.map((d) => (
          <div key={d.key} className="group relative flex h-full flex-1 flex-col justify-end">
            <div
              className="bg-brand min-h-[2px] rounded-t-[4px] opacity-85 transition-opacity group-hover:opacity-100"
              style={{ height: `${(d[measure] / max) * 100}%`, minHeight: d[measure] ? 3 : 1 }}
            />
            <div className="bg-ink text-surface pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-md px-2 py-1 text-[11.5px] whitespace-nowrap group-hover:block">
              {label(d.key)}: <b>{show(d[measure])}</b>
            </div>
          </div>
        ))}
      </div>
      <div className="text-muted mt-1 flex justify-between text-[11.5px]">
        {ticks.map((i) => (
          <span key={i}>{label(data[i].key, true)}</span>
        ))}
      </div>
      <p className="text-muted mt-1 text-[11.5px]">
        {t("max")}: {show(Math.max(0, ...data.map((d) => d[measure])))}
      </p>
    </div>
  );
}

export function Bars({ rows, value, label, total, show }) {
  const max = Math.max(1, ...rows.map(value));
  return (
    <ul className="flex flex-col gap-1.5">
      {rows.map((r) => (
        <li key={r.key} className="relative flex items-center justify-between gap-3 py-1 text-[13px]">
          <span className="bg-brand-soft absolute inset-y-0 start-0 rounded-md" style={{ width: `${(value(r) / max) * 100}%` }} aria-hidden />
          <span className="text-ink relative truncate ps-2">{label(r)}</span>
          <span className="text-ink relative pe-1 font-semibold tabular-nums">
            {show ? show(value(r)) : value(r)}
            {total ? <span className="text-muted ms-1 font-normal">({Math.round((value(r) / total) * 100)}%)</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function Card({ title, action, children, className }) {
  return (
    <Panel className={className}>
      <div className="border-line flex items-center justify-between gap-3 border-b px-5 py-3">
        <h2 className="text-ink text-[15px] font-semibold">{title}</h2>
        {action}
      </div>
      <div className="px-5 py-3">{children}</div>
    </Panel>
  );
}

/**
 * `load(query)` -> the report; `company`: a company's own Reports. `categories`: [{ key, nameEn, nameAr }] for the
 * filter (optional; else the ones in the report).
 */
export function ReportsView({ load, company = false }) {
  const t = useTranslations("reports");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const adminError = useErrorMessage();
  const companyError = useCompanyErrorMessage();
  const errorMessage = company ? companyError : adminError;
  const [preset, setPreset] = useState("thisMonth");
  const [custom, setCustom] = useState(presetRange("thisMonth"));
  const [companyId, setCompanyId] = useState("");
  const [category, setCategory] = useState("");
  const [measure, setMeasure] = useState("revenue");
  const range = preset === "custom" ? custom : presetRange(preset);
  const query = { ...range, companyId: company ? undefined : companyId || undefined, category: category || undefined };
  const { data, isPending, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["reports", company ? "company" : "all", query],
    queryFn: () => load(query),
    placeholderData: keepPreviousData,
  });
  // The filters' choices: kept from the last report that had them all (a filter narrows the report's own lists)
  const options = useRef({ companies: [], categories: [] });
  if (data?.companies && !companyId && !category) options.current.companies = data.companies.map((c) => ({ id: c.id, nameEn: c.nameEn, nameAr: c.nameAr }));
  if (data && !category && data.bookings.byCategory.length >= options.current.categories.length)
    options.current.categories = data.bookings.byCategory.map((c) => ({ key: c.key, nameEn: c.nameEn, nameAr: c.nameAr }));

  const name = (r) => (locale === "ar" ? r.nameAr || r.nameEn : r.nameEn || r.nameAr) || r.key || "—";
  const money = useMemo(() => (v) => format.number(v, { style: "currency", currency: "QAR", maximumFractionDigits: v % 1 ? 2 : 0 }), [format]);
  const file = (what) => `${company ? "company" : "cleany"}-report-${what}-${range.from}-to-${range.to}`;

  const filters = (
    <Panel className="mb-4 flex flex-wrap items-end gap-3 p-4">
      <label className="flex flex-col gap-1 text-[12.5px] font-medium">
        {t("period")}
        <Select className="w-44" value={preset} onChange={(e) => setPreset(e.target.value)} aria-label={t("period")}>
          {PRESETS.map((p) => (
            <option key={p} value={p}>
              {t(`preset.${p}`)}
            </option>
          ))}
        </Select>
      </label>
      {preset === "custom" && (
        <>
          <label className="flex flex-col gap-1 text-[12.5px] font-medium">
            {t("from")}
            <Input type="date" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, from: e.target.value }))} />
          </label>
          <label className="flex flex-col gap-1 text-[12.5px] font-medium">
            {t("to")}
            <Input type="date" value={custom.to} min={custom.from} max={today()} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, to: e.target.value }))} />
          </label>
        </>
      )}
      {!company && (
        <label className="flex flex-col gap-1 text-[12.5px] font-medium">
          {t("company")}
          <Select className="w-56" value={companyId} onChange={(e) => setCompanyId(e.target.value)} aria-label={t("company")}>
            <option value="">{t("allCompanies")}</option>
            {options.current.companies.map((c) => (
              <option key={c.id} value={c.id}>
                {name(c)}
              </option>
            ))}
          </Select>
        </label>
      )}
      <label className="flex flex-col gap-1 text-[12.5px] font-medium">
        {t("category")}
        <Select className="w-56" value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t("category")}>
          <option value="">{t("allCategories")}</option>
          {options.current.categories.map((c) => (
            <option key={c.key} value={c.key}>
              {name(c)}
            </option>
          ))}
        </Select>
      </label>
      {data && (
        <p className="text-muted ms-auto text-[12.5px]">
          {t("comparedWith", {
            from: format.dateTime(new Date(`${data.period.previous.from}T12:00:00`), { day: "numeric", month: "short", year: "numeric" }),
            to: format.dateTime(new Date(`${data.period.previous.to}T12:00:00`), { day: "numeric", month: "short", year: "numeric" }),
          })}
        </p>
      )}
    </Panel>
  );

  const header = <PageHeader title={t(company ? "companyTitle" : "title")} description={t(company ? "companyDescription" : "description")} />;
  if (isPending)
    return (
      <>
        {header}
        {filters}
        <div className="grid h-64 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      </>
    );
  if (isError)
    return (
      <>
        {header}
        {filters}
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
      </>
    );

  const c = data.current;
  const p = data.previous;
  const csvButton = (onClick) => (
    <Button size="sm" variant="ghost" onClick={onClick}>
      <Download className="size-4" aria-hidden />
      CSV
    </Button>
  );
  const paid = c.payments.charges + c.payments.cancellationFees;

  return (
    <>
      {header}
      {filters}
      <div className={cn("flex flex-col gap-4", isFetching && "opacity-70")}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi label={t("k.received")} value={format.number(c.bookings.received)} now={c.bookings.received} before={p.bookings.received} note={t("customers", { count: c.bookings.customers })} />
          <Kpi
            label={t("k.completed")}
            value={format.number(c.bookings.completed)}
            now={c.bookings.completed}
            before={p.bookings.completed}
            note={c.completionRate === null ? null : t("rate", { rate: c.completionRate })}
          />
          <Kpi label={t("k.revenue")} value={money(c.revenue.total)} now={c.revenue.total} before={p.revenue.total} note={c.revenue.jobs ? t("average", { amount: money(c.revenue.average) }) : null} />
          <Kpi label={t(company ? "k.feesPaid" : "k.fees")} value={money(c.orderFees.net)} now={c.orderFees.net} before={p.orderFees.net} invert={company} note={c.orderFees.refunded ? t("feesRefunded", { amount: money(c.orderFees.refunded) }) : null} />
          <Kpi label={t("k.collected")} value={money(paid)} now={paid} before={p.payments.charges + p.payments.cancellationFees} note={c.payments.refunds ? t("refunds", { amount: money(c.payments.refunds) }) : null} />
          <Kpi label={t("k.cancelled")} value={format.number(c.bookings.cancelled + c.bookings.unable)} now={c.bookings.cancelled + c.bookings.unable} before={p.bookings.cancelled + p.bookings.unable} invert note={c.bookings.unable ? t("unable", { count: c.bookings.unable }) : null} />
          <Kpi label={t("k.deposits")} value={money(c.wallets.deposits)} now={c.wallets.deposits} before={p.wallets.deposits} />
          <Kpi label={t("k.payouts")} value={money(c.wallets.payouts)} now={c.wallets.payouts} before={p.wallets.payouts} note={c.wallets.orderPayments ? t("orderPayments", { amount: money(c.wallets.orderPayments) }) : null} />
        </div>

        <Card
          title={t("overTime", { step: t(`step.${data.period.step}`) })}
          action={
            <div className="flex items-center gap-2">
              <StatusTabs label={t("measure")} value={measure} onChange={setMeasure} options={["revenue", "received", "completed", "fees"].map((m) => ({ value: m, label: t(`m.${m}`) }))} />
              {csvButton(() =>
                downloadCsv(file("timeline"), [t(`step.${data.period.step}`), t("m.received"), t("m.completed"), t("m.revenue"), t("m.fees")], data.timeline.map((x) => [x.key, x.received, x.completed, x.revenue, x.fees])),
              )}
            </div>
          }
        >
          <Timeline data={data.timeline} measure={measure} step={data.period.step} money={money} />
        </Card>

        {!company && !data.scope.companyId && (c.revenue.cleany > 0 || c.revenue.partners > 0) && (
          <Card title={t("revenueSplit")}>
            <Bars
              rows={[
                { key: "cleany", v: c.revenue.cleany },
                { key: "partners", v: c.revenue.partners },
              ]}
              value={(r) => r.v}
              label={(r) => t(`split.${r.key}`)}
              total={c.revenue.total}
              show={money}
            />
          </Card>
        )}

        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card
            title={t("byCategory")}
            action={csvButton(() =>
              downloadCsv(file("categories"), [t("category"), t("m.received"), t("m.completed"), t("m.revenue")], data.bookings.byCategory.map((x) => [name(x), x.received, x.completed, x.revenue])),
            )}
          >
            {data.bookings.byCategory.length === 0 ? (
              <p className="text-muted text-[13px]">{t("nothing")}</p>
            ) : (
              <Table dense>
                <thead>
                  <tr>
                    <Th>{t("category")}</Th>
                    <Th className="text-end">{t("m.received")}</Th>
                    <Th className="text-end">{t("m.completed")}</Th>
                    <Th className="text-end">{t("m.revenue")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.bookings.byCategory.map((x) => (
                    <tr key={x.key}>
                      <Td>{name(x)}</Td>
                      <Td className="text-end tabular-nums">{x.received}</Td>
                      <Td className="text-end tabular-nums">{x.completed}</Td>
                      <Td className="text-end tabular-nums">{money(x.revenue)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
          <Card title={t("byStatus")}>
            {data.bookings.byStatus.length === 0 ? (
              <p className="text-muted text-[13px]">{t("nothing")}</p>
            ) : (
              <Bars rows={data.bookings.byStatus} value={(r) => r.count} label={(r) => t(`status.${r.key}`)} total={c.bookings.received} />
            )}
          </Card>
          <Card
            title={t("payments")}
            action={csvButton(() => downloadCsv(file("payments"), [t("method"), t("count"), t("amount")], data.payments.byMethod.map((x) => [t(`pm.${x.key}`), x.count, x.amount])))}
          >
            {data.payments.byMethod.length === 0 ? (
              <p className="text-muted text-[13px]">{t("nothing")}</p>
            ) : (
              <Bars rows={data.payments.byMethod} value={(r) => r.amount} label={(r) => `${t(`pm.${r.key}`)} · ${r.count}`} show={money} />
            )}
            <p className={cn("mt-3 text-[13px]", data.payments.outstanding.count ? "text-ink" : "text-muted")}>
              {data.payments.outstanding.count ? t("outstanding", { count: data.payments.outstanding.count, amount: money(data.payments.outstanding.amount) }) : t("noOutstanding")}
            </p>
          </Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <Card title={t("bySource")}>
              {data.bookings.bySource.length === 0 ? (
                <p className="text-muted text-[13px]">{t("nothing")}</p>
              ) : (
                <Bars rows={data.bookings.bySource} value={(r) => r.count} label={(r) => t(`source.${r.key}`)} total={c.bookings.received} />
              )}
            </Card>
            <Card title={t("byArea")}>
              {data.bookings.byArea.length === 0 ? (
                <p className="text-muted text-[13px]">{t("nothing")}</p>
              ) : (
                <Bars rows={data.bookings.byArea} value={(r) => r.count} label={(r) => (r.key ? name(r) : t("noArea"))} />
              )}
            </Card>
          </div>
          <Card title={t("cancellations")}>
            {data.cancellations.length === 0 ? (
              <p className="text-muted text-[13px]">{t("noCancellations")}</p>
            ) : (
              <Bars rows={data.cancellations} value={(r) => r.count} label={(r) => t(`cr.${r.key}`)} />
            )}
            {data.cancellations.some((x) => x.fees) && <p className="text-muted mt-2 text-[12.5px]">{t("cancelFees", { amount: money(data.cancellations.reduce((s, x) => s + x.fees, 0)) })}</p>}
          </Card>
          {data.shop && (
            <Card title={t("shop")}>
              <div className="mb-3 grid grid-cols-3 gap-3">
                {[
                  ["placed", data.shop.current.placed, data.shop.previous.placed, format.number],
                  ["delivered", data.shop.current.delivered, data.shop.previous.delivered, format.number],
                  ["sales", data.shop.current.sales, data.shop.previous.sales, money],
                ].map(([k, now, before, f]) => (
                  <div key={k}>
                    <p className="text-muted text-[12px]">{t(`shopK.${k}`)}</p>
                    <p className="text-ink text-[18px] font-semibold tabular-nums">{f(now)}</p>
                    <Change now={now} before={before} />
                  </div>
                ))}
              </div>
              {data.shop.top.length > 0 && (
                <>
                  <p className="text-muted mb-1.5 text-[12.5px]">{t("topProducts")}</p>
                  <Bars rows={data.shop.top.map((x) => ({ ...x, key: x.id }))} value={(r) => r.qty} label={(r) => `${name(r)} · ${money(r.sales)}`} />
                </>
              )}
              <p className="text-muted mt-2 text-[12px]">{t("shopNote", { cancelled: data.shop.current.cancelled, fees: money(data.shop.current.deliveryFees) })}</p>
            </Card>
          )}
        </div>

        {data.companies && (
          <Card
            title={t("companies")}
            action={csvButton(() =>
              downloadCsv(
                file("companies"),
                [t("company"), t("m.received"), t("m.completed"), t("lost"), t("m.revenue"), t("m.fees"), t("rating"), t("balance")],
                data.companies.map((x) => [name(x), x.received, x.completed, x.lost, x.revenue, x.fees, x.rating ?? "", x.balance]),
              ),
            )}
          >
            <Table dense>
              <thead>
                <tr>
                  <Th>{t("company")}</Th>
                  <Th className="text-end">{t("m.received")}</Th>
                  <Th className="text-end">{t("m.completed")}</Th>
                  <Th className="text-end">{t("lost")}</Th>
                  <Th className="text-end">{t("m.revenue")}</Th>
                  <Th className="text-end">{t("m.fees")}</Th>
                  <Th className="text-end">{t("rating")}</Th>
                  <Th className="text-end">{t("balance")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.companies.map((x) => (
                  <tr key={x.id}>
                    <Td>
                      <button type="button" className="text-ink text-start font-medium hover:underline" onClick={() => setCompanyId(x.id)}>
                        {name(x)}
                      </button>
                      {x.kind === "cleany" && <span className="text-muted ms-1.5 text-[11.5px]">{t("own")}</span>}
                    </Td>
                    <Td className="text-end tabular-nums">{x.received}</Td>
                    <Td className="text-end tabular-nums">{x.completed}</Td>
                    <Td className="text-end tabular-nums">{x.lost}</Td>
                    <Td className="text-end tabular-nums">{money(x.revenue)}</Td>
                    <Td className="text-end tabular-nums">{x.kind === "cleany" ? "—" : money(x.fees)}</Td>
                    <Td className="text-end tabular-nums">{x.rating === null ? "—" : `${x.rating} ★ (${x.reviews})`}</Td>
                    <Td className="text-end tabular-nums">{x.kind === "cleany" ? "—" : money(x.balance)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        )}
        <p className="text-muted text-[12px]">{t(company ? "howCompany" : "how")}</p>
      </div>
    </>
  );
}
