"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { CheckCircle2, Clock, LogIn, Mail, MessageSquare, Paperclip, Send, X, XCircle } from "lucide-react";
import { api, applicantSession, dashboardSignIn } from "@/lib/partner-api";
import { ApplicationForm, Summary, useUpload } from "./application-form";
import { Button, Field, inputClass, Notice, Spinner } from "./ui";
import { pixel } from "@/lib/track";

// Become a partner: the applicant confirms their email with a code, then fills in the application, answers
// Cleany's questions, or applies again after a decline. Once approved, the link to set the password is emailed
// (and can be sent again from here). There's no login before the approval.

const REVIEWING = ["submitted", "under_review"];
/** An email inside a sentence keeps its own direction (Unicode isolates: an English address in an Arabic sentence) */
const isolate = (text) => `\u2068${text}\u2069`;

export function PartnerApply() {
  const t = useTranslations("partner");
  const locale = useLocale();
  const [session, setSession] = useState(null);
  const [app, setApp] = useState(null);
  const [options, setOptions] = useState(undefined);
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(null);
  const [notice, setNotice] = useState(null);
  const [justSent, setJustSent] = useState(false);

  const leave = useCallback((message = null) => {
    applicantSession.clear();
    setSession(null);
    setApp(null);
    setPending(null);
    setJustSent(false);
    setNotice(message);
  }, []);

  // The API with the applicant's token: a token that ran out asks for the email again
  const call = useCallback(
    async (path, options = {}) => {
      try {
        return await api(path, { ...options, token: session?.token, locale });
      } catch (error) {
        if (error.status === 401) leave(t("session.expired"));
        if (error.code === "NETWORK") error.message = t("errors.network");
        throw error;
      }
    },
    [session, locale, leave, t],
  );

  useEffect(() => {
    api("/apply/options", { locale })
      .then(setOptions)
      .catch(() => setOptions(null));
  }, [locale]);

  // An application opened on this device in the last 24 hours opens again
  useEffect(() => {
    const saved = applicantSession.read();
    if (!saved) return setReady(true);
    api("/apply/application", { token: saved.token, locale })
      .then((a) => {
        setSession(saved);
        setApp(a);
      })
      .catch(() => applicantSession.clear())
      .finally(() => setReady(true));
  }, [locale]);

  const opened = (result, email) => {
    const s = { token: result.token, email, expiresAt: Date.now() + result.expiresIn * 1000 };
    applicantSession.save(s);
    setSession(s);
    setApp(result.application);
    setPending(null);
    setNotice(null);
  };

  if (!ready || options === undefined) return <Spinner label={t("loading")} />;
  if (options === null) return <Notice tone="danger">{t("errors.network")}</Notice>;
  if (!session || !app)
    return pending ? (
      <CodeStep pending={pending} onBack={() => setPending(null)} onOpened={opened} />
    ) : (
      <EmailStep notice={notice} onSent={setPending} />
    );

  return (
    <div className="flex flex-col gap-5">
      <div className="border-line bg-surface flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border px-4 py-3">
        <p className="text-[14.5px]">
          <span className="text-muted">{t("session.yours")} · </span>
          <bdi className="font-bold" dir="ltr">
            {session.email}
          </bdi>
          <span className="text-muted" dir="ltr">
            {" "}
            · {app.ref}
          </span>
        </p>
        <button type="button" onClick={() => leave()} className="text-brand text-[14px] font-bold hover:underline">
          {t("session.leave")}
        </button>
      </div>
      <Applicant app={app} setApp={setApp} options={options} call={call} email={session.email} justSent={justSent} onSent={(a) => (setApp(a), setJustSent(true), pixel("SubmitForm", { content_name: "Partner application" }))} />
    </div>
  );
}

// ---------------------------------------------------------------- the email and its code

