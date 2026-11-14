"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Arrow } from "@/components/site/icons";
import { Link } from "@/i18n/navigation";
import { appApi } from "@/lib/app-api";
import { pixel } from "@/lib/track";

// /book: the booking form, the same rules and prices as the app (the App API: catalogue, estimate, free times of
// day, booking request). Six steps: service · details · address · time · your details · review. Cleaning (priced by
// estimate) shows its price straight away and only offers free times of day; other services ask for a quotation.
// Without an account: the request gets a reference and a private link (a tracking token) to follow it, also kept
// in this browser (Follow a booking).

const STEPS = ["service", "details", "address", "time", "contact", "review"];
const SAVED = "cleany-bookings";

const todayQatar = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekday = (day) => ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][new Date(`${day}T00:00:00Z`).getUTCDay()];

/** Remembers a booking made in this browser (Follow a booking lists them) */
export function rememberBooking(entry) {
  try {
    const list = JSON.parse(localStorage.getItem(SAVED) || "[]").filter((b) => b.id !== entry.id);
    localStorage.setItem(SAVED, JSON.stringify([entry, ...list].slice(0, 10)));
  } catch {
    // private browsing: the confirmation's link still works
  }
}

export function BookingForm() {
  // ?category=&service= (the home page's "Book" buttons): read in the browser, since the page is built ahead of time
  const params = useSearchParams();
  const initialCategory = params.get("category");
  const initialService = params.get("service");
  const t = useTranslations("book");
  const locale = useLocale();
  const fmtDay = useMemo(() => new Intl.DateTimeFormat(locale === "ar" ? "ar-QA" : "en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC", numberingSystem: "latn" }), [locale]);
  const money = useCallback((n) => new Intl.NumberFormat(locale === "ar" ? "ar-QA" : "en-QA", { style: "currency", currency: "QAR", numberingSystem: "latn", maximumFractionDigits: 2 }).format(n), [locale]);

  const [catalog, setCatalog] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [step, setStep] = useState(0);
  const [category, setCategory] = useState(initialCategory || null);
  const [detail, setDetail] = useState(null);
  const [types, setTypes] = useState(initialService ? [initialService] : []);
  const [d, setD] = useState({ rooms: 2, bathrooms: 2, size: "", workers: "auto", materials: "company", wantsQuote: false, problem: "" });
  const [addr, setAddr] = useState({ area: "", zone: "", street: "", building: "", unit: "", mapLink: "", notes: "" });
  const [when, setWhen] = useState({ type: "scheduled", date: "", window: "", altDate: "" });
  const [who, setWho] = useState({ type: "individual", name: "", phone: "", email: "", business: "", vat: "", instructions: "" });
  const [payment, setPayment] = useState("cash");
  const [errors, setErrors] = useState({});
  const [apiError, setApiError] = useState(null);
  const [estimate, setEstimate] = useState(null);
  const [free, setFree] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [locating, setLocating] = useState(false);
  const idemKey = useRef(null);
  const topRef = useRef(null);

  // The catalogue (categories, the booking rules, the areas)
  const load = useCallback(() => {
    setLoadError(false);
    appApi("/catalog", { locale })
      .then(setCatalog)
      .catch(() => setLoadError(true));
  }, [locale]);
  useEffect(load, [load]);

  // A category's services
  useEffect(() => {
    if (!category) return setDetail(null);
    let alive = true;
    appApi(`/catalog/${encodeURIComponent(category)}`, { locale })
      .then((x) => {
        if (!alive) return;
        setDetail(x);
        setTypes((cur) => cur.filter((k) => x.types.some((ty) => ty.key === k)));
      })
      .catch(() => alive && setDetail(null));
    return () => {
      alive = false;
    };
  }, [category, locale]);

  const cat = catalog?.categories.find((c) => c.key === category) ?? null;
  const rules = catalog?.booking;
  const maxTypes = rules?.maxTypes ?? 4;
  const isCleaning = (cat?.pricing ?? detail?.category?.pricing) === "estimate";
  const priced = isCleaning && !d.wantsQuote;

  const estimateBody = useCallback(
    (withTime) => ({
      category,
      types,
      rooms: d.rooms,
      bathrooms: d.bathrooms,
      size: Number(d.size) || 0,
      workers: d.workers,
      materials: d.materials,
      wantsQuote: !priced,
      date: withTime && when.type === "scheduled" ? when.date || null : null,
      window: withTime && when.type === "scheduled" ? when.window || null : null,
    }),
    [category, types, d, priced, when],
  );

  // The time step: the estimate's hours and team, then the free times of day for a week (cleaning only)
  useEffect(() => {
    if (STEPS[step] !== "time" || !priced) return;
    let alive = true;
    setFree(null);
    appApi("/estimate", { method: "POST", body: estimateBody(false), locale })
      .then((e) => appApi("/availability", { locale, query: { types: types.join(","), hours: e.hours || 2, teamSize: e.workers || 1, from: todayQatar(), days: Math.min(14, (rules?.daysAhead ?? 7) + 1) } }))
      .then((a) => alive && setFree(a))
      .catch(() => alive && setFree({ days: [] }));
    return () => {
      alive = false;
    };
  }, [step, priced, types, estimateBody, locale, rules?.daysAhead]);

  // The review step: the price with the chosen time (discounts depend on it)
  useEffect(() => {
    if (STEPS[step] !== "review") return;
    let alive = true;
    setEstimate(null);
    appApi("/estimate", { method: "POST", body: estimateBody(true), locale })
      .then((e) => alive && setEstimate(e))
      .catch((e) => alive && setApiError(e.message));
    return () => {
      alive = false;
    };
  }, [step, estimateBody, locale]);

  const days = useMemo(() => {
    if (!rules) return [];
    const closed = new Set((rules.closedDays ?? []).map((c) => c.day));
    const today = todayQatar();
    return Array.from({ length: (rules.daysAhead ?? 7) + 1 }, (_, i) => addDays(today, i)).filter((day) => !closed.has(day) && rules.hours?.[weekday(day)]);
  }, [rules]);
  const windowsOf = (day) => {
    const all = rules?.windows ?? [];
    if (!priced) return all.map((w) => ({ ...w, ok: true }));
    const f = free?.days?.find((x) => x.day === day);
    return all.map((w) => ({ ...w, ok: f ? Boolean(f.windows.find((x) => x.k === w.k)?.ok) : false }));
  };

  // ---------------------------------------------------------------- checks per step
  const check = (s) => {
    const e = {};
    if (s === "service" && (!category || types.length === 0)) e.types = t("errors.types");
    if (s === "details" && !isCleaning && d.problem.trim().length < 3) e.problem = t("errors.problem");
    if (s === "address") {
      if (!addr.area) e.area = t("errors.area");
      if (!addr.street.trim() && !addr.building.trim()) e.street = t("errors.street");
    }
    if (s === "time" && when.type === "scheduled") {
      if (!when.date) e.date = t("errors.required");
      else if (!when.window) e.window = t("errors.window");
    }
    if (s === "contact") {
      if (!who.name.trim()) e.name = t("errors.required");
      if (who.phone.replace(/\D/g, "").length < 7) e.phone = t("errors.phone");
      if (who.email && !/^\S+@\S+\.\S+$/.test(who.email)) e.email = t("errors.email");
      if (who.type === "business" && !who.business.trim()) e.business = t("errors.required");
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };
  const goStep = (i) => {
    setApiError(null);
    setStep(i);
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const next = () => check(STEPS[step]) && goStep(step + 1);

  const submit = async () => {
    setBusy(true);
    setApiError(null);
    idemKey.current ??= crypto.randomUUID();
    const instructions = [!isCleaning ? d.problem.trim() : "", who.instructions.trim()].filter(Boolean).join("\n\n");
    try {
      const out = await appApi("/bookings", {
        method: "POST",
        locale,
        body: {
          ...estimateBody(false),
          date: undefined,
          window: undefined,
          schedule: when.type === "immediate" ? { type: "immediate" } : { type: "scheduled", date: when.date, window: when.window, ...(when.altDate ? { altDate: when.altDate } : {}) },
          contact: { type: who.type, name: who.name.trim(), phone: who.phone.trim(), email: who.email.trim(), business: who.business.trim(), vat: who.vat.trim() },
          address: { area: addr.area, zone: addr.zone.trim(), street: addr.street.trim(), building: addr.building.trim(), unit: addr.unit.trim(), mapLink: addr.mapLink.trim(), notes: addr.notes.trim() },
          instructions,
          payment,
          idempotencyKey: idemKey.current,
        },
      });
      const link = `${location.origin}/${locale}/book/track?id=${out.id}&token=${encodeURIComponent(out.trackingToken ?? "")}`;
      rememberBooking({ id: out.id, ref: out.ref, token: out.trackingToken, category: cat?.name ?? category, at: new Date().toISOString() });
      pixel("PlaceAnOrder", { content_name: cat?.name ?? category, content_type: "service" });
      setDone({ ...out, link });
      requestAnimationFrame(() => topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (e) {
      setApiError(e.message || t("loadFailed"));
      if (e.code === "SLOT_TAKEN" || e.code === "NO_TIME_FREE") setTimeout(() => goStep(3), 1800);
    } finally {
      setBusy(false);
    }
  };

  const locateMe = () => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setAddr((a) => ({ ...a, mapLink: `https://maps.google.com/?q=${p.coords.latitude.toFixed(6)},${p.coords.longitude.toFixed(6)}` }));
        setLocating(false);
      },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  // ---------------------------------------------------------------- views
  if (loadError)
    return (
      <div ref={topRef} className="page-card">
        <p className="alert">{t("loadFailed")}</p>
        <button className="btn btn-ink" type="button" style={{ marginTop: 16 }} onClick={load}>
          {t("retry")}
        </button>
      </div>
    );
  if (!catalog)
    return (
      <div ref={topRef} className="page-card">
        <p className="muted">{t("loading")}</p>
      </div>
    );

  if (done) return <Done t={t} done={done} topRef={topRef} />;

  const name = (k) => detail?.types.find((x) => x.key === k)?.name ?? k;
  const areaName = catalog.areas?.find((a) => a.key === addr.area)?.name ?? addr.area;
  const err = (k) => errors[k] && <span className="ferr">{errors[k]}</span>;

  return (
    <div ref={topRef} className="page-card" style={{ scrollMarginTop: "calc(var(--hdr) + 16px)" }}>
      <p className="eyebrow">{t("stepOf", { n: step + 1, total: STEPS.length })}</p>
      <h1 className="h2">{t("title")}</h1>
      <p className="muted">{t("intro")}</p>
      <ol className="steps" aria-label={t("title")}>
        {STEPS.map((s, i) => (
          <li key={s} className={i === step ? "on" : i < step ? "done" : undefined} aria-current={i === step ? "step" : undefined}>
            {t(`steps.${s}`)}
          </li>
        ))}
      </ol>

      {STEPS[step] === "service" && (
        <div className="fgrid" style={{ gridTemplateColumns: "1fr" }}>
          <div className="field">
            <span className="flab">{t("chooseCategory")}</span>
            <div className="opts">
              {catalog.categories.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  className="opt"
                  aria-pressed={category === c.key}
                  onClick={() => {
                    if (category !== c.key) setTypes([]);
                    setCategory(c.key);
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- category photos from the API */}
                  {c.photo?.small && <img className="opt-img" src={c.photo.small} alt="" loading="lazy" style={{ objectPosition: c.photoPosition }} />}
                  <b>{c.name}</b>
                  <small>{c.description}</small>
                  <span className="pill-s">{c.pricing === "estimate" ? t("priced") : t("byQuote")}</span>
                </button>
              ))}
            </div>
          </div>
          {category && (
            <div className="field">
              <span className="flab">{t("chooseServices")}</span>
              {isCleaning && <p className="note">{t("upTo", { n: maxTypes })}</p>}
              <div className="opts" style={{ marginTop: 8 }}>
                {(detail?.types ?? []).map((ty) => {
                  const on = types.includes(ty.key);
                  return (
                    <button
                      key={ty.key}
                      type="button"
                      className="opt"
                      role="checkbox"
                      aria-checked={on}
                      disabled={!on && types.length >= maxTypes}
                      onClick={() => setTypes((cur) => (on ? cur.filter((k) => k !== ty.key) : [...cur, ty.key]))}
                    >
                      <b>{ty.name}</b>
                      {ty.description && <small>{ty.description}</small>}
                    </button>
                  );
                })}
              </div>
              {err("types")}
            </div>
          )}
        </div>
      )}

      {STEPS[step] === "details" && (
        <div className="fgrid">
          {isCleaning ? (
            <>
              <Counter label={t("rooms")} value={d.rooms} min={0} max={20} onChange={(v) => setD({ ...d, rooms: v })} />
              <Counter label={t("bathrooms")} value={d.bathrooms} min={0} max={20} onChange={(v) => setD({ ...d, bathrooms: v })} />
              <div className="field">
                <label htmlFor="b-size">{t("size")}</label>
                <input id="b-size" className="inp" inputMode="numeric" value={d.size} onChange={(e) => setD({ ...d, size: e.target.value.replace(/\D/g, "").slice(0, 6) })} dir="ltr" />
              </div>
              <div className="field">
                <label htmlFor="b-workers">{t("workers")}</label>
                <select id="b-workers" className="inp" value={String(d.workers)} onChange={(e) => setD({ ...d, workers: e.target.value === "auto" ? "auto" : Number(e.target.value) })}>
                  <option value="auto">{t("workersAuto")}</option>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field full" role="radiogroup" aria-label={t("materials")}>
                <span className="flab">{t("materials")}</span>
                <Chips
                  name="materials"
                  value={d.materials}
                  onChange={(v) => setD({ ...d, materials: v })}
                  options={[
                    ["company", t("materialsCompany")],
                    ["customer", t("materialsCustomer")],
                  ]}
                />
              </div>
              <div className="field full">
                <label className="switch" htmlFor="b-quote">
                  <input type="checkbox" id="b-quote" checked={d.wantsQuote} onChange={(e) => setD({ ...d, wantsQuote: e.target.checked })} />
                  <span className="sw" />
                  <span>{t("wantsQuote")}</span>
                </label>
              </div>
            </>
          ) : (
            <div className="field full">
              <label htmlFor="b-problem">{t("problem")}</label>
              <textarea id="b-problem" className="inp" maxLength={900} value={d.problem} onChange={(e) => setD({ ...d, problem: e.target.value })} aria-invalid={errors.problem ? "true" : undefined} />
              <span className="note">{t("problemHint")}</span>
              {err("problem")}
            </div>
          )}
        </div>
      )}

      {STEPS[step] === "address" && (
        <div className="fgrid">
          <div className="field full">
            <label htmlFor="b-area">{t("area")}</label>
            <select id="b-area" className="inp" value={addr.area} onChange={(e) => setAddr({ ...addr, area: e.target.value })} aria-invalid={errors.area ? "true" : undefined}>
              <option value="">{t("chooseArea")}</option>
              {(catalog.areas ?? []).map((a) => (
                <option key={a.key} value={a.key}>
                  {a.name}
                </option>
              ))}
            </select>
            {err("area")}
          </div>
          <Text id="zone" label={t("zone")} value={addr.zone} max={20} onChange={(v) => setAddr({ ...addr, zone: v })} ltr />
          <Text id="street" label={t("street")} value={addr.street} max={120} onChange={(v) => setAddr({ ...addr, street: v })} error={errors.street} />
          <Text id="building" label={t("building")} value={addr.building} max={60} onChange={(v) => setAddr({ ...addr, building: v })} />
          <Text id="unit" label={t("unit")} value={addr.unit} max={60} onChange={(v) => setAddr({ ...addr, unit: v })} />
          <div className="field full">
            <label htmlFor="b-map">{t("mapLink")}</label>
            <input id="b-map" className="inp" type="url" dir="ltr" maxLength={500} value={addr.mapLink} onChange={(e) => setAddr({ ...addr, mapLink: e.target.value })} placeholder="https://maps.app.goo.gl/…" />
            <button className="link-btn" type="button" onClick={locateMe} disabled={locating} style={{ marginTop: 8, background: "none", border: 0, color: "var(--gold-ink)", fontWeight: 600, cursor: "pointer", padding: 0 }}>
              {locating ? t("locating") : t("useLocation")}
            </button>
          </div>
          <div className="field full">
            <label htmlFor="b-notes">{t("notes")}</label>
            <textarea id="b-notes" className="inp" maxLength={500} value={addr.notes} onChange={(e) => setAddr({ ...addr, notes: e.target.value })} />
          </div>
        </div>
      )}

      {STEPS[step] === "time" && (
        <div className="fgrid" style={{ gridTemplateColumns: "1fr" }}>
          <div className="field">
            <span className="flab">{t("when")}</span>
            <div className="opts">
              <button type="button" className="opt" aria-pressed={when.type === "immediate"} onClick={() => setWhen({ ...when, type: "immediate" })}>
                <b>{t("immediate")}</b>
                <small>{t("immediateText")}</small>
              </button>
              <button type="button" className="opt" aria-pressed={when.type === "scheduled"} onClick={() => setWhen({ ...when, type: "scheduled" })}>
                <b>{t("scheduled")}</b>
              </button>
            </div>
          </div>
          {when.type === "scheduled" && (
            <>
              <div className="field">
                <span className="flab">{t("day")}</span>
                <div className="chips">
                  {days.map((day) => (
                    <button key={day} type="button" className="chip" style={when.date === day ? { background: "var(--ink)", color: "var(--paper)", borderColor: "var(--ink)" } : undefined} onClick={() => setWhen({ ...when, date: day, window: "" })}>
                      {fmtDay.format(new Date(`${day}T00:00:00Z`))}
                    </button>
                  ))}
                </div>
                {err("date")}
                <p className="note" style={{ marginTop: 8 }}>
                  {t("fridayNote")}
                </p>
              </div>
              {when.date && (
                <div className="field">
                  <span className="flab">{t("timeOfDay")}</span>
                  {priced && !free ? (
                    <p className="muted">{t("loading")}</p>
                  ) : (
                    <>
                      <div className="opts">
                        {windowsOf(when.date).map((w) => (
                          <button key={w.k} type="button" className="opt" aria-pressed={when.window === w.k} disabled={!w.ok} onClick={() => setWhen({ ...when, window: w.k })}>
                            <b>{t(`windows.${w.k}`)}</b>
                            <small dir="ltr">
                              {w.from}–{w.to}
                            </small>
                            {!w.ok && <span className="pill-s">{t("full")}</span>}
                          </button>
                        ))}
                      </div>
                      {windowsOf(when.date).every((w) => !w.ok) && <p className="alert" style={{ marginTop: 10 }}>{t("noTimes")}</p>}
                    </>
                  )}
                  {err("window")}
                </div>
              )}
              <div className="field">
                <label htmlFor="b-alt">{t("altDate")}</label>
                <select id="b-alt" className="inp" value={when.altDate} onChange={(e) => setWhen({ ...when, altDate: e.target.value })}>
                  <option value="">—</option>
                  {days
                    .filter((day) => day !== when.date)
                    .map((day) => (
                      <option key={day} value={day}>
                        {fmtDay.format(new Date(`${day}T00:00:00Z`))}
                      </option>
                    ))}
                </select>
              </div>
            </>
          )}
        </div>
      )}

      {STEPS[step] === "contact" && (
        <div className="fgrid">
          <div className="field full" role="radiogroup" aria-label={t("customerType")}>
            <span className="flab">{t("customerType")}</span>
            <Chips
              name="ctype"
              value={who.type}
              onChange={(v) => setWho({ ...who, type: v })}
              options={[
                ["individual", t("individual")],
                ["business", t("business")],
              ]}
            />
          </div>
          <Text id="name" label={t("name")} value={who.name} max={100} onChange={(v) => setWho({ ...who, name: v })} error={errors.name} autoComplete="name" />
          <Text id="phone" label={t("phone")} value={who.phone} max={30} onChange={(v) => setWho({ ...who, phone: v })} error={errors.phone} ltr type="tel" autoComplete="tel" placeholder="+974 ____ ____" />
          <Text id="email" label={t("email")} value={who.email} max={200} onChange={(v) => setWho({ ...who, email: v })} error={errors.email} ltr type="email" autoComplete="email" full />
          {who.type === "business" && (
            <>
              <Text id="business" label={t("businessName")} value={who.business} max={160} onChange={(v) => setWho({ ...who, business: v })} error={errors.business} autoComplete="organization" />
              <Text id="vat" label={t("vat")} value={who.vat} max={40} onChange={(v) => setWho({ ...who, vat: v })} ltr />
            </>
          )}
          <div className="field full">
            <label htmlFor="b-instr">{t("instructions")}</label>
            <textarea id="b-instr" className="inp" maxLength={500} value={who.instructions} onChange={(e) => setWho({ ...who, instructions: e.target.value })} />
          </div>
        </div>
      )}

      {STEPS[step] === "review" && (
        <div className="sum">
          <dl className="sum" style={{ margin: 0 }}>
            <SumRow label={t("service")} onEdit={() => goStep(0)} edit={t("back")}>
              <b>{cat?.name}</b>
              <div className="note">{types.map(name).join(" · ")}</div>
            </SumRow>
            <SumRow label={t("address")} onEdit={() => goStep(2)} edit={t("back")}>
              {[areaName, addr.zone && `${t("zone")} ${addr.zone}`, addr.street, addr.building, addr.unit].filter(Boolean).join(", ")}
            </SumRow>
            <SumRow label={t("time")} onEdit={() => goStep(3)} edit={t("back")}>
              {when.type === "immediate" ? t("immediate") : `${fmtDay.format(new Date(`${when.date}T00:00:00Z`))} · ${t(`windows.${when.window}`)}`}
            </SumRow>
            <SumRow label={t("contact")} onEdit={() => goStep(4)} edit={t("back")}>
              {who.name} · <span dir="ltr">{who.phone}</span>
              {who.type === "business" && who.business ? ` · ${who.business}` : ""}
            </SumRow>
          </dl>

          {priced ? (
            <div className="price" aria-live="polite">
              <p className="flab">{t("estimate")}</p>
              {!estimate ? (
                <p className="muted">{t("loading")}</p>
              ) : estimate.pricing === "estimate" ? (
                <>
                  {estimate.lines.map((l) => (
                    <div className="price-line" key={l.k}>
                      <span>
                        {l.name} <span className="note">({t("lines", { hours: l.h, workers: l.n })})</span>
                      </span>
                      <span>{money(l.amount)}</span>
                    </div>
                  ))}
                  {estimate.materials > 0 && (
                    <div className="price-line">
                      <span>{t("materialsLine")}</span>
                      <span>{money(estimate.materials)}</span>
                    </div>
                  )}
                  {estimate.discount && (
                    <div className="price-line">
                      <span>
                        {t("discount")} ({estimate.discount.pct}%)
                      </span>
                      <span>−{money(estimate.discount.amount)}</span>
                    </div>
                  )}
                  {estimate.vat > 0 && (
                    <div className="price-line">
                      <span>{t("vatLine")}</span>
                      <span>{money(estimate.vat)}</span>
                    </div>
                  )}
                  <div className="price-line total">
                    <span>{t("total")}</span>
                    <span>{money(estimate.total)}</span>
                  </div>
                  <p className="note">{t("hoursTeam", { workers: estimate.workers, hours: estimate.hours })}</p>
                </>
              ) : (
                <p>{t("quoteNote")}</p>
              )}
            </div>
          ) : (
            <p className="price">{t("quoteNote")}</p>
          )}

          <div className="field" role="radiogroup" aria-label={t("payment")}>
            <span className="flab">{t("payment")}</span>
            <Chips
              name="pay"
              value={payment}
              onChange={setPayment}
              options={[
                ["cash", t("payCash")],
                ["card_on_site", t("payCard")],
              ]}
            />
            <p className="note" style={{ marginTop: 8 }}>
              {t("onlineSoon")}
            </p>
          </div>
          <p className="note">
            {t.rich("agree", {
              terms: (c) => <Link href="/terms">{c}</Link>,
              privacy: (c) => <Link href="/privacy">{c}</Link>,
            })}
          </p>
        </div>
      )}

      {apiError && (
        <p className="alert" role="alert" style={{ marginTop: 16 }}>
          {apiError}
        </p>
      )}

      <div className="form-nav">
        {step > 0 ? (
          <button className="btn btn-ghost" type="button" onClick={() => goStep(step - 1)} disabled={busy}>
            {t("back")}
          </button>
        ) : (
          <span />
        )}
        {STEPS[step] === "review" ? (
          <button className="btn btn-ink" type="button" onClick={submit} disabled={busy || (priced && !estimate)}>
            <span>{busy ? t("sending") : t("confirm")}</span>
            <Arrow />
          </button>
        ) : (
          <button className="btn btn-ink" type="button" onClick={next}>
            <span>{t("next")}</span>
            <Arrow />
          </button>
        )}
      </div>
    </div>
  );
}

function Done({ t, done, topRef }) {
  const [copied, setCopied] = useState(false);
  return (
    <div ref={topRef} className="page-card" style={{ scrollMarginTop: "calc(var(--hdr) + 16px)" }}>
      <div className="ok-box">
        <h1 className="h2" style={{ margin: 0 }}>
          {t("doneTitle")}
        </h1>
        <p style={{ marginTop: 8 }}>{done.pricing === "estimate" ? t("doneText", { ref: done.ref }) : t("doneQuote", { ref: done.ref })}</p>
      </div>
      {done.trackingToken && (
        <div style={{ marginTop: 20 }}>
          <p>{t("doneLink")}</p>
          <div className="link-box">
            <input className="inp" readOnly value={done.link} dir="ltr" onFocus={(e) => e.target.select()} />
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() =>
                navigator.clipboard?.writeText(done.link).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1600);
                })
              }
            >
              {copied ? t("copied") : t("copyLink")}
            </button>
          </div>
        </div>
      )}
      <div className="form-nav">
        <a className="btn btn-ghost" href="">
          {t("another")}
        </a>
        <a className="btn btn-ink" href={done.link}>
          <span>{t("openBooking")}</span>
          <Arrow />
        </a>
      </div>
    </div>
  );
}

