"use client";

import { useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  Camera,
  Check,
  Copy,
  KeyRound,
  Link2,
  MessageCircle,
  Plus,
  Power,
  PowerOff,
  Smartphone,
  Trash2,
  Truck,
  UserPen,
  UsersRound,
  X,
} from "lucide-react";
import { ActionMenu } from "@/components/ui/action-menu";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass, Input, Select } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Switch } from "@/components/ui/switch";
import { Table, Td, Th } from "@/components/ui/table";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { BranchPicker, useCompanyBranches } from "@/features/shop/company-shop-settings";
import { DriverAvatar } from "@/features/shop/order-parts";
import { cn } from "@/lib/cn";

// Cleany's team (Operations -> Cleany team) and a partner company's (its Team page): the cleaners and technicians,
// what they're trained for, their weekly shift and days off. `service` is the Dashboard API's or the Companies
// API's (services/team.service.js); `useErrors` the matching error-message hook; `canManage` whether changes show.

/** Every day from `from` to `to` ("YYYY-MM-DD"; `to` empty: that day only) */
export const rangeDays = (from, to) => {
  if (!from) return [];
  const out = [];
  for (
    let t = Date.parse(from + "T00:00:00Z"), end = Date.parse((to || from) + "T00:00:00Z");
    t <= end && out.length <= 366;
    t += 86_400_000
  )
    out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};

/** Sorted days as runs of consecutive ones: [[from, to], …] */
export const groupDays = (days) =>
  [...days].sort().reduce((runs, d) => {
    const last = runs.at(-1);
    if (last && Date.parse(d + "T00:00:00Z") - Date.parse(last[1] + "T00:00:00Z") === 86_400_000)
      last[1] = d;
    else runs.push([d, d]);
    return runs;
  }, []);

export const DAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"];
const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);

export function useTeam(service) {
  return useQuery({
    queryKey: ["team", service.scope],
    queryFn: service.list,
    placeholderData: keepPreviousData,
  });
}

export function useTeamChange(service, fn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["team", service.scope] }),
        queryClient.invalidateQueries({ queryKey: ["schedule", service.scope] }),
      ]),
  });
}

/** "Sat–Thu · 08:00–17:00" */
export function useShiftLabel() {
  const t = useTranslations("team");
  return (shift) => {
    if (!shift?.days?.length) return t("noShift");
    const days = DAYS.filter((d) => shift.days.includes(d));
    // A run of days in the week's order (Sat…Fri) reads as a range
    const first = DAYS.indexOf(days[0]);
    const run = days.every((d, i) => DAYS.indexOf(d) === first + i);
    const label =
      run && days.length > 2
        ? `${t(`dayShort.${days[0]}`)}–${t(`dayShort.${days.at(-1)}`)}`
        : days.map((d) => t(`dayShort.${d}`)).join(" ");
    const varies = Object.keys(shift.hours ?? {}).length > 0;
    return `${label} · ${shift.from}–${shift.to}${varies ? ` (${t("varies")})` : ""}`;
  };
}

