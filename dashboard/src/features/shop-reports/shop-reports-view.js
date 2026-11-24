"use client";

import { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, FileSpreadsheet, FileText } from "lucide-react";
import { toast } from "sonner";
import { ROLE_TEXT } from "@cleany/rules/company-roles";
import { PAYMENT_STATUS_TEXT, REPORT_METHOD_TEXT, REPORT_STATUS_GROUPS, REPORT_STATUS_TEXT } from "@cleany/rules/shop-reports";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { Tooltip } from "@/components/ui/tooltip";
import { Bars, Card, Kpi, Timeline } from "@/features/reports/reports-view";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { saveBlob } from "@/lib/save-file";

// The shop's reports (Cleany Mart, delivery 7, part 3): a period against the one before, filtered by shop, branch,
// payment method, driver, product, category and employee; the numbers (each one's meaning on hover and in the box at the
// end), orders and sales over time, orders by status, payments, card payments and card money, products, categories,
// branches, drivers, employees, low stock, every order, and for Cleany's team each shop. With a product or a category,
// the money is its lines and what's only counted per order shows "—". Downloads: Excel (everything) and PDF (the
// summary), in the dashboard's language.
// `service`: { report, orders, file } (services/shop-reports.service.js); `company`: a shop's company (its own shops).

const PRESETS = ["today", "yesterday", "thisWeek", "thisMonth", "lastMonth", "last30", "thisYear", "custom"];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Qatar" });
const shift = (day, n) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
function presetRange(p) {
  const t = today();
  if (p === "today") return { from: t, to: t };
  if (p === "yesterday") return { from: shift(t, -1), to: shift(t, -1) };
  // Qatar's week starts on Sunday
  if (p === "thisWeek") return { from: shift(t, -new Date(`${t}T00:00:00Z`).getUTCDay()), to: t };
  if (p === "lastMonth") {
    const end = shift(`${t.slice(0, 7)}-01`, -1);
    return { from: `${end.slice(0, 7)}-01`, to: end };
  }
  if (p === "last30") return { from: shift(t, -29), to: t };
  if (p === "thisYear") return { from: `${t.slice(0, 4)}-01-01`, to: t };
  return { from: `${t.slice(0, 7)}-01`, to: t };
}

/** The numbers whose rise isn't good news (red when up) */
const INVERT = ["returns", "owed"];
const TIMELINE = ["sales", "placed", "delivered", "refunds"];

