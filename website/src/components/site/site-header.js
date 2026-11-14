"use client";

import { useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { socialKey } from "@/content/get-content";
import { BrandIcon, Phone } from "./icons";

const SECTIONS = [
  ["top", "nav_home"],
  ["about", "nav_about"],
  ["services", "nav_services"],
  ["products", "nav_products"],
  ["partners", "nav_partners"],
  ["request", "nav_contact"],
];

const reduce = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Scrolls to a section of the home page (the header's offset is in the CSS) */
export function goTo(id) {
  if (id === "top") return window.scrollTo({ top: 0, behavior: reduce() ? "auto" : "smooth" });
  document.getElementById(id)?.scrollIntoView({ behavior: reduce() ? "auto" : "smooth", block: "start" });
}

/**
 * The design's header: the logo, the sections of the home page (on other pages they lead back to it), the phone,
 * the language switch and Book now; a menu on phones; solid once the page scrolls, with a progress line.
 */
export function SiteHeader({ t, phone, social }) {
  const locale = useLocale();
  const pathname = usePathname();
  const home = pathname === "/";
  const other = locale === "ar" ? "en" : "ar";
  const [open, setOpen] = useState(false);
  const [solid, setSolid] = useState(false);
  const [cur, setCur] = useState("top");
  const [progress, setProgress] = useState(0);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    document.body.classList.toggle("menu-open", open);
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open]);
  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const y = window.scrollY;
        const max = document.documentElement.scrollHeight - innerHeight;
        setSolid(y > 12 || !home);
        setProgress(max > 0 ? Math.min(1, y / max) : 0);
        if (home) {
          const mid = innerHeight * 0.42;
          let now = "top";
          for (const [id] of SECTIONS) {
            const el = document.getElementById(id);
            if (el && el.getBoundingClientRect().top <= mid) now = id;
          }
          setCur(now);
        }
        ticking = false;
      });
    };
    onScroll();
    addEventListener("scroll", onScroll, { passive: true });
    return () => removeEventListener("scroll", onScroll);
  }, [home]);

  /** On the home page: scroll; elsewhere: go to the home page's section */
  const sectionLink = (id, label, className) =>
    home ? (
      <a
        key={id}
        href={`#${id}`}
        className={className}
        data-sec={id}
        aria-current={cur === id ? "true" : undefined}
        onClick={(e) => {
          e.preventDefault();
          setOpen(false);
          goTo(id);
        }}
      >
        {label}
      </a>
    ) : (
      <Link key={id} href={id === "top" ? "/" : `/#${id}`} className={className}>
        {label}
      </Link>
    );

  const tel = `tel:${phone.replace(/\s/g, "")}`;
  return (
    <>
      <a className="skip" href="#main">
        {t.skip}
      </a>
      <header className={`hdr${solid || !home ? " solid" : ""}`} id="hdr">
        <div className="wrap hdr-in">
          <Link className="brand" href="/" aria-label={t.home_aria}>
            <span className="logo" role="img" aria-label="Cleany" />
            <span className="brand-sub">{t.tagline}</span>
          </Link>
          <nav className="nav" aria-label="Main">
            {SECTIONS.map(([id, key]) => sectionLink(id, t[key], cur === id && home ? "cur" : undefined))}
          </nav>
          <div className="hdr-act">
            <a className="hdr-phone" href={tel} dir="ltr">
              <Phone />
              {phone.replace(/^\+974\s*/, "")}
            </a>
            <Link className="lang" href={pathname} locale={other} lang={other}>
              {t.lang_other}
            </Link>
            <Link className="btn btn-ink" href="/book">
              {t.book_now}
            </Link>
            <button className="menu-btn" type="button" aria-expanded={open} aria-controls="mnav" aria-label={t.menu} onClick={() => setOpen((o) => !o)}>
              <span />
              <span />
            </button>
          </div>
        </div>
        <div className="prog" style={{ transform: `scaleX(${progress})` }} />
      </header>
      <nav className="mnav" id="mnav" hidden={!open} aria-label="Mobile">
        {SECTIONS.map(([id, key]) => sectionLink(id, t[key], "ml"))}
        <div className="m-foot">
          <Link className="btn btn-ink" href="/book">
            {t.book_now}
          </Link>
          <a className="btn btn-ghost" href={tel} dir="ltr">
            {phone}
          </a>
          <div className="m-soc">
            {social.map((s) => (
              <a key={s.k} href={s.url} target="_blank" rel="noopener me" aria-label={t[socialKey(s.k)] || s.k}>
                <BrandIcon name={s.k} />
              </a>
            ))}
          </div>
        </div>
      </nav>
    </>
  );
}