export function TeamView({ service, useErrors, canManage, title, description, basePath }) {
  const t = useTranslations("team");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrors();
  const shiftLabel = useShiftLabel();
  const router = useRouter();
  const { data, isPending, isError, error, refetch } = useTeam(service);
  const openNew = () => router.push(basePath + "/new");
  const members = data?.members ?? [];
  const serviceName = (key) => {
    const s = data?.services.find((x) => x.key === key);
    return s ? pick(locale, s.nameEn, s.nameAr) : key;
  };

  return (
    <>
      <PageHeader
        title={title}
        description={description}
        actions={
          canManage && (
            <Button onClick={openNew}>
              <Plus className="size-4" aria-hidden />
              {t("add")}
            </Button>
          )
        }
      />
      {data?.uncovered?.length > 0 && <Uncovered services={data.uncovered} />}
      <Panel>
        {isPending ? (
          <div className="grid h-40 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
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
        ) : members.length === 0 ? (
          <StateMessage
            icon={UsersRound}
            title={t("empty")}
            description={t("emptyText")}
            action={canManage && <Button onClick={openNew}>{t("add")}</Button>}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t("member")}</Th>
                <Th>{t("shift")}</Th>
                <Th className="max-md:hidden">{t("skills")}</Th>
                <Th>{t("status")}</Th>
                {canManage && <Th className="text-end">{t("actions")}</Th>}
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const open = () => router.push(basePath + "/" + m.id);
                return (
                  <tr
                    key={m.id}
                    tabIndex={0}
                    onClick={open}
                    onKeyDown={(e) => e.key === "Enter" && open()}
                    className="hover:bg-paper/60 focus-visible:bg-paper/60 cursor-pointer outline-none"
                  >
                    <Td>
                      <span className="flex items-center gap-3">
                        {service.photo && <DriverAvatar photo={m.photo} name={pick(locale, m.name, m.nameAr)} load={service.photo} />}
                        <span className="min-w-0">
                          <span className="text-ink block font-medium">
                            {pick(locale, m.name, m.nameAr)}
                          </span>
                          <span className="text-muted block text-[12.5px]">
                            {[m.jobTitle, m.phone, m.qatarSince ? t("yearsInQatar", { count: Math.max(0, THIS_YEAR - m.qatarSince) }) : null].filter(Boolean).join(" · ") || "—"}
                          </span>
                        </span>
                      </span>
                    </Td>
                    <Td className="whitespace-nowrap">
                      <span className="text-ink" dir="ltr">
                        {shiftLabel(m.shift)}
                      </span>
                      {m.daysOff.length > 0 && (
                        <span className="text-muted block text-[12px]">
                          {t("daysOffCount", { count: m.daysOff.length })}
                        </span>
                      )}
                    </Td>
                    <Td className="text-muted max-md:hidden">
                      {m.skills.length ? (
                        <span className="line-clamp-2 text-[13px]">
                          {m.skills.map(serviceName).join(", ")}
                        </span>
                      ) : (
                        <span className="text-warning text-[13px]">{t("noSkills")}</span>
                      )}
                    </Td>
                    <Td>
                      <Badge tone={m.status === "active" ? "success" : "neutral"} dot>
                        {t(`statuses.${m.status}`)}
                      </Badge>
                    </Td>
                    {canManage && (
                      <Td
                        className="text-end"
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                      >
                        <MemberActions
                          member={m}
                          service={service}
                          errorMessage={errorMessage}
                          basePath={basePath}
                        />
                      </Td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Panel>
    </>
  );
}

const EMPTY = {
  name: "",
  nameAr: "",
  phone: "",
  jobTitle: "",
  jobTitleAr: "",
  skills: [],
  shift: {
    days: ["sat", "sun", "mon", "tue", "wed", "thu"],
    from: "08:00",
    to: "17:00",
    hours: {},
    dates: {},
  },
  daysOff: [],
  status: "active",
  notes: "",
  qatarSince: "",
  lastJob: "",
};

const THIS_YEAR = new Date().getFullYear();

function MemberForm({ service, useErrors, member, services, canManage, onDone }) {
  const t = useTranslations("team");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrors();
  const [confirm, confirmDialog] = useConfirm();
  const save = useTeamChange(service, member ? service.update : service.create);
  const remove = useTeamChange(service, service.remove);
  const [v, setV] = useState(() =>
    member ? { ...EMPTY, ...member, qatarSince: member.qatarSince ?? "", lastJob: member.lastJob ?? "", shift: { ...EMPTY.shift, ...member.shift } } : EMPTY,
  );
  // A new member's photo (required): sent with the form
  const [photo, setPhoto] = useState(null);
  const [dayOff, setDayOff] = useState({ from: "", to: "" });
  const format = useFormatter();
  // "1 – 14 Dec 2026", or one day
  const spanLabel = (from, to) => {
    const d = (x) => new Date(x + "T12:00:00Z");
    return from === to
      ? format.dateTime(d(from), {
          weekday: "short",
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        })
      : format.dateTimeRange(d(from), d(to), {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        });
  };
  // Other hours on some weekdays (shown when it has some), and the date being added with its hours
  const [perDay, setPerDay] = useState(() => Object.keys(member?.shift?.hours ?? {}).length > 0);
  const [special, setSpecial] = useState({ day: "", from: "09:00", to: "13:00" });
  const [error, setError] = useState(null);
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const setShift = (patch) => setV((s) => ({ ...s, shift: { ...s.shift, ...patch } }));
  const toggle = (list, value) =>
    list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
  // The services, by category
  const groups = services.reduce((acc, s) => {
    (acc[s.categoryKey] ??= {
      name: pick(locale, s.categoryEn, s.categoryAr),
      items: [],
    }).items.push(s);
    return acc;
  }, {});

  const submit = (e) => {
    e.preventDefault();
    if (!v.name.trim()) return setError(t("errors.name"));
    if (!v.shift.days.length || !(v.shift.from < v.shift.to)) return setError(t("errors.shift"));
    if (!member && !photo) return setError(t("errors.photo"));
    const year = String(v.qatarSince ?? "").trim();
    if (year && !(/^\d{4}$/.test(year) && Number(year) >= 1950 && Number(year) <= THIS_YEAR)) return setError(t("errors.qatarSince", { year: THIS_YEAR }));
    const body = {
      name: v.name.trim(),
      nameAr: v.nameAr.trim(),
      phone: v.phone.trim(),
      jobTitle: v.jobTitle.trim(),
      jobTitleAr: (v.jobTitleAr ?? "").trim(),
      skills: v.skills,
      shift: {
        days: DAYS.filter((d) => v.shift.days.includes(d)),
        from: v.shift.from,
        to: v.shift.to,
        // A weekday's own hours only when it's worked and they differ (turned off: the usual hours everywhere)
        hours: perDay
          ? Object.fromEntries(
              Object.entries(v.shift.hours ?? {}).filter(
                ([d, h]) => v.shift.days.includes(d) && h.from < h.to,
              ),
            )
          : {},
        dates: v.shift.dates ?? {},
      },
      daysOff: [...v.daysOff].sort(),
      status: v.status,
      notes: v.notes.trim(),
      qatarSince: year ? Number(year) : null,
      lastJob: (v.lastJob ?? "").trim(),
    };
    save.mutate(member ? { id: member.id, ...body } : { ...body, photo }, {
      onSuccess: () => {
        toast.success(t(member ? "saved" : "added", { name: body.name }));
        onDone();
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };
  const removeMember = async () => {
    if (
      !(await confirm({
        title: t("remove.title"),
        description: t("remove.text", { name: member.name }),
        confirmLabel: t("remove.button"),
      }))
    )
      return;
    remove.mutate(member.id, {
      onSuccess: () => {
        toast.success(t("removed", { name: member.name }));
        onDone();
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  const chip = (on) =>
    cn(
      "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors",
      on
        ? "border-brand bg-brand-soft text-brand-strong"
        : "border-line text-ink/80 hover:bg-paper",
    );
  const section = "border-line bg-surface rounded-2xl border p-4 sm:p-5";
  const heading = (title, extra) => (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-ink text-[15px] font-semibold">{title}</h2>
      {extra}
    </div>
  );

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={!canManage} className="flex flex-col gap-4">
        {/* Who: one row on wide screens */}
        <section className={section}>
          {heading(t("details"))}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <Field label={`${t("name")} *`} htmlFor="tm-name">
              <Input id="tm-name" value={v.name} onChange={set("name")} />
            </Field>
            <Field label={t("nameAr")} htmlFor="tm-name-ar">
              <Input id="tm-name-ar" dir="rtl" value={v.nameAr} onChange={set("nameAr")} />
            </Field>
            <Field label={t("jobTitle")} htmlFor="tm-title">
              <Input
                id="tm-title"
                value={v.jobTitle}
                onChange={set("jobTitle")}
                placeholder={t("jobTitleHint")}
              />
            </Field>
            <Field label={t("jobTitleAr")} htmlFor="tm-title-ar">
              <Input
                id="tm-title-ar"
                dir="rtl"
                lang="ar"
                maxLength={80}
                value={v.jobTitleAr ?? ""}
                onChange={set("jobTitleAr")}
              />
            </Field>
            <Field label={t("phone")} htmlFor="tm-phone">
              <Input id="tm-phone" type="tel" dir="ltr" value={v.phone} onChange={set("phone")} />
            </Field>
            <Field label={t("qatarSince")} htmlFor="tm-qatar" hint={t("qatarSinceHint")}>
              <Input id="tm-qatar" type="number" inputMode="numeric" dir="ltr" min={1950} max={THIS_YEAR} placeholder={String(THIS_YEAR - 3)} value={v.qatarSince} onChange={set("qatarSince")} />
            </Field>
            <Field label={t("lastJob")} htmlFor="tm-last-job" hint={t("lastJobHint")} className="sm:col-span-2">
              <Input id="tm-last-job" maxLength={120} value={v.lastJob} onChange={set("lastJob")} />
            </Field>
          </div>
          {/* Their photo: chosen with a new member (required), set or removed at once for one already added */}
          {member ? (
            service.memberPhoto && <MemberPhoto service={service} member={member} edit={canManage} errorMessage={errorMessage} />
          ) : (
            <NewMemberPhoto file={photo} onChange={setPhoto} name={v.name} />
          )}
        </section>

        {/* When: the days and the hours on one row */}
        <section className={section}>
          {heading(
            `${t("shift")} *`,
            <span className="text-muted text-[12.5px]">{t("shiftHint")}</span>,
          )}
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("shift")}>
              {DAYS.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={v.shift.days.includes(d)}
                  onClick={() => setShift({ days: toggle(v.shift.days, d) })}
                  className={cn(chip(v.shift.days.includes(d)), "min-w-14 justify-center")}
                >
                  {t(`dayShort.${d}`)}
                </button>
              ))}
            </div>
            <div className="flex items-end gap-2">
              <Field label={t("from")} htmlFor="tm-from" className="w-32">
                <Input
                  id="tm-from"
                  type="time"
                  dir="ltr"
                  value={v.shift.from}
                  onChange={(e) => setShift({ from: e.target.value })}
                />
              </Field>
              <span className="text-muted pb-2.5" aria-hidden>
                –
              </span>
              <Field label={t("to")} htmlFor="tm-to" className="w-32">
                <Input
                  id="tm-to"
                  type="time"
                  dir="ltr"
                  value={v.shift.to}
                  onChange={(e) => setShift({ to: e.target.value })}
                />
              </Field>
            </div>
          </div>

          {/* Other hours on some weekdays */}
          <label className="text-ink mt-4 inline-flex cursor-pointer items-center gap-2 text-[13px] font-medium">
            <input
              type="checkbox"
              className="size-4 accent-[var(--color-brand)]"
              checked={perDay}
              onChange={(e) => setPerDay(e.target.checked)}
            />
            {t("perDay")}
          </label>
          {perDay && (
            <div className="mt-3 grid gap-2 md:grid-cols-2">
              {DAYS.filter((d) => v.shift.days.includes(d)).map((d) => {
                const h = v.shift.hours?.[d] ?? { from: v.shift.from, to: v.shift.to };
                const own = Boolean(v.shift.hours?.[d]);
                const setDay = (patch) => {
                  const next = { ...h, ...patch };
                  setV((s) => {
                    const hours = { ...(s.shift.hours ?? {}) };
                    if (next.from === s.shift.from && next.to === s.shift.to) delete hours[d];
                    else hours[d] = next;
                    return { ...s, shift: { ...s.shift, hours } };
                  });
                };
                return (
                  <div
                    key={d}
                    className={cn(
                      "border-line flex items-center gap-2 rounded-xl border px-3 py-2",
                      own && "border-brand bg-brand-soft/30",
                    )}
                  >
                    <span className="text-ink w-16 shrink-0 text-[13px] font-semibold">
                      {t(`dayShort.${d}`)}
                    </span>
                    <Input
                      type="time"
                      dir="ltr"
                      className="h-9 min-w-0 flex-1"
                      value={h.from}
                      onChange={(e) => setDay({ from: e.target.value })}
                      aria-label={`${t(`dayShort.${d}`)} ${t("from")}`}
                    />
                    <span className="text-muted" aria-hidden>
                      –
                    </span>
                    <Input
                      type="time"
                      dir="ltr"
                      className="h-9 min-w-0 flex-1"
                      value={h.to}
                      onChange={(e) => setDay({ to: e.target.value })}
                      aria-label={`${t(`dayShort.${d}`)} ${t("to")}`}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* A date's own hours (worked even on a day that isn't a shift day) */}
          <div className="border-line mt-4 border-t pt-4">
            <p className="text-ink text-[13px] font-semibold">{t("dates")}</p>
            <p className="text-muted mb-2.5 text-[12.5px]">{t("datesHint")}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="date"
                dir="ltr"
                className="w-44"
                value={special.day}
                onChange={(e) => setSpecial((x) => ({ ...x, day: e.target.value }))}
                aria-label={t("date")}
              />
              <Input
                type="time"
                dir="ltr"
                className="w-32"
                value={special.from}
                onChange={(e) => setSpecial((x) => ({ ...x, from: e.target.value }))}
                aria-label={t("from")}
              />
              <Input
                type="time"
                dir="ltr"
                className="w-32"
                value={special.to}
                onChange={(e) => setSpecial((x) => ({ ...x, to: e.target.value }))}
                aria-label={t("to")}
              />
              <Button
                variant="secondary"
                disabled={!special.day || !(special.from < special.to)}
                onClick={() => {
                  setV((s) => ({
                    ...s,
                    shift: {
                      ...s.shift,
                      dates: {
                        ...(s.shift.dates ?? {}),
                        [special.day]: { from: special.from, to: special.to },
                      },
                    },
                  }));
                  setSpecial((x) => ({ ...x, day: "" }));
                }}
              >
                <Plus className="size-4" aria-hidden />
                {t("addDate")}
              </Button>
            </div>
            {Object.keys(v.shift.dates ?? {}).length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {Object.entries(v.shift.dates)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([d, h]) => (
                    <span
                      key={d}
                      className="border-brand/40 bg-brand-soft/40 text-ink inline-flex items-center gap-1 rounded-full border py-0.5 ps-2.5 pe-1 text-[12.5px]"
                      dir="ltr"
                    >
                      {d} · {h.from}–{h.to}
                      <button
                        type="button"
                        onClick={() =>
                          setV((s) => ({
                            ...s,
                            shift: {
                              ...s.shift,
                              dates: Object.fromEntries(
                                Object.entries(s.shift.dates).filter(([x]) => x !== d),
                              ),
                            },
                          }))
                        }
                        aria-label={t("removeDate", { day: d })}
                        className="hover:bg-ink/10 rounded-full p-0.5"
                      >
                        <X className="size-3" aria-hidden />
                      </button>
                    </span>
                  ))}
              </div>
            ) : (
              <p className="text-muted mt-2 text-[12.5px]">{t("noDates")}</p>
            )}
          </div>
        </section>

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          {/* What: the services, as chips by category */}
          <section className={section}>
            {heading(
              t("skills"),
              <span className="text-muted text-[12.5px]">
                {t("skillsCount", { count: v.skills.length })}
              </span>,
            )}
            <p className="text-muted -mt-1.5 mb-3 text-[12.5px]">{t("skillsHint")}</p>
            {services.length === 0 ? (
              <p className="text-muted text-sm">{t("noServices")}</p>
            ) : (
              <div className="divide-line flex flex-col divide-y">
                {Object.entries(groups).map(([key, g]) => {
                  const keys = g.items.map((s) => s.key);
                  const all = keys.every((k) => v.skills.includes(k));
                  const picked = keys.filter((k) => v.skills.includes(k)).length;
                  return (
                    <div key={key} className="py-3 first:pt-0 last:pb-0">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-ink text-[13px] font-semibold">
                          {g.name}
                          <span className="text-muted ms-1.5 font-normal tabular-nums">
                            {picked}/{keys.length}
                          </span>
                        </p>
                        <button
                          type="button"
                          className="text-brand text-[12.5px] font-medium hover:underline disabled:opacity-50"
                          onClick={() =>
                            setV((x) => ({
                              ...x,
                              skills: all
                                ? x.skills.filter((k) => !keys.includes(k))
                                : [...new Set([...x.skills, ...keys])],
                            }))
                          }
                        >
                          {all ? t("clearAll") : t("selectAll")}
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {g.items.map((s) => {
                          const on = v.skills.includes(s.key);
                          return (
                            <button
                              key={s.key}
                              type="button"
                              aria-pressed={on}
                              onClick={() =>
                                setV((x) => ({ ...x, skills: toggle(x.skills, s.key) }))
                              }
                              className={chip(on)}
                            >
                              {on && <Check className="size-3.5" aria-hidden />}
                              {pick(locale, s.nameEn, s.nameAr)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <div className="flex flex-col gap-4">
            {/* Days off */}
            <section className={section}>
              {heading(t("daysOff"))}
              <p className="text-muted -mt-1.5 mb-3 text-[12.5px]">{t("daysOffHint")}</p>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="date"
                  dir="ltr"
                  value={dayOff.from}
                  onChange={(e) =>
                    setDayOff((x) => ({
                      from: e.target.value,
                      to: x.to && x.to >= e.target.value ? x.to : "",
                    }))
                  }
                  aria-label={t("offFrom")}
                />
                <Input
                  type="date"
                  dir="ltr"
                  min={dayOff.from || undefined}
                  value={dayOff.to}
                  onChange={(e) => setDayOff((x) => ({ ...x, to: e.target.value }))}
                  aria-label={t("offTo")}
                />
              </div>
              <Button
                variant="secondary"
                className="mt-2 w-full"
                disabled={
                  !dayOff.from ||
                  (dayOff.to && dayOff.to < dayOff.from) ||
                  rangeDays(dayOff.from, dayOff.to).length > 92
                }
                onClick={() => {
                  setV((s) => ({
                    ...s,
                    daysOff: [
                      ...new Set([...s.daysOff, ...rangeDays(dayOff.from, dayOff.to)]),
                    ].sort(),
                  }));
                  setDayOff({ from: "", to: "" });
                }}
              >
                <Plus className="size-4" aria-hidden />
                {dayOff.to && dayOff.to > dayOff.from
                  ? t("addDaysOff", { count: rangeDays(dayOff.from, dayOff.to).length })
                  : t("addDayOff")}
              </Button>
              {v.daysOff.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {groupDays(v.daysOff).map(([from, to]) => (
                    <span
                      key={from}
                      className="bg-paper border-line inline-flex items-center gap-1 rounded-full border py-0.5 ps-2.5 pe-1 text-[12.5px]"
                    >
                      {spanLabel(from, to)}
                      <button
                        type="button"
                        onClick={() =>
                          setV((s) => ({
                            ...s,
                            daysOff: s.daysOff.filter((x) => x < from || x > to),
                          }))
                        }
                        aria-label={t("removeDayOff", { day: spanLabel(from, to) })}
                        className="hover:bg-ink/10 rounded-full p-0.5"
                      >
                        <X className="size-3" aria-hidden />
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-muted mt-2 text-[12.5px]">{t("noDaysOff")}</p>
              )}
            </section>

            {/* Status and notes */}
            <section className={section}>
              {heading(t("status"))}
              <div
                className="bg-paper flex rounded-full p-0.5"
                role="radiogroup"
                aria-label={t("status")}
              >
                {["active", "inactive"].map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={v.status === s}
                    onClick={() => setV((x) => ({ ...x, status: s }))}
                    className={cn(
                      "h-8 flex-1 rounded-full text-[13px] font-semibold",
                      v.status === s ? "bg-surface text-ink shadow-sm" : "text-muted",
                    )}
                  >
                    {t(`statuses.${s}`)}
                  </button>
                ))}
              </div>
              <p className="text-muted mt-2 text-[12.5px]">{t("statusHint")}</p>
              <Field label={t("notes")} htmlFor="tm-notes" className="mt-4">
                <textarea
                  id="tm-notes"
                  rows={3}
                  maxLength={1000}
                  className={cn(controlClass, "h-auto min-h-20 py-2")}
                  value={v.notes}
                  onChange={set("notes")}
                  dir="auto"
                />
              </Field>
            </section>
          </div>
        </div>
      </fieldset>

      {error && (
        <p role="alert" className="text-danger mt-4 text-sm">
          {error}
        </p>
      )}
      {canManage && (
        <div className="border-line bg-paper/95 sticky bottom-0 z-10 -mx-1 mt-4 flex flex-wrap items-center justify-end gap-2 rounded-2xl border px-4 py-3 backdrop-blur">
          {member && (
            <Button
              variant="ghost"
              className="text-danger me-auto"
              loading={remove.isPending}
              onClick={removeMember}
            >
              {t("remove.button")}
            </Button>
          )}
          <Button variant="secondary" onClick={onDone}>
            {tc("cancel")}
          </Button>
          <Button type="submit" loading={save.isPending}>
            {member ? tc("save") : t("add")}
          </Button>
        </div>
      )}
      {confirmDialog}
    </form>
  );
}

/**
 * A team member's page (/team/:id, or /team/new to add one): the details, shift, skills and days off, with the
 * list in the breadcrumb and a way back. `basePath` is the list's address, `listLabel` its name.
 */
export function MemberPage({ service, useErrors, canManage, id, basePath, listLabel }) {
  const t = useTranslations("team");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useErrors();
  const { data, isPending, isError, error, refetch } = useTeam(service);
  const adding = id === "new";
  const member = adding ? null : data?.members.find((m) => m.id === id);
  const back = () => router.push(basePath);
  const name = adding
    ? t("addTitle")
    : member
      ? pick(locale, member.name, member.nameAr)
      : t("editTitle");
  return (
    <>
      <Breadcrumbs
        items={[{ label: listLabel, href: basePath }, { label: name }]}
        label={tc("breadcrumb")}
      />
      <div className="mb-5 flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-ink text-xl font-semibold">{name}</h1>
          <p className="text-muted mt-0.5 text-sm">{member?.jobTitle || t("dialogText")}</p>
        </div>
      </div>
      {isPending ? (
        <div className="grid h-40 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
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
      ) : !adding && !member ? (
        <StateMessage
          icon={UsersRound}
          title={t("notFound")}
          action={
            <Button variant="secondary" onClick={back}>
              {t("back")}
            </Button>
          }
        />
      ) : (
        <div>
          {member && service.loginOn && (
            <AppLogin
              service={service}
              member={member}
              canManage={canManage}
              errorMessage={errorMessage}
            />
          )}
          {member && service.driver && (
            <DriverDetails service={service} member={member} errorMessage={errorMessage} />
          )}
          <MemberForm
            key={member?.id ?? "new"}
            service={service}
            useErrors={useErrors}
            member={member}
            services={data.services}
            canManage={canManage && (adding || member)}
            onDone={back}
          />
        </div>
      )}
    </>
  );
}

/**
 * The member's Team app sign-in (company pages): the employee ID, turned on with a password (made up and shown once,
 * or typed in), a new password, or turned off. Their own schedule and jobs only.
 */
function AppLogin({ service, member, canManage, errorMessage }) {
  const t = useTranslations("team.login");
  const tc = useTranslations("common");
  const format = useFormatter();
  const [confirm, confirmDialog] = useConfirm();
  const [dialog, setDialog] = useState(false);
  const [own, setOwn] = useState("");
  const [shown, setShown] = useState(null);
  const login = member.login ?? { employeeId: null, enabled: false, lastLoginAt: null };
  const turnOn = useTeamChange(service, service.loginOn);
  const turnOff = useTeamChange(service, service.loginOff);
  // Mart step 5: an invitation link the company sends by WhatsApp or SMS (the member chooses their own password)
  const [sent, setSent] = useState(null);
  const invite = useTeamChange(service, service.invite ?? (() => null));
  const withdraw = useTeamChange(service, service.cancelInvite ?? (() => null));
  const waiting = member.invite?.status === "waiting";
  const sendInvite = () =>
    invite.mutate(member.id, {
      onSuccess: (r) => setSent(r),
      onError: (err) => toast.error(errorMessage(err)),
    });
  const withdrawInvite = async () => {
    if (
      !(await confirm({
        title: t("withdrawTitle"),
        description: t("withdrawText"),
        confirmLabel: t("withdraw"),
      }))
    )
      return;
    withdraw.mutate(member.id, {
      onSuccess: () => (setSent(null), toast.success(t("withdrawn"))),
      onError: (err) => toast.error(errorMessage(err)),
    });
  };
  const submit = (e) => {
    e.preventDefault();
    turnOn.mutate(
      { id: member.id, password: own.trim() || undefined },
      {
        onSuccess: (r) => {
          setDialog(false);
          setOwn("");
          if (r.password) setShown({ employeeId: r.employeeId, password: r.password });
          else toast.success(t("saved"));
        },
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  };
  const off = async () => {
    if (
      !(await confirm({ title: t("offTitle"), description: t("offText"), confirmLabel: t("off") }))
    )
      return;
    turnOff.mutate(member.id, {
      onSuccess: () => toast.success(t("turnedOff")),
      onError: (err) => toast.error(errorMessage(err)),
    });
  };
  const copy = (text) =>
    navigator.clipboard?.writeText(text).then(
      () => toast.success(t("copied")),
      () => undefined,
    );
  return (
    <section className="border-line bg-surface mb-4 rounded-2xl border p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="bg-brand/10 text-brand grid size-10 shrink-0 place-items-center rounded-xl">
          <Smartphone className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-ink flex items-center gap-2 text-[15px] font-semibold">
            {t("title")}
            <Badge tone={login.enabled ? "success" : "neutral"}>
              {t(login.enabled ? "on" : "offBadge")}
            </Badge>
          </h2>
          <p className="text-muted text-[12.5px]">
            {login.enabled
              ? [
                  t("employeeId", { id: login.employeeId }),
                  login.lastLoginAt
                    ? t("lastLogin", {
                        when: format.dateTime(new Date(login.lastLoginAt), {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                          hour12: false,
                        }),
                      })
                    : t("neverSignedIn"),
                ].join(" · ")
              : t("hint")}
          </p>
          {waiting && !sent && (
            <p className="text-muted mt-0.5 text-[12.5px]">
              {t("waiting", {
                sent: format.dateTime(new Date(member.invite.sentAt), {
                  day: "numeric",
                  month: "short",
                }),
                until: format.dateTime(new Date(member.invite.expiresAt), {
                  day: "numeric",
                  month: "short",
                }),
              })}
            </p>
          )}
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            {service.invite && (
              <Button variant="secondary" size="sm" loading={invite.isPending} onClick={sendInvite}>
                <Link2 className="size-4" aria-hidden />
                {t(waiting ? "inviteAgain" : "invite")}
              </Button>
            )}
            {waiting && service.cancelInvite && (
              <Button
                variant="ghost"
                size="sm"
                loading={withdraw.isPending}
                onClick={withdrawInvite}
              >
                {t("withdraw")}
              </Button>
            )}
            {login.enabled ? (
              <>
                <Button variant="secondary" size="sm" onClick={() => setDialog(true)}>
                  <KeyRound className="size-4" aria-hidden />
                  {t("newPassword")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-danger"
                  loading={turnOff.isPending}
                  onClick={off}
                >
                  {t("off")}
                </Button>
              </>
            ) : (
              <Button size="sm" onClick={() => setDialog(true)}>
                {t("turnOn")}
              </Button>
            )}
          </div>
        )}
      </div>

      {sent && <InviteBox member={member} sent={sent} onDone={() => setSent(null)} copy={copy} />}

      {shown && (
        <div className="border-success/30 bg-success/5 mt-4 rounded-xl border p-3.5">
          <p className="text-ink text-[13px] font-semibold">{t("giveThem")}</p>
          <dl className="mt-2 grid gap-2 sm:grid-cols-2">
            {[
              [t("employeeIdLabel"), shown.employeeId],
              [t("passwordLabel"), shown.password],
            ].map(([label, value]) => (
              <div
                key={label}
                className="bg-surface border-line flex items-center justify-between gap-2 rounded-lg border px-3 py-2"
              >
                <div>
                  <dt className="text-muted text-[11.5px]">{label}</dt>
                  <dd className="text-ink font-mono text-[15px] font-semibold" dir="ltr">
                    {value}
                  </dd>
                </div>
                <button
                  type="button"
                  onClick={() => copy(value)}
                  className="text-muted hover:text-ink rounded-md p-1.5"
                  aria-label={t("copy")}
                >
                  <Copy className="size-4" aria-hidden />
                </button>
              </div>
            ))}
          </dl>
          <p className="text-muted mt-2 text-[12px]">{t("shownOnce")}</p>
          <Button variant="ghost" size="sm" className="mt-1" onClick={() => setShown(null)}>
            {t("done")}
          </Button>
        </div>
      )}

      {dialog && (
        <Dialog
          open
          onClose={() => setDialog(false)}
          title={t(login.enabled ? "newPassword" : "turnOn")}
          description={t("dialogText")}
          closeLabel={tc("close")}
        >
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <Field label={t("ownPassword")} htmlFor="tl-password" hint={t("ownPasswordHint")}>
              <Input
                id="tl-password"
                type="text"
                autoComplete="off"
                dir="ltr"
                value={own}
                onChange={(e) => setOwn(e.target.value)}
                maxLength={100}
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDialog(false)}>
                {tc("cancel")}
              </Button>
              <Button
                type="submit"
                loading={turnOn.isPending}
                disabled={own.trim().length > 0 && own.trim().length < 8}
              >
                {own.trim() ? t("save") : t("makeOne")}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
      {confirmDialog}
    </section>
  );
}

/**
 * A new invitation (Mart step 5): the link to send the member (WhatsApp, with the message ready, or copied), and its
 * code to type in the Team app instead. It works 7 days, once; a newer one ends it.
 */
export function InviteBox({ member, sent, onDone, copy }) {
  const t = useTranslations("team.login");
  const locale = useLocale();
  const format = useFormatter();
  const link = sent.link[locale] ?? sent.link.en;
  const message = sent.message[locale] ?? sent.message.en;
  const phone = (member.phone ?? "").replace(/\D/g, "");
  const whatsapp = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
  return (
    <div className="border-brand/30 bg-brand/5 mt-4 rounded-xl border p-3.5">
      <p className="text-ink text-[13px] font-semibold">
        {t("sendLink", { name: pick(locale, member.name, member.nameAr) })}
      </p>
      <div className="bg-surface border-line mt-2 flex items-center gap-2 rounded-lg border px-3 py-2">
        <span className="text-ink min-w-0 flex-1 truncate font-mono text-[13px]" dir="ltr">
          {link}
        </span>
        <button
          type="button"
          onClick={() => copy(link)}
          className="text-muted hover:text-ink rounded-md p-1.5"
          aria-label={t("copyLink")}
        >
          <Copy className="size-4" aria-hidden />
        </button>
      </div>
      <p className="text-muted mt-2 text-[12.5px]">
        {t("codeText", {
          code: sent.code,
          id: sent.employeeId,
          until: format.dateTime(new Date(sent.expiresAt), { day: "numeric", month: "short" }),
        })}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href={whatsapp}
          target="_blank"
          rel="noreferrer"
          className="bg-success inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold text-white"
        >
          <MessageCircle className="size-4" aria-hidden />
          {t("whatsapp")}
        </a>
        <Button variant="secondary" size="sm" onClick={() => copy(message)}>
          <Copy className="size-4" aria-hidden />
          {t("copyMessage")}
        </Button>
        <Button variant="ghost" size="sm" onClick={onDone}>
          {t("done")}
        </Button>
      </div>
    </div>
  );
}

export const VEHICLES = ["car", "van", "motorbike", "bicycle"];
const LICENCE_TONE = { expired: "danger", expiring: "warning", valid: "success" };
const driverForm = (d) => ({
  isDriver: d.isDriver,
  vehicle: d.vehicle ?? "",
  plate: d.plate,
  licenceNo: d.licenceNo,
  licenceExpiry: d.licenceExpiry ?? "",
  branches: d.branches,
  available: d.available,
});

/**
 * A member's driver details (Mart step 5; a company that runs a shop): a driver of the shop, in what, its plate and
 * licence, the branches it delivers from (none: every one) and whether it's available now (its switch in the Team
 * app). A branch manager keeps its own drivers' details; who drives, and for which branch, is the owner's or a manager's.
 */
function DriverDetails({ service, member, errorMessage }) {
  const t = useTranslations("team.driver");
  const tc = useTranslations("common");
  const { allows, user, company } = useCompanyAuth();
  const d = member.driver ?? {
    isDriver: false,
    vehicle: null,
    plate: "",
    licenceNo: "",
    licenceExpiry: null,
    licence: null,
    branches: [],
    available: true,
  };
  const [v, setV] = useState(() => driverForm(d));
  const save = useTeamChange(service, service.driver);
  const { branches, several } = useCompanyBranches(Boolean(company?.shop));
  if (!company?.shop) return null;
  const edit = allows("drivers");
  const scoped = (user?.branches?.length ?? 0) > 0;
  const changed = JSON.stringify(v) !== JSON.stringify(driverForm(d));
  const submit = (e) => {
    e.preventDefault();
    const body = {
      vehicle: v.vehicle || null,
      plate: v.plate.trim(),
      licenceNo: v.licenceNo.trim(),
      licenceExpiry: v.licenceExpiry || null,
      available: v.available,
      ...(scoped ? {} : { isDriver: v.isDriver, branches: v.branches }),
    };
    save.mutate(
      { id: member.id, ...body },
      {
        onSuccess: (fresh) => (setV(driverForm(fresh.driver)), toast.success(t("saved"))),
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  };
  return (
    <section className="border-line bg-surface mb-4 rounded-2xl border p-4 sm:p-5">
      <form onSubmit={submit} noValidate>
        <div className="flex flex-wrap items-center gap-3">
          <span className="bg-brand/10 text-brand grid size-10 shrink-0 place-items-center rounded-xl">
            <Truck className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-ink flex items-center gap-2 text-[15px] font-semibold">
              {t("title")}
              {d.isDriver && d.licence && d.licence !== "valid" && (
                <Badge tone={LICENCE_TONE[d.licence]}>{t(`licence.${d.licence}`)}</Badge>
              )}
            </h2>
            <p className="text-muted text-[12.5px]">{t(d.isDriver ? "hintOn" : "hint")}</p>
          </div>
          <Switch
            checked={v.isDriver}
            onChange={(on) => setV((x) => ({ ...x, isDriver: on }))}
            label={t("isDriver")}
            disabled={!edit || scoped}
          />
        </div>
        {v.isDriver && (
          <fieldset disabled={!edit} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label={t("vehicle")} htmlFor="dr-vehicle">
              <Select
                id="dr-vehicle"
                value={v.vehicle}
                onChange={(e) => setV((x) => ({ ...x, vehicle: e.target.value }))}
              >
                <option value="">—</option>
                {VEHICLES.map((k) => (
                  <option key={k} value={k}>
                    {t(`vehicles.${k}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("plate")} htmlFor="dr-plate">
              <Input
                id="dr-plate"
                dir="ltr"
                maxLength={20}
                value={v.plate}
                onChange={(e) => setV((x) => ({ ...x, plate: e.target.value }))}
              />
            </Field>
            <Field label={t("licenceNo")} htmlFor="dr-licence">
              <Input
                id="dr-licence"
                dir="ltr"
                maxLength={40}
                value={v.licenceNo}
                onChange={(e) => setV((x) => ({ ...x, licenceNo: e.target.value }))}
              />
            </Field>
            <Field label={t("licenceExpiry")} htmlFor="dr-expiry">
              <Input
                id="dr-expiry"
                type="date"
                value={v.licenceExpiry}
                onChange={(e) => setV((x) => ({ ...x, licenceExpiry: e.target.value }))}
              />
            </Field>
            {branches.length > 1 && (
              <Field
                label={t("branches")}
                hint={t(scoped ? "branchesScoped" : "branchesHint")}
                className="sm:col-span-2"
              >
                <BranchPicker
                  branches={branches}
                  several={several}
                  value={v.branches}
                  onChange={(list) => setV((x) => ({ ...x, branches: list }))}
                  disabled={scoped}
                  label={t("branches")}
                />
              </Field>
            )}
            <div className="flex items-center justify-between gap-3 sm:col-span-2">
              <div>
                <p className="text-ink text-[13.5px]">{t("available")}</p>
                <p className="text-muted text-[12px]">{t("availableHint")}</p>
              </div>
              <Switch
                checked={v.available}
                onChange={(on) => setV((x) => ({ ...x, available: on }))}
                label={t("available")}
                disabled={!edit}
              />
            </div>
          </fieldset>
        )}
        {edit && changed && (
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setV(driverForm(d))}>
              {tc("cancel")}
            </Button>
            <Button type="submit" size="sm" loading={save.isPending}>
              {tc("save")}
            </Button>
          </div>
        )}
      </form>
    </section>
  );
}

/**
 * A new member's photo, chosen before saving (required): a preview, then sent with the form
 */
export function NewMemberPhoto({ file, onChange, name }) {
  const t = useTranslations("team.photoBox");
  const input = useRef(null);
  const [preview, setPreview] = useState(null);
  const choose = (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (preview) URL.revokeObjectURL(preview);
    setPreview(URL.createObjectURL(f));
    onChange(f);
  };
  return (
    <div className="border-line mt-4 flex flex-wrap items-center gap-3 border-t pt-4">
      {preview ? (
        // eslint-disable-next-line @next/next/no-img-element -- a local preview from an object URL
        <img src={preview} alt={name} className="border-line size-16 shrink-0 rounded-full border object-cover" />
      ) : (
        <span className="bg-brand/10 text-brand grid size-16 shrink-0 place-items-center rounded-full" aria-hidden>
          <Camera className="size-5" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-ink text-[13.5px] font-medium">{t("title")} *</p>
        <p className="text-muted text-[12px]">{t(file ? "chosen" : "required")}</p>
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={choose} aria-label={t(file ? "change" : "add")} />
      <Button variant="secondary" size="sm" onClick={() => input.current?.click()}>
        <Camera className="size-4" aria-hidden />
        {t(file ? "change" : "add")}
      </Button>
    </div>
  );
}

/**
 * A member's photo, set or removed at once (not with the form's Save): customers see it on their booking while the member
 * is on it; a driver's (the same photo) on the shop's orders, and the customer while the delivery is on its way
 */
function MemberPhoto({ service, member, edit, errorMessage }) {
  const t = useTranslations("team.photoBox");
  const locale = useLocale();
  const input = useRef(null);
  const [confirm, confirmDialog] = useConfirm();
  const upload = useTeamChange(service, service.memberPhoto);
  const remove = useTeamChange(service, service.removeMemberPhoto);
  const photo = member.photo ?? member.driver?.photo ?? null;
  const name = pick(locale, member.name, member.nameAr);
  const choose = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    upload.mutate(
      { id: member.id, file },
      { onSuccess: () => toast.success(t("saved")), onError: (err) => toast.error(errorMessage(err)) },
    );
  };
  const drop = async () => {
    if (
      !(await confirm({
        title: t("removeTitle"),
        description: t("removeText", { name }),
        confirmLabel: t("remove"),
      }))
    )
      return;
    remove.mutate(member.id, {
      onSuccess: () => toast.success(t("removed")),
      onError: (err) => toast.error(errorMessage(err)),
    });
  };
  return (
    <div className="border-line mt-4 flex flex-wrap items-center gap-3 border-t pt-4">
      <DriverAvatar photo={photo} name={name} load={service.photo} size="size-16" />
      <div className="min-w-0 flex-1">
        <p className="text-ink text-[13.5px] font-medium">{t("title")}</p>
        <p className="text-muted text-[12px]">{t(photo ? "hint" : "missing")}</p>
      </div>
      {edit && (
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={choose}
            aria-label={t(photo ? "change" : "add")}
          />
          <Button
            variant="secondary"
            size="sm"
            loading={upload.isPending}
            disabled={remove.isPending}
            onClick={() => input.current?.click()}
          >
            <Camera className="size-4" aria-hidden />
            {t(photo ? "change" : "add")}
          </Button>
          {photo && (
            <Button
              variant="ghost"
              size="sm"
              className="text-danger"
              loading={remove.isPending}
              disabled={upload.isPending}
              onClick={drop}
            >
              <Trash2 className="size-4" aria-hidden />
              {t("remove")}
            </Button>
          )}
        </div>
      )}
      {confirmDialog}
    </div>
  );
}

/** A member's actions from the list: open it, its schedule, active or inactive, remove (asked first) */
function MemberActions({ member, service, errorMessage, basePath }) {
  const t = useTranslations("team");
  const locale = useLocale();
  const router = useRouter();
  const [confirm, confirmDialog] = useConfirm();
  const change = useTeamChange(service, service.update);
  const remove = useTeamChange(service, service.remove);
  const active = member.status === "active";
  const name = pick(locale, member.name, member.nameAr);
  const flip = () =>
    change.mutate(
      { id: member.id, status: active ? "inactive" : "active" },
      {
        onSuccess: () => toast.success(t(active ? "deactivated" : "activated", { name })),
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  const removeMember = async () => {
    if (
      !(await confirm({
        title: t("remove.title"),
        description: t("remove.text", { name }),
        confirmLabel: t("remove.button"),
      }))
    )
      return;
    remove.mutate(member.id, {
      onSuccess: () => toast.success(t("removed", { name })),
      onError: (err) => toast.error(errorMessage(err)),
    });
  };
  return (
    <>
      <ActionMenu
        title={t("action")}
        label={t("actionsFor", { name })}
        items={[
          {
            key: "open",
            label: t("openEdit"),
            icon: UserPen,
            onClick: () => router.push(basePath + "/" + member.id),
          },
          {
            key: "schedule",
            label: t("scheduleTitle"),
            icon: CalendarDays,
            onClick: () => router.push(basePath.replace(/team$/, "schedule")),
          },
          {
            key: "status",
            label: t(active ? "makeInactive" : "makeActive"),
            icon: active ? PowerOff : Power,
            onClick: flip,
            disabled: change.isPending,
          },
          {
            key: "remove",
            label: t("remove.button"),
            icon: Trash2,
            onClick: removeMember,
            danger: true,
            disabled: remove.isPending,
          },
        ]}
      />
      {confirmDialog}
    </>
  );
}

/** The services the company sells that nobody active is trained for: customers can't book them (none free) */
function Uncovered({ services }) {
  const t = useTranslations("team");
  const locale = useLocale();
  const [all, setAll] = useState(false);
  const shown = all ? services : services.slice(0, 8);
  return (
    <div
      role="status"
      className="border-warning/30 bg-warning-soft/50 mb-4 flex gap-3 rounded-2xl border px-4 py-3.5"
    >
      <AlertTriangle className="text-warning mt-0.5 size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-ink text-[14px] font-semibold">
          {t("uncoveredTitle", { count: services.length })}
        </p>
        <p className="text-muted mt-0.5 text-[13px]">{t("uncoveredText")}</p>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {shown.map((s) => (
            <span
              key={s.key}
              className="border-warning/30 bg-surface text-ink rounded-full border px-2.5 py-0.5 text-[12.5px]"
            >
              {pick(locale, s.nameEn, s.nameAr)}
            </span>
          ))}
          {services.length > 8 && (
            <button
              type="button"
              onClick={() => setAll((x) => !x)}
              className="text-brand px-1 text-[12.5px] font-medium hover:underline"
            >
              {all ? t("showLess") : t("showMore", { count: services.length - 8 })}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
