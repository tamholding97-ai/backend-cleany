import { getTranslations, setRequestLocale } from "next-intl/server";
import { Arrow, Check, Clock, Grid, Mail, Phone, Pin, Spark, Tag, Wallet, WhatsApp } from "@/components/site/icons";
import { CopyButton, StoreButtons, SupportList } from "@/components/site/home-bits";
import { ServiceSlider } from "@/components/site/service-slider";
import { bookHref, getContent, serviceText, textsFor, waLink } from "@/content/get-content";
import { Link } from "@/i18n/navigation";
import { APP_API_URL } from "@/lib/app-api";

// The home page, as the approved design (prototype/website): hero, about, cleaning, maintenance and support services,
// Cleany products, the app, partners, and booking with the contact details. Every "Book" opens /book on its service.

/** The catalogue's categories for "Book online" (the App API; none when it can't be reached: the button still works) */
async function categories(locale) {
  try {
    const res = await fetch(`${APP_API_URL}/api/v1/catalog`, { headers: { "Accept-Language": locale }, next: { revalidate: 600 } });
    const json = await res.json();
    return json?.success ? json.data.categories.map((c) => ({ key: c.key, name: c.name, pricing: c.pricing })) : [];
  } catch {
    return [];
  }
}

export default async function HomePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [content, s, cats] = await Promise.all([getContent(), getTranslations({ locale, namespace: "site" }), categories(locale)]);
  const t = textsFor(content, locale);
  const items = (group) =>
    content.services[group].map((x) => {
      const tx = serviceText(x, locale);
      return { k: x.k, img: x.img, w: x.w, h: x.h, pos: x.pos, icon: x.icon, title: tx.title, text: tx.text, points: tx.points ?? [], href: bookHref(locale, x.book) };
    });
  const cleaning = items("c");
  const maintenance = items("m");
  const support = items("a");
  const ticker = [...cleaning, ...maintenance].map((x) => x.title);
  const sliderTexts = { book: t.book, free: t.free, prev: t.prev, next: t.next };
  const tel = `tel:${content.contact.phone.replace(/\s/g, "")}`;

  return (
    <>
      {/* HERO */}
      <section className="hero" id="top">
        <div className="wrap hero-grid">
          <div className="hero-copy">
            <p className="eyebrow ld" style={{ "--i": 0 }}>
              {t.hero_eyebrow}
            </p>
            <h1 className="h1">
              <span className="ld l1" style={{ "--i": 1 }}>
                {t.hero_l1}
              </span>
              <span className="ld l2" style={{ "--i": 2 }}>
                <span>{t.hero_l2}</span>
              </span>
            </h1>
            <p className="lead ld" style={{ "--i": 3 }}>
              {t.hero_lead}
            </p>
            <ul className="checks ld" style={{ "--i": 4 }}>
              {[t.chk1, t.chk2, t.chk3].map((c) => (
                <li key={c}>
                  <Check />
                  <span>{c}</span>
                </li>
              ))}
            </ul>
            <div className="cta ld" style={{ "--i": 5 }}>
              <Link className="btn btn-ink" href="/book">
                <span>{t.cta_request}</span>
                <Arrow />
              </Link>
              <a className="btn btn-ghost" href="#services">
                {t.cta_view}
              </a>
            </div>
            <a className="cue ld" style={{ "--i": 6 }} href="#about">
              <span className="cue-line" aria-hidden="true" />
              <span>{t.cue}</span>
            </a>
          </div>
          <div className="hero-phone ld" style={{ "--i": 4 }}>
            <div className="phone-wrap">
              <div className="phone float">
                <span className="phone-btns" aria-hidden="true" />
                <div className="phone-screen">
                  {/* eslint-disable-next-line @next/next/no-img-element -- sized by the design's CSS */}
                  <img src="/img/app-screen.webp" width="720" height="1565" alt={t.app_alt} />
                </div>
              </div>
              <div className="badge">
                <b dir="ltr">7/7</b>
                <span>{t.badge}</span>
              </div>
            </div>
            <StoreButtons t={t} small />
          </div>
        </div>
        <figure className="hero-visual" id="heroVis">
          <div className="hv-in">
            {/* eslint-disable-next-line @next/next/no-img-element -- the hero photo, sized by the design's CSS */}
            <img src="/img/hero-facade.webp" width="896" height="1195" alt={t.hero_alt} fetchPriority="high" />
          </div>
          <figcaption className="figcap">{t.hero_cap}</figcaption>
        </figure>
      </section>

      <div className="ticker" aria-hidden="true">
        <div className="ticker-track">
          {[...ticker, ...ticker].map((name, i) => (
            <span key={i}>
              {name}
              <Spark />
            </span>
          ))}
        </div>
      </div>

      {/* ABOUT */}
      <section className="about" id="about">
        <div className="wrap">
          <div className="about-grid">
            <div className="rv">
              <p className="eyebrow">{t.about_eyebrow}</p>
              <h2 className="h2">{t.about_title}</h2>
            </div>
            <p className="about-body rv">{t.about_body}</p>
          </div>
          <div className="about-media">
            <div className="ph rv-img">
              {/* eslint-disable-next-line @next/next/no-img-element -- sized by the design's CSS */}
              <img src="/img/about-living.webp" width="1300" height="810" alt={t.about_alt} loading="lazy" />
            </div>
            <div className="stats rv-stag" id="stats">
              {[
                [cleaning.length, t.st1],
                [support.length, t.st2],
                [maintenance.length, t.st3],
              ].map(([n, label]) => (
                <div className="stat" key={label}>
                  <div className="stat-n" data-n={n}>
                    {n}
                  </div>
                  <div className="stat-l">{label}</div>
                </div>
              ))}
              <div className="stat">
                <div className="stat-n" dir="ltr">
                  <span data-n="7">7</span>
                  <small>/7</small>
                </div>
                <div className="stat-l">{t.st4}</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* CLEANING */}
      <section className="svc-sec" id="services">
        <div className="wrap">
          <SectionHead no="01" eyebrow={t.svc_eyebrow} title={t.tab_c} intro={t.c_intro} count={cleaning.length} countLabel={t.st1} scope={t.c_scope} />
          <div className="catalog">
            <ServiceSlider id="c" label={t.tab_c} items={cleaning} t={sliderTexts} />
          </div>
        </div>
      </section>

      {/* MAINTENANCE */}
      <section className="svc-sec" id="maintenance">
        <div className="wrap">
          <SectionHead no="02" eyebrow={t.m_eyebrow} title={t.tab_m} intro={t.m_intro} count={maintenance.length} countLabel={t.st3} scope={t.m_scope} />
          <div className="catalog">
            <ServiceSlider id="m" label={t.tab_m} items={maintenance} t={sliderTexts} />
          </div>
        </div>
      </section>

      {/* SUPPORT */}
      <section className="svc-sec support" id="support">
        <div className="sup-band">
          <div className="wrap">
            <SectionHead no="03" eyebrow={t.extra_eyebrow} title={t.extra_title} intro={t.extra_intro} count={support.length} countLabel={t.st2} scope={t.a_scope} />
            <SupportList items={support} t={{ book_short: t.book_short }} />
          </div>
        </div>
      </section>

      {/* PRODUCTS */}
      <section className="products" id="products">
        <div className="wrap prod-grid">
          <div className="prod-copy rv">
            <p className="eyebrow">{t.prod_eyebrow}</p>
            <h2 className="h2" style={{ marginTop: 0 }}>
              {t.prod_title}
            </h2>
            <p>{t.prod_body}</p>
            <ul className="pchips">
              {[t.pr1, t.pr2, t.pr3, t.pr4, t.pr5, t.pr6].map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <a className="btn btn-ink" href={waLink(content.contact.whatsapp, t.wa_prod)} target="_blank" rel="noopener">
              <span>{t.prod_btn}</span>
              <Arrow />
            </a>
          </div>
          <figure className="prod-fig rv-img">
            {/* eslint-disable-next-line @next/next/no-img-element -- sized by the design's CSS */}
            <img src="/img/prod-shelf.webp" width="1137" height="896" alt={t.prod_alt} loading="lazy" />
            <figcaption className="prod-tag">
              <span>{t.concept}</span>&nbsp;·&nbsp;<span>{t.soon}</span>
            </figcaption>
          </figure>
        </div>
      </section>

      {/* APP */}
      <section className="app" id="app">
        <div className="wrap app-grid">
          <div className="app-visual rv">
            <div className="app-glow" aria-hidden="true" />
            <div className="phone app-phone">
              <span className="phone-btns" aria-hidden="true" />
              <div className="phone-screen">
                {/* eslint-disable-next-line @next/next/no-img-element -- sized by the design's CSS */}
                <img src="/img/app-screen.webp" width="720" height="1565" alt={t.app_alt} loading="lazy" />
              </div>
            </div>
            <div className="app-float f1" aria-hidden="true">
              <Tag />
              <span>{t.af1}</span>
            </div>
            <div className="app-float f2" aria-hidden="true">
              <Wallet />
              <span>{t.af3}</span>
            </div>
          </div>
          <div className="app-copy rv">
            <p className="eyebrow">{t.app_eyebrow}</p>
            <h2 className="h2" style={{ marginTop: 0 }}>
              {t.app_title}
            </h2>
            <p className="muted">{t.app_body}</p>
            <ul className="app-feats">
              {[
                [<Tag key="1" />, t.af1],
                [<Grid key="2" />, t.af2],
                [<Wallet key="3" />, t.af3],
              ].map(([icon, label]) => (
                <li key={label}>
                  <span className="fi">{icon}</span>
                  <span>{label}</span>
                </li>
              ))}
            </ul>
            <StoreButtons t={t} />
            <p className="app-note">{t.app_note}</p>
          </div>
        </div>
      </section>

      {/* PARTNERS */}
      <section className="partners" id="partners">
        <div className="wrap">
          <div className="part-head rv">
            <div>
              <p className="eyebrow">{t.part_eyebrow}</p>
              <h2 className="h2">{t.part_title}</h2>
            </div>
            <p>{t.part_note}</p>
          </div>
        </div>
        <div className="pm rv">
          <div className="pm-track">
            {[false, true].map((dup) =>
              content.partners.map((p) => (
                <div className="pm-tile" key={`${dup}-${p.name}`} aria-hidden={dup || undefined}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- partner logos */}
                  <img src={p.img} alt={dup ? "" : p.name} draggable="false" loading="lazy" />
                </div>
              )),
            )}
          </div>
        </div>
      </section>

      {/* BOOK AND CONTACT */}
      <section className="request" id="request">
        <div className="wrap req-grid">
          <div className="req-info rv">
            <p className="eyebrow">{t.req_eyebrow}</p>
            <h2 className="h2" style={{ marginTop: 0 }}>
              {t.req_title}
            </h2>
            <p className="muted">{s("req_body")}</p>
            <ul className="clist">
              <li className="crow">
                <span className="cic">
                  <Phone />
                </span>
                <span>
                  <span className="clab">{t.c_phone}</span>
                  <a className="cval" href={tel} dir="ltr">
                    {content.contact.phone}
                  </a>
                </span>
                <CopyButton value={content.contact.phone} t={t} />
              </li>
              <li className="crow">
                <span className="cic">
                  <Mail />
                </span>
                <span>
                  <span className="clab">{t.c_email}</span>
                  <a className="cval" href={`mailto:${content.contact.email}`} dir="ltr">
                    {content.contact.email}
                  </a>
                </span>
                <CopyButton value={content.contact.email} t={t} />
              </li>
              <li className="crow">
                <span className="cic">
                  <Pin />
                </span>
                <span>
                  <span className="clab">{t.c_addr}</span>
                  <span className="cval">{t.address}</span>
                </span>
                <span />
              </li>
              <li className="crow">
                <span className="cic">
                  <Clock />
                </span>
                <span>
                  <span className="clab">{t.c_hours}</span>
                  <span className="cval">{t.hours}</span>
                </span>
                <span />
              </li>
            </ul>
          </div>

          <div className="req-form rv book-card">
            <p className="form-title">{s("book_title")}</p>
            <p className="muted">{s("book_text")}</p>
            {cats.length > 0 && (
              <ul className="book-cats">
                {cats.map((c) => (
                  <li key={c.key}>
                    <a href={bookHref(locale, c.key)}>
                      <span>{c.name}</span>
                      <Arrow />
                    </a>
                  </li>
                ))}
              </ul>
            )}
            <Link className="btn btn-ink send" href="/book">
              <span>{s("book_btn")}</span>
              <Arrow />
            </Link>
            <a className="btn btn-wa send" href={waLink(content.contact.whatsapp, t.wa_hello)} target="_blank" rel="noopener">
              <WhatsApp />
              <span>{s("book_or")}</span>
            </a>
          </div>
        </div>
      </section>
    </>
  );
}

function SectionHead({ no, eyebrow, title, intro, count, countLabel, scope }) {
  return (
    <div className="sec-head rv">
      <div className="sec-title">
        <span className="sec-no" aria-hidden="true">
          {no}
        </span>
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h2 className="h2">{title}</h2>
        </div>
      </div>
      <div className="sec-side">
        <p>{intro}</p>
        <div className="sec-meta">
          <b>{String(count).padStart(2, "0")}</b>
          <span>{countLabel}</span>
          <i />
          <span>{scope}</span>
        </div>
      </div>
    </div>
  );
}
