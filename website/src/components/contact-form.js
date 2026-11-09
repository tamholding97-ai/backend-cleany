"use client";

import { useState } from "react";
import { CheckCircle2, Send } from "lucide-react";
import { cn } from "@/lib/cn";

const field = "border-line bg-paper text-ink focus:border-brand w-full rounded-[var(--radius-control)] border px-4 py-3 outline-none";
const EMPTY = { name: "", email: "", phone: "", message: "", website: "" };

/**
 * The Contact page's form: checked here, then sent to /api/contact (which emails it). `texts` are the
 * page's contact.form messages (passed in, so the browser gets only these).
 */
export function ContactForm({ texts, locale }) {
  const t = (key) => texts[key];
  const [v, setV] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [state, setState] = useState("idle"); // idle | sending | sent | failed | tooMany
  const set = (key) => (e) => setV((x) => ({ ...x, [key]: e.target.value }));

  const check = () => {
    const e = {};
    if (!v.name.trim()) e.name = t("required");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) e.email = v.email.trim() ? t("invalidEmail") : t("required");
    if (v.message.trim().length < 10) e.message = v.message.trim() ? t("tooShort") : t("required");
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!check()) return;
    setState("sending");
    try {
      const res = await fetch("/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...v, locale }) });
      const body = await res.json().catch(() => ({}));
      if (body.success) {
        setState("sent");
        setV(EMPTY);
      } else setState(body.code === "TOO_MANY_REQUESTS" ? "tooMany" : "failed");
    } catch {
      setState("failed");
    }
  };

  if (state === "sent") {
    return (
      <p role="status" className="bg-brand-soft text-ink flex items-start gap-3 rounded-[var(--radius-control)] p-5">
        <CheckCircle2 className="text-success mt-0.5 size-5 shrink-0" aria-hidden />
        {t("sent")}
      </p>
    );
  }

  const input = (key, label, props = {}) => (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`cf-${key}`} className="text-ink text-sm font-semibold">
        {label}
      </label>
      {key === "message" ? (
        <textarea id={`cf-${key}`} rows={5} className={cn(field, "resize-y")} value={v[key]} onChange={set(key)} aria-invalid={Boolean(errors[key])} {...props} />
      ) : (
        <input id={`cf-${key}`} className={field} value={v[key]} onChange={set(key)} aria-invalid={Boolean(errors[key])} {...props} />
      )}
      {errors[key] && <p className="text-danger text-sm">{errors[key]}</p>}
    </div>
  );

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {input("name", t("name"), { autoComplete: "name", maxLength: 100 })}
      <div className="grid gap-4 sm:grid-cols-2">
        {input("email", t("email"), { type: "email", autoComplete: "email", dir: "ltr", maxLength: 254 })}
        {input("phone", t("phone"), { type: "tel", autoComplete: "tel", dir: "ltr", maxLength: 30 })}
      </div>
      {input("message", t("message"), { maxLength: 3000 })}
      {/* A field people don't see: bots fill it in, and their messages are dropped */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" value={v.website} onChange={set("website")} className="hidden" aria-hidden />
      {(state === "failed" || state === "tooMany") && (
        <p role="alert" className="text-danger text-sm">
          {t(state === "tooMany" ? "tooMany" : "failed")}
        </p>
      )}
      <button type="submit" disabled={state === "sending"} className="bg-brand hover:bg-brand-strong inline-flex items-center justify-center gap-2 self-start rounded-full px-6 py-3 font-bold text-white disabled:opacity-60">
        <Send className="size-4 rtl:-scale-x-100" aria-hidden />
        {state === "sending" ? t("sending") : t("send")}
      </button>
    </form>
  );
}
