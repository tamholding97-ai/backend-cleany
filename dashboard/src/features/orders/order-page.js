"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, Building2, Check, MapPin, Phone, Video } from "lucide-react";
import { BOOKING_KIT } from "@cleany/rules/kits";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass, Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useAuth } from "@/features/auth/auth-provider";
import { Link } from "@/i18n/navigation";
import { bookingsService } from "@/services/bookings.service";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { ordersService } from "@/services/orders.service";
import { pick, STATUS_TONE, useWhen } from "./orders-view";

// One order (/company/orders/:id): the visit, the customer, the money and the timeline, with the next step on the
// side: accept at an exact arrival time, assign the team, on the way → arrived → start → the checklist → finish,
// the payment collected; or unable to do it.

const section = "border-line bg-surface rounded-2xl border p-4 sm:p-5";
const heading = (title, extra) => (
  <div className="mb-3 flex items-center justify-between gap-2">
    <h2 className="text-ink text-[15px] font-semibold">{title}</h2>
    {extra}
  </div>
);
const Row = ({ label, children }) => (
  <div className="flex justify-between gap-4 py-1.5 text-[13.5px]">
    <dt className="text-muted">{label}</dt>
    <dd className="text-ink text-end">{children}</dd>
  </div>
);

export function OrderPage({ id, admin = false }) {
  const t = useTranslations("orders");
  const tb = useTranslations("bookings");
  const tc = useTranslations("common");
  const companyError = useCompanyErrorMessage();
  const adminError = useErrorMessage();
  const errorMessage = admin ? adminError : companyError;
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: admin ? ["booking", id] : ["order", id],
    queryFn: () => (admin ? bookingsService.get(id) : ordersService.get(id)),
    refetchInterval: 60_000,
  });
  const list = admin ? { label: tb("title"), href: "/bookings" } : { label: t("title"), href: "/company/orders" };
  if (isPending)
    return (
      <div className="grid h-64 place-items-center">
        <Spinner label={tc("loading")} />
      </div>
    );
  if (isError)
    return (
      <>
        <Breadcrumbs items={[list, { label: t("order") }]} label={tc("breadcrumb")} />
        <StateMessage icon={AlertCircle} title={["ORDER_NOT_FOUND", "BOOKING_NOT_FOUND"].includes(error?.code) ? t("notFound") : t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
      </>
    );
  return <Loaded data={data} list={list} admin={admin} />;
}

// The form's answers shown on an order (BOOKING_KIT.fields gives each one's name, BOOKING_KIT.options its choices)
const ANSWERS = [
  ["propertyType", "property_type"],
  ["size", "size"],
  ["frequency", "frequency"],
  ["equipment", null],
  ["description", "description"],
  ["started", "started"],
  ["urgency", "urgency"],
  ["problemLocation", "problem_location"],
  ["units", "units"],
  ["requiredServices", "required_services"],
  ["contract", "contract"],
  ["facilityType", "facility_type"],
  ["totalArea", "total_area"],
  ["floors", "floors"],
  ["facilityUnits", "facility_units"],
];

/** An answer as words: a choice's name from the kit, a list joined, a number as it is */
function answerText(locale, field, value) {
  const choice = (v) => {
    const o = BOOKING_KIT.options[field]?.find((x) => x.k === v);
    return o ? pick(locale, o.en, o.ar) : String(v);
  };
  if (Array.isArray(value)) return value.map(choice).join(", ");
  return BOOKING_KIT.options[field] ? choice(value) : String(value);
}

/** The details the customer gave beyond the price's (property, the problem, the facility…) */
function Answers({ order }) {
  const t = useTranslations("orders");
  const locale = useLocale();
  const a = order.answers ?? {};
  // Only what was answered: an empty field, an empty list or a size of 0 (the form's default) says nothing
  const given = (v) => v !== undefined && v !== null && v !== "" && v !== 0 && !(Array.isArray(v) && !v.length);
  const rows = ANSWERS.filter(([key]) => given(a[key])).map(([key, field]) => {
    const label = field ? pick(locale, BOOKING_KIT.fields[field]?.en ?? key, BOOKING_KIT.fields[field]?.ar) : t("equipment");
    const value = key === "equipment" ? t(a[key] === "customer" ? "equipmentCustomer" : "equipmentCompany") : answerText(locale, field, a[key]);
    return { key, label, value: key === "size" || key === "totalArea" ? `${value} m²` : value };
  });
  if (!rows.length) return null;
  return (
    <section className={section}>
      {heading(t("details"))}
      <dl className="divide-line divide-y">
        {rows.map((r) =>
          r.key === "description" ? (
            <div key={r.key} className="py-1.5 text-[13.5px]">
              <dt className="text-muted">{r.label}</dt>
              <dd dir="auto" className="text-ink mt-0.5 whitespace-pre-line">
                {r.value}
              </dd>
            </div>
          ) : (
            <Row key={r.key} label={r.label}>
              {r.value}
            </Row>
          ),
        )}
      </dl>
    </section>
  );
}

/** A private photo or video: fetched with the sign-in, shown from an object URL (`small`: a thumbnail) */
function CustomerFile({ file, admin, label, small = false }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let alive = true;
    let objectUrl = null;
    (admin ? bookingsService.file(file.url) : ordersService.file(file.url))
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (alive) setSrc(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.url, admin]);
  const height = small ? "h-14" : "h-28";
  if (!src)
    return (
      <div className={cn("bg-paper grid place-items-center rounded-xl", height)}>
        <Spinner />
      </div>
    );
  return file.kind === "video" ? (
    <video src={src} controls preload="metadata" className={cn("border-line w-full rounded-xl border bg-black object-cover", height)} aria-label={label} />
  ) : (
    <a href={src} target="_blank" rel="noreferrer" className="border-line block overflow-hidden rounded-xl border">
      {/* eslint-disable-next-line @next/next/no-img-element -- a private photo from an object URL */}
      <img src={src} alt={label} className={cn("w-full object-cover", height)} />
    </a>
  );
}

