"use client";

import { useEffect, useRef, useState } from "react";
import { Arrow, BrandIcon, Spark, SupportIcon } from "./icons";

const pad = (x) => String(x).padStart(2, "0");
/** The pictures the support services show (the others: their icon) */
const SUP_IMG = { a1: ["m-carpentry", "0% 50%"], a4: ["m-ceiling", "0% 50%"] };

/** Support services: a list; the one pointed at (or focused) shows in the frame beside it */
export function SupportList({ items, t }) {
  const [cur, setCur] = useState(0);
  return (
    <div className="sup-grid">
      <div className="sup-preview rv" aria-hidden="true">
        {items.map((s, i) => {
          const cap = (
            <figcaption className="sp-cap">
              <i>{pad(i + 1)}</i>
              <span>{s.title}</span>
            </figcaption>
          );
          return SUP_IMG[s.k] ? (
            <figure key={s.k} className={`sp${i === cur ? " on" : ""}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- sized by the design's CSS */}
              <img src={`/img/${SUP_IMG[s.k][0]}.webp`} alt="" style={{ objectPosition: SUP_IMG[s.k][1] }} decoding="async" loading="lazy" />
              {cap}
            </figure>
          ) : (
            <figure key={s.k} className={`sp art${i === cur ? " on" : ""}`}>
              <span className="sp-ic">
                <SupportIcon name={s.icon} />
              </span>
              <strong>{s.title}</strong>
            </figure>
          );
        })}
      </div>
      <ol className="sup-list rv-stag">
        {items.map((s, i) => (
          <li key={s.k} className={`sup-row${i === cur ? " on" : ""}`} onPointerEnter={() => setCur(i)} onFocus={() => setCur(i)} onClick={() => setCur(i)}>
            <span className="sup-no">{pad(i + 1)}</span>
            <span className="sup-ic" aria-hidden="true">
              <SupportIcon name={s.icon} />
            </span>
            <div className="sup-tx">
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </div>
            <a className="sup-go" href={s.href}>
              <span>{t.book_short}</span>
              <Arrow />
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** A "Copy" button beside a phone number or an email */
export function CopyButton({ value, t }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className={`copy${done ? " ok" : ""}`}
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(value).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1600);
        });
      }}
    >
      {done ? t.copied : t.copy}
    </button>
  );
}

/** App Store and Google Play: the app isn't out yet, so a "Coming soon" note */
export function StoreButtons({ t, small }) {
  const [msg, setMsg] = useState(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = (text) => {
    setMsg(null);
    requestAnimationFrame(() => setMsg(text));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), 3600);
  };
  return (
    <>
      <div className={`store-row${small ? " sm" : ""}`}>
        <button className={`store-btn${small ? " sm" : ""}`} type="button" onClick={() => show(t.soon_ios)}>
          <BrandIcon name="apple" />
          <span>
            <small>{t.dl_ios_s}</small>
            <b>App Store</b>
          </span>
        </button>
        <button className={`store-btn${small ? " sm" : ""}`} type="button" onClick={() => show(t.soon_android)}>
          <BrandIcon name="play" />
          <span>
            <small>{t.dl_and_s}</small>
            <b>Google Play</b>
          </span>
        </button>
      </div>
      <div className={`toast${msg ? " show" : ""}`} role="status" aria-live="polite">
        <span className="t-ic" aria-hidden="true">
          <Spark />
        </span>
        <span>
          <b>{t.soon_title}</b> {msg}
        </span>
      </div>
    </>
  );
}
