"use client";

import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { AlertCircle, ArrowLeft, Plus, UsersRound, X } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field } from "@/components/ui/field";
import { controlClass, Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { cn } from "@/lib/cn";

// Cleany's team (Operations -> Cleany team) and a partner company's (its Team page): the cleaners and technicians,
// what they're trained for, their weekly shift and days off. `service` is the Dashboard API's or the Companies
// API's (services/team.service.js); `useErrors` the matching error-message hook; `canManage` whether changes show.

export const DAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"];
const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);

export function useTeam(service) {
  return useQuery({ queryKey: ["team", service.scope], queryFn: service.list, placeholderData: keepPreviousData });
}

function useTeamChange(service, fn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: ["team", service.scope] }), queryClient.invalidateQueries({ queryKey: ["schedule", service.scope] })]),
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
    const label = run && days.length > 2 ? `${t(`dayShort.${days[0]}`)}–${t(`dayShort.${days.at(-1)}`)}` : days.map((d) => t(`dayShort.${d}`)).join(" ");
    return `${label} · ${shift.from}–${shift.to}`;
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
      <Panel>
        {isPending ? (
          <div className="grid h-40 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : members.length === 0 ? (
          <StateMessage icon={UsersRound} title={t("empty")} description={t("emptyText")} action={canManage && <Button onClick={openNew}>{t("add")}</Button>} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t("member")}</Th>
                <Th>{t("shift")}</Th>
                <Th className="max-md:hidden">{t("skills")}</Th>
                <Th>{t("status")}</Th>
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
                      <span className="text-ink block font-medium">{pick(locale, m.name, m.nameAr)}</span>
                      <span className="text-muted block text-[12.5px]">{[m.jobTitle, m.phone].filter(Boolean).join(" · ") || "—"}</span>
                    </Td>
                    <Td className="whitespace-nowrap">
                      <span className="text-ink" dir="ltr">
                        {shiftLabel(m.shift)}
                      </span>
                      {m.daysOff.length > 0 && <span className="text-muted block text-[12px]">{t("daysOffCount", { count: m.daysOff.length })}</span>}
                    </Td>
                    <Td className="text-muted max-md:hidden">
                      {m.skills.length ? (
                        <span className="line-clamp-2 text-[13px]">{m.skills.map(serviceName).join(", ")}</span>
                      ) : (
                        <span className="text-warning text-[13px]">{t("noSkills")}</span>
                      )}
                    </Td>
                    <Td>
                      <Badge tone={m.status === "active" ? "success" : "neutral"} dot>
                        {t(`statuses.${m.status}`)}
                      </Badge>
                    </Td>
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

const EMPTY = { name: "", nameAr: "", phone: "", jobTitle: "", skills: [], shift: { days: ["sat", "sun", "mon", "tue", "wed", "thu"], from: "08:00", to: "17:00" }, daysOff: [], status: "active", notes: "" };

function MemberForm({ service, useErrors, member, services, canManage, onDone }) {
  const t = useTranslations("team");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useErrors();
  const [confirm, confirmDialog] = useConfirm();
  const save = useTeamChange(service, member ? service.update : service.create);
  const remove = useTeamChange(service, service.remove);
  const [v, setV] = useState(() => (member ? { ...EMPTY, ...member, shift: { ...EMPTY.shift, ...member.shift } } : EMPTY));
  const [dayOff, setDayOff] = useState("");
  const [error, setError] = useState(null);
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const setShift = (patch) => setV((s) => ({ ...s, shift: { ...s.shift, ...patch } }));
  const toggle = (list, value) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  // The services, by category
  const groups = services.reduce((acc, s) => {
    (acc[s.categoryKey] ??= { name: pick(locale, s.categoryEn, s.categoryAr), items: [] }).items.push(s);
    return acc;
  }, {});

  const submit = (e) => {
    e.preventDefault();
    if (!v.name.trim()) return setError(t("errors.name"));
    if (!v.shift.days.length || !(v.shift.from < v.shift.to)) return setError(t("errors.shift"));
    const body = {
      name: v.name.trim(),
      nameAr: v.nameAr.trim(),
      phone: v.phone.trim(),
      jobTitle: v.jobTitle.trim(),
      skills: v.skills,
      shift: { days: DAYS.filter((d) => v.shift.days.includes(d)), from: v.shift.from, to: v.shift.to },
      daysOff: [...v.daysOff].sort(),
      status: v.status,
      notes: v.notes.trim(),
    };
    save.mutate(member ? { id: member.id, ...body } : body, {
      onSuccess: () => {
        toast.success(t(member ? "saved" : "added", { name: body.name }));
        onDone();
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };
  const removeMember = async () => {
    if (!(await confirm({ title: t("remove.title"), description: t("remove.text", { name: member.name }), confirmLabel: t("remove.button") }))) return;
    remove.mutate(member.id, {
      onSuccess: () => {
        toast.success(t("removed", { name: member.name }));
        onDone();
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  return (
    <Panel className="p-5 sm:p-6">
      <form onSubmit={submit} noValidate>
      <fieldset disabled={!canManage} className="flex flex-col gap-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`${t("name")} *`} htmlFor="tm-name">
            <Input id="tm-name" value={v.name} onChange={set("name")} />
          </Field>
          <Field label={t("nameAr")} htmlFor="tm-name-ar">
            <Input id="tm-name-ar" dir="rtl" value={v.nameAr} onChange={set("nameAr")} />
          </Field>
          <Field label={t("jobTitle")} htmlFor="tm-title" hint={t("jobTitleHint")}>
            <Input id="tm-title" value={v.jobTitle} onChange={set("jobTitle")} />
          </Field>
          <Field label={t("phone")} htmlFor="tm-phone">
            <Input id="tm-phone" type="tel" dir="ltr" value={v.phone} onChange={set("phone")} />
          </Field>
        </div>

        <fieldset>
          <legend className="text-ink mb-1.5 text-sm font-medium">{`${t("shift")} *`}</legend>
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={v.shift.days.includes(d)}
                onClick={() => setShift({ days: toggle(v.shift.days, d) })}
                className={cn("border-line h-9 min-w-12 rounded-full border px-3 text-[13px] font-semibold", v.shift.days.includes(d) ? "border-brand bg-brand-soft text-brand-strong" : "text-muted hover:bg-paper")}
              >
                {t(`dayShort.${d}`)}
              </button>
            ))}
          </div>
          <div className="mt-3 grid max-w-sm grid-cols-2 gap-3">
            <Field label={t("from")} htmlFor="tm-from">
              <Input id="tm-from" type="time" dir="ltr" value={v.shift.from} onChange={(e) => setShift({ from: e.target.value })} />
            </Field>
            <Field label={t("to")} htmlFor="tm-to">
              <Input id="tm-to" type="time" dir="ltr" value={v.shift.to} onChange={(e) => setShift({ to: e.target.value })} />
            </Field>
          </div>
        </fieldset>

        <fieldset>
          <legend className="text-ink mb-1 text-sm font-medium">{t("skills")}</legend>
          <p className="text-muted mb-2 text-[12.5px]">{t("skillsHint")}</p>
          {services.length === 0 ? (
            <p className="text-muted text-sm">{t("noServices")}</p>
          ) : (
            <div className="flex max-h-64 flex-col gap-3 overflow-y-auto pe-1">
              {Object.entries(groups).map(([key, g]) => (
                <div key={key}>
                  <p className="text-muted mb-1 text-[11.5px] font-semibold tracking-wide uppercase">{g.name}</p>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {g.items.map((s) => (
                      <label key={s.key} className={cn("border-line flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-1.5 text-[13px]", v.skills.includes(s.key) && "border-brand bg-brand-soft/40")}>
                        <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={v.skills.includes(s.key)} onChange={() => setV((x) => ({ ...x, skills: toggle(x.skills, s.key) }))} />
                        <span className="min-w-0 flex-1 truncate">{pick(locale, s.nameEn, s.nameAr)}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </fieldset>

        <fieldset>
          <legend className="text-ink mb-1.5 text-sm font-medium">{t("daysOff")}</legend>
          <div className="flex flex-wrap items-end gap-2">
            <Input type="date" dir="ltr" className="w-44" value={dayOff} onChange={(e) => setDayOff(e.target.value)} aria-label={t("dayOffDate")} />
            <Button
              variant="secondary"
              disabled={!dayOff || v.daysOff.includes(dayOff)}
              onClick={() => {
                setV((s) => ({ ...s, daysOff: [...s.daysOff, dayOff].sort() }));
                setDayOff("");
              }}
            >
              {t("addDayOff")}
            </Button>
          </div>
          {v.daysOff.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {v.daysOff.map((d) => (
                <span key={d} className="bg-paper border-line inline-flex items-center gap-1 rounded-full border py-0.5 ps-2.5 pe-1 text-[12.5px]" dir="ltr">
                  {d}
                  <button type="button" onClick={() => setV((s) => ({ ...s, daysOff: s.daysOff.filter((x) => x !== d) }))} aria-label={t("removeDayOff", { day: d })} className="hover:bg-ink/10 rounded-full p-0.5">
                    <X className="size-3" aria-hidden />
                  </button>
                </span>
              ))}
            </div>
          )}
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
          <Field label={t("status")} htmlFor="tm-status" hint={t("statusHint")}>
            <select id="tm-status" className={controlClass} value={v.status} onChange={set("status")}>
              <option value="active">{t("statuses.active")}</option>
              <option value="inactive">{t("statuses.inactive")}</option>
            </select>
          </Field>
          <Field label={t("notes")} htmlFor="tm-notes">
            <textarea id="tm-notes" rows={2} maxLength={1000} className={cn(controlClass, "h-auto min-h-16 py-2")} value={v.notes} onChange={set("notes")} dir="auto" />
          </Field>
        </div>

      </fieldset>
        {error && (
          <p role="alert" className="text-danger mt-5 text-sm">
            {error}
          </p>
        )}
        {canManage && (
        <div className="border-line mt-6 flex flex-wrap justify-end gap-2 border-t pt-5">
          {member && (
            <Button variant="ghost" className="text-danger me-auto" loading={remove.isPending} onClick={removeMember}>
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
      </form>
      {confirmDialog}
    </Panel>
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
  const name = adding ? t("addTitle") : member ? pick(locale, member.name, member.nameAr) : t("editTitle");
  return (
    <>
      <Breadcrumbs items={[{ label: listLabel, href: basePath }, { label: name }]} label={tc("breadcrumb")} />
      <div className="mb-5 flex flex-wrap items-start gap-3">
        <Button variant="secondary" size="sm" onClick={back} aria-label={t("back")}>
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
          {t("back")}
        </Button>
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
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
      ) : !adding && !member ? (
        <StateMessage icon={UsersRound} title={t("notFound")} action={<Button variant="secondary" onClick={back}>{t("back")}</Button>} />
      ) : (
        <div className="max-w-4xl">
          <MemberForm key={member?.id ?? "new"} service={service} useErrors={useErrors} member={member} services={data.services} canManage={canManage && (adding || member)} onDone={back} />
        </div>
      )}
    </>
  );
}