function Loaded({ data, list, admin }) {
  const t = useTranslations("orders");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const when = useWhen();
  const o = data.order;
  const money = (v) => formatMoney(v ?? 0, locale);
  const a = o.address ?? {};
  const address = [
    a.buildingName,
    a.building && `${t("building")} ${a.building}`,
    a.floor && `${t("floor")} ${a.floor}`,
    a.unit,
    a.street,
    a.zone && `${t("zone")} ${a.zone}`,
  ]
    .filter(Boolean)
    .join(", ");
  // The map: the pin when there is one, else the link the customer pasted
  const mapHref = a.lat != null && a.lng != null ? `https://www.google.com/maps?q=${a.lat},${a.lng}` : a.mapLink;
  const files = data.files ?? [];

  return (
    <>
      <Breadcrumbs items={[list, { label: o.ref }]} label={tc("breadcrumb")} />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="text-ink text-xl font-semibold">
          <bdi>{o.ref}</bdi>
          <span className="text-muted ms-2 text-base font-normal">{pick(locale, o.category.nameEn, o.category.nameAr)}</span>
        </h1>
        <Badge tone={STATUS_TONE[o.status] ?? "neutral"} dot>
          {t(`statuses.${o.status}`)}
        </Badge>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          <section className={section}>
            {heading(t("visit"), <span className="text-ink text-[13.5px] font-medium">{when(o)}</span>)}
            {!o.startAt && (
              <p className="text-muted mb-3 text-[13px]">
                {o.immediate ? t("immediateText") : t("preferred", { window: t(`window.${o.timeWindow}`) })}
                {o.altDate && ` ${t("altDay", { day: format.dateTime(new Date(`${o.altDate}T12:00:00Z`), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) })}`}
              </p>
            )}
            <ul className="divide-line divide-y">
              {data.lines.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 py-2 text-[13.5px]">
                  <span className="text-ink flex items-center gap-2">
                    {o.status === "in_progress" || o.status === "completed" ? <Check className={cn("size-4", l.done ? "text-success" : "text-ink/20")} aria-hidden /> : null}
                    {pick(locale, l.nameEn, l.nameAr)}
                  </span>
                  <span className="text-muted tabular-nums">
                    {l.hours ? t("hoursShort", { n: l.hours }) : ""}
                    {l.amount !== null && ` · ${money(l.amount)}`}
                  </span>
                </li>
              ))}
            </ul>
            <dl className="border-line mt-2 grid gap-x-6 border-t pt-2 sm:grid-cols-3">
              <Row label={t("teamSize")}>{o.workers ?? "—"}</Row>
              <Row label={t("length")}>{o.hours ? t("hoursShort", { n: o.hours }) : "—"}</Row>
              <Row label={t("materials")}>{t(o.materials ? "materialsCompany" : "materialsCustomer")}</Row>
            </dl>
          </section>

          <Answers order={o} />

          {files.length > 0 && (
            <section className={section}>
              {heading(t("files"), <span className="text-muted text-[13px]">{files.length}</span>)}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {files.map((f, i) => (
                  <div key={f.id} className="relative">
                    <CustomerFile file={f} admin={admin} label={t(f.kind === "video" ? "videoN" : "photoN", { n: i + 1 })} />
                    {f.kind === "video" && <Video className="pointer-events-none absolute start-2 top-2 size-4 text-white drop-shadow" aria-hidden />}
                  </div>
                ))}
              </div>
            </section>
          )}

          {data.finishPhotos?.length > 0 && (
            <section className={section}>
              {heading(t("finishPhotos"), <span className="text-muted text-[13px]">{data.finishPhotos.length}</span>)}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {data.finishPhotos.map((f, i) => (
                  <CustomerFile key={f.id} file={f} admin={admin} label={t("photoN", { n: i + 1 })} />
                ))}
              </div>
            </section>
          )}

          {o.pricing === "quote" && <QuoteCards data={data} admin={admin} />}

          <section className={section}>
            {heading(t("customer"))}
            <p className="text-ink font-semibold">
              {o.customer.name}
              {o.customer.business && <span className="text-muted ms-2 font-normal">{o.customer.business}</span>}
            </p>
            <div className="mt-2 flex flex-col gap-1.5 text-[13.5px]">
              <a href={`tel:${o.customer.phone}`} className="text-brand inline-flex items-center gap-2 hover:underline" dir="ltr">
                <Phone className="size-4" aria-hidden />
                {o.customer.phone}
              </a>
              <span className="text-ink inline-flex items-start gap-2">
                <MapPin className="text-muted mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  {[o.area && pick(locale, o.area.nameEn, o.area.nameAr), address].filter(Boolean).join(" · ") || "—"}
                  {mapHref && (
                    <a href={mapHref} target="_blank" rel="noreferrer" className="text-brand ms-2 hover:underline">
                      {t("map")}
                    </a>
                  )}
                </span>
              </span>
            </div>
            {(o.instructions || a.notes) && <p className="bg-paper text-ink mt-3 rounded-xl px-3.5 py-2.5 text-[13px] whitespace-pre-line">{[o.instructions, a.notes].filter(Boolean).join("\n")}</p>}
          </section>

          <section className={section}>
            {heading(t("events"))}
            <ol className="flex flex-col gap-3">
              {data.events.map((e) => (
                <li key={e.id} className="flex gap-3 text-[13.5px]">
                  <span className="bg-brand/60 mt-1.5 size-2 shrink-0 rounded-full" aria-hidden />
                  <div>
                    <p className="text-ink font-medium">{e.kind === "status" ? t(`statuses.${e.status}`) : t.has(`event.${e.kind.replaceAll(".", "_")}`) ? t(`event.${e.kind.replaceAll(".", "_")}`) : e.kind}</p>
                    <p className="text-muted text-[12.5px]">
                      {[format.dateTime(new Date(e.createdAt), { dateStyle: "medium", timeStyle: "short" }), e.by || (e.actorType === "customer" ? t("byCustomer") : null), [].concat(e.data?.staff ?? []).join(", ")].filter(Boolean).join(" · ")}
                    </p>
                    {e.note && <p className="text-ink/80 mt-0.5 text-[13px]">{e.note}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="flex flex-col gap-4">
          {admin ? <CleanySide data={data} /> : <NextStep data={data} />}
          <section className={section}>
            {heading(t("money"))}
            <dl className="divide-line divide-y">
              {o.money.total === null ? (
                <Row label={t("total")}>{t("byQuote")}</Row>
              ) : (
                <>
                  <Row label={t("subtotal")}>{money(o.money.subtotal)}</Row>
                  {o.money.discount > 0 && <Row label={t("discount")}>−{money(o.money.discount)}</Row>}
                  {o.money.vat > 0 && <Row label={t("vat")}>{money(o.money.vat)}</Row>}
                  <Row label={<span className="text-ink font-semibold">{t("total")}</span>}>
                    <span className="font-semibold">{money(o.money.total)}</span>
                  </Row>
                </>
              )}
              <Row label={t("payment")}>
                {o.money.paymentMethod ? t(`method.${o.money.paymentMethod}`) : "—"} · {t(`paymentStatus.${o.money.paymentStatus}`)}
              </Row>
              {o.money.collected > 0 && o.money.total !== null && o.money.collected !== o.money.total && (
                <Row label={t("collected")}>{t("collectedOf", { collected: money(o.money.collected), total: money(o.money.total) })}</Row>
              )}
              {o.money.balance > 0 && o.money.collected > 0 && (
                <Row label={<span className="text-danger">{t("stillOwed")}</span>}>
                  <span className="text-danger font-semibold">{money(o.money.balance)}</span>
                </Row>
              )}
              {o.money.fee !== null && <Row label={t("fee", { pct: o.money.feePct })}>−{money(o.money.fee)}</Row>}
            </dl>
          </section>
        </aside>
      </div>
    </>
  );
}

/** The step to take now, from where the order stands */
function NextStep({ data }) {
  const t = useTranslations("orders");
  const locale = useLocale();
  const errorMessage = useCompanyErrorMessage();
  const queryClient = useQueryClient();
  const o = data.order;
  const can = data.can;
  const [dialog, setDialog] = useState(null);
  const step = useMutation({
    mutationFn: ordersService.step,
    onSuccess: (fresh) => {
      queryClient.setQueryData(["order", o.id], fresh);
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      queryClient.invalidateQueries({ queryKey: ["schedule"] });
    },
  });
  const run = (name, body, done) =>
    step.mutateAsync({ id: o.id, step: name, body }).then(
      () => toast.success(t(`done.${done}`)),
      (err) => {
        toast.error(errorMessage(err));
        throw err;
      },
    );
  const quick = (name, done) => () => run(name, {}, done).catch(() => {});
  const [ticks, setTicks] = useState(() => data.lines.filter((l) => l.done).map((l) => l.id));

  const buttons = [];
  if (can.scheduleVisit) buttons.push(<Button key="visit" variant={o.status === "visit_scheduled" ? "secondary" : "primary"} onClick={() => setDialog("visit")}>{t(o.status === "visit_scheduled" ? "step.moveVisit" : "step.scheduleVisit")}</Button>);
  if (can.inspect) buttons.push(<Button key="inspect" onClick={() => setDialog("inspect")}>{t("step.inspect")}</Button>);
  if (can.sendFinal) buttons.push(<Button key="final" variant={o.status === "inspected" ? "primary" : "secondary"} onClick={() => setDialog("final")}>{t(o.status === "quote_sent" ? "step.resendFinal" : "step.sendFinal")}</Button>);
  if (can.accept) buttons.push(<Button key="accept" onClick={() => setDialog("accept")}>{t(o.pricing === "quote" ? "step.bookWork" : "step.accept")}</Button>);
  if (can.assign && !o.onTheWayAt) buttons.push(<Button key="assign" variant={o.status === "confirmed" ? "primary" : "secondary"} onClick={() => setDialog("assign")}>{t(o.status === "confirmed" ? "step.assign" : "step.changeTeam")}</Button>);
  if (can.onTheWay) buttons.push(<Button key="otw" onClick={quick("on-the-way", "onTheWay")} loading={step.isPending}>{t("step.onTheWay")}</Button>);
  if (can.arrive) buttons.push(<Button key="arr" onClick={quick("arrived", "arrive")} loading={step.isPending}>{t("step.arrive")}</Button>);
  // Start straight from assigned: On the way and Arrived are optional
  if (can.start) buttons.push(<Button key="start" variant={o.arrivedAt ? "primary" : "secondary"} onClick={quick("start", "start")} loading={step.isPending}>{t("step.start")}</Button>);
  if (can.finish) buttons.push(<Button key="finish" onClick={quick("finish", "finish")} loading={step.isPending}>{t("step.finish")}</Button>);
  if (can.collect) buttons.push(<Button key="collect" variant={o.status === "completed" ? "primary" : "secondary"} onClick={() => setDialog("collect")}>{t("step.collect")}</Button>);

  return (
    <section className="border-brand/30 bg-surface rounded-2xl border p-4 sm:p-5">
      <p className="text-muted text-[12px] font-semibold tracking-[0.14em] uppercase">{t("nextStep")}</p>
      {data.cancellation?.status === "pending" && (
        <div className="border-warning/40 bg-warning/10 mt-3 rounded-xl border p-3">
          <p className="text-ink text-[13.5px] font-semibold">{t("cancel.title")}</p>
          <p className="text-ink/80 mt-0.5 text-[13px]">{t(`cancel.reason.${data.cancellation.reason}`)}</p>
          {data.cancellation.note && <p className="text-muted mt-0.5 text-[12.5px]" dir="auto">{data.cancellation.note}</p>}
          <p className="text-muted mt-1 text-[12.5px]">
            {data.cancellation.fee > 0 ? t("cancel.fee", { pct: data.cancellation.feePct, amount: formatMoney(data.cancellation.fee, locale) }) : t("cancel.free")}
          </p>
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <Button size="sm" onClick={() => setDialog("cancel-accept")}>{t("cancel.accept")}</Button>
            <Button size="sm" variant="secondary" onClick={() => setDialog("cancel-decline")}>{t("cancel.decline")}</Button>
          </div>
        </div>
      )}
      {data.cancellation && data.cancellation.status !== "pending" && o.status !== "cancelled" && (
        <p className="text-muted mt-2 text-[12.5px]">{t(`cancel.was.${data.cancellation.status}`)}</p>
      )}
      {(() => {
        const k = o.status === "completed" && o.money.paymentStatus === "outstanding" ? "completedOwed" : o.status === "completed" && o.money.paymentStatus !== "due" ? "completedPaid" : o.status === "received" && o.pricing === "quote" ? "receivedQuote" : o.status;
        return t.has(`hint.${k}`) ? <p className="text-ink mt-1.5 text-[13.5px]">{t(`hint.${k}`, { amount: formatMoney(o.money.balance ?? 0, locale) })}</p> : null;
      })()}

      {data.team.length > 0 && (
        <div className="mt-3">
          <p className="text-muted text-[12px] font-medium">{t("team")}</p>
          <p className="text-ink text-[13.5px] font-medium">{data.team.map((m) => pick(locale, m.name, m.nameAr)).join(", ")}</p>
        </div>
      )}

      {o.status === "in_progress" && (
        <fieldset className="mt-3">
          <legend className="text-muted mb-1.5 text-[12px] font-medium">{t("checklist")}</legend>
          <div className="flex flex-col gap-1.5">
            {data.lines.map((l) => (
              <label key={l.id} className="border-line flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-[13px]">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--color-brand)]"
                  checked={ticks.includes(l.id)}
                  onChange={() => {
                    const next = ticks.includes(l.id) ? ticks.filter((x) => x !== l.id) : [...ticks, l.id];
                    setTicks(next);
                    step.mutate({ id: o.id, step: "checklist", body: { done: next } }, { onError: (err) => toast.error(errorMessage(err)) });
                  }}
                />
                {pick(locale, l.nameEn, l.nameAr)}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {buttons.length > 0 ? <div className="mt-4 flex flex-col gap-2 [&>button]:w-full">{buttons}</div> : <p className="text-muted mt-3 text-[13px]">{t("nothingToDo")}</p>}
      {can.unable && (
        <button type="button" onClick={() => setDialog("unable")} className="text-danger mt-3 w-full text-center text-[13px] font-medium hover:underline">
          {t("step.unable")}
        </button>
      )}

      {dialog === "accept" && <AcceptDialog order={o} visit={data.siteVisit} onClose={() => setDialog(null)} run={run} />}
      {dialog === "visit" && <SiteVisitDialog order={o} current={data.siteVisit} onClose={() => setDialog(null)} run={run} />}
      {dialog === "inspect" && <InspectionDialog onClose={() => setDialog(null)} run={run} />}
      {dialog === "final" && <FinalQuoteDialog onClose={() => setDialog(null)} run={run} />}
      {dialog === "assign" && <AssignDialog order={o} current={data.team.map((m) => m.id)} onClose={() => setDialog(null)} run={run} />}
      {dialog === "collect" && <CollectDialog order={o} onClose={() => setDialog(null)} run={run} />}
      {dialog === "unable" && <UnableDialog onClose={() => setDialog(null)} run={run} />}
      {(dialog === "cancel-accept" || dialog === "cancel-decline") && <CancelDecisionDialog accept={dialog === "cancel-accept"} onClose={() => setDialog(null)} run={run} />}
    </section>
  );
}

const WINDOW_START = { morning: "08:00", afternoon: "12:00", evening: "16:00" };

function AcceptDialog({ order: o, visit, onClose, run }) {
  const t = useTranslations("orders");
  const tc = useTranslations("common");
  const format = useFormatter();
  const tomorrow = new Date(Date.now() + 27 * 3600_000).toISOString().slice(0, 10);
  const quoted = o.pricing === "quote";
  // Quoted work: any day from the day after the site visit
  const firstWorkDay = visit?.start ? new Date(Date.parse(visit.start) + 3 * 3600_000 + 86_400_000).toISOString().slice(0, 10) : tomorrow;
  const days = quoted ? Array.from({ length: 14 }, (_, i) => new Date(Date.parse(firstWorkDay) + i * 86_400_000).toISOString().slice(0, 10)) : o.immediate ? [new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10), tomorrow] : [o.preferredDate, o.altDate].filter(Boolean);
  const [day, setDay] = useState(days[0]);
  const [time, setTime] = useState(WINDOW_START[o.timeWindow] ?? "09:00");
  const [saving, setSaving] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await run("accept", { start: `${day}T${time}:00+03:00` }, "accept");
      onClose();
    } catch {
      setSaving(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={t(quoted ? "bookWorkTitle" : "acceptTitle")} description={quoted ? t("bookWorkText") : o.immediate ? t("immediateText") : t("preferred", { window: t(`window.${o.timeWindow}`) })} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("day")} htmlFor="ac-day">
            <select id="ac-day" className={controlClass} value={day} onChange={(e) => setDay(e.target.value)}>
              {days.map((d, i) => (
                <option key={d} value={d}>
                  {format.dateTime(new Date(`${d}T12:00:00Z`), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}
                  {!o.immediate && !quoted && i === 1 ? ` (${t("alternative")})` : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("arrival")} htmlFor="ac-time" hint={t("qatarTime")}>
            <Input id="ac-time" type="time" step={900} dir="ltr" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        </div>
        <p className="text-muted text-[12.5px]">{t("acceptHint", { hours: o.hours ?? "?" })}</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" loading={saving}>
            {t("step.accept")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function AssignDialog({ order: o, current, onClose, run }) {
  const t = useTranslations("orders");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { data, isPending } = useQuery({ queryKey: ["order-candidates", o.id], queryFn: () => ordersService.candidates(o.id) });
  const [chosen, setChosen] = useState(current);
  const [saving, setSaving] = useState(false);
  const needed = data?.needed ?? o.workers ?? 1;
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await run("assign", { staffIds: chosen }, "assign");
      onClose();
    } catch {
      setSaving(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={t("assignTitle")} description={t("assignText", { count: needed })} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        {isPending ? (
          <Spinner label={tc("loading")} />
        ) : data.members.length === 0 ? (
          <p className="text-muted text-sm">{t("noMembers")}</p>
        ) : (
          data.members.map((m) => {
            const on = chosen.includes(m.id);
            return (
              <label key={m.id} className={cn("border-line flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm", m.free ? "cursor-pointer" : "opacity-55", on && "border-brand bg-brand-soft/40")}>
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--color-brand)]"
                  disabled={!m.free || (!on && chosen.length >= needed)}
                  checked={on}
                  onChange={() => setChosen((s) => (on ? s.filter((x) => x !== m.id) : [...s, m.id]))}
                />
                <span className="min-w-0 flex-1">
                  <span className="text-ink block font-medium">{pick(locale, m.name, m.nameAr)}</span>
                  <span className="text-muted block text-[12.5px]">{m.free ? m.jobTitle || t("free") : t(`why.${m.reason}`)}</span>
                </span>
              </label>
            );
          })
        )}
        <div className="flex items-center justify-end gap-2">
          <span className="text-muted me-auto text-[12.5px]">{t("chosen", { n: chosen.length, of: needed })}</span>
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={chosen.length !== needed} loading={saving}>
            {t("step.assign")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function CollectDialog({ order: o, onClose, run }) {
  const t = useTranslations("orders");
  const tc = useTranslations("common");
  const [method, setMethod] = useState(o.money.paymentMethod === "card_on_site" ? "card_on_site" : "cash");
  // What's still owed (the rest after a partial collection), else the total
  const [amount, setAmount] = useState(String(o.money.balance > 0 ? o.money.balance : (o.money.total ?? "")));
  const [saving, setSaving] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await run("payment", { method, amount: Number(amount) }, "collect");
      onClose();
    } catch {
      setSaving(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={t("collectTitle")} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="bg-paper flex rounded-full p-0.5">
          {["cash", "card_on_site"].map((m) => (
            <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)} className={cn("h-9 flex-1 rounded-full text-[13px] font-semibold", method === m ? "bg-surface text-ink shadow-sm" : "text-muted")}>
              {t(`method.${m}`)}
            </button>
          ))}
        </div>
        <Field label={t("amount")} htmlFor="col-amount">
          <Input id="col-amount" inputMode="decimal" dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={!(Number(amount) > 0)} loading={saving}>
            {t("step.collect")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function UnableDialog({ onClose, run }) {
  const t = useTranslations("orders");
  const tc = useTranslations("common");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await run("unable", reason.trim() ? { reason: reason.trim() } : {}, "unable");
      onClose();
    } catch {
      setSaving(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={t("unableTitle")} description={t("unableText")} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label={t("reasonOptional")} htmlFor="un-reason">
          <textarea id="un-reason" rows={3} maxLength={500} className={cn(controlClass, "h-auto min-h-20 py-2")} value={reason} onChange={(e) => setReason(e.target.value)} dir="auto" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" variant="danger" loading={saving}>
            {t("step.unable")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** The company's answer to the customer's cancellation request (accepted: cancelled, the order fee back) */
function CancelDecisionDialog({ accept, onClose, run }) {
  const t = useTranslations("orders");
  const [note, setNote] = useState("");
  const [saving, submit] = useSubmit(run, onClose);
  return (
    <FormDialog
      title={t(accept ? "cancel.acceptTitle" : "cancel.declineTitle")}
      description={t(accept ? "cancel.acceptText" : "cancel.declineText")}
      onClose={onClose}
      saving={saving}
      submitLabel={t(accept ? "cancel.accept" : "cancel.decline")}
      onSubmit={submit("cancellation", () => ({ decision: accept ? "accept" : "decline", note: note.trim() || undefined }), accept ? "cancelAccepted" : "cancelDeclined")}
    >
      <Field label={t("noteToCustomer")} htmlFor="cd-note">
        <textarea id="cd-note" rows={3} maxLength={500} className={cn(controlClass, "h-auto min-h-20 py-2")} value={note} onChange={(e) => setNote(e.target.value)} dir="auto" />
      </Field>
    </FormDialog>
  );
}

/**
 * Cleany's side of a booking (Operations -> Bookings): the company that runs it (it acts in its own pages), the team,
 * and the customer's cancellation request, which Cleany's team can answer for the company (bookings.refund)
 */
function CleanySide({ data }) {
  const t = useTranslations("orders");
  const tb = useTranslations("bookings");
  const locale = useLocale();
  const { can } = useAuth();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [deciding, setDeciding] = useState(null);
  const [note, setNote] = useState("");
  const c = data.company;
  const r = data.cancellation;
  const decide = useMutation({
    mutationFn: bookingsService.decide,
    onSuccess: (fresh) => {
      queryClient.setQueryData(["booking", data.order.id], fresh);
      queryClient.invalidateQueries({ queryKey: ["bookings"] });
      queryClient.invalidateQueries({ queryKey: ["cancellations"] });
      toast.success(tb(deciding === "accept" ? "cancelAccepted" : "cancelDeclined"));
      setDeciding(null);
      setNote("");
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <>
      <section className="border-brand/30 bg-surface rounded-2xl border p-4 sm:p-5">
        <p className="text-muted text-[12px] font-semibold tracking-[0.14em] uppercase">{tb("company")}</p>
        <div className="mt-2 flex items-center gap-3">
          <span className="bg-brand/10 text-brand grid size-10 shrink-0 place-items-center rounded-xl">
            <Building2 className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            {c.cleany ? (
              <p className="text-ink font-semibold">{pick(locale, c.nameEn, c.nameAr)}</p>
            ) : (
              <Link href={`/companies/${c.id}`} className="text-brand font-semibold hover:underline">
                {pick(locale, c.nameEn, c.nameAr)}
              </Link>
            )}
            <p className="text-muted text-[12.5px]">{c.cleany ? tb("cleanyRuns") : tb("partnerRuns")}</p>
          </div>
        </div>
        {data.team.length > 0 && (
          <div className="mt-3">
            <p className="text-muted text-[12px] font-medium">{t("team")}</p>
            <p className="text-ink text-[13.5px] font-medium">{data.team.map((m) => pick(locale, m.name, m.nameAr)).join(", ")}</p>
          </div>
        )}
      </section>

      {r && (
        <section className={cn(section, r.status === "pending" && "border-warning/40 bg-warning/5")}>
          {heading(tb("cancellation"), <Badge tone={r.status === "pending" ? "warning" : r.status === "accepted" ? "danger" : "neutral"}>{tb(`cancelStatus.${r.status}`)}</Badge>)}
          <p className="text-ink text-[13.5px]">{t(`cancel.reason.${r.reason}`)}</p>
          {r.note && <p className="text-muted mt-0.5 text-[12.5px]" dir="auto">{r.note}</p>}
          <p className="text-muted mt-1 text-[12.5px]">{r.fee > 0 ? t("cancel.fee", { pct: r.feePct, amount: formatMoney(r.fee, locale) }) : t("cancel.free")}</p>
          {r.decisionNote && <p className="text-ink/80 mt-1 text-[12.5px]" dir="auto">{r.decisionNote}</p>}
          {r.status === "pending" && can("bookings.refund") && (
            <>
              <p className="text-muted mt-3 text-[12px]">{tb("decideHint")}</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Button size="sm" onClick={() => setDeciding("accept")}>{t("cancel.accept")}</Button>
                <Button size="sm" variant="secondary" onClick={() => setDeciding("decline")}>{t("cancel.decline")}</Button>
              </div>
            </>
          )}
        </section>
      )}

      {deciding && (
        <FormDialog
          title={t(deciding === "accept" ? "cancel.acceptTitle" : "cancel.declineTitle")}
          description={tb(deciding === "accept" ? "acceptText" : "declineText")}
          onClose={() => setDeciding(null)}
          saving={decide.isPending}
          submitLabel={t(deciding === "accept" ? "cancel.accept" : "cancel.decline")}
          onSubmit={(e) => {
            e.preventDefault();
            decide.mutate({ id: r.id, decision: deciding, note: note.trim() });
          }}
        >
          <Field label={tb("noteForBoth")} htmlFor="bk-note">
            <textarea id="bk-note" rows={3} maxLength={500} className={cn(controlClass, "h-auto min-h-20 py-2")} value={note} onChange={(e) => setNote(e.target.value)} dir="auto" />
          </Field>
        </FormDialog>
      )}
    </>
  );
}

// ---------------------------------------------------------------- a request priced by quotation

/** The site visit (with the inspection's photos) and the final quotation; the initial quotation on requests from before 14 November */
function QuoteCards({ data, admin }) {
  const t = useTranslations("orders");
  const locale = useLocale();
  const format = useFormatter();
  const money = (v) => formatMoney(v ?? 0, locale);
  const when = (iso) => format.dateTime(new Date(iso), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Qatar" });
  const { initial, final } = data.quotes;
  const v = data.siteVisit;
  const tone = (status) => (status === "accepted" || status === "approved" ? "success" : status === "declined" || status === "expired" ? "danger" : "warning");
  return (
    <section className={section}>
      {heading(t("quotation"))}
      <div className={cn("grid gap-3", initial ? "md:grid-cols-3" : "md:grid-cols-2")}>
        {initial && (
          <div className="bg-paper/60 rounded-xl p-3.5">
            <p className="text-muted text-[12px] font-semibold tracking-wide uppercase">{t("initialQuote")}</p>
            <p className="text-ink mt-1 text-lg font-semibold">{money(initial.amount)}</p>
            {initial.min !== null && initial.max !== null && <p className="text-muted text-[12.5px]">{t("range", { min: money(initial.min), max: money(initial.max) })}</p>}
            {initial.note && <p className="text-ink/80 mt-1 text-[13px]">{initial.note}</p>}
            <Badge className="mt-2" tone={tone(initial.status)}>
              {t(`quoteStatus.${initial.status}`)}
            </Badge>
          </div>
        )}
        <div className="bg-paper/60 rounded-xl p-3.5">
          <p className="text-muted text-[12px] font-semibold tracking-wide uppercase">{t("siteVisit")}</p>
          {v ? (
            <>
              <p className="text-ink mt-1 text-[14px] font-semibold">{when(v.start)}</p>
              <p className="text-muted text-[12.5px]">{v.staff ?? "—"}</p>
              {v.issue && <p className="text-ink/80 mt-1 text-[13px]" dir="auto">{v.issue}</p>}
              {v.findings && <p className="text-muted text-[12.5px]" dir="auto">{v.findings}</p>}
              <Badge className="mt-2" tone={v.status === "done" ? "success" : "brand"}>
                {t(`visitStatus.${v.status}`)}
              </Badge>
              {v.photos?.length > 0 && (
                <div className="mt-2.5 grid grid-cols-4 gap-1.5" aria-label={t("inspectionPhotos")}>
                  {v.photos.map((f, i) => (
                    <CustomerFile key={f.id} file={f} admin={admin} label={t("photoN", { n: i + 1 })} small />
                  ))}
                </div>
              )}
            </>
          ) : (
            <p className="text-muted mt-1 text-[13px]">{t("notYet")}</p>
          )}
        </div>
        <div className="bg-paper/60 rounded-xl p-3.5">
          <p className="text-muted text-[12px] font-semibold tracking-wide uppercase">{t("finalQuote")}</p>
          {final ? (
            <>
              <p className="text-ink mt-1 text-lg font-semibold">{money(final.amount)}</p>
              {final.duration && <p className="text-muted text-[12.5px]">{t(`duration.${final.duration.unit}`, { n: final.duration.value })}</p>}
              <p className="text-ink/80 mt-1 text-[13px]">{final.issue}</p>
              <Badge className="mt-2" tone={tone(final.expired ? "expired" : final.status)}>
                {t(`quoteStatus.${final.expired ? "expired" : final.status}`)}
              </Badge>
            </>
          ) : (
            <p className="text-muted mt-1 text-[13px]">{t("notYet")}</p>
          )}
        </div>
      </div>
      {final && (
        <div className="border-line mt-3 grid gap-4 border-t pt-3 text-[13px] md:grid-cols-2">
          <div>
            <p className="text-muted mb-1 text-[12px] font-medium">{t("work")}</p>
            <ul className="text-ink list-disc ps-5">
              {final.work.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
          <dl>
            {final.materials.map((m, i) => (
              <Row key={i} label={`${m.name} × ${m.qty}`}>
                {money(m.amount)}
              </Row>
            ))}
            <Row label={t("labour")}>{money(final.labour)}</Row>
            <Row label={<span className="text-ink font-semibold">{t("total")}</span>}>
              <span className="font-semibold">{money(final.amount)}</span>
            </Row>
          </dl>
        </div>
      )}
    </section>
  );
}

function FormDialog({ title, description, onClose, onSubmit, saving, submitLabel, disabled, wide, children }) {
  const tc = useTranslations("common");
  return (
    <Dialog open onClose={onClose} title={title} description={description} closeLabel={tc("close")} wide={wide}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {children}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={disabled} loading={saving}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** A dialog's submit: run the step, close when it worked */
function useSubmit(run, onClose) {
  const [saving, setSaving] = useState(false);
  const submit = (stepName, body, done) => async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await run(stepName, body(), done);
      onClose();
    } catch {
      setSaving(false);
    }
  };
  return [saving, submit];
}

function SiteVisitDialog({ order: o, current, onClose, run }) {
  const t = useTranslations("orders");
  const locale = useLocale();
  const [day, setDay] = useState(current?.start ? new Date(Date.parse(current.start) + 3 * 3600_000).toISOString().slice(0, 10) : (o.preferredDate ?? new Date(Date.now() + 27 * 3600_000).toISOString().slice(0, 10)));
  const [time, setTime] = useState(WINDOW_START[o.timeWindow] ?? "10:00");
  const [staffId, setStaffId] = useState(current?.staffId ?? "");
  const start = day && time ? `${day}T${time}:00+03:00` : null;
  const { data, isFetching } = useQuery({ queryKey: ["visit-candidates", o.id, start], queryFn: () => ordersService.visitCandidates(o.id, start), enabled: Boolean(start) });
  const [saving, submit] = useSubmit(run, onClose);
  const chosenFree = data?.members.find((m) => m.id === staffId)?.free;
  return (
    <FormDialog
      title={t("visitTitle")}
      description={t("visitText")}
      onClose={onClose}
      saving={saving}
      submitLabel={t(current ? "step.moveVisit" : "step.scheduleVisit")}
      disabled={!chosenFree}
      onSubmit={submit("site-visit", () => ({ start, staffId }), "scheduleVisit")}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("day")} htmlFor="sv-day">
          <Input id="sv-day" type="date" dir="ltr" value={day} onChange={(e) => setDay(e.target.value)} />
        </Field>
        <Field label={t("arrival")} htmlFor="sv-time" hint={t("qatarTime")}>
          <Input id="sv-time" type="time" step={900} dir="ltr" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
      </div>
      <fieldset>
        <legend className="text-ink mb-1.5 text-sm font-medium">{t("technician")}</legend>
        {isFetching && !data ? (
          <Spinner />
        ) : (
          <div className="flex flex-col gap-1.5">
            {(data?.members ?? []).map((m) => (
              <label key={m.id} className={cn("border-line flex items-center gap-3 rounded-xl border px-3.5 py-2 text-sm", m.free ? "cursor-pointer" : "opacity-55", staffId === m.id && "border-brand bg-brand-soft/40")}>
                <input type="radio" name="sv-staff" className="size-4 accent-[var(--color-brand)]" disabled={!m.free} checked={staffId === m.id} onChange={() => setStaffId(m.id)} />
                <span className="min-w-0 flex-1">
                  <span className="text-ink block font-medium">{pick(locale, m.name, m.nameAr)}</span>
                  <span className="text-muted block text-[12.5px]">{m.free ? m.jobTitle || t("free") : t(`why.${m.reason}`)}</span>
                </span>
              </label>
            ))}
          </div>
        )}
      </fieldset>
    </FormDialog>
  );
}

function InspectionDialog({ onClose, run }) {
  const t = useTranslations("orders");
  const [issue, setIssue] = useState("");
  const [findings, setFindings] = useState("");
  const [saving, submit] = useSubmit(run, onClose);
  return (
    <FormDialog
      title={t("inspectTitle")}
      description={t("inspectText")}
      onClose={onClose}
      saving={saving}
      submitLabel={t("step.inspect")}
      disabled={!issue.trim()}
      onSubmit={submit("inspection", () => ({ issue: issue.trim(), findings: findings.trim() || undefined }), "inspect")}
    >
      <Field label={t("issueFound")} htmlFor="in-issue">
        <Input id="in-issue" value={issue} onChange={(e) => setIssue(e.target.value)} dir="auto" />
      </Field>
      <Field label={t("findings")} htmlFor="in-findings">
        <textarea id="in-findings" rows={4} maxLength={4000} className={cn(controlClass, "h-auto min-h-24 py-2")} value={findings} onChange={(e) => setFindings(e.target.value)} dir="auto" />
      </Field>
    </FormDialog>
  );
}

function FinalQuoteDialog({ onClose, run }) {
  const t = useTranslations("orders");
  const locale = useLocale();
  const [issue, setIssue] = useState("");
  const [work, setWork] = useState([""]);
  const [materials, setMaterials] = useState([]);
  const [labour, setLabour] = useState("");
  const [duration, setDuration] = useState({ value: "2", unit: "hours" });
  const [saving, submit] = useSubmit(run, onClose);
  const parts = materials.reduce((sum, m) => sum + (Number(m.qty) || 0) * (Number(m.price) || 0), 0);
  const total = Math.round((parts + (Number(labour) || 0)) * 100) / 100;
  const lines = work.map((w) => w.trim()).filter(Boolean);
  const ok = Boolean(issue.trim() && lines.length && Number(duration.value) > 0 && total > 0);
  const setMaterial = (i, patch) => setMaterials((x) => x.map((y, k) => (k === i ? { ...y, ...patch } : y)));
  return (
    <FormDialog
      wide
      title={t("finalTitle")}
      description={t("finalText")}
      onClose={onClose}
      saving={saving}
      submitLabel={t("step.sendFinal")}
      disabled={!ok}
      onSubmit={submit(
        "final-quote",
        () => ({
          issue: issue.trim(),
          work: lines,
          materials: materials.filter((m) => m.name.trim() && Number(m.qty) > 0).map((m) => ({ name: m.name.trim(), qty: Number(m.qty), price: Number(m.price) || 0 })),
          labour: Number(labour) || 0,
          duration: { value: Number(duration.value), unit: duration.unit },
        }),
        "sendFinal",
      )}
    >
      <Field label={t("issueFound")} htmlFor="fq-issue">
        <Input id="fq-issue" value={issue} onChange={(e) => setIssue(e.target.value)} dir="auto" />
      </Field>
      <fieldset>
        <legend className="text-ink mb-1.5 text-sm font-medium">{t("work")}</legend>
        <div className="flex flex-col gap-2">
          {work.map((w, i) => (
            <Input key={i} value={w} placeholder={t("workLine", { n: i + 1 })} aria-label={t("workLine", { n: i + 1 })} onChange={(e) => setWork((x) => x.map((y, k) => (k === i ? e.target.value : y)))} dir="auto" />
          ))}
          <Button variant="ghost" size="sm" className="self-start" onClick={() => setWork((x) => [...x, ""])}>
            {t("addLine")}
          </Button>
        </div>
      </fieldset>
      <fieldset>
        <legend className="text-ink mb-1.5 text-sm font-medium">{t("materialsParts")}</legend>
        <div className="flex flex-col gap-2">
          {materials.map((m, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_80px_110px] gap-2">
              <Input value={m.name} placeholder={t("materialName")} aria-label={t("materialName")} onChange={(e) => setMaterial(i, { name: e.target.value })} dir="auto" />
              <Input value={m.qty} inputMode="decimal" dir="ltr" aria-label={t("qty")} onChange={(e) => setMaterial(i, { qty: e.target.value })} />
              <Input value={m.price} inputMode="decimal" dir="ltr" aria-label={t("price")} placeholder={t("price")} onChange={(e) => setMaterial(i, { price: e.target.value })} />
            </div>
          ))}
          <Button variant="ghost" size="sm" className="self-start" onClick={() => setMaterials((x) => [...x, { name: "", qty: "1", price: "" }])}>
            {t("addMaterial")}
          </Button>
        </div>
      </fieldset>
      <div className="grid grid-cols-3 gap-3">
        <Field label={t("labour")} htmlFor="fq-labour">
          <Input id="fq-labour" inputMode="decimal" dir="ltr" value={labour} onChange={(e) => setLabour(e.target.value)} />
        </Field>
        <Field label={t("time")} htmlFor="fq-dur">
          <Input id="fq-dur" inputMode="decimal" dir="ltr" value={duration.value} onChange={(e) => setDuration((d) => ({ ...d, value: e.target.value }))} />
        </Field>
        <Field label={t("unit")} htmlFor="fq-unit">
          <select id="fq-unit" className={controlClass} value={duration.unit} onChange={(e) => setDuration((d) => ({ ...d, unit: e.target.value }))}>
            <option value="hours">{t("hoursUnit")}</option>
            <option value="days">{t("daysUnit")}</option>
          </select>
        </Field>
      </div>
      <p className="bg-paper text-ink rounded-xl px-4 py-2.5 text-[14px] font-semibold">{t("quoteTotal", { total: formatMoney(total, locale) })}</p>
    </FormDialog>
  );
}
