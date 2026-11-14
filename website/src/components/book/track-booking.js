"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Arrow } from "@/components/site/icons";
import { Link } from "@/i18n/navigation";
import { appApi } from "@/lib/app-api";

// /book/track?id=&token=: a booking made on the website, by its private link: where it stands, the arrival time,
// the price or the quotations, and the decisions the customer takes (approve the site visit, accept or decline the
// final quotation). Without a link: the bookings made in this browser.

export function TrackBooking() {
  const params = useSearchParams();
  const id = params.get("id");
  const token = params.get("token");
  const t = useTranslations("track");
  const locale = useLocale();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [saved, setSaved] = useState([]);
  const fmt = (iso, withTime = true) =>
    new Intl.DateTimeFormat(locale === "ar" ? "ar-QA" : "en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
      timeZone: "Asia/Qatar",
      numberingSystem: "latn",
    }).format(new Date(iso));
  const money = (n) => new Intl.NumberFormat(locale === "ar" ? "ar-QA" : "en-QA", { style: "currency", currency: "QAR", numberingSystem: "latn" }).format(n);

  const load = useCallback(() => {
    if (!id || !token) return;
    setError(null);
    appApi(`/bookings/${encodeURIComponent(id)}`, { locale, token })
      .then(setData)
      .catch((e) => setError(e.status === 401 || e.code === "ORDER_NOT_FOUND" || e.code === "BOOKING_NOT_FOUND" ? t("notFound") : e.message));
  }, [id, token, locale, t]);
  useEffect(load, [load]);
  useEffect(() => {
    if (id && token) return;
    try {
      setSaved(JSON.parse(localStorage.getItem("cleany-bookings") || "[]"));
    } catch {
      setSaved([]);
    }
  }, [id, token]);

  const act = async (path, key) => {
    setBusy(key);
    try {
      await appApi(`/bookings/${encodeURIComponent(id)}/${path}`, { method: "POST", locale, token, body: {} });
      load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  if (!id || !token)
    return (
      <div className="page-card">
        <h1 className="h2">{t("title")}</h1>
        {saved.length ? (
          <ul className="book-cats" style={{ gridTemplateColumns: "1fr", marginTop: 16 }}>
            {saved.map((b) => (
              <li key={b.id}>
                <a href={`/${locale}/book/track?id=${b.id}&token=${encodeURIComponent(b.token ?? "")}`}>
                  <span>
                    <b dir="ltr">{b.ref}</b> · {b.category} · {fmt(b.at, false)}
                  </span>
                  <Arrow />
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted" style={{ marginTop: 12 }}>
            {t("missing")}
          </p>
        )}
      </div>
    );

  if (error && !data)
    return (
      <div className="page-card">
        <h1 className="h2">{t("title")}</h1>
        <p className="alert" style={{ marginTop: 12 }}>
          {error}
        </p>
        <p className="note" style={{ marginTop: 12 }}>
          {t("help")}
        </p>
      </div>
    );
  if (!data)
    return (
      <div className="page-card">
        <p className="muted">…</p>
      </div>
    );

  const b = data.booking;
  const q = data.quotes ?? {};
  const name = (x) => (locale === "ar" ? x?.nameAr || x?.nameEn : x?.nameEn);
  return (
    <div className="page-card">
      <p className="eyebrow" dir="ltr">
        {b.ref}
      </p>
      <h1 className="h2">{name(b.category)}</h1>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", margin: "12px 0 22px" }}>
        <span className="status-pill">{t(`statuses.${b.status}`, { default: b.status })}</span>
        <button className="btn btn-ghost" type="button" onClick={load} style={{ height: 40 }}>
          {t("refresh")}
        </button>
      </div>
      <dl className="sum" style={{ margin: 0 }}>
        <div className="sum-row">
          <dt>{b.startAt ? t("arrival") : t("preferred")}</dt>
          <dd>{b.startAt ? fmt(b.startAt) : b.immediate ? t("immediate") : b.preferredDate ? `${fmt(`${b.preferredDate}T09:00:00Z`, false)}` : "—"}</dd>
          <span />
        </div>
        <div className="sum-row">
          <dt>{t("total")}</dt>
          <dd>{b.money?.total != null ? money(b.money.total) : t("byQuote")}</dd>
          <span />
        </div>
        {data.siteVisit && (
          <div className="sum-row">
            <dt>{t("siteVisit")}</dt>
            <dd>{data.siteVisit.start ? fmt(data.siteVisit.start) : "—"}</dd>
            <span />
          </div>
        )}
        {q.initial && (
          <div className="sum-row">
            <dt>{t("initialQuote")}</dt>
            <dd>{q.initial.min != null && q.initial.max != null ? t("range", { min: q.initial.min, max: q.initial.max }) : money(q.initial.amount)}</dd>
            <span />
          </div>
        )}
        {q.final && (
          <div className="sum-row">
            <dt>{t("finalQuote")}</dt>
            <dd>
              {money(q.final.amount)}
              {q.final.validUntil && <div className="note">{t("validUntil", { date: fmt(q.final.validUntil, false) })}</div>}
            </dd>
            <span />
          </div>
        )}
      </dl>
      {error && (
        <p className="alert" style={{ marginTop: 14 }}>
          {error}
        </p>
      )}
      {(data.can?.approveVisit || data.can?.acceptFinal) && (
        <div className="form-nav">
          {data.can.approveVisit && (
            <>
              <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => act("visit/decline", "dv")}>
                {t("declineVisit")}
              </button>
              <button className="btn btn-ink" type="button" disabled={busy} onClick={() => act("visit/approve", "av")}>
                {t("approveVisit")}
              </button>
            </>
          )}
          {data.can.acceptFinal && (
            <>
              <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => act("quote/decline", "dq")}>
                {t("declineQuote")}
              </button>
              <button className="btn btn-ink" type="button" disabled={busy} onClick={() => act("quote/accept", "aq")}>
                {t("acceptQuote")}
              </button>
            </>
          )}
        </div>
      )}
      <p className="note" style={{ marginTop: 22 }}>
        {t("help")} <Link href="/#request">{t("done")}</Link>
      </p>
    </div>
  );
}