function EmailStep({ notice, onSent }) {
  const t = useTranslations("partner");
  const locale = useLocale();
  const [email, setEmail] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  // Cleany's invitation links here with the invited email (?email=…): it's filled in, still to be confirmed by a code
  useEffect(() => {
    const invited = new URLSearchParams(window.location.search).get("email");
    if (invited && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invited)) setEmail((current) => current || invited.slice(0, 200));
  }, []);
  const submit = async (e) => {
    e.preventDefault();
    const value = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return setError(t("check.required"));
    setBusy(true);
    setError(null);
    try {
      const d = await api("/apply/start", { method: "POST", body: { email: value, lang: locale }, locale });
      onSent({ email: value, handle: d.handle, devCode: d.devCode ?? null });
    } catch (err) {
      setError(err.code === "NETWORK" ? t("errors.network") : err.message || t("errors.generic"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} noValidate className="border-line bg-surface mx-auto flex w-full max-w-xl flex-col gap-4 rounded-[var(--radius-card)] border p-6 sm:p-8">
      <div>
        <h2 className="text-ink text-2xl font-extrabold">{t("start.title")}</h2>
        <p className="text-muted mt-2">{t("start.text")}</p>
      </div>
      {notice && <Notice tone="warning">{notice}</Notice>}
      <Field label={t("start.email")} htmlFor="pa-email" error={error}>
        <input id="pa-email" type="email" dir="ltr" autoComplete="email" className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!error || undefined} />
      </Field>
      <Button type="submit" loading={busy} className="self-start">
        <Mail className="size-4" aria-hidden />
        {t("start.send")}
      </Button>
      <p className="text-muted text-[13px] leading-5">{t("start.note")}</p>
    </form>
  );
}