function Counter({ label, value, min, max, onChange }) {
  return (
    <div className="field">
      <span className="flab">{label}</span>
      <div className="stepper">
        <button type="button" aria-label="−" disabled={value <= min} onClick={() => onChange(value - 1)}>
          −
        </button>
        <output aria-live="polite">{value}</output>
        <button type="button" aria-label="+" disabled={value >= max} onClick={() => onChange(value + 1)}>
          +
        </button>
      </div>
    </div>
  );
}

function Chips({ name, value, onChange, options }) {
  return (
    <div className="chips">
      {options.map(([v, label]) => (
        <span key={v}>
          <input type="radio" name={name} id={`${name}-${v}`} value={v} checked={value === v} onChange={() => onChange(v)} />
          <label className="chip" htmlFor={`${name}-${v}`}>
            {label}
          </label>
        </span>
      ))}
    </div>
  );
}

function Text({ id, label, value, onChange, error, max, ltr, full, type = "text", autoComplete, placeholder }) {
  return (
    <div className={`field${full ? " full" : ""}`}>
      <label htmlFor={`b-${id}`}>{label}</label>
      <input
        id={`b-${id}`}
        className="inp"
        type={type}
        value={value}
        maxLength={max}
        dir={ltr ? "ltr" : undefined}
        autoComplete={autoComplete}
        placeholder={placeholder}
        aria-invalid={error ? "true" : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {error && <span className="ferr">{error}</span>}
    </div>
  );
}

function SumRow({ label, children, onEdit, edit }) {
  return (
    <div className="sum-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
      <button type="button" onClick={onEdit}>
        {edit}
      </button>
    </div>
  );
}
