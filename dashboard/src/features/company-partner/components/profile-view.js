"use client";

import { useEffect, useRef, useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, Check, ImagePlus, Lock, Send, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field } from "@/components/ui/field";
import { Input, Select, controlClass } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { PhoneInput } from "@/components/ui/phone-input";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { pickName, PROFILE_TONE, Quote } from "@/features/partners/partners-ui";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { initials } from "@/lib/initials";
import { useApplicationOptions, useDiscardProfile, useProfile, useRemovePicture, useSaveProfile, useSubmitProfile, useUploadPicture } from "../hooks/use-company-partner";

const textarea = cn(controlClass, "h-auto min-h-28 py-2 leading-relaxed");
const PROFILE_KEYS = ["nameEn", "nameAr", "taglineEn", "taglineAr", "aboutEn", "aboutAr", "color", "website", "areas", "hours", "emergency"];
const CONTACT_KEYS = ["contactName", "contactTitle", "contactPhone", "contactEmail"];

const toForm = (p) => ({
  ...p.profile,
  color: p.profile.color ?? "",
  emergency: p.profile.emergency ?? "",
  hours: { days: p.profile.hours?.days ?? "", from: p.profile.hours?.from ?? "", to: p.profile.hours?.to ?? "" },
  contactName: p.contact.name,
  contactTitle: p.contact.title,
  contactPhone: p.contact.phone,
  contactEmail: p.contact.email,
});

/** Company profile: what customers see in the app, built by the company and published by Cleany */
export function ProfileView() {
  const t = useTranslations("company.profile");
  const tc = useTranslations("common");
  const errorMessage = useCompanyErrorMessage();
  const { data, isPending, isError, error, refetch } = useProfile();
  const { data: options } = useApplicationOptions();

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {isPending || !options ? (
        <Panel className="grid h-48 place-items-center">
          <Spinner label={tc("loading")} />
        </Panel>
      ) : isError ? (
        <Panel>
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        </Panel>
      ) : !data.editable ? (
        <Panel>
          <StateMessage
            icon={Lock}
            title={t("lockedTitle")}
            description={t("lockedText")}
            action={
              <Link href="/company/getting-started" className="text-brand text-sm font-semibold hover:underline">
                {t("seeSteps")}
              </Link>
            }
          />
        </Panel>
      ) : (
        <ProfileForm profile={data} options={options} />
      )}
    </>
  );
}