function CodeStep({ pending, onBack, onOpened }) {
  const t = useTranslations("partner");
  const locale = useLocale();
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState(pending.devCode);
  const [error, setError] = useState(null);
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.trim())) return setError(t("check.required"));
    setBusy(true);
    setError(null);
    try {
      onOpened(await api("/apply/verify", { method: "POST", body: { email: pending.email, code: code.trim(), handle: pending.handle }, locale }), pending.email);
    } catch (err) {
      setError(err.code === "NETWORK" ? t("errors.network") : err.message || t("errors.generic"));
      setBusy(false);
    }
  };
  const resend = async () => {
    setError(null);
    try {
      const d = await api("/apply/resend", { method: "POST", body: { email: pending.email, handle: pending.handle }, locale });
      if (d.devCode) setDevCode(d.devCode);
      setInfo(t("code.resent"));
    } catch (err) {
      setError(err.message || t("errors.generic"));
    }
  };
  return (
    <form onSubmit={submit} noValidate className="border-line bg-surface mx-auto flex w-full max-w-xl flex-col gap-4 rounded-[var(--radius-card)] border p-6 sm:p-8">
      <div>
        <h2 className="text-ink text-2xl font-extrabold">{t("code.title")}</h2>
        <p className="text-muted mt-2">{t("code.text", { email: isolate(pending.email) })}</p>
      </div>
      {devCode && (
        <button type="button" onClick={() => setCode(devCode)} className="border-line text-muted hover:border-brand/50 rounded-[var(--radius-control)] border border-dashed px-4 py-2.5 text-start text-[13px]">
          {t("code.dev", { code: devCode })}
        </button>
      )}
      <Field label={t("code.label")} htmlFor="pa-code" error={error}>
        <input
          id="pa-code"
          dir="ltr"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          className={`${inputClass} text-center text-2xl font-bold tracking-[0.4em]`}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          aria-invalid={!!error || undefined}
        />
      </Field>
      {info && <Notice>{info}</Notice>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" loading={busy}>
          {t("code.confirm")}
        </Button>
        <Button variant="ghost" onClick={resend}>
          {t("code.resend")}
        </Button>
        <button type="button" onClick={onBack} className="text-muted ms-auto text-[14px] font-semibold hover:underline">
          {t("code.otherEmail")}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- the application, where it stands

function StatusCard({ icon: Icon, tone = "brand", title, children }) {
  return (
    <section className="border-line bg-surface flex gap-4 rounded-[var(--radius-card)] border p-5 sm:p-6">
      <span className={`grid size-11 shrink-0 place-items-center rounded-full ${tone === "danger" ? "bg-danger/10 text-danger" : tone === "success" ? "bg-success/15 text-success" : "bg-brand-soft text-brand-strong"}`}>
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-ink text-xl font-extrabold">{title}</h2>
        <div className="mt-2 flex flex-col gap-3">{children}</div>
      </div>
    </section>
  );
}

function Applicant({ app, setApp, options, call, email, justSent, onSent }) {
  const t = useTranslations("partner");
  const locale = useLocale();
  const format = useFormatter();
  const replyRef = useRef(null);
  const date = (v) => (v ? format.dateTime(new Date(v), { dateStyle: "medium", timeStyle: "short" }) : null);
  const s = app.status;

  if (REVIEWING.includes(s))
    return (
      <>
        <StatusCard icon={justSent ? CheckCircle2 : Clock} tone={justSent ? "success" : "brand"} title={t(justSent ? "status.sent.title" : "status.review.title")}>
          <p className="text-muted">{justSent ? t("status.sent.text") : t("status.review.text", { date: date(app.submittedAt) ?? "" })}</p>
        </StatusCard>
        <h3 className="text-ink mt-2 text-lg font-extrabold">{t("summaryTitle")}</h3>
        <Summary app={app} options={options} />
      </>
    );

  if (!app.editable && app.login === "active")
    return (
      <StatusCard icon={LogIn} tone="success" title={t("status.active.title")}>
        <p className="text-muted">{t("status.active.text", { email: isolate(email) })}</p>
        <a href={dashboardSignIn(locale)} className="bg-brand hover:bg-brand-strong inline-flex min-h-11 items-center gap-2 self-start rounded-full px-5 py-2.5 font-bold text-white">
          <LogIn className="size-4 rtl:rotate-180" aria-hidden />
          {t("status.active.signIn")}
        </a>
      </StatusCard>
    );

  if (!app.editable) return <Approved call={call} email={email} />;

  return (
    <>
      {s === "info_required" && (
        <div ref={replyRef} className="scroll-mt-24">
          <InfoReply app={app} call={call} date={date} onReplied={onSent} />
        </div>
      )}
      {s === "declined" && (
        <StatusCard icon={XCircle} tone="danger" title={t("status.declined.title")}>
          {app.declined?.message && (
            <figure className="bg-paper rounded-[var(--radius-control)] px-4 py-3">
              <figcaption className="text-muted text-[13px] font-semibold">
                {t("status.declined.from")}
                {app.declined.at && ` · ${date(app.declined.at)}`}
              </figcaption>
              <blockquote className="text-ink mt-1 whitespace-pre-line" dir="auto">
                {app.declined.message}
              </blockquote>
            </figure>
          )}
          <p className="text-muted">{t("status.declined.text")}</p>
        </StatusCard>
      )}
      <ApplicationForm
        app={app}
        options={options}
        call={call}
        onChange={setApp}
        onSent={onSent}
        replying={s === "info_required"}
        onGoToReply={() => replyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
      />
    </>
  );
}

/** Cleany asked for more information: the reply, with documents if needed */
function InfoReply({ app, call, date, onReplied }) {
  const t = useTranslations("partner");
  const { upload, busy: uploading } = useUpload(call);
  const [message, setMessage] = useState("");
  const [kind, setKind] = useState("license");
  const [attached, setAttached] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const kinds = ["license", "other", "profile", "cr"];

  const attach = async (files) => {
    setError(null);
    try {
      await upload(kind, [...files], (doc) => setAttached((list) => [...list, doc]));
    } catch (err) {
      setError(err.message || t("errors.generic"));
    }
  };
  const submit = async (e) => {
    e.preventDefault();
    if (!message.trim()) return setError(t("check.required"));
    setBusy(true);
    setError(null);
    try {
      onReplied(await call("/apply/reply", { method: "POST", body: { message: message.trim(), documentIds: attached.map((d) => d.id) } }));
    } catch (err) {
      setError(err.message || t("errors.generic"));
      setBusy(false);
    }
  };
  return (
    <StatusCard icon={MessageSquare} title={t("status.info.title")}>
      {app.request && (
        <figure className="bg-gold-soft border-gold/40 rounded-[var(--radius-control)] border px-4 py-3">
          <figcaption className="text-muted text-[13px] font-semibold">
            {t("status.info.from")}
            {app.request.at && ` · ${date(app.request.at)}`}
          </figcaption>
          <blockquote className="text-ink mt-1 whitespace-pre-line" dir="auto">
            {app.request.message}
          </blockquote>
        </figure>
      )}
      <p className="text-muted">{t("status.info.text")}</p>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <Field label={t("status.info.label")} htmlFor="pa-reply" error={error}>
          <textarea id="pa-reply" rows={4} maxLength={2000} dir="auto" className={`${inputClass} resize-y`} value={message} onChange={(e) => setMessage(e.target.value)} />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="pa-reply-kind" className="text-muted text-[14px]">
            {t("status.info.attach")}
          </label>
          <select id="pa-reply-kind" className={`${inputClass} w-auto py-2`} value={kind} onChange={(e) => setKind(e.target.value)}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {t(`documents.kinds.${k}`)}
              </option>
            ))}
          </select>
          <label className="border-line bg-surface text-ink hover:border-brand/50 inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-4 text-[14px] font-bold">
            <Paperclip className="size-4" aria-hidden />
            {uploading ? t("documents.uploading") : t("status.info.choose")}
            <input
              type="file"
              className="sr-only"
              accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
              multiple
              disabled={uploading}
              onChange={(e) => {
                attach(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        {attached.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {attached.map((d) => (
              <li key={d.id} className="bg-paper inline-flex items-center gap-1.5 rounded-full py-1 ps-3 pe-1 text-[13px]">
                <bdi>{d.name}</bdi>
                <button
                  type="button"
                  onClick={() => setAttached((list) => list.filter((x) => x.id !== d.id))}
                  className="text-muted hover:text-ink grid size-7 place-items-center rounded-full"
                  aria-label={t("status.info.detach", { name: d.name })}
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        <Button type="submit" loading={busy} disabled={uploading} className="self-start">
          <Send className="size-4 rtl:-scale-x-100" aria-hidden />
          {t("status.info.send")}
        </Button>
      </form>
    </StatusCard>
  );
}

/** Approved: the link to set the password was emailed; it can be sent again (the earlier one stops) */
function Approved({ call, email }) {
  const t = useTranslations("partner");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [devLink, setDevLink] = useState(null);
  const [error, setError] = useState(null);
  const resend = async () => {
    setBusy(true);
    setError(null);
    try {
      const d = await call("/apply/welcome", { method: "POST" });
      setDone(d.sent ? t("status.approved.resent", { email: isolate(email) }) : null);
      // In development without a mail server the link comes back too
      setDevLink(d.devLink ?? null);
    } catch (err) {
      setError(err.message || t("errors.generic"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <StatusCard icon={CheckCircle2} tone="success" title={t("status.approved.title")}>
      <p className="text-muted">{t("status.approved.text", { email: isolate(email) })}</p>
      {done && <Notice tone="success">{done}</Notice>}
      {devLink && (
        <a href={devLink} className="border-line text-muted hover:border-brand/50 rounded-[var(--radius-control)] border border-dashed px-4 py-2.5 text-[13px]">
          {t("status.approved.dev")}
        </a>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      <Button variant="secondary" onClick={resend} loading={busy} className="self-start">
        <Mail className="size-4" aria-hidden />
        {t("status.approved.resend")}
      </Button>
    </StatusCard>
  );
}