export function ShopReportsView({ service, company = false }) {
  const t = useTranslations("shopReports");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const adminError = useErrorMessage();
  const companyError = useCompanyErrorMessage();
  const errorMessage = company ? companyError : adminError;
  const [preset, setPreset] = useState("thisMonth");
  const [custom, setCustom] = useState(presetRange("thisMonth"));
  const [store, setStore] = useState("");
  const [branch, setBranch] = useState("");
  const [method, setMethod] = useState("");
  const [driver, setDriver] = useState("");
  const [product, setProduct] = useState("");
  const [category, setCategory] = useState("");
  const [employee, setEmployee] = useState("");
  const [measure, setMeasure] = useState("sales");
  const [products, setProducts] = useState("top");
  const [downloading, setDownloading] = useState(null);
  const range = preset === "custom" ? custom : presetRange(preset);
  const query = {
    ...range,
    store: store || undefined,
    branch: branch || undefined,
    method: method || undefined,
    driver: driver || undefined,
    product: product || undefined,
    category: category || undefined,
    employee: employee || undefined,
  };
  const { data, isPending, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["shop-reports", company ? "company" : "team", query],
    queryFn: () => service.report(query),
    placeholderData: keepPreviousData,
  });

  const pick = (b) => (b ? b[locale] || b.en : "");
  const name = (r) => (locale === "ar" ? r.nameAr || r.nameEn || r.name : r.nameEn || r.name || r.nameAr) || "—";
  const money = useMemo(() => (v) => format.number(v, { style: "currency", currency: "QAR", minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }), [format]);
  /** A number counted only per order: "—" with a product or a category */
  const orMoney = (v) => (v === null || v === undefined ? "—" : money(v));
  const day = (d, opts = { day: "numeric", month: "short", year: "numeric" }) => format.dateTime(new Date(`${d}T12:00:00`), opts);
  const options = data?.options;
  const several = Boolean(options && !store && options.stores.length > 1);
  const storeName = (key) => {
    const s = options?.stores.find((x) => x.key === key);
    return s ? name(s) : key;
  };

  const download = async (fmt) => {
    setDownloading(fmt);
    try {
      const blob = await service.file({ ...query, format: fmt, lang: locale });
      const shop = store || (options?.stores.length === 1 ? options.stores[0].key : "all");
      saveBlob(blob, `cleany-shop-report-${shop}-${range.from}-to-${range.to}.${fmt}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDownloading(null);
    }
  };

  const select = (label, value, onChange, choices, all, width = "w-48") => (
    <label className="flex flex-col gap-1 text-[12.5px] font-medium">
      {label}
      <Select className={width} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        <option value="">{all}</option>
        {choices.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </Select>
    </label>
  );
  const branches = (options?.branches ?? []).filter((b) => !store || b.store === store);
  const inShop = (x) => (several ? `${name(x)} · ${storeName(x.store)}` : name(x));
  const productLabel = (x) => {
    const size = locale === "ar" ? x.sizeAr || x.sizeEn : x.sizeEn;
    return `${name(x)}${size ? ` ${size}` : ""}${several ? ` · ${storeName(x.store)}` : ""}`;
  };
  const roleName = (role) => (ROLE_TEXT[role] ? ROLE_TEXT[role][locale === "ar" ? "ar" : "en"] : role);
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
      {options && options.stores.length > 1 &&
        select(
          t("shop"),
          store,
          (v) => (setStore(v), setBranch(""), setProduct(""), setCategory("")),
          options.stores.map((s) => ({ value: s.key, label: name(s) })),
          t("allShops"),
        )}
      {branches.length > 0 && select(t("branch"), branch, setBranch, branches.map((b) => ({ value: b.id, label: several ? `${name(b)} · ${storeName(b.store)}` : name(b) })), t("allBranches"))}
      {options && select(t("method"), method, setMethod, options.methods.map((m) => ({ value: m.key, label: pick(m.label) })), t("allMethods"), "w-44")}
      {options && options.drivers.length > 0 && select(t("driver"), driver, setDriver, options.drivers.map((d) => ({ value: d.id, label: name(d) })), t("allDrivers"))}
      {options &&
        options.categories.length > 0 &&
        select(
          t("category"),
          category,
          setCategory,
          options.categories.filter((c) => !store || c.store === store).map((c) => ({ value: c.id, label: inShop(c) })),
          t("allCategories"),
        )}
      {options &&
        options.products.length > 0 &&
        select(
          t("product"),
          product,
          setProduct,
          options.products.filter((x) => !store || x.store === store).map((x) => ({ value: x.id, label: productLabel(x) })),
          t("allProducts"),
          "w-56",
        )}
      {options &&
        options.employees.length > 0 &&
        select(t("employee"), employee, setEmployee, options.employees.map((u) => ({ value: u.id, label: `${name(u)} · ${roleName(u.role)}` })), t("allEmployees"), "w-56")}
      {data && (
        <p className="text-muted ms-auto text-[12.5px]">
          {t("comparedWith", { from: day(data.period.previous.from), to: day(data.period.previous.to) })}
        </p>
      )}
    </Panel>
  );

  const header = (
    <PageHeader
      title={t(company ? "companyTitle" : "title")}
      description={t(company ? "companyDescription" : "description")}
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={() => download("xlsx")} disabled={Boolean(downloading) || !data}>
            {downloading === "xlsx" ? <Spinner label={t("excel")} /> : <FileSpreadsheet className="size-4" aria-hidden />}
            {t("excel")}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => download("pdf")} disabled={Boolean(downloading) || !data}>
            {downloading === "pdf" ? <Spinner label={t("pdf")} /> : <FileText className="size-4" aria-hidden />}
            {t("pdf")}
          </Button>
        </>
      }
    />
  );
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

  const defs = Object.fromEntries(data.definitions.map((d) => [d.key, d]));
  const label = (key) => (
    <Tooltip content={pick(defs[key]?.text)} wide>
      <span tabIndex={0} className="cursor-help underline decoration-dotted decoration-1 underline-offset-[3px]">
        {pick(defs[key]?.label)}
      </span>
    </Tooltip>
  );
  const cards = data.cards;
  const note = {
    orders: t("ordersNote", { delivered: data.orders.byStatus.delivered, cancelled: data.orders.byStatus.cancelled }),
    returns: data.returns.count ? t("returnsNote", { count: data.returns.count }) : null,
    collected: data.orders.collected ? t("ordersCount", { count: data.orders.collected }) : null,
    owed: data.orders.owed ? t("ordersCount", { count: data.orders.owed }) : null,
    cleanyFees: data.cleany.back ? t("feesBack", { amount: money(data.cleany.back) }) : null,
  };
  const productRows = products === "fewest" ? data.products.fewest : products === "returned" ? data.products.returned : data.products.top;
  const productName = (p) => (
    <>
      {name(p)}
      {(p.sizeEn || p.sizeAr) && <span className="text-muted ms-1.5 text-[12px]">{locale === "ar" ? p.sizeAr || p.sizeEn : p.sizeEn}</span>}
    </>
  );
  const nothing = <p className="text-muted text-[13px]">{t("nothing")}</p>;
  // Card payments: once they're on (an online method in use), or when anything happened in the period
  const showPayments = Boolean(data.payments && (data.byMethod.some((m) => m.key === "online") || Object.values(data.payments).some((v) => v.count > 0)));

  return (
    <>
      {header}
      {filters}
      <div className={cn("flex flex-col gap-4", isFetching && "opacity-70")}>
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
          {Object.keys(cards).map((k) =>
            // With a product or a category: a number counted only per order isn't shown
            cards[k].now === null ? (
              <Panel key={k} className="px-4 py-3.5">
                <p className="text-muted text-[12.5px]">{label(k)}</p>
                <p className="text-muted text-[26px] leading-tight font-semibold">—</p>
                <p className="text-muted text-[12px]">{t("perOrder")}</p>
              </Panel>
            ) : (
              <Kpi
                key={k}
                label={label(k)}
                value={k === "orders" ? format.number(cards[k].now) : money(cards[k].now)}
                now={cards[k].now}
                before={cards[k].before}
                invert={INVERT.includes(k) || (company && k === "cleanyFees")}
                note={note[k]}
              />
            ),
          )}
        </div>
        {data.byLine && <p className="text-muted -mt-1 text-[12.5px]">{pick(data.notes.byLine)}</p>}

        <Card
          title={t("overTime", { step: t(`step.${data.period.step}`) })}
          action={<StatusTabs label={t("measure")} value={measure} onChange={setMeasure} options={TIMELINE.map((m) => ({ value: m, label: t(`m.${m}`) }))} />}
        >
          <Timeline data={data.timeline} measure={measure} step={data.period.step} money={money} counts={["placed", "delivered"]} />
        </Card>

        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <Card title={t("byStatus")}>
            {data.orders.placed === 0 ? (
              nothing
            ) : (
              <Bars rows={REPORT_STATUS_GROUPS.map((g) => ({ key: g, count: data.orders.byStatus[g] }))} value={(r) => r.count} label={(r) => pick(REPORT_STATUS_TEXT[r.key])} total={data.orders.placed} />
            )}
            {data.orders.returned > 0 && <p className="text-muted mt-2 text-[12.5px]">{t("returnedOrders", { count: data.orders.returned })}</p>}
          </Card>
          <Card title={t("byMethod")}>
            {data.orders.delivered === 0 ? nothing : <Bars rows={data.byMethod} value={(r) => r.amount} label={(r) => `${pick(r.label)} · ${format.number(r.orders)}`} show={money} />}
            {cards.owed.now !== null && (
              <p className={cn("mt-3 text-[13px]", cards.owed.now ? "text-ink" : "text-muted")}>
                {cards.owed.now ? t("owedLine", { count: data.orders.owed, amount: money(cards.owed.now) }) : t("noOwed")}
              </p>
            )}
            {data.cardNote && <p className="text-muted mt-1 text-[12.5px]">{pick(data.cardNote)}</p>}
          </Card>
          <Card title={t("returnsAndFees")}>
            <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
              {[
                ["fullReturns", format.number(data.returns.whole)],
                ["partReturns", format.number(data.returns.partial)],
                ["productsRefunded", money(data.returns.products)],
                ["feesRefunded", orMoney(data.returns.deliveryFees)],
                ["feesCharged", orMoney(data.cleany.charged)],
                ["feesGivenBack", orMoney(data.cleany.back)],
              ].map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted">{t(k)}</dt>
                  <dd className="text-ink font-semibold tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card title={t("categories")}>
            {data.categories.length === 0 ? (
              nothing
            ) : (
              <Bars rows={data.categories.slice(0, 10).map((c) => ({ ...c, key: `${c.store}:${c.key}` }))} value={(r) => r.sales} label={(r) => `${name(r)} · ${t("units", { count: r.qty })}`} show={money} />
            )}
          </Card>
        </div>

        {(showPayments || data.cardMoney) && (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            {showPayments && (
              <Card title={t("cardPayments")}>
                <dl className="grid gap-y-2 text-[13px]">
                  {[
                    ["paidByCard", data.payments.paid],
                    ["failedPayments", data.payments.failed, "text-danger"],
                    ["notFinished", data.payments.waiting],
                    ["unpaidOrders", data.payments.unpaidOrders],
                    ["refundedToCard", data.payments.refunded],
                    ["refundsWaiting", data.payments.refundsWaiting, "text-warning"],
                  ].map(([k, v, tone]) => (
                    <div key={k} className="flex items-baseline justify-between gap-3">
                      <dt className="text-muted">{t(k)}</dt>
                      <dd className={cn("text-ink font-semibold tabular-nums", v.count > 0 && tone)}>
                        {format.number(v.count)}
                        <span className="text-muted ms-2 font-normal">{money(v.amount)}</span>
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="text-muted mt-3 text-[12px]">{t("brandsLater")}</p>
              </Card>
            )}
            {data.cardMoney && (
              <Card title={t("cardMoney")}>
                <dl className="grid gap-y-2 text-[13px]">
                  {[
                    ["cardSales", data.cardMoney.sales],
                    ["cardReturns", data.cardMoney.returns],
                    ["payouts", data.cardMoney.payouts],
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-baseline justify-between gap-3">
                      <dt className="text-muted">{t(k)}</dt>
                      <dd className="text-ink font-semibold tabular-nums">
                        {money(v.amount)}
                        <span className="text-muted ms-2 font-normal">{t("times", { count: v.count })}</span>
                      </dd>
                    </div>
                  ))}
                  <div className="border-line mt-1 flex items-baseline justify-between gap-3 border-t pt-2">
                    <dt className="text-ink font-medium">{t("payableNow")}</dt>
                    <dd className="text-ink font-semibold tabular-nums">{money(data.cardMoney.payableNow)}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted">
                      {t("comingLater")}
                      {data.cardMoney.nextAt && <span className="ms-1.5 text-[12px]">· {t("nextOn", { date: day(data.cardMoney.nextAt.slice(0, 10)) })}</span>}
                    </dt>
                    <dd className="text-ink font-semibold tabular-nums">{money(data.cardMoney.coming)}</dd>
                  </div>
                </dl>
                <p className="text-muted mt-3 text-[12px]">{t("cardMoneyWhole")}</p>
              </Card>
            )}
          </div>
        )}

        <Card title={t("products")} action={<StatusTabs label={t("products")} value={products} onChange={setProducts} options={["top", "fewest", "returned"].map((v) => ({ value: v, label: t(`p.${v}`) }))} />}>
          {productRows.length === 0 ? (
            nothing
          ) : (
            <Table dense>
              <thead>
                <tr>
                  <Th>{t("product")}</Th>
                  {several && <Th>{t("shop")}</Th>}
                  <Th className="text-end">{t("sold")}</Th>
                  {products !== "fewest" && <Th className="text-end">{t("sales")}</Th>}
                  {products !== "fewest" && <Th className="text-end">{t("returnedQty")}</Th>}
                  {products === "returned" && <Th className="text-end">{t("returnedValue")}</Th>}
                  {products === "fewest" && <Th className="text-end">{t("stock")}</Th>}
                </tr>
              </thead>
              <tbody>
                {productRows.map((p) => (
                  <tr key={p.id}>
                    <Td>{productName(p)}</Td>
                    {several && <Td className="text-muted">{storeName(p.store)}</Td>}
                    <Td className="text-end tabular-nums">{format.number(p.qty)}</Td>
                    {products !== "fewest" && <Td className="text-end tabular-nums">{money(p.sales)}</Td>}
                    {products !== "fewest" && <Td className="text-end tabular-nums">{format.number(p.returnedQty)}</Td>}
                    {products === "returned" && <Td className="text-end tabular-nums">{money(p.returnedValue)}</Td>}
                    {products === "fewest" && <Td className="text-end tabular-nums">{format.number(p.stock)}</Td>}
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          {products === "top" && data.products.count > data.products.top.length && <p className="text-muted mt-2 text-[12px]">{t("moreInExcel", { count: data.products.count })}</p>}
        </Card>

        {data.shops && (
          <Card title={t("shops")}>
            <Table dense>
              <thead>
                <tr>
                  <Th>{t("shop")}</Th>
                  <Th className="text-end">{t("m.placed")}</Th>
                  <Th className="text-end">{t("m.delivered")}</Th>
                  <Th className="text-end">{t("sales")}</Th>
                  <Th className="text-end">{t("m.refunds")}</Th>
                  <Th className="text-end">{t("cleanyFees")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.shops.map((s) => (
                  <tr key={s.key}>
                    <Td>
                      <button type="button" className="text-ink text-start font-medium hover:underline" onClick={() => (setStore(s.key), setBranch(""))}>
                        {name(s)}
                      </button>
                    </Td>
                    <Td className="text-end tabular-nums">{format.number(s.placed)}</Td>
                    <Td className="text-end tabular-nums">{format.number(s.delivered)}</Td>
                    <Td className="text-end tabular-nums">{money(s.sales)}</Td>
                    <Td className="text-end tabular-nums">{orMoney(s.refunds)}</Td>
                    <Td className="text-end tabular-nums">{orMoney(s.cleanyFees)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        )}

        <Card title={t("branches")}>
          {data.branches.length === 0 ? (
            nothing
          ) : (
            <Table dense>
              <thead>
                <tr>
                  <Th>{t("branch")}</Th>
                  <Th className="text-end">{t("m.placed")}</Th>
                  <Th className="text-end">{t("m.delivered")}</Th>
                  <Th className="text-end">{t("cancelled")}</Th>
                  <Th className="text-end">{t("sales")}</Th>
                  <Th className="text-end">
                    <Tooltip content={t("minutesHint")}>
                      <span tabIndex={0} className="cursor-help">
                        {t("minutes")}
                      </span>
                    </Tooltip>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {data.branches.map((b) => (
                  <tr key={b.id ?? `none:${b.store}`}>
                    <Td>
                      {b.id ? name(b) : t("noBranch")}
                      {several && <span className="text-muted ms-1.5 text-[12px]">{storeName(b.store)}</span>}
                    </Td>
                    <Td className="text-end tabular-nums">{format.number(b.placed)}</Td>
                    <Td className="text-end tabular-nums">{format.number(b.delivered)}</Td>
                    <Td className="text-end tabular-nums">{format.number(b.cancelled)}</Td>
                    <Td className="text-end tabular-nums">{money(b.sales)}</Td>
                    <Td className="text-end tabular-nums">{b.minutes === null ? "—" : format.number(b.minutes)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
        <Card title={t("drivers")}>
          {data.drivers.length === 0 ? (
            nothing
          ) : (
            <Table dense>
              <thead>
                <tr>
                  <Th>{t("driver")}</Th>
                  <Th className="text-end">{t("deliveries")}</Th>
                  <Th className="text-end">{t("cash")}</Th>
                  <Th className="text-end">{t("failed")}</Th>
                  <Th className="text-end">{t("pickups")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.drivers.map((d) => (
                  <tr key={d.id}>
                    <Td>{name(d)}</Td>
                    <Td className="text-end tabular-nums">{format.number(d.deliveries)}</Td>
                    <Td className="text-end tabular-nums">{orMoney(d.cash)}</Td>
                    <Td className={cn("text-end tabular-nums", d.failed && "text-danger")}>{format.number(d.failed)}</Td>
                    <Td className="text-end tabular-nums">{d.pickups ? (d.refunds === null ? format.number(d.pickups) : `${format.number(d.pickups)} · ${money(d.refunds)}`) : "0"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card title={t("employees")}>
          {data.employees.length === 0 ? (
            nothing
          ) : (
            <Table dense>
              <thead>
                <tr>
                  <Th>{t("employee")}</Th>
                  <Th className="text-end">{t("accepted")}</Th>
                  <Th className="text-end">{t("rejected")}</Th>
                  <Th className="text-end">{t("markedReady")}</Th>
                  <Th className="text-end">{t("givenToDriver")}</Th>
                  <Th className="text-end">{t("cashRecorded")}</Th>
                  <Th className="text-end">{t("returnsDecided")}</Th>
                  <Th className="text-end">{t("refundsMarked")}</Th>
                  <Th className="text-end">{t("stockChanges")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.employees.map((u) => (
                  <tr key={u.id}>
                    <Td>
                      <button type="button" className="text-ink text-start font-medium hover:underline" onClick={() => setEmployee(u.id)}>
                        {name(u)}
                      </button>
                      <span className="text-muted block text-[11.5px]">{roleName(u.role)}</span>
                    </Td>
                    <Td className="text-end tabular-nums">
                      {format.number(u.accepted)}
                      {u.minutesToAccept !== null && <span className="text-muted block text-[11.5px]">{t("minutesToAccept", { minutes: u.minutesToAccept })}</span>}
                    </Td>
                    <Td className="text-end tabular-nums">{format.number(u.rejected)}</Td>
                    <Td className="text-end tabular-nums">{format.number(u.ready)}</Td>
                    <Td className="text-end tabular-nums">{format.number(u.drivers)}</Td>
                    <Td className="text-end tabular-nums">{format.number(u.collected)}</Td>
                    <Td className="text-end tabular-nums">{format.number(u.returnsDecided)}</Td>
                    <Td className="text-end tabular-nums">{format.number(u.refundsMarked)}</Td>
                    <Td className="text-end tabular-nums">{format.number(u.stockChanges)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card title={t("lowStock")}>
          {data.lowStock.length === 0 ? (
            <p className="text-muted text-[13px]">{t("noLowStock")}</p>
          ) : (
            <Table dense>
              <thead>
                <tr>
                  <Th>{t("product")}</Th>
                  {several && <Th>{t("shop")}</Th>}
                  <Th className="text-end">{t("stock")}</Th>
                  <Th className="text-end">{t("lowAt")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.lowStock.map((p) => (
                  <tr key={p.id}>
                    <Td>{productName(p)}</Td>
                    {several && <Td className="text-muted">{storeName(p.store)}</Td>}
                    <Td className={cn("text-end tabular-nums", p.stock === 0 && "text-danger font-semibold")}>{format.number(p.stock)}</Td>
                    <Td className="text-muted text-end tabular-nums">{format.number(p.lowAt)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <ReportOrders key={JSON.stringify(query)} service={service} query={query} company={company} several={several} storeName={storeName} money={money} errorMessage={errorMessage} />

        <Panel className="px-5 py-4">
          <h2 className="text-ink mb-3 text-[15px] font-semibold">{t("definitions")}</h2>
          <dl className="grid gap-x-8 gap-y-3 md:grid-cols-2">
            {[
              ...data.definitions.map((d) => [d.key, pick(d.label), pick(d.text)]),
              ["employees", t("employees"), pick(data.notes.employees)],
              ["cardPayments", t("cardPayments"), pick(data.notes.payments)],
              ["cardMoney", t("cardMoney"), pick(data.notes.cardMoney)],
              ...(data.byLine ? [["perOrder", t("perOrder"), pick(data.notes.byLine)]] : []),
            ].map(([k, l, text]) => (
              <div key={k}>
                <dt className="text-ink text-[13px] font-semibold">{l}</dt>
                <dd className="text-muted text-[12.5px] leading-5">{text}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>
    </>
  );
}

/** Every order placed or delivered in the period, by where it is now, a page at a time */
function ReportOrders({ service, query, company, several, storeName, money, errorMessage }) {
  const t = useTranslations("shopReports");
  const locale = useLocale();
  const format = useFormatter();
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const q = { ...query, status: status || undefined, page, pageSize };
  const { data, isPending, isError, error } = useQuery({
    queryKey: ["shop-reports", company ? "company" : "team", "orders", q],
    queryFn: () => service.orders(q),
    placeholderData: keepPreviousData,
  });
  const pick = (b) => (b ? b[locale] || b.en : "");
  const when = (iso) => (iso ? format.dateTime(new Date(iso), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Qatar" }) : "—");
  const named = (r) => (r ? (locale === "ar" ? r.nameAr || r.nameEn || r.name : r.nameEn || r.name) : "—");
  return (
    <Panel>
      <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <h2 className="text-ink text-[15px] font-semibold">{t("orders")}</h2>
        <StatusTabs
          label={t("orders")}
          value={status}
          onChange={(v) => (setStatus(v), setPage(1))}
          options={[{ value: "", label: t("allOrders") }, ...REPORT_STATUS_GROUPS.map((g) => ({ value: g, label: pick(REPORT_STATUS_TEXT[g]) }))]}
        />
      </div>
      {isPending ? (
        <div className="grid h-32 place-items-center">
          <Spinner label={t("orders")} />
        </div>
      ) : isError ? (
        <p className="text-danger px-5 py-4 text-[13px]">{errorMessage(error)}</p>
      ) : data.orders.length === 0 ? (
        <p className="text-muted px-5 py-4 text-[13px]">{t("noOrders")}</p>
      ) : (
        <>
          <Table dense>
            <thead>
              <tr>
                <Th>{t("ref")}</Th>
                <Th>{t("placed")}</Th>
                <Th>{t("status")}</Th>
                {several && <Th>{t("shop")}</Th>}
                <Th>{t("branch")}</Th>
                <Th>{t("driver")}</Th>
                <Th>{t("payment")}</Th>
                <Th className="text-end">{t("total")}</Th>
                <Th className="text-end">{t("cleanyFee")}</Th>
                <Th className="text-end">{t("refunded")}</Th>
              </tr>
            </thead>
            <tbody>
              {data.orders.map((o) => (
                <tr key={o.id}>
                  <Td className="font-medium whitespace-nowrap" dir="ltr">
                    {o.ref}
                  </Td>
                  <Td className="text-muted whitespace-nowrap">{when(o.placedAt)}</Td>
                  <Td>
                    {pick(REPORT_STATUS_TEXT[o.group])}
                    {o.deliveredAt && <span className="text-muted block text-[11.5px]">{when(o.deliveredAt)}</span>}
                  </Td>
                  {several && <Td className="text-muted">{storeName(o.store.key)}</Td>}
                  <Td className="text-muted">{o.branch ? named(o.branch) : "—"}</Td>
                  <Td className="text-muted">{o.driver ? named(o.driver) : "—"}</Td>
                  <Td>
                    <span className="block">{pick(REPORT_METHOD_TEXT[o.payMethod]) || o.payMethod}</span>
                    <span className="text-muted text-[11.5px]">{pick(PAYMENT_STATUS_TEXT[o.paymentStatus]) || o.paymentStatus}</span>
                  </Td>
                  <Td className="text-end tabular-nums">
                    {money(o.total)}
                    {o.discount > 0 && <span className="text-muted block text-[11.5px]">{t("discountLine", { amount: money(o.discount) })}</span>}
                  </Td>
                  <Td className="text-end tabular-nums">{o.cleanyFee ? money(o.cleanyFee) : "—"}</Td>
                  <Td className={cn("text-end tabular-nums", o.refunded > 0 && "text-danger")}>{o.refunded ? money(o.refunded) : "—"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={(n) => (setPageSize(n), setPage(1))} />
        </>
      )}
    </Panel>
  );
}
