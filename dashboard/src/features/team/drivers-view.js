"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, KeyRound, Link2, Pencil, Plus, Trash2, Truck } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/features/auth/auth-provider";
import { useCompanyAuth } from "@/features/company-auth/company-auth-provider";
import { DriverAvatar } from "@/features/shop/order-parts";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { shopService } from "@/services/shop.service";
import { companyTeamService } from "@/services/team.service";
import { InviteBox, NewMemberPhoto, VEHICLES } from "./team-view";

// The shop's drivers (26 November 2026), one list and one form to add a driver: who they are, their photo and vehicle,
// and their Team app sign-in (a link they open to choose their own password, or a password set here). A driver is a
// team member with Driver on, so nobody is entered twice. Two places, the same component:
//  - Cleany's shop: the main dashboard, Cleany Shop -> Delivery & drivers (the Dashboard API's /shop/drivers);
//  - a partner's shop: its company dashboard, Drivers (the Companies API's team calls).
// `api` is the side's calls, each answering the same shapes (see cleanyDriversApi / companyDriversApi).

const pick = (locale, en, ar) => (locale === "ar" ? ar || en : en);
/** Drivers work any day; their hours can be set on the member's page */
const DRIVER_SHIFT = { days: ["sat", "sun", "mon", "tue", "wed", "thu", "fri"], from: "08:00", to: "20:00" };

const copyText = (text, done) =>
  navigator.clipboard?.writeText(text).then(
    () => toast.success(done),
    () => undefined,
  );

// ---------------------------------------------------------------- each side's calls

/** Cleany's shop (the main dashboard): its drivers are Cleany's team members, kept through the Dashboard API */
export const cleanyDriversApi = {
  key: ["shop", "drivers"],
  list: shopService.drivers,
  add: shopService.addDriver,
  update: shopService.saveDriver,
  remove: shopService.removeDriver,
  invite: shopService.driverInvite,
  setPassword: shopService.driverPassword,
  photo: shopService.driverPhoto,
  moreHref: null,
};

/** A team member as a driver (the Companies API's team list) */
const asDriver = (m) => ({
  id: m.id,
  name: m.name,
  nameAr: m.nameAr,
  phone: m.phone ?? "",
  photo: m.photo,
  vehicle: m.driver?.vehicle ?? null,
  plate: m.driver?.plate ?? "",
  licenceNo: m.driver?.licenceNo ?? "",
  licenceExpiry: m.driver?.licenceExpiry ?? null,
  active: Boolean(m.driver?.available),
  employeeId: m.login?.employeeId ?? null,
  signIn: m.login?.employeeId && m.login.enabled ? "on" : m.invite?.status === "waiting" ? "waiting" : "none",
});

/** A partner's shop (its company dashboard): its team members with Driver on, through the Companies API */
export const companyDriversApi = {
  key: ["team", "company"],
  list: async () => ((await companyTeamService.list()).members ?? []).filter((m) => m.driver?.isDriver && m.status === "active").map(asDriver),
  add: async ({ photo, password, ...v }) => {
    let member = await companyTeamService.create({ name: v.name, phone: v.phone, jobTitle: "Driver", skills: [], shift: DRIVER_SHIFT, photo });
    member = await companyTeamService.driver({
      id: member.id,
      isDriver: true,
      available: true,
      vehicle: v.vehicle,
      plate: v.plate,
      licenceNo: v.licenceNo,
      licenceExpiry: v.licenceExpiry,
    });
    if (password) {
      const login = await companyTeamService.loginOn({ id: member.id, password });
      return { driver: asDriver(member), invite: null, login: { employeeId: login.employeeId } };
    }
    return { driver: asDriver(member), invite: await companyTeamService.invite(member.id), login: null };
  },
  update: async ({ id, name, phone, active, ...driver }) => {
    if (name !== undefined || phone !== undefined) await companyTeamService.update({ id, ...(name !== undefined ? { name } : {}), ...(phone !== undefined ? { phone } : {}) });
    const d = { ...driver, ...(active !== undefined ? { available: active } : {}) };
    return Object.keys(d).length ? asDriver(await companyTeamService.driver({ id, ...d })) : null;
  },
  remove: (id) => companyTeamService.driver({ id, isDriver: false, available: false }),
  invite: companyTeamService.invite,
  setPassword: ({ id, password }) => companyTeamService.loginOn({ id, password }),
  photo: companyTeamService.photo,
  moreHref: (d) => `/company/team/${d.id}`,
};

