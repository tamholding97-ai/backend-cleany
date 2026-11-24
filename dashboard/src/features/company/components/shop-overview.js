"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, AlertTriangle, ArrowRight, Boxes, CameraOff, CircleCheck, Clock, CreditCard, FileWarning, IdCard, PackageX, Scale, ShieldCheck, ShoppingBag, Store, Truck, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { Kpi, Timeline } from "@/features/reports/reports-view";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { companyShopService } from "@/services/company-shop.service";

// The company home's shop section (Cleany Mart, after delivery 8; GET /api/v1/shop/overview): what needs the shop now,
// today's and this month's numbers (counted as in Shop reports) with the last 30 days, the card money Cleany owes it,
// its stock, and what to look at. A part the login's role doesn't open doesn't come; each line opens the page (and tab)
// where it's dealt with.

const TODAY = ["orders", "netSales", "collected", "owed"];
const MONTH = ["orders", "netSales", "cleanyFees", "keeps"];
// Lower is better for the shop
const INVERT = ["owed", "cleanyFees"];
const TIMELINE = ["sales", "placed"];
const pick = (locale, v) => (v ? (locale === "ar" ? v.ar || v.en : v.en) : "");

/** One line: an icon, the words, and (with `href`) the page that deals with it */
function Line({ icon: Icon, href, tone, children }) {
  const body = (
    <>
      <Icon className={cn("size-4 shrink-0", tone === "danger" ? "text-danger" : tone === "warn" ? "text-warning" : tone === "ok" ? "text-success" : "text-muted")} aria-hidden />
      <span className="min-w-0 flex-1">{children}</span>
      {href && <ArrowRight className="text-muted size-4 shrink-0 rtl:rotate-180" aria-hidden />}
    </>
  );
  return (
    <li>
      {href ? (
        <Link href={href} className="hover:bg-paper flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] transition-colors">
          {body}
        </Link>
      ) : (
        <div className="flex items-center gap-3 px-3 py-2 text-[13.5px]">{body}</div>
      )}
    </li>
  );
}

function Block({ title, action, children }) {
  return (
    <Panel>
      <PanelHeader title={title} actions={action} className="py-3" />
      <ul className="flex flex-col gap-0.5 p-2">{children}</ul>
    </Panel>
  );
}

const linkClass = "text-brand inline-flex items-center gap-1 text-[13px] font-semibold hover:underline";

