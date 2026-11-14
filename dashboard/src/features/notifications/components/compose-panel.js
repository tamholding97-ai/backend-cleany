"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select, controlClass } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { SEGMENTS } from "@/features/members/components/segment-bar";
import { fetchAudienceSize, useNotificationTypes, useSendBroadcast } from "../hooks/use-notifications";
import { MemberPicker } from "./member-picker";

const EMPTY = { titleEn: "", titleAr: "", bodyEn: "", bodyAr: "", type: "announcements", audience: "all", segment: "" };
// "account" is for messages about the member's own account (sent by the system), not for announcements
const NOT_SENDABLE = ["account", "bookings", "shop", "support"];
const TITLE_MAX = 100;
const BODY_MAX = 1000;

/** Write a message in English and Arabic, choose who gets it, confirm the count, send. */
export function ComposePanel() {
  const t = useTranslations("notificationsPage");
  const ts = useTranslations("members.segments");
  const tv = useTranslations("validation");
  // ?segment=inactive (from Members' "Message them"): that group chosen
  const fromSegment = useSearchParams().get("segment");
  const startSegment = SEGMENTS.some((s) => s.key === fromSegment) ? fromSegment : "";
  const errorMessage = useErrorMessage();
  const send = useSendBroadcast();
  const { data: types } = useNotificationTypes();
  const sendable = (types?.items ?? []).filter((type) => !NOT_SENDABLE.includes(type.key) && type.isActive);
  const [member, setMember] = useState(null);
  const [confirm, setConfirm] = useState(null); // { payload, recipients, pushConfigured }
  const [checking, setChecking] = useState(false);

  const text = (max) => z.string().trim().min(1, tv("required")).max(max, tv("maxLength", { max }));
  const schema = z
    .object({ titleEn: text(TITLE_MAX), titleAr: text(TITLE_MAX), bodyEn: text(BODY_MAX), bodyAr: text(BODY_MAX), type: z.string(), audience: z.string(), segment: z.string() })
    .superRefine((v, ctx) => {
      if (v.audience === "segment" && !v.segment) ctx.addIssue({ code: "custom", path: ["segment"], message: tv("required") });
    });

  const {
    register,
    handleSubmit,
    watch,
    reset,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: startSegment ? { ...EMPTY, audience: "segment", segment: startSegment } : EMPTY });
  const audience = watch("audience");
  const counter = (field, max) => `${(watch(field) ?? "").length}/${max}`;

  // Step 1: work out how many members will get it, then ask to confirm
  const onSubmit = async (values) => {
    if (values.audience === "member" && !member) {
      setError("root", { message: t("compose.chooseMember") });
      return;
    }
    const payload = {
      titleEn: values.titleEn,
      titleAr: values.titleAr,
      bodyEn: values.bodyEn,
      bodyAr: values.bodyAr,
      type: values.type,
      audience: values.audience,
      ...(values.audience === "member" ? { memberId: member.id } : {}),
      ...(values.audience === "segment" ? { segment: values.segment } : {}),
    };
    setChecking(true);
    try {
      const size = await fetchAudienceSize(payload);
      if (size.recipients === 0) setError("root", { message: t("compose.noRecipients") });
      else setConfirm({ payload, ...size });
    } catch (error) {
      setError("root", { message: errorMessage(error) });
    } finally {
      setChecking(false);
    }
  };

  // Step 2: send
  const doSend = () =>
    send.mutate(confirm.payload, {
      onSuccess: (sent) => {
        toast.success(t("compose.sent", { count: sent.recipients }));
        setConfirm(null);
        setMember(null);
        reset(EMPTY);
      },
      onError: (error) => toast.error(errorMessage(error)),
    });

  const textarea = cn(controlClass, "h-auto min-h-24 py-2 leading-relaxed");

  return (
    <Panel>
      <PanelHeader title={t("compose.title")} description={t("compose.description")} />
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4 p-5">
        <div className="grid gap-4 lg:grid-cols-2">
          <Field label={t("compose.titleEn")} htmlFor="n-title-en" error={errors.titleEn?.message} hint={counter("titleEn", TITLE_MAX)}>
            <Input id="n-title-en" dir="ltr" maxLength={TITLE_MAX} aria-invalid={!!errors.titleEn} {...register("titleEn")} />
          </Field>
          <Field label={t("compose.titleAr")} htmlFor="n-title-ar" error={errors.titleAr?.message} hint={counter("titleAr", TITLE_MAX)}>
            <Input id="n-title-ar" dir="rtl" lang="ar" maxLength={TITLE_MAX} aria-invalid={!!errors.titleAr} {...register("titleAr")} />
          </Field>
          <Field label={t("compose.bodyEn")} htmlFor="n-body-en" error={errors.bodyEn?.message} hint={counter("bodyEn", BODY_MAX)}>
            <textarea id="n-body-en" dir="ltr" rows={4} maxLength={BODY_MAX} className={textarea} aria-invalid={!!errors.bodyEn} {...register("bodyEn")} />
          </Field>
          <Field label={t("compose.bodyAr")} htmlFor="n-body-ar" error={errors.bodyAr?.message} hint={counter("bodyAr", BODY_MAX)}>
            <textarea id="n-body-ar" dir="rtl" lang="ar" rows={4} maxLength={BODY_MAX} className={textarea} aria-invalid={!!errors.bodyAr} {...register("bodyAr")} />
          </Field>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Field label={t("compose.type")} htmlFor="n-type" hint={t("compose.typeHint")}>
            <Select id="n-type" {...register("type")}>
              {sendable.map((type) => (
                <option key={type.key} value={type.key}>
                  {type.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("compose.audience")} htmlFor="n-audience">
            <Select id="n-audience" {...register("audience")}>
              <option value="all">{t("audience.all")}</option>
              <option value="member">{t("audience.member")}</option>
              <option value="segment">{t("audience.segment")}</option>
            </Select>
          </Field>
          {audience === "segment" && (
            <Field label={t("compose.segment")} htmlFor="n-segment" error={errors.segment?.message}>
              <Select id="n-segment" aria-invalid={!!errors.segment} {...register("segment")}>
                <option value="">{t("compose.chooseSegment")}</option>
                {SEGMENTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {ts(`${s.key}.label`)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {audience === "member" && (
            <Field label={t("compose.member")} htmlFor="n-member">
              <MemberPicker id="n-member" value={member} onChange={setMember} />
            </Field>
          )}
        </div>

        {errors.root && <p role="alert" className="text-sm text-danger">{errors.root.message}</p>}
        <div className="flex justify-end">
          <Button type="submit" loading={checking} tooltip={t("compose.sendTooltip")}>
            <Send className="size-4" aria-hidden />
            {t("compose.send")}
          </Button>
        </div>
      </form>

      {confirm && (
        <Dialog
          open
          onClose={() => setConfirm(null)}
          title={t("confirm.title")}
          description={t(confirm.pushConfigured ? "confirm.body" : "confirm.bodyInboxOnly", { count: confirm.recipients })}
          closeLabel={t("confirm.cancel")}
        >
          {confirm.skipped > 0 && <p className="text-muted mb-3 text-[13px]">{t("confirm.skipped", { count: confirm.skipped })}</p>}
          <div className="mb-4 rounded-[var(--radius-control)] border border-line bg-paper/60 p-3 text-sm">
            <p className="font-semibold">{confirm.payload.titleEn}</p>
            <p className="text-muted">{confirm.payload.bodyEn}</p>
            <p className="mt-2 font-semibold" dir="rtl" lang="ar">{confirm.payload.titleAr}</p>
            <p className="text-muted" dir="rtl" lang="ar">{confirm.payload.bodyAr}</p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirm(null)} disabled={send.isPending}>
              {t("confirm.cancel")}
            </Button>
            <Button onClick={doSend} loading={send.isPending}>
              <Send className="size-4" aria-hidden />
              {t("confirm.send", { count: confirm.recipients })}
            </Button>
          </div>
        </Dialog>
      )}
    </Panel>
  );
}
