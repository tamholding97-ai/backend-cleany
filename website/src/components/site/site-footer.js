import { Link } from "@/i18n/navigation";
import { socialKey } from "@/content/get-content";
import { CookieSettingsLink } from "./consent";
import { BrandIcon, External } from "./icons";

const LINKS = [
  ["/", "nav_home"],
  ["/#about", "nav_about"],
  ["/#services", "nav_services"],
  ["/#products", "nav_products"],
  ["/#partners", "nav_partners"],
  ["/#request", "nav_contact"],
];

/** The design's dark footer: the brand, quick links, contact details, the official accounts, the language switch */
export function SiteFooter({ t, contact, social, locale, extraLinks, cookieLabel }) {
  const other = locale === "ar" ? "en" : "ar";
  return (
    <footer className="foot" id="contact">
      <div className="wrap">
        <div className="foot-grid">
          <div className="foot-brand">
            <span className="logo foot-logo" role="img" aria-label="Cleany" />
            <p className="tag">{t.tagline}</p>
            <p>{t.foot_text}</p>
            <a className="madeby" href="https://sayndtech.com" target="_blank" rel="noopener" aria-label={t.made_aria}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a small static logo */}
              <img src="/img/sayndtech.webp" width="520" height="184" alt="sayndtech" />
              <span>
                <span>{t.made_by}</span>
                <b>sayndtech</b>
              </span>
            </a>
          </div>
          <div>
            <h4>{t.quick}</h4>
            <ul className="flinks">
              {LINKS.map(([href, key]) => (
                <li key={key}>
                  <Link href={href}>{t[key]}</Link>
                </li>
              ))}
              {extraLinks.map((l) => (
                <li key={l.href}>
                  <Link href={l.href}>{l.label}</Link>
                </li>
              ))}
              <li>
                <CookieSettingsLink label={cookieLabel} />
              </li>
            </ul>
          </div>
          <div>
            <h4>{t.touch}</h4>
            <div className="fcontact">
              <div>
                <span>{t.c_phone}</span>
                <a href={`tel:${contact.phone.replace(/\s/g, "")}`} dir="ltr" style={{ textDecoration: "none" }}>
                  {contact.phone}
                </a>
              </div>
              <div>
                <span>{t.c_email}</span>
                <a href={`mailto:${contact.email}`} dir="ltr" style={{ textDecoration: "none" }}>
                  {contact.email}
                </a>
              </div>
              <div>
                <span>{t.c_addr}</span>
                <span style={{ display: "inline", color: "inherit", fontSize: "inherit" }}>{t.address}</span>
              </div>
              <div>
                <span>{t.c_hours}</span>
                <span style={{ display: "inline", color: "inherit", fontSize: "inherit" }}>{t.hours}</span>
              </div>
            </div>
          </div>
          <div>
            <h4>{t.soc_eyebrow}</h4>
            <p className="soc-note">{t.soc_note}</p>
            <ul className="flinks soc-list">
              {social.map((s) => (
                <li key={s.k}>
                  <a href={s.url} target="_blank" rel="noopener me">
                    <span className="soc-ic" aria-hidden="true">
                      <BrandIcon name={s.k} />
                    </span>
                    <span className="soc-tx">
                      <span className="sn">
                        <span>{t[socialKey(s.k)]}</span>
                        <External />
                      </span>
                      <bdi className="sh">{s.handle}</bdi>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="foot-bottom">
          <span>{t.copyright}</span>
          <Link className="lang" href="/" locale={other} lang={other}>
            {t.lang_other}
          </Link>
        </div>
      </div>
    </footer>
  );
}