export function ShopOverview() {
  const t = useTranslations("company.overview.shop");
  const tm = useTranslations("shop.mart");
  const tr = useTranslations("shopReports");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const errorMessage = useCompanyErrorMessage();
  const { company, allows } = useCompanyAuth();
  const [measure, setMeasure] = useState("sales");
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: ["company-shop", "overview"], queryFn: companyShopService.overview, refetchInterval: 60_000 });
  const money = useMemo(() => (v) => format.number(v, { style: "currency", currency: "QAR", minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }), [format]);
  const day = (d) => format.dateTime(new Date(`${d.slice(0, 10)}T12:00:00`), { day: "numeric", month: "short" });

  const stores = company?.stores ?? [];
  const title = stores.length === 1 ? t("titleNamed", { name: pick(locale, { en: stores[0].nameEn, ar: stores[0].nameAr }) }) : t("title");
  const header = <h2 className="font-display mt-7 mb-3 text-xl font-bold">{title}</h2>;

  if (isPending)
    return (
      <section>
        {header}
        <Panel className="grid h-40 place-items-center">
          <Spinner label={tc("loading")} />
        </Panel>
      </section>
    );
  if (isError)
    return (
      <section>
        {header}
        <Panel className="flex flex-wrap items-center gap-3 p-5 text-[13.5px]">
          <AlertCircle className="text-danger size-5" aria-hidden />
          <span className="flex-1">
            {t("loadFailed")} {errorMessage(error)}
          </span>
          <Button variant="secondary" onClick={() => refetch()}>
            {tc("retry")}
          </Button>
        </Panel>
      </section>
    );

  const { needs, stock, numbers, cards, alerts } = data;
  const defs = Object.fromEntries((numbers?.definitions ?? []).map((d) => [d.key, d]));
  const label = (key) => (
    <Tooltip content={pick(locale, defs[key]?.text)} wide>
      <span tabIndex={0} className="cursor-help underline decoration-dotted decoration-1 underline-offset-[3px]">
        {pick(locale, defs[key]?.label)}
      </span>
    </Tooltip>
  );
  const kpis = (part, keys) => (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {keys.map((k) => (
        <Kpi key={k} label={label(k)} value={k === "orders" ? format.number(part.cards[k].now) : money(part.cards[k].now)} now={part.cards[k].now} before={part.cards[k].before} invert={INVERT.includes(k)} />
      ))}
    </div>
  );

  // What to look at: a shop out of the app, documents and drivers' licences running out
  const shopLines = (alerts.shops ?? []).map((s) => {
    const name = pick(locale, { en: s.nameEn, ar: s.nameAr });
    const words =
      s.status === "setup"
        ? t("shopSetup", { name, missing: s.missing.map((m) => tm(`ready.${m}`)).join(locale === "ar" ? "، " : ", ") })
        : s.status === "suspended"
          ? t("shopSuspended", { name })
          : s.status === "closed"
            ? t("shopClosed", { name })
            : t("shopOff", { name });
    return (
      <Line key={`shop-${s.key}`} icon={Store} tone="warn" href={allows(["catalogue", "stock", "shopSettings"]) ? "/company/shop" : undefined}>
        {words}
        {s.reason && <span className="text-muted block text-[12.5px]">{t("reason", { reason: s.reason })}</span>}
      </Line>
    );
  });
  const docLines = (alerts.documents ?? []).map((d) => {
    const doc = t(`doc.${d.kind}`);
    const words =
      d.expiry === "expired"
        ? t("docExpired", { doc, date: day(d.expiresOn) })
        : d.expiry === "expiring"
          ? t("docExpiring", { doc, days: d.daysLeft, date: day(d.expiresOn) })
          : d.expiry === "missing"
            ? t("docMissing", { doc })
            : t("docRenewalRejected", { doc });
    const renewal = d.renewal?.status === "pending" ? t("renewalPending") : d.renewal?.status === "rejected" && d.expiry !== "valid" ? t("renewalRejected") : null;
    return (
      <Line key={`doc-${d.kind}`} icon={FileWarning} tone={d.expiry === "expired" || d.renewal?.status === "rejected" ? "danger" : "warn"} href="/company/documents">
        {words}
        {renewal && <span className="text-muted block text-[12.5px]">{renewal}</span>}
        {d.renewal?.status === "rejected" && d.renewal.note && <span className="text-muted block text-[12.5px]">{t("note", { note: d.renewal.note })}</span>}
      </Line>
    );
  });
  const driverLines = (alerts.drivers ?? []).map((d) => {
    const name = locale === "ar" ? d.nameAr || d.name : d.name;
    return (
      <Line key={`driver-${d.id}`} icon={IdCard} tone={d.licence === "expired" ? "danger" : "warn"} href="/company/team">
        {d.licence === "expired" ? t("licenceExpired", { name, date: day(d.licenceExpiry) }) : t("licenceExpiring", { name, days: d.daysLeft, date: day(d.licenceExpiry) })}
      </Line>
    );
  });
  const lookAt = [...shopLines, ...docLines, ...driverLines];

  const o = needs?.orders;
  const r = needs?.returns;
  const waiting = needs && o.late + o.noPhoto + o.new + o.noDriver + o.failed + r.decide + r.collect > 0;

  return (
    <section aria-label={title}>
      {header}
      <div className="grid gap-4 lg:grid-cols-2">
        {needs && (
          <Block title={t("needs")}>
            {o.late > 0 && (
              <Line icon={Clock} tone="danger" href="/company/shop-orders?tab=late">
                {t("late", { count: o.late })}
              </Line>
            )}
            {o.noPhoto > 0 && (
              <Line icon={CameraOff} tone="warn" href="/company/shop-orders?tab=out">
                {t("noPhoto", { count: o.noPhoto })}
              </Line>
            )}
            {o.new > 0 && (
              <Line icon={ShoppingBag} tone="warn" href="/company/shop-orders?tab=new">
                {t("newOrders", { count: o.new })}
              </Line>
            )}
            {o.noDriver > 0 && (
              <Line icon={Truck} tone="warn" href="/company/shop-orders?tab=ready">
                {t("noDriver", { count: o.noDriver })}
              </Line>
            )}
            {o.failed > 0 && (
              <Line icon={PackageX} tone="danger" href="/company/shop-orders?tab=ready">
                {t("failed", { count: o.failed })}
              </Line>
            )}
            {r.decide > 0 && (
              <Line icon={Undo2} tone="warn" href="/company/shop-orders?tab=returns&returns=new">
                {t("returnsDecide", { count: r.decide })}
              </Line>
            )}
            {r.collect > 0 && (
              <Line icon={Undo2} tone="warn" href="/company/shop-orders?tab=returns&returns=accepted">
                {t("returnsCollect", { count: r.collect })}
              </Line>
            )}
            {!waiting && (
              <Line icon={CircleCheck} tone="ok">
                {t("allClear")}
              </Line>
            )}
            {o.out > 0 && (
              <Line icon={Truck} href="/company/shop-orders?tab=out">
                {t("onTheWay", { count: o.out })}
              </Line>
            )}
            {r.withCleany > 0 && (
              <Line icon={Scale} href="/company/shop-orders?tab=returns&returns=escalated">
                {t("withCleany", { count: r.withCleany })}
              </Line>
            )}
          </Block>
        )}

        {lookAt.length > 0 && (
          <Block title={t("lookAt")}>
            {lookAt}
          </Block>
        )}

        {stock && (
          <Block title={t("stock")}>
            {stock.out > 0 && (
              <Line icon={PackageX} tone="danger" href="/company/shop?stock=out">
                {t("out", { count: stock.out })}
              </Line>
            )}
            {stock.low > 0 && (
              <Line icon={Boxes} tone="warn" href="/company/shop?stock=low">
                {t("low", { count: stock.low })}
              </Line>
            )}
            {stock.low + stock.out === 0 && (
              <Line icon={CircleCheck} tone="ok">
                {t("stockFine")}
              </Line>
            )}
            {stock.waiting > 0 && (
              <Line icon={ShieldCheck} href="/company/shop?stock=review">
                {t("waiting", { count: stock.waiting })}
              </Line>
            )}
            {stock.turnedDown > 0 && (
              <Line icon={AlertTriangle} tone="warn" href="/company/shop?stock=review">
                {t("turnedDown", { count: stock.turnedDown })}
              </Line>
            )}
          </Block>
        )}

        {cards && (
          <Block
            title={t("cards")}
            action={
              <Link href="/company/wallet" className={linkClass}>
                {t("openWallet")}
                <ArrowRight className="size-3.5 rtl:rotate-180" aria-hidden />
              </Link>
            }
          >
            <Line icon={CreditCard} tone={cards.payableNow > 0 ? "ok" : undefined}>
              {t("payableNow")} <b className="tabular-nums">{money(cards.payableNow)}</b>
            </Line>
            <Line icon={CreditCard}>
              {t("coming")} <b className="tabular-nums">{money(cards.coming)}</b>
              {cards.nextAt && <span className="text-muted"> · {t("nextOn", { date: day(cards.nextAt) })}</span>}
            </Line>
          </Block>
        )}
      </div>

      {numbers && (
        <div className="mt-5 flex flex-col gap-5">
          <div>
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-ink text-[15px] font-semibold">{t("today")}</h3>
              <span className="text-muted text-[12.5px]">{t("vsYesterday")}</span>
            </div>
            {kpis(numbers.today, TODAY)}
          </div>
          <div>
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-ink text-[15px] font-semibold">{t("month")}</h3>
              <span className="text-muted text-[12.5px]">
                {t("vsDays", { from: day(numbers.month.previous.from), to: day(numbers.month.previous.to) })}
                <Link href="/company/shop-reports" className={cn(linkClass, "ms-3")}>
                  {t("fullReport")}
                  <ArrowRight className="size-3.5 rtl:rotate-180" aria-hidden />
                </Link>
              </span>
            </div>
            {kpis(numbers.month, MONTH)}
          </div>
          <Panel>
            <PanelHeader
              title={t("last30")}
              className="py-3"
              actions={<StatusTabs label={tr("measure")} value={measure} onChange={setMeasure} options={TIMELINE.map((m) => ({ value: m, label: tr(`m.${m}`) }))} />}
            />
            <div className="px-5 py-3">
              <Timeline data={numbers.days} measure={measure} step="day" money={money} counts={["placed"]} />
            </div>
          </Panel>
        </div>
      )}
    </section>
  );
}
