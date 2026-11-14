"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ApiError, appApi } from "@/lib/app-api";
import { leadSource, pixel } from "@/lib/track";

// /contact: a message to the team, and the company profile download (a name and a way to reach the visitor first).
// Both go to the App API (POST /website/leads) with the campaign the visit came from; the team sees them in the
// dashboard (Website -> Inquiries & leads) and gets an email.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[+\d\s()-]{7,30}$/;

function useLeadForm(kind, initial) {
  const t = useTranslations("leads");
  const locale = useLocale();
  const [v, setV] = useState({ name: "", email: "", phone: "", company: "", message: "", website: "", ...initial });
  const [errors, setErrors] = useState({});
  const [state, setState] = useState({ step: "idle" }); // idle | sending | sent { downloadUrl } | failed { message }
  const set = (k) => (e) => setV((s) => ({ ...s, [k]: e.target.value }));
  const check = () => {
    const e = {};
    if (!v.name.trim()) e.name = t("required");
    if (v.email.trim() && !EMAIL.test(v.email.trim())) e.email = t("badEmail");
    if (v.phone.trim() && !PHONE.test(v.phone.trim())) e.phone = t("badPhone");
    if (!v.email.trim() && !v.phone.trim()) e.email = t("emailOrPhone");
    if (kind === "inquiry" && v.message.trim().length < 10) e.message = v.message.trim() ? t("tooShort") : t("required");
    setErrors(e);
    return Object.keys(e).length === 0;
  };
  const submit = async (e, lang) => {
    e.preventDefault();
    if (!check()) return;
    setState({ step: "sending" });
    try {
      const data = await appApi("/website/leads", {
        method: "POST",
        locale,
        body: { kind, ...v, name: v.name.trim(), email: v.email.trim(), phone: v.phone.trim(), message: kind === "inquiry" ? v.message.trim() : "", lang: lang ?? locale, ...leadSource() },
      });
      pixel(kind === "inquiry" ? "Contact" : "Download", { content_name: kind === "inquiry" ? "Website message" : "Company profile" });
      setState({ step: "sent", downloadUrl: data.downloadUrl });
      if (data.downloadUrl) window.open(data.downloadUrl, "_blank", "noopener");
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setState({ step: "failed", message: code === "TOO_MANY_ATTEMPTS" ? t("tooMany") : code === "PROFILE_NOT_AVAILABLE" ? t("noProfile") : t("failed") });
    }
  };
  const field = (k, label, props = {}, full = false) => (
    <div className={full ? "field full" : "field"}>
      <label htmlFor={`${kind}-${k}`}>{label}</label>
      {k === "message" ? (
        <textarea id={`${kind}-${k}`} className="inp" rows={5} value={v[k]} onChange={set(k)} aria-invalid={!!errors[k]} {...props} />
      ) : (
        <input id={`${kind}-${k}`} className="inp" value={v[k]} onChange={set(k)} aria-invalid={!!errors[k]} {...props} />
      )}
      {errors[k] && <span className="ferr">{errors[k]}</span>}
    </div>
  );
  const honeypot = <input type="text" name="website" tabIndex={-1} autoComplete="off" value={v.website} onChange={set("website")} hidden aria-hidden />;
  return { t, v, state, setState, submit, field, honeypot };
}

export function InquiryForm() {
  const { t, state, setState, submit, field, honeypot } = useLeadForm("inquiry");
  if (state.step === "sent")
    return (
      <div className="ok-box" role="status">
        <h3 style={{ margin: 0 }}>{t("sentTitle")}</h3>
        <p style={{ marginTop: 6 }}>{t("sentText")}</p>
        <button type="button" className="link-btn" onClick={() => setState({ step: "idle" })}>
          {t("another")}
        </button>
      </div>
    );
  return (
    <form onSubmit={(e) => submit(e)} noValidate>
      <div className="fgrid">
        {field("name", t("name"), { autoComplete: "name", maxLength: 100 })}
        {field("company", t("company"), { autoComplete: "organization", maxLength: 120 })}
        {field("email", t("email"), { type: "email", autoComplete: "email", dir: "ltr", maxLength: 254 })}
        {field("phone", t("phone"), { type: "tel", autoComplete: "tel", dir: "ltr", maxLength: 30 })}
        {field("message", t("message"), { maxLength: 3000 }, true)}
      </div>
      {honeypot}
      <p className="note">{t("eitherNote")}</p>
      {state.step === "failed" && (
        <p className="alert" role="alert">
          {state.message}
        </p>
      )}
      <div className="form-nav">
        <button type="submit" className="btn btn-ink" disabled={state.step === "sending"}>
          {state.step === "sending" ? t("sending") : t("send")}
        </button>
      </div>
    </form>
  );
}

export function ProfileForm({ langs }) {
  const locale = useLocale();
  const [lang, setLang] = useState(langs.includes(locale) ? locale : langs[0]);
  const { t, state, submit, field, honeypot } = useLeadForm("profile");
  if (state.step === "sent")
    return (
      <div className="ok-box" role="status">
        <h3 style={{ margin: 0 }}>{t("profileReady")}</h3>
        {state.downloadUrl && (
          <p style={{ marginTop: 10 }}>
            <a className="btn btn-ink" href={state.downloadUrl} target="_blank" rel="noopener">
              {t("openProfile")}
            </a>
          </p>
        )}
      </div>
    );
  return (
    <form onSubmit={(e) => submit(e, lang)} noValidate>
      <div className="fgrid">
        {field("name", t("name"), { autoComplete: "name", maxLength: 100 })}
        {field("company", t("company"), { autoComplete: "organization", maxLength: 120 })}
        {field("email", t("email"), { type: "email", autoComplete: "email", dir: "ltr", maxLength: 254 })}
        {field("phone", t("phone"), { type: "tel", autoComplete: "tel", dir: "ltr", maxLength: 30 })}
      </div>
      {langs.length > 1 && (
        <div className="field" style={{ marginTop: 12 }}>
          <span className="flab">{t("profileLang")}</span>
          <div className="chips">
            {langs.map((l) => (
              <button key={l} type="button" className="chip" aria-pressed={lang === l} onClick={() => setLang(l)}>
                {t(`lang_${l}`)}
              </button>
            ))}
          </div>
        </div>
      )}
      {honeypot}
      <p className="note">{t("eitherNote")}</p>
      {state.step === "failed" && (
        <p className="alert" role="alert">
          {state.message}
        </p>
      )}
      <div className="form-nav">
        <button type="submit" className="btn btn-ink" disabled={state.step === "sending"}>
          {state.step === "sending" ? t("sending") : t("download")}
        </button>
      </div>
    </form>
  );
}
