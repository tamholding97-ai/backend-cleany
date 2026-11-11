"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, Check, MapPin, Phone } from "lucide-react";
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

export function OrderPage({ id }) {
  const t = useTranslations("orders");
  const tc = useTranslations("common");
  const errorMessage = useCompanyErrorMessage();
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: ["order", id], queryFn: () => ordersService.get(id), refetchInterval: 60_000 });
  if (isPending)
    return (
      <div className="grid h-64 place-items-center">
        <Spinner label={tc("loading")} />
      </div>
    );
  if (isError)
    return (
      <>
        <Breadcrumbs items={[{ label: t("title"), href: "/company/orders" }, { label: t("order") }]} label={tc("breadcrumb")} />
        <StateMessage icon={AlertCircle} title={error?.code === "ORDER_NOT_FOUND" ? t("notFound") : t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
      </>
    );
  return <Loaded data={data} />;
}

function Loaded({ data }) {
  const t = useTranslations("orders");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const when = useWhen();
  const o = data.order;
  const money = (v) => formatMoney(v ?? 0, locale);
  const a = o.address ?? {};
  const address = [a.building && `${t("building")} ${a.building}`, a.unit, a.street, a.zone && `${t("zone")} ${a.zone}`].filter(Boolean).join(", ");

  return (
    <>
      <Breadcrumbs items={[{ label: t("title"), href: "/company/orders" }, { label: o.ref }]} label={tc("breadcrumb")} />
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
                  {a.mapLink && (
                    <a href={a.mapLink} target="_blank" rel="noreferrer" className="text-brand ms-2 hover:underline">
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
                      {[format.dateTime(new Date(e.createdAt), { dateStyle: "medium", timeStyle: "short" }), e.by || (e.actorType === "customer" ? t("byCustomer") : null), e.data?.staff?.join(", ")].filter(Boolean).join(" · ")}
                    </p>
                    {e.note && <p className="text-ink/80 mt-0.5 text-[13px]">{e.note}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="flex flex-col gap-4">
          <NextStep data={data} />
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
  if (can.accept) buttons.push(<Button key="accept" onClick={() => setDialog("accept")}>{t("step.accept")}</Button>);
  if (can.assign && !o.onTheWayAt) buttons.push(<Button key="assign" variant={o.status === "confirmed" ? "primary" : "secondary"} onClick={() => setDialog("assign")}>{t(o.status === "confirmed" ? "step.assign" : "step.changeTeam")}</Button>);
  if (can.onTheWay) buttons.push(<Button key="otw" onClick={quick("on-the-way", "onTheWay")} loading={step.isPending}>{t("step.onTheWay")}</Button>);
  if (can.arrive) buttons.push(<Button key="arr" onClick={quick("arrived", "arrive")} loading={step.isPending}>{t("step.arrive")}</Button>);
  if (can.start && o.arrivedAt) buttons.push(<Button key="start" onClick={quick("start", "start")} loading={step.isPending}>{t("step.start")}</Button>);
  if (can.finish) buttons.push(<Button key="finish" onClick={quick("finish", "finish")} loading={step.isPending}>{t("step.finish")}</Button>);
  if (can.collect) buttons.push(<Button key="collect" variant={o.status === "completed" ? "primary" : "secondary"} onClick={() => setDialog("collect")}>{t("step.collect")}</Button>);

  return (
    <section className="border-brand/30 bg-surface rounded-2xl border p-4 sm:p-5">
      <p className="text-muted text-[12px] font-semibold tracking-[0.14em] uppercase">{t("nextStep")}</p>
      {(() => { const k = o.status === "completed" && o.money.paymentStatus !== "due" ? "completedPaid" : o.status; return t.has(`hint.${k}`) ? <p className="text-ink mt-1.5 text-[13.5px]">{t(`hint.${k}`)}</p> : null; })()}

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

      {dialog === "accept" && <AcceptDialog order={o} onClose={() => setDialog(null)} run={run} />}
      {dialog === "assign" && <AssignDialog order={o} current={data.team.map((m) => m.id)} onClose={() => setDialog(null)} run={run} />}
      {dialog === "collect" && <CollectDialog order={o} onClose={() => setDialog(null)} run={run} />}
      {dialog === "unable" && <UnableDialog onClose={() => setDialog(null)} run={run} />}
    </section>
  );
}

const WINDOW_START = { morning: "08:00", afternoon: "12:00", evening: "16:00" };

function AcceptDialog({ order: o, onClose, run }) {
  const t = useTranslations("orders");
  const tc = useTranslations("common");
  const format = useFormatter();
  const tomorrow = new Date(Date.now() + 27 * 3600_000).toISOString().slice(0, 10);
  const days = o.immediate ? [new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10), tomorrow] : [o.preferredDate, o.altDate].filter(Boolean);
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
    <Dialog open onClose={onClose} title={t("acceptTitle")} description={o.immediate ? t("immediateText") : t("preferred", { window: t(`window.${o.timeWindow}`) })} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("day")} htmlFor="ac-day">
            <select id="ac-day" className={controlClass} value={day} onChange={(e) => setDay(e.target.value)}>
              {days.map((d, i) => (
                <option key={d} value={d}>
                  {format.dateTime(new Date(`${d}T12:00:00Z`), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}
                  {!o.immediate && i === 1 ? ` (${t("alternative")})` : ""}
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
  const [amount, setAmount] = useState(String(o.money.total ?? ""));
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
    if (!reason.trim()) return;
    setSaving(true);
    try {
      await run("unable", { reason: reason.trim() }, "unable");
      onClose();
    } catch {
      setSaving(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={t("unableTitle")} description={t("unableText")} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label={t("reason")} htmlFor="un-reason">
          <textarea id="un-reason" rows={3} maxLength={500} className={cn(controlClass, "h-auto min-h-20 py-2")} value={reason} onChange={(e) => setReason(e.target.value)} dir="auto" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" variant="danger" disabled={!reason.trim()} loading={saving}>
            {t("step.unable")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

