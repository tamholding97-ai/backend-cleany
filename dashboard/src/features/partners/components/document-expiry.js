"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

// Documents that expire (Cleany Mart, delivery 7, part 2), in both dashboards: the CR certificate and the trade licence
// carry their last valid day (@cleany/rules/documents). A date shows as a badge; the dialogs take one.

/** The documents that expire */
export const EXPIRING_KINDS = ["cr", "trade"];
export const EXPIRY_TONE = { missing: "neutral", expired: "danger", expiring: "warning", valid: "success" };

/** "12 Dec 2027" from YYYY-MM-DD (the day as written, whatever the browser's zone) */
export function useDay() {
  const format = useFormatter();
  return (day) => (day ? format.dateTime(new Date(`${day}T12:00:00`), { dateStyle: "medium" }) : "");
}

/** A document's date: Date missing · Expired on … · Expires today · Expires in 12 days · Valid until … */
export function ExpiryBadge({ doc, className }) {
  const t = useTranslations("documentExpiry");
  const day = useDay();
  if (!doc?.expiry) return null;
  const label =
    doc.expiry === "missing"
      ? t("missing")
      : doc.expiry === "expired"
        ? t("expiredOn", { date: day(doc.expiresOn) })
        : doc.expiry === "expiring"
          ? doc.daysLeft === 0
            ? t("today")
            : t("inDays", { count: doc.daysLeft })
          : t("validUntil", { date: day(doc.expiresOn) });
  return (
    <Badge tone={EXPIRY_TONE[doc.expiry]} className={className}>
      {label}
    </Badge>
  );
}

/** Qatar's day, YYYY-MM-DD (for a date field's lowest day) */
export const qatarToday = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
export const nextDay = (day) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * A date to enter: the last valid day as the document shows it. `min`: the lowest day allowed (a renewal's: tomorrow);
 * `clearable`: the team can say it isn't known (Date missing). onSave(day | null) returns a promise; when it fails, the
 * dialog stays open with `errorMessage(error)`.
 */
export function ExpiryDialog({ title, description, initial = "", min, clearable = false, saveLabel, onSave, onClose, errorMessage }) {
  const t = useTranslations("documentExpiry");
  const tc = useTranslations("common");
  const [day, setDay] = useState(initial ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (value) => {
    if (value !== null && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return setError(t("dateRequired"));
    if (value !== null && min && value < min) return setError(t("dateTooEarly"));
    setBusy(true);
    try {
      await onSave(value);
    } catch (err) {
      setError(errorMessage ? errorMessage(err) : t("saveFailed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={title} description={description} closeLabel={tc("close")}>
      <form noValidate className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), save(day))}>
        <Field label={t("lastDay")} htmlFor="expiry-day" error={error} hint={t("lastDayHint")}>
          <Input id="expiry-day" type="date" min={min} max="2100-12-31" value={day} onChange={(e) => (setDay(e.target.value), setError(""))} aria-invalid={!!error} dir="ltr" />
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          {clearable && initial && (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => save(null)}>
              {t("clear")}
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy && <Spinner label={saveLabel ?? t("save")} />}
            {saveLabel ?? t("save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- the trade licence's number (after delivery 8)

/** As the server takes it: up to 40 letters, digits, spaces and - / . (@cleany/rules/documents LICENCE_NUMBER) */
export const LICENCE_NUMBER_RE = /^[\p{L}\p{N}][\p{L}\p{N} ./-]{0,39}$/u;

/** The trade licence's number, small, under its name ("No. 12345", or "Number missing") */
export function LicenceNumber({ number, className }) {
  const t = useTranslations("documentExpiry");
  return (
    <span className={className ?? "text-muted text-[12.5px]"}>
      {number ? (
        <>
          {t("numberLabel")} <bdi dir="ltr">{number}</bdi>
        </>
      ) : (
        t("numberMissing")
      )}
    </span>
  );
}

/**
 * The trade licence's number to enter, as the licence shows it. `clearable`: the team can remove it. onSave(number |
 * null) returns a promise; when it fails, the dialog stays open with `errorMessage(error)`.
 */
export function LicenceNumberDialog({ title, description, initial = "", clearable = false, onSave, onClose, errorMessage }) {
  const t = useTranslations("documentExpiry");
  const tc = useTranslations("common");
  const [number, setNumber] = useState(initial ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (value) => {
    const v = value === null ? null : value.trim().replace(/\s+/g, " ");
    if (v !== null && !LICENCE_NUMBER_RE.test(v)) return setError(v ? t("numberInvalid") : t("numberRequired"));
    setBusy(true);
    try {
      await onSave(v);
    } catch (err) {
      setError(errorMessage ? errorMessage(err) : t("saveFailed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={title} description={description} closeLabel={tc("close")}>
      <form noValidate className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), save(number))}>
        <Field label={t("number")} htmlFor="licence-number" error={error} hint={t("numberHint")}>
          <Input id="licence-number" maxLength={40} value={number} onChange={(e) => (setNumber(e.target.value), setError(""))} aria-invalid={!!error} dir="ltr" autoComplete="off" />
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          {clearable && initial && (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => save(null)}>
              {t("clearNumber")}
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy && <Spinner label={t("save")} />}
            {t("save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