// ---------------------------------------------------------------- the pages

/** The company dashboard's Drivers page (a partner's shop) */
export function CompanyDriversPage() {
  const t = useTranslations("drivers");
  const { allows } = useCompanyAuth();
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <DriversPanel api={companyDriversApi} canAdd={allows("teamEdit") && allows("drivers")} canEdit={allows("drivers")} errorHook={useCompanyErrorMessage} />
    </>
  );
}

/** Cleany Shop -> Delivery & drivers (the main dashboard): Cleany's own drivers */
export function CleanyDriversPanel() {
  const { can } = useAuth();
  const manage = can("shop.manage");
  return <DriversPanel api={cleanyDriversApi} canAdd={manage} canEdit={manage} errorHook={useErrorMessage} />;
}

// ---------------------------------------------------------------- the list

function DriversPanel({ api, canAdd, canEdit, errorHook }) {
  const t = useTranslations("drivers");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = errorHook();
  const queryClient = useQueryClient();
  const [confirm, confirmDialog] = useConfirm();
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: [...api.key, "drivers-panel"], queryFn: api.list });
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: api.key }), queryClient.invalidateQueries({ queryKey: ["shop", "drivers"] })]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [sent, setSent] = useState(null); // { driver, invite } | { driver, login: { employeeId, password } }
  const invite = useMutation({ mutationFn: api.invite, onSuccess: refresh });
  const update = useMutation({ mutationFn: api.update, onSuccess: refresh });
  const remove = useMutation({ mutationFn: api.remove, onSuccess: refresh });
  const drivers = data ?? [];

  const sendLink = (d) =>
    invite.mutate(d.id, {
      onSuccess: (i) => setSent({ driver: d, invite: i }),
      onError: (err) => toast.error(errorMessage(err)),
    });
  const removeDriver = async (d) => {
    const name = pick(locale, d.name, d.nameAr);
    if (!(await confirm({ title: t("removeTitle", { name }), description: t("removeText"), confirmLabel: t("remove") }))) return;
    remove.mutate(d.id, { onSuccess: () => toast.success(t("removed")), onError: (err) => toast.error(errorMessage(err)) });
  };

  return (
    <Panel>
      <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <div className="min-w-0">
          <h2 className="text-ink text-[15px] font-semibold">{t("title")}</h2>
          <p className="text-muted text-[12.5px]">{t("panelText")}</p>
        </div>
        {canAdd && (
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden />
            {t("add")}
          </Button>
        )}
      </div>
      {sent && (
        <div className="border-line border-b px-5 py-3">
          <SignInResult sent={sent} onDone={() => setSent(null)} />
        </div>
      )}
      {isPending ? (
        <div className="grid h-32 place-items-center">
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
      ) : drivers.length === 0 ? (
        <StateMessage icon={Truck} title={t("empty")} description={canAdd ? t("emptyHint") : undefined} />
      ) : (
        <ul className="divide-line divide-y">
          {drivers.map((d) => {
            const name = pick(locale, d.name, d.nameAr);
            const detail = [d.vehicle && t(`vehicles.${d.vehicle}`), d.plate, d.phone].filter(Boolean).join(" · ");
            return (
              <li key={d.id} className={cn("flex flex-wrap items-center gap-3 px-5 py-3", !d.active && "opacity-70")}>
                <DriverAvatar photo={d.photo} name={name} load={api.photo} />
                <div className="min-w-0 flex-1">
                  <p className="text-ink flex flex-wrap items-center gap-2 font-medium">
                    {name}
                    {d.employeeId && (
                      <span className="text-muted font-mono text-[12.5px] font-normal" dir="ltr">
                        {d.employeeId}
                      </span>
                    )}
                    <Badge tone={d.signIn === "on" ? "success" : d.signIn === "waiting" ? "warning" : "neutral"}>{t(`signIn.${d.signIn}`)}</Badge>
                    {d.outNow > 0 && <Badge tone="warning">{t("outNow", { count: d.outNow })}</Badge>}
                  </p>
                  <p className="text-muted text-[12.5px]" dir="auto">
                    {detail}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-[13px]">
                  <Switch
                    checked={d.active}
                    disabled={!canEdit || update.isPending}
                    label={t("availableLabel", { name })}
                    onChange={(on) => update.mutate({ id: d.id, active: on }, { onError: (err) => toast.error(errorMessage(err)) })}
                  />
                  <span className="text-muted hidden sm:inline">{t(d.active ? "available" : "notAvailable")}</span>
                </div>
                {canAdd && d.signIn !== "on" && (
                  <Button variant="secondary" size="sm" loading={invite.isPending && invite.variables === d.id} onClick={() => sendLink(d)}>
                    <Link2 className="size-4" aria-hidden />
                    {t(d.signIn === "waiting" ? "newLink" : "sendLink")}
                  </Button>
                )}
                {canEdit && (
                  <Button variant="ghost" size="icon" onClick={() => setEditing(d)} aria-label={t("editLabel", { name })}>
                    <Pencil className="size-4" aria-hidden />
                  </Button>
                )}
                {canAdd && (
                  <Button variant="ghost" size="icon" className="text-danger" onClick={() => removeDriver(d)} aria-label={t("removeTitle", { name })}>
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {adding && (
        <AddDriverDialog
          api={api}
          errorMessage={errorMessage}
          onClose={() => setAdding(false)}
          onDone={(result) => {
            setAdding(false);
            setSent(result);
            refresh();
          }}
        />
      )}
      {editing && <EditDriverDialog api={api} driver={editing} errorMessage={errorMessage} onClose={() => setEditing(null)} onSaved={refresh} />}
      {confirmDialog}
    </Panel>
  );
}

// ---------------------------------------------------------------- adding one

/** One form: the driver, their vehicle, and how they sign in to the Team app */
function AddDriverDialog({ api, errorMessage, onClose, onDone }) {
  const t = useTranslations("drivers");
  const tc = useTranslations("common");
  const [v, setV] = useState({ name: "", phone: "", vehicle: "van", plate: "", licenceNo: "", licenceExpiry: "", how: "link", password: "" });
  const [photo, setPhoto] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!v.name.trim()) return setError(t("nameRequired"));
    if (!photo) return setError(t("photoRequired"));
    if (v.how === "password" && v.password.length < 8) return setError(t("passwordShort"));
    setSaving(true);
    try {
      const out = await api.add({
        name: v.name.trim(),
        phone: v.phone.trim(),
        vehicle: v.vehicle || null,
        plate: v.plate.trim(),
        licenceNo: v.licenceNo.trim(),
        licenceExpiry: v.licenceExpiry || null,
        password: v.how === "password" ? v.password : undefined,
        photo,
      });
      toast.success(t("added"));
      onDone(out.invite ? { driver: out.driver, invite: out.invite } : { driver: out.driver, login: { employeeId: out.login.employeeId, password: v.password } });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title={t("add")} description={t("addText")} closeLabel={tc("close")} wide>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <DriverFields v={v} set={set} autoFocus />
        <NewMemberPhoto file={photo} onChange={setPhoto} name={v.name} />
        <fieldset className="border-line border-t pt-4">
          <legend className="text-ink text-[13.5px] font-medium">{t("signInTitle")}</legend>
          <HowChoice value="link" v={v} set={set} title={t("howLink")} text={t("howLinkText")} />
          <HowChoice value="password" v={v} set={set} title={t("howPassword")} text={t("howPasswordText")} />
          {v.how === "password" && (
            <Field label={t("password")} htmlFor="drv-password" hint={t("passwordHint")} className="mt-3">
              <Input id="drv-password" dir="ltr" minLength={8} maxLength={100} value={v.password} onChange={set("password")} autoComplete="new-password" />
            </Field>
          )}
        </fieldset>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" loading={saving}>
            {t("save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function HowChoice({ value, v, set, title, text }) {
  return (
    <label className="mt-2 flex cursor-pointer items-start gap-2.5 text-[13px]">
      <input type="radio" name="how" value={value} checked={v.how === value} onChange={set("how")} className="mt-1 accent-[var(--color-brand)]" />
      <span>
        <span className="text-ink block font-medium">{title}</span>
        <span className="text-muted">{text}</span>
      </span>
    </label>
  );
}

function DriverFields({ v, set, autoFocus }) {
  const t = useTranslations("drivers");
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={`${t("name")} *`} htmlFor="drv-name">
        <Input id="drv-name" maxLength={100} value={v.name} onChange={set("name")} autoFocus={autoFocus} />
      </Field>
      <Field label={t("phone")} htmlFor="drv-phone" hint={t("phoneHint")}>
        <Input id="drv-phone" type="tel" dir="ltr" maxLength={20} value={v.phone} onChange={set("phone")} placeholder="+974 5555 0000" />
      </Field>
      <Field label={t("vehicle")} htmlFor="drv-vehicle">
        <Select id="drv-vehicle" value={v.vehicle ?? ""} onChange={set("vehicle")}>
          {VEHICLES.map((k) => (
            <option key={k} value={k}>
              {t(`vehicles.${k}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("plate")} htmlFor="drv-plate">
        <Input id="drv-plate" dir="ltr" maxLength={20} value={v.plate} onChange={set("plate")} />
      </Field>
      <Field label={t("licenceNo")} htmlFor="drv-licence" hint={t("optional")}>
        <Input id="drv-licence" dir="ltr" maxLength={40} value={v.licenceNo} onChange={set("licenceNo")} />
      </Field>
      <Field label={t("licenceExpiry")} htmlFor="drv-expiry" hint={t("optional")}>
        <Input id="drv-expiry" type="date" dir="ltr" value={v.licenceExpiry ?? ""} onChange={set("licenceExpiry")} />
      </Field>
    </div>
  );
}

// ---------------------------------------------------------------- changing one

/** The driver's details, and a new password when they've forgotten theirs (or a new link from the list) */
function EditDriverDialog({ api, driver, errorMessage, onClose, onSaved }) {
  const t = useTranslations("drivers");
  const tc = useTranslations("common");
  const [v, setV] = useState({
    name: driver.name,
    phone: driver.phone ?? "",
    vehicle: driver.vehicle ?? "van",
    plate: driver.plate ?? "",
    licenceNo: driver.licenceNo ?? "",
    licenceExpiry: driver.licenceExpiry ?? "",
    password: "",
  });
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!v.name.trim()) return setError(t("nameRequired"));
    if (v.password && v.password.length < 8) return setError(t("passwordShort"));
    setSaving(true);
    try {
      await api.update({
        id: driver.id,
        name: v.name.trim(),
        phone: v.phone.trim(),
        vehicle: v.vehicle || null,
        plate: v.plate.trim(),
        licenceNo: v.licenceNo.trim(),
        licenceExpiry: v.licenceExpiry || null,
      });
      if (v.password) await api.setPassword({ id: driver.id, password: v.password });
      toast.success(t(v.password ? "savedWithPassword" : "saved"));
      await onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title={t("editTitle", { name: driver.name })} closeLabel={tc("close")} wide>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {driver.employeeId && (
          <p className="bg-paper text-ink rounded-lg px-3 py-2 text-[13px]">
            {t("employeeId")}:{" "}
            <span className="font-mono font-semibold" dir="ltr">
              {driver.employeeId}
            </span>
          </p>
        )}
        <DriverFields v={v} set={set} />
        <Field label={t("newPassword")} htmlFor="drv-new-password" hint={t("newPasswordHint")}>
          <Input id="drv-new-password" dir="ltr" minLength={8} maxLength={100} value={v.password} onChange={set("password")} autoComplete="new-password" />
        </Field>
        {api.moreHref && (
          <Link href={api.moreHref(driver)} className="text-brand-strong text-[13px] font-semibold hover:underline">
            {t("more")}
          </Link>
        )}
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" loading={saving}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- what to give the new driver

/** Their link (to choose a password) or their employee ID and password */
function SignInResult({ sent, onDone }) {
  const t = useTranslations("drivers");
  const tl = useTranslations("team.login");
  if (sent.invite) {
    return <InviteBox member={sent.driver} sent={sent.invite} onDone={onDone} copy={(text) => copyText(text, tl("copied"))} />;
  }
  const { employeeId, password } = sent.login;
  return (
    <div className="border-brand/30 bg-brand/5 rounded-xl border p-3.5">
      <p className="text-ink flex items-center gap-2 text-[13px] font-semibold">
        <KeyRound className="size-4" aria-hidden />
        {t("passwordResult", { name: sent.driver.name })}
      </p>
      <p className="text-ink mt-2 font-mono text-[15px]" dir="ltr">
        {employeeId} · {password}
      </p>
      <p className="text-muted mt-1 text-[12.5px]">{t("passwordResultText")}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => copyText(`${employeeId} / ${password}`, tl("copied"))}>
          {t("copySignIn")}
        </Button>
        <Button variant="ghost" size="sm" onClick={onDone}>
          {tl("done")}
        </Button>
      </div>
    </div>
  );
}
