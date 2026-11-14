"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Arrow, Spark } from "./icons";

const pad = (x) => String(x).padStart(2, "0");
const slidesOf = (track) => Array.from(track?.querySelectorAll(".sl-item") ?? []);
/** The distance from one slide to the next */
const stepOf = (track) => {
  const s = slidesOf(track);
  return s.length > 1 ? Math.abs(s[1].offsetLeft - s[0].offsetLeft) || 1 : 1;
};

/**
 * The design's service catalogue: an index of chips, a horizontally scrolling row of slides (a photo and the details
 * beside it), a counter, a progress bar and arrows; arrows keys, dragging with a mouse, and clicking a peeking slide.
 * `items`: [{ k, img, w, h, pos, title, text, points, href }]
 */
export function ServiceSlider({ id, label, items, t }) {
  const trackRef = useRef(null);
  const chipsRef = useRef(null);
  const [active, setActive] = useState(0);
  const [edges, setEdges] = useState({ start: true, end: false, p: 0 });
  const drag = useRef(null);
  const dragged = useRef(false);

  const rtl = () => document.documentElement.dir === "rtl";
  const slides = () => slidesOf(trackRef.current);
  const go = useCallback((i) => {
    const track = trackRef.current;
    const s = slidesOf(track);
    if (!track || !s.length) return;
    i = Math.max(0, Math.min(s.length - 1, i));
    const r = track.getBoundingClientRect(),
      cs = getComputedStyle(track);
    const base = rtl() ? r.right - parseFloat(cs.paddingRight) : r.left + parseFloat(cs.paddingLeft);
    const er = s[i].getBoundingClientRect();
    const edge = rtl() ? er.right : er.left;
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.scrollBy({ left: edge - base, behavior: smooth ? "smooth" : "auto" });
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    track.style.scrollPaddingInline = getComputedStyle(track).paddingLeft;
    let raf = 0;
    const update = () => {
      raf = 0;
      if (!track.clientWidth) return;
      const max = track.scrollWidth - track.clientWidth,
        x = Math.abs(track.scrollLeft);
      setEdges({ start: x < 2, end: x > max - 2, p: max > 0 ? x / max : 1 });
      setActive(Math.max(0, Math.min(items.length - 1, Math.round(x / stepOf(track)))));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    track.addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", onScroll, { passive: true });
    update();
    // Dragging with a mouse
    const down = (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0 || e.target.closest("button,a")) return;
      drag.current = { x: e.clientX, s: track.scrollLeft };
      dragged.current = false;
    };
    const move = (e) => {
      if (!drag.current) return;
      const dx = e.clientX - drag.current.x;
      if (!dragged.current && Math.abs(dx) > 6) {
        dragged.current = true;
        track.classList.add("dragging");
      }
      if (dragged.current) track.scrollLeft = drag.current.s - dx;
    };
    const up = () => {
      if (!drag.current) return;
      drag.current = null;
      if (!dragged.current) return;
      go(Math.round(Math.abs(track.scrollLeft) / stepOf(track)));
      setTimeout(() => track.classList.remove("dragging"), 480);
    };
    track.addEventListener("pointerdown", down);
    addEventListener("pointermove", move, { passive: true });
    addEventListener("pointerup", up);
    return () => {
      track.removeEventListener("scroll", onScroll);
      removeEventListener("resize", onScroll);
      track.removeEventListener("pointerdown", down);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
    };
  }, [go, items.length]);

  // Keep the active chip in view in a scrolling chip row
  useEffect(() => {
    const wrap = chipsRef.current;
    if (!wrap || wrap.scrollWidth <= wrap.clientWidth + 2) return;
    const chip = wrap.children[active];
    if (!chip) return;
    const timer = setTimeout(() => {
      const cr = chip.getBoundingClientRect(),
        wr = wrap.getBoundingClientRect();
      wrap.scrollBy({ left: cr.left + cr.width / 2 - (wr.left + wr.width / 2), behavior: "smooth" });
    }, 180);
    return () => clearTimeout(timer);
  }, [active]);

  return (
    <div className="slider rv" id={`slider-${id}`}>
      <div className="sl-index" ref={chipsRef}>
        {items.map((s, i) => (
          <button key={s.k} className={`sl-chip${i === active ? " on" : ""}`} type="button" onClick={() => go(i)}>
            <i>{pad(i + 1)}</i>
            <span>{s.title}</span>
          </button>
        ))}
      </div>
      <div
        className="sl-track"
        ref={trackRef}
        tabIndex={0}
        aria-roledescription="carousel"
        aria-label={label}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          go(active + ((e.key === "ArrowRight") !== rtl() ? 1 : -1));
        }}
        onClickCapture={(e) => {
          if (dragged.current) {
            e.preventDefault();
            e.stopPropagation();
            dragged.current = false;
            return;
          }
          if (e.target.closest("button,a")) return;
          const item = e.target.closest(".sl-item");
          const i = slides().indexOf(item);
          if (item && i !== active) go(i);
        }}
      >
        {items.map((s, i) => (
          <article key={s.k} className={`sl-item${i === active ? " on" : ""}`} id={`svc-${s.k}`} role="group" aria-roledescription="slide" aria-label={`${i + 1} / ${items.length}`}>
            {s.img ? (
              <div className="sl-media">
                {/* eslint-disable-next-line @next/next/no-img-element -- the design's blurred backdrop */}
                <img className="sl-bg" src={`/img/${s.img}-b.webp`} alt="" aria-hidden="true" draggable="false" />
                {/* eslint-disable-next-line @next/next/no-img-element -- photos sized by the design's CSS */}
                <img className="sl-img" src={`/img/${s.img}.webp`} width={s.w} height={s.h} decoding="async" loading="lazy" draggable="false" alt={s.title} style={{ objectPosition: s.pos }} />
              </div>
            ) : (
              <div className="sl-media art">
                <b>{pad(i + 1)}</b>
                <strong>{s.title}</strong>
                <span className="pill">
                  <Spark size={12} />
                  <span>{t.free}</span>
                </span>
              </div>
            )}
            <div className="sl-info">
              <span className="sl-count">
                {pad(i + 1)} / {pad(items.length)}
              </span>
              <h4 className="sl-title">{s.title}</h4>
              <p className="sl-desc">{s.text}</p>
              {s.points.length > 0 && (
                <ul className="points">
                  {s.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
              <a className="btn btn-ink" href={s.href}>
                <span>{t.book}</span>
                <Arrow />
              </a>
            </div>
          </article>
        ))}
        <span className="sl-spacer" aria-hidden="true" />
      </div>
      <div className="sl-ctrl">
        <span className="sl-num">
          <b className="sl-cur">{pad(active + 1)}</b> / <span className="sl-tot">{pad(items.length)}</span>
        </span>
        <span className="sl-bar">
          <i style={{ transform: `scaleX(${Math.max(1 / items.length, edges.p).toFixed(4)})` }} />
        </span>
        <span className="sl-btns">
          <button className="sl-btn sl-prev" type="button" aria-label={t.prev} disabled={edges.start} onClick={() => go(active - 1)}>
            <ArrowLeft />
          </button>
          <button className="sl-btn sl-next" type="button" aria-label={t.next} disabled={edges.end} onClick={() => go(active + 1)}>
            <ArrowRight />
          </button>
        </span>
      </div>
    </div>
  );
}
