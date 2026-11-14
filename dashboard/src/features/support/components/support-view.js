"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertCircle, ArrowDown, ArrowUp, HelpCircle, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select, controlClass } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { PointsField } from "@/components/ui/points-field";
import { DragHandle, useRowDrag } from "@/components/ui/row-drag";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Switch } from "@/components/ui/switch";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import {
  useCreateArticle,
  useDeleteArticle,
  useHelpArticles,
  useOrderArticles,
  useSaveSupportContact,
  useSupportContact,
  useUpdateArticle,
} from "../hooks/use-support";

const FAQ_CATEGORIES = ["bookings", "payments", "account", "shop", "partners", "general"];
const textarea = cn(controlClass, "h-auto min-h-24 py-2 leading-relaxed");

/** The app's Help & Support: the questions members tap, and the Contact Support screen. */
export function SupportView() {
  const t = useTranslations("support");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="flex flex-col gap-5">
        <QuestionsPanel />
        <ContactPanel />
      </div>
    </>
  );
}

function QuestionsPanel() {
  const t = useTranslations("support");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, refetch } = useHelpArticles();
  const update = useUpdateArticle();
  const remove = useDeleteArticle();
  const order = useOrderArticles();
  const [editing, setEditing] = useState(undefined); // undefined closed, null new, object edit
  const [deleting, setDeleting] = useState(null);
  const items = data?.items ?? [];
  const ids = items.map((a) => a.id);
  const saveOrder = (next) => order.mutate(next, { onError: (err) => toast.error(errorMessage(err)) });
  const drag = useRowDrag(ids, saveOrder, { disabled: order.isPending });
  const move = (id, step) => {
    const next = [...ids];
    const i = next.indexOf(id);
    if (!next[i + step]) return;
    [next[i], next[i + step]] = [next[i + step], next[i]];
    saveOrder(next);
  };

  return (
    <Panel>
      <PanelHeader
        title={t("questions.title")}
        description={t("questions.description")}
        actions={
          <Button onClick={() => setEditing(null)}>
            <Plus className="size-4" aria-hidden />
            {t("questions.add")}
          </Button>
        }
      />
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
      ) : items.length === 0 ? (
        <StateMessage icon={HelpCircle} title={t("questions.empty")} />
      ) : (
        <ul className="divide-line divide-y">
          {items.map((a, i) => (
            <li key={a.id} {...drag.rowProps(a.id)} className={cn("flex items-center gap-3 px-5 py-3", drag.rowProps(a.id).className)}>
              <DragHandle {...drag.handleProps(a.id)} label={t("questions.dragLabel", { question: a.question })} disabled={order.isPending} />
              <div className="min-w-0 flex-1">
                <p className="text-ink font-medium">
                  {a.question}
                  <span className="text-muted ms-2 text-[12px] font-normal">{t(`questions.categories.${a.category}`)}</span>
                </p>
                <p className="text-muted truncate text-[13px]">{a.answerEn}</p>
              </div>
              {!a.isActive && <Badge tone="neutral">{t("questions.hidden")}</Badge>}
              <Switch
                checked={a.isActive}
                label={t("questions.showLabel", { question: a.question })}
                disabled={update.isPending}
                onChange={(isActive) => update.mutate({ id: a.id, isActive }, { onError: (err) => toast.error(errorMessage(err)) })}
              />
              <Button variant="ghost" size="icon" onClick={() => move(a.id, -1)} disabled={i === 0 || order.isPending} aria-label={t("questions.up", { question: a.question })}>
                <ArrowUp className="size-4" />
              </Button>
              <Button variant="ghost" size="icon" onClick={() => move(a.id, 1)} disabled={i === items.length - 1 || order.isPending} aria-label={t("questions.down", { question: a.question })}>
                <ArrowDown className="size-4" />
              </Button>
              <Button variant="ghost" size="icon" onClick={() => setEditing(a)} aria-label={t("questions.editLabel", { question: a.question })}>
                <Pencil className="size-4" />
              </Button>
              <Button variant="ghost" size="icon" className="text-danger hover:bg-danger-soft" onClick={() => setDeleting(a)} aria-label={t("questions.deleteLabel", { question: a.question })}>
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing !== undefined && <QuestionDialog article={editing} onClose={() => setEditing(undefined)} />}
      {deleting && (
        <Dialog open onClose={() => setDeleting(null)} title={t("questions.deleteTitle")} description={deleting.question} closeLabel={tc("close")}>
          <p className="text-muted mb-4 text-sm">{t("questions.deleteText")}</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              {tc("cancel")}
            </Button>
            <Button
              className="bg-danger hover:bg-danger/90"
              loading={remove.isPending}
              onClick={() =>
                remove.mutate(deleting.id, {
                  onSuccess: () => {
                    toast.success(t("questions.deleted"));
                    setDeleting(null);
                  },
                  onError: (err) => toast.error(errorMessage(err)),
                })
              }
            >
              <Trash2 className="size-4" aria-hidden />
              {t("questions.delete")}
            </Button>
          </div>
        </Dialog>
      )}
    </Panel>
  );
}

function QuestionDialog({ article, onClose }) {
  const t = useTranslations("support");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const create = useCreateArticle();
  const update = useUpdateArticle();
  const [v, setV] = useState({
    questionEn: article?.questionEn ?? "",
    questionAr: article?.questionAr ?? "",
    answerEn: article?.answerEn ?? "",
    answerAr: article?.answerAr ?? "",
    category: article?.category ?? "general",
    isActive: article?.isActive ?? true,
  });
  const [error, setError] = useState(null);
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    if (!v.questionEn.trim() || !v.questionAr.trim() || !v.answerEn.trim() || !v.answerAr.trim()) return setError(t("questions.required"));
    const done = {
      onSuccess: () => {
        toast.success(t(article ? "questions.saved" : "questions.added"));
        onClose();
      },
      onError: (err) => setError(errorMessage(err)),
    };
    if (article) update.mutate({ id: article.id, ...v }, done);
    else create.mutate(v, done);
  };
  return (
    <Dialog open onClose={onClose} title={article ? t("questions.editTitle") : t("questions.addTitle")} closeLabel={tc("close")} wide>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("questions.questionEn")} htmlFor="faq-q-en">
            <Input id="faq-q-en" dir="ltr" maxLength={200} value={v.questionEn} onChange={set("questionEn")} />
          </Field>
          <Field label={t("questions.questionAr")} htmlFor="faq-q-ar">
            <Input id="faq-q-ar" dir="rtl" lang="ar" maxLength={200} value={v.questionAr} onChange={set("questionAr")} />
          </Field>
          <Field label={t("questions.answerEn")} htmlFor="faq-a-en">
            <textarea id="faq-a-en" dir="ltr" rows={5} maxLength={4000} className={textarea} value={v.answerEn} onChange={set("answerEn")} />
          </Field>
          <Field label={t("questions.answerAr")} htmlFor="faq-a-ar">
            <textarea id="faq-a-ar" dir="rtl" lang="ar" rows={5} maxLength={4000} className={textarea} value={v.answerAr} onChange={set("answerAr")} />
          </Field>
        </div>
        <Field label={t("questions.category")} htmlFor="faq-cat" hint={t("questions.categoryHint")}>
          <Select id="faq-cat" className="max-w-xs" value={v.category} onChange={set("category")}>
            {FAQ_CATEGORIES.map((k) => (
              <option key={k} value={k}>
                {t(`questions.categories.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={v.isActive} onChange={(e) => setV((s) => ({ ...s, isActive: e.target.checked }))} />
          {t("questions.isActive")}
        </label>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" loading={create.isPending || update.isPending}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ContactPanel() {
  const t = useTranslations("support");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const { data } = useSupportContact();
  const save = useSaveSupportContact();
  const [v, setV] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (data)
      setV({
        email: data.email,
        titleEn: data.titleEn,
        titleAr: data.titleAr,
        textEn: data.textEn,
        textAr: data.textAr,
        tipsEn: data.tipsEn,
        tipsAr: data.tipsAr,
        phone: data.phone ?? "",
        whatsapp: data.whatsapp ?? "",
        addressEn: data.addressEn ?? "",
        addressAr: data.addressAr ?? "",
        hoursEn: data.hoursEn ?? "",
        hoursAr: data.hoursAr ?? "",
      });
  }, [data]);
  if (!v) {
    return (
      <Panel>
        <div className="grid h-32 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      </Panel>
    );
  }
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    setError(null);
    if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) return setError(t("contact.emailInvalid"));
    if (!v.titleEn.trim() || !v.titleAr.trim()) return setError(t("contact.titleRequired"));
    const clean = (list) => list.map((p) => p.trim()).filter(Boolean);
    save.mutate({ ...v, tipsEn: clean(v.tipsEn), tipsAr: clean(v.tipsAr) }, { onSuccess: () => toast.success(t("contact.saved")), onError: (err) => setError(errorMessage(err)) });
  };
  const tipProps = {
    addLabel: t("contact.addTip"),
    pointLabel: (n) => t("contact.tip", { n }),
    removeLabel: (n) => t("contact.removeTip", { n }),
    max: 10,
  };
  return (
    <Panel>
      <PanelHeader title={t("contact.title")} description={t("contact.description")} />
      <form onSubmit={submit} noValidate className="flex flex-col gap-4 p-5">
        <Field label={t("contact.email")} htmlFor="support-email" hint={t("contact.emailHint")}>
          <Input id="support-email" type="email" dir="ltr" className="max-w-md" value={v.email} onChange={set("email")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("contact.titleEn")} htmlFor="support-title-en">
            <Input id="support-title-en" dir="ltr" maxLength={100} value={v.titleEn} onChange={set("titleEn")} />
          </Field>
          <Field label={t("contact.titleAr")} htmlFor="support-title-ar">
            <Input id="support-title-ar" dir="rtl" lang="ar" maxLength={100} value={v.titleAr} onChange={set("titleAr")} />
          </Field>
          <Field label={t("contact.textEn")} htmlFor="support-text-en">
            <textarea id="support-text-en" dir="ltr" rows={3} maxLength={500} className={textarea} value={v.textEn} onChange={set("textEn")} />
          </Field>
          <Field label={t("contact.textAr")} htmlFor="support-text-ar">
            <textarea id="support-text-ar" dir="rtl" lang="ar" rows={3} maxLength={500} className={textarea} value={v.textAr} onChange={set("textAr")} />
          </Field>
          <PointsField label={t("contact.tipsEn")} value={v.tipsEn} onChange={(tipsEn) => setV((s) => ({ ...s, tipsEn }))} dir="ltr" {...tipProps} />
          <PointsField label={t("contact.tipsAr")} value={v.tipsAr} onChange={(tipsAr) => setV((s) => ({ ...s, tipsAr }))} dir="rtl" lang="ar" {...tipProps} />
          <Field label={t("contact.phone")} htmlFor="support-phone" hint={t("contact.phoneHint")}>
            <Input id="support-phone" type="tel" dir="ltr" maxLength={30} placeholder="+974 4000 0000" value={v.phone} onChange={set("phone")} />
          </Field>
          <Field label={t("contact.whatsapp")} htmlFor="support-whatsapp">
            <Input id="support-whatsapp" type="tel" dir="ltr" maxLength={30} placeholder="+974 5000 0000" value={v.whatsapp} onChange={set("whatsapp")} />
          </Field>
          <Field label={t("contact.addressEn")} htmlFor="support-address-en">
            <Input id="support-address-en" dir="ltr" maxLength={200} value={v.addressEn} onChange={set("addressEn")} />
          </Field>
          <Field label={t("contact.addressAr")} htmlFor="support-address-ar">
            <Input id="support-address-ar" dir="rtl" lang="ar" maxLength={200} value={v.addressAr} onChange={set("addressAr")} />
          </Field>
          <Field label={t("contact.hoursEn")} htmlFor="support-hours-en" hint={t("contact.hoursHint")}>
            <Input id="support-hours-en" dir="ltr" maxLength={200} value={v.hoursEn} onChange={set("hoursEn")} />
          </Field>
          <Field label={t("contact.hoursAr")} htmlFor="support-hours-ar">
            <Input id="support-hours-ar" dir="rtl" lang="ar" maxLength={200} value={v.hoursAr} onChange={set("hoursAr")} />
          </Field>
        </div>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        <div className="flex justify-end">
          <Button type="submit" loading={save.isPending}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