function ProfileForm({ profile: p, options }) {
  const t = useTranslations("company.profile");
  const tf = useTranslations("partnerFields");
  const locale = useLocale();
  const errorMessage = useCompanyErrorMessage();
  const save = useSaveProfile();
  const [v, setV] = useState(() => toForm(p));
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState({});
  // A new answer from the server (sent, discarded, a picture): the form follows unless the company is mid-edit
  useEffect(() => {
    if (!dirty) setV(toForm(p));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the server's profile changes
  }, [p]);
  const set = (key, value) => {
    setV((s) => ({ ...s, [key]: value }));
    setDirty(true);
    setErrors((e) => ({ ...e, [key]: undefined }));
  };
  const toggleArea = (key) => set("areas", v.areas.includes(key) ? v.areas.filter((k) => k !== key) : [...v.areas, key]);

  const submit = (e) => {
    e.preventDefault();
    const x = {};
    if (v.color && !/^#[0-9a-fA-F]{6}$/.test(v.color)) x.color = t("badColor");
    if (v.website.trim() && !/^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(v.website.trim())) x.website = t("badWebsite");
    if (v.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.contactEmail.trim())) x.contactEmail = t("badEmail");
    if (v.hours.from && v.hours.to && v.hours.from >= v.hours.to) x.hours = t("badHours");
    setErrors(x);
    if (Object.keys(x).length) return;
    const body = {};
    for (const k of [...PROFILE_KEYS, ...CONTACT_KEYS]) {
      if (k === "hours") {
        if (v.hours.days && v.hours.from && v.hours.to) body.hours = v.hours;
      } else if (k === "color") body.color = v.color || null;
      else if (k === "emergency") body.emergency = v.emergency || null;
      else body[k] = typeof v[k] === "string" ? v[k].trim() : v[k];
    }
    save.mutate(body, {
      onSuccess: (next) => {
        setDirty(false);
        setV(toForm(next));
        toast.success(next.published && next.pending ? t("savedWaiting") : t("saved"));
      },
      onError: (err) => toast.error(errorMessage(err)),
    });
  };

  const preview = { ...v, logo: p.pictures.logoPending ?? p.pictures.logo, cover: p.pictures.coverPending ?? p.pictures.cover };

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="flex min-w-0 flex-col gap-5">
        <StatusPanel profile={p} dirty={dirty} />
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <Panel>
            <PanelHeader title={t("pictures")} description={t("picturesText")} />
            <div className="grid gap-6 p-5 sm:grid-cols-[auto_minmax(0,1fr)]">
              <PictureField purpose="logo" current={p.pictures.logo} pending={p.pictures.logoPending} published={p.published} />
              <PictureField purpose="cover" current={p.pictures.cover} pending={p.pictures.coverPending} published={p.published} wide />
            </div>
          </Panel>

          <Panel>
            <PanelHeader title={t("about")} description={t("aboutText")} />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <Field label={tf("nameEn")} htmlFor="pf-name-en">
                <Input id="pf-name-en" dir="ltr" maxLength={120} value={v.nameEn} onChange={(e) => set("nameEn", e.target.value)} />
              </Field>
              <Field label={tf("nameAr")} htmlFor="pf-name-ar">
                <Input id="pf-name-ar" dir="rtl" lang="ar" maxLength={120} value={v.nameAr} onChange={(e) => set("nameAr", e.target.value)} />
              </Field>
              <Field label={tf("taglineEn")} htmlFor="pf-tag-en" hint={t("taglineHint")}>
                <Input id="pf-tag-en" dir="ltr" maxLength={160} value={v.taglineEn} onChange={(e) => set("taglineEn", e.target.value)} />
              </Field>
              <Field label={tf("taglineAr")} htmlFor="pf-tag-ar">
                <Input id="pf-tag-ar" dir="rtl" lang="ar" maxLength={160} value={v.taglineAr} onChange={(e) => set("taglineAr", e.target.value)} />
              </Field>
              <Field label={tf("aboutEn")} htmlFor="pf-about-en">
                <textarea id="pf-about-en" dir="ltr" rows={5} maxLength={2000} className={textarea} value={v.aboutEn} onChange={(e) => set("aboutEn", e.target.value)} />
              </Field>
              <Field label={tf("aboutAr")} htmlFor="pf-about-ar">
                <textarea id="pf-about-ar" dir="rtl" lang="ar" rows={5} maxLength={2000} className={textarea} value={v.aboutAr} onChange={(e) => set("aboutAr", e.target.value)} />
              </Field>
              <Field label={tf("color")} htmlFor="pf-color" hint={t("colorHint")} error={errors.color}>
                <div className="flex items-center gap-2">
                  <input type="color" aria-label={tf("color")} value={/^#[0-9a-fA-F]{6}$/.test(v.color) ? v.color : "#b38446"} onChange={(e) => set("color", e.target.value.toUpperCase())} className="border-line h-10 w-12 shrink-0 cursor-pointer rounded-lg border bg-surface p-1" />
                  <Input id="pf-color" dir="ltr" maxLength={7} placeholder="#3E7C6B" value={v.color} onChange={(e) => set("color", e.target.value)} aria-invalid={!!errors.color} />
                </div>
              </Field>
              <Field label={tf("website")} htmlFor="pf-web" error={errors.website}>
                <Input id="pf-web" dir="ltr" maxLength={200} placeholder="www.example.qa" value={v.website} onChange={(e) => set("website", e.target.value)} aria-invalid={!!errors.website} />
              </Field>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title={t("where")} description={t("whereText")} />
            <div className="flex flex-col gap-5 p-5">
              <div className="flex flex-wrap gap-2">
                {options.areas.map((a) => {
                  const on = v.areas.includes(a.key);
                  return (
                    <button
                      key={a.key}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleArea(a.key)}
                      className={cn("h-9 rounded-full border px-3.5 text-[13px] font-medium transition-colors", on ? "border-brand bg-brand-soft text-brand-strong" : "border-line bg-surface text-ink hover:bg-paper")}
                    >
                      {on && <Check className="me-1 inline size-3.5" aria-hidden />}
                      {pickName(locale, a.nameEn, a.nameAr)}
                    </button>
                  );
                })}
              </div>
              <div className="grid gap-4 sm:grid-cols-4">
                <Field label={t("days")} htmlFor="pf-days" error={errors.hours} className="sm:col-span-2">
                  <Select id="pf-days" value={v.hours.days} onChange={(e) => set("hours", { ...v.hours, days: e.target.value })}>
                    <option value="">{t("choose")}</option>
                    {p.options.days.map((o) => (
                      <option key={o.key} value={o.key}>
                        {pickName(locale, o.en, o.ar)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t("from")} htmlFor="pf-from">
                  <Input id="pf-from" type="time" dir="ltr" value={v.hours.from} onChange={(e) => set("hours", { ...v.hours, from: e.target.value })} />
                </Field>
                <Field label={t("to")} htmlFor="pf-to">
                  <Input id="pf-to" type="time" dir="ltr" value={v.hours.to} onChange={(e) => set("hours", { ...v.hours, to: e.target.value })} />
                </Field>
                <Field label={tf("emergency")} htmlFor="pf-emergency" className="sm:col-span-2">
                  <Select id="pf-emergency" value={v.emergency} onChange={(e) => set("emergency", e.target.value)}>
                    <option value="">{t("choose")}</option>
                    {p.options.emergency.map((o) => (
                      <option key={o.key} value={o.key}>
                        {pickName(locale, o.en, o.ar)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <p className="text-muted text-[13px]">
                {t("categoriesNote", { list: p.categories.map((c) => pickName(locale, c.nameEn, c.nameAr)).join(locale === "ar" ? "، " : ", ") || "—" })}{" "}
                <Link href="/company/services" className="text-brand font-semibold hover:underline">
                  {t("services", { count: p.services.offered })}
                </Link>
              </p>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title={t("contact")} description={t("contactText")} />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <Field label={tf("contactName")} htmlFor="pf-contact">
                <Input id="pf-contact" maxLength={100} value={v.contactName} onChange={(e) => set("contactName", e.target.value)} />
              </Field>
              <Field label={tf("contactTitle")} htmlFor="pf-title">
                <Input id="pf-title" maxLength={80} value={v.contactTitle} onChange={(e) => set("contactTitle", e.target.value)} />
              </Field>
              <Field label={tf("contactPhone")} htmlFor="pf-phone">
                <PhoneInput id="pf-phone" value={v.contactPhone} onChange={(value) => set("contactPhone", value)} />
              </Field>
              <Field label={tf("contactEmail")} htmlFor="pf-email" error={errors.contactEmail}>
                <Input id="pf-email" type="email" dir="ltr" maxLength={200} value={v.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} aria-invalid={!!errors.contactEmail} />
              </Field>
            </div>
          </Panel>

          <div className={cn("bg-surface/95 border-line z-10 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border px-5 py-3 backdrop-blur", dirty && "sticky bottom-3 shadow-[0_12px_32px_-18px_rgb(19_35_43/0.5)]")}>
            <p className="text-muted text-[13px]">{dirty ? t("unsaved") : p.published ? t("publishedNote") : t("draftNote")}</p>
            <Button type="submit" loading={save.isPending} disabled={!dirty}>
              {t("save")}
            </Button>
          </div>
        </form>
      </div>
      <aside className="flex flex-col gap-5">
        <Preview v={preview} locale={locale} />
      </aside>
    </div>
  );
}

/** Where the profile stands, what's missing and Send / Discard */
function StatusPanel({ profile: p, dirty }) {
  const t = useTranslations("company.profile");
  const tg = useTranslations("company.profile.gap");
  const tp = useTranslations("company.profile.status");
  const format = useFormatter();
  const errorMessage = useCompanyErrorMessage();
  const submit = useSubmitProfile();
  const discard = useDiscardProfile();
  const [confirm, confirmDialog] = useConfirm();
  const date = (v) => (v ? format.dateTime(new Date(v), { dateStyle: "medium", timeStyle: "short" }) : null);
  const send = () =>
    submit.mutate(undefined, {
      onSuccess: () => toast.success(t(p.published ? "changesSent" : "sent")),
      onError: (err) => toast.error(errorMessage(err)),
    });
  const drop = async () => {
    if (!(await confirm({ title: t("discardTitle"), description: t("discardText"), confirmLabel: t("discard") }))) return;
    discard.mutate(undefined, { onSuccess: () => toast.success(t("discarded")), onError: (err) => toast.error(errorMessage(err)) });
  };
  const text =
    p.status === "draft"
      ? p.gaps.length
        ? t("draftGaps")
        : t("draftReady")
      : p.status === "in_review"
        ? t("inReview", { when: date(p.sentAt) })
        : p.status === "changes_in_review"
          ? t("changesInReview", { when: date(p.sentAt) })
          : p.pending
            ? t("changesWaiting")
            : t("published", { when: date(p.publishedAt) });
  return (
    <Panel className="p-5">
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={PROFILE_TONE[p.status]} dot>
          {tp(p.status)}
        </Badge>
        <p className="text-ink min-w-0 flex-1 text-[14px]">{text}</p>
        <div className="flex flex-wrap gap-2">
          {p.pending && p.status !== "changes_in_review" && (
            <Button variant="secondary" onClick={drop} loading={discard.isPending}>
              <Undo2 className="size-4" aria-hidden />
              {t("discard")}
            </Button>
          )}
          {p.pending && p.status === "changes_in_review" && (
            <Button variant="secondary" onClick={drop} loading={discard.isPending}>
              {t("withdraw")}
            </Button>
          )}
          {p.canSubmit && (
            <Button onClick={send} loading={submit.isPending} disabled={dirty}>
              <Send className="size-4" aria-hidden />
              {t(p.published ? "sendChanges" : "send")}
            </Button>
          )}
        </div>
      </div>
      {p.note && (
        <div className="mt-3">
          <Quote tone="warning" who={t("noteFromCleany")}>
            {p.note}
          </Quote>
        </div>
      )}
      {p.gaps.length > 0 && (
        <ul className="mt-3 flex flex-wrap items-center gap-2">
          <li className="text-muted text-[13px]">{t("missing")}</li>
          {p.gaps.map((g) => (
            <li key={g} className="bg-warning-soft/60 text-warning rounded-full px-2.5 py-0.5 text-[12.5px] font-medium">
              {tg(g)}
            </li>
          ))}
        </ul>
      )}
      {p.pending && p.live && (
        <p className="text-muted mt-3 text-[13px]">{t("pendingList", { list: [...p.pending.fields, ...(p.pending.logo ? ["logo"] : []), ...(p.pending.cover ? ["cover"] : [])].map((f) => tg.has(`field.${f}`) ? tg(`field.${f}`) : f).join(", ") })}</p>
      )}
      {confirmDialog}
    </Panel>
  );
}

/** The logo or the cover: uploaded at once (on a published profile it waits for Cleany) */
function PictureField({ purpose, current, pending, published, wide = false }) {
  const t = useTranslations("company.profile");
  const tf = useTranslations("partnerFields");
  const errorMessage = useCompanyErrorMessage();
  const upload = useUploadPicture();
  const remove = useRemovePicture();
  const input = useRef(null);
  const shown = pending ?? current;
  const choose = (file) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return toast.error(t("pictureTooLarge"));
    upload.mutate(
      { purpose, file },
      { onSuccess: () => toast.success(published ? t("pictureWaiting") : t("pictureSaved")), onError: (err) => toast.error(errorMessage(err)) },
    );
    if (input.current) input.current.value = "";
  };
  return (
    <div className={wide ? "min-w-0" : undefined}>
      <p className="text-ink mb-1.5 flex items-center gap-2 text-sm font-medium">
        {tf(purpose)}
        {pending && <Badge tone="brand">{t("waitingForCleany")}</Badge>}
      </p>
      <div className={cn("border-line bg-paper relative overflow-hidden rounded-xl border", wide ? "aspect-[12/7] w-full max-w-md" : "size-32")}>
        {shown?.medium || shown?.small ? (
          // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
          <img src={shown.medium ?? shown.small} alt="" className="absolute inset-0 size-full object-cover" />
        ) : (
          <span className="text-muted absolute inset-0 grid place-items-center">
            <ImagePlus className="size-6" aria-hidden />
          </span>
        )}
      </div>
      <p className="text-muted mt-1.5 text-[12.5px]">{t(`${purpose}Hint`)}</p>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => choose(e.target.files?.[0])} />
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" loading={upload.isPending} onClick={() => input.current?.click()}>
          {shown ? t("replace") : t("upload")}
        </Button>
        {(pending || (current && !(published && purpose === "logo"))) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-danger hover:bg-danger-soft"
            loading={remove.isPending}
            onClick={() => remove.mutate(purpose, { onSuccess: () => toast.success(t("pictureRemoved")), onError: (err) => toast.error(errorMessage(err)) })}
          >
            <Trash2 className="size-4" aria-hidden />
            {pending ? t("dropNew") : t("remove")}
          </Button>
        )}
      </div>
    </div>
  );
}

/** How the company's page looks in the app (in the dashboard's language) */
function Preview({ v, locale }) {
  const t = useTranslations("company.profile");
  const name = pickName(locale, v.nameEn, v.nameAr) || t("yourName");
  const tagline = pickName(locale, v.taglineEn, v.taglineAr);
  const about = pickName(locale, v.aboutEn, v.aboutAr);
  const color = /^#[0-9a-fA-F]{6}$/.test(v.color) ? v.color : "#b38446";
  return (
    <div className="xl:sticky xl:top-20">
      <p className="text-muted mb-2 text-[11px] font-semibold tracking-[0.16em] uppercase">{t("preview")}</p>
      <div className="border-line bg-surface mx-auto w-full max-w-[340px] overflow-hidden rounded-[28px] border shadow-[0_20px_50px_-28px_rgb(19_35_43/0.55)]">
        <div className="relative aspect-[12/7]" style={{ background: `linear-gradient(135deg, ${color}, ${color}99)` }}>
          {(v.cover?.medium || v.cover?.small) && (
            // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
            <img src={v.cover.medium ?? v.cover.small} alt="" className="absolute inset-0 size-full object-cover" />
          )}
        </div>
        <div className="relative px-5 pb-5">
          <div className="-mt-9 mb-3">
            {v.logo?.small || v.logo?.medium ? (
              // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
              <img src={v.logo.small ?? v.logo.medium} alt="" className="border-surface size-[72px] rounded-2xl border-4 bg-white object-cover" />
            ) : (
              <span className="border-surface grid size-[72px] place-items-center rounded-2xl border-4 text-lg font-bold text-white" style={{ backgroundColor: color }}>
                {initials(name)}
              </span>
            )}
          </div>
          <p className="font-display text-lg leading-tight font-bold">{name}</p>
          {tagline && <p className="text-muted mt-1 text-[13px]">{tagline}</p>}
          {about && <p className="text-ink/80 mt-3 line-clamp-4 text-[13px] leading-6">{about}</p>}
          <div className="mt-4 h-10 rounded-full text-center text-[13px] leading-10 font-semibold text-white" style={{ backgroundColor: color }}>
            {t("previewBook")}
          </div>
        </div>
      </div>
    </div>
  );
}
