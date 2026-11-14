"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { countView, noteCampaign } from "@/lib/track";

// Cookies: the website itself needs none. The TikTok Pixel (ads on TikTok: which visitors came from them and what
// they did here) sets cookies, so it loads only after the visitor presses Accept; the choice is remembered on this
// device and can be changed from the footer ("Cookie settings"). Page views are counted for every visitor without
// cookies (lib/track.js).

const PIXEL_ID = "DBQSSP3C77U2EVIR1RD0";
const CHOICE = "cleany-cookies";
export const OPEN_CONSENT = "cleany:cookie-settings";

const readChoice = () => {
  try {
    return localStorage.getItem(CHOICE);
  } catch {
    return null;
  }
};

/** TikTok's own loader (analytics.tiktok.com), then the first page view */
function loadPixel() {
  if (window.ttq || process.env.NEXT_PUBLIC_TIKTOK_PIXEL === "off") return;
  !(function (w, d, t) {
    w.TiktokAnalyticsObject = t;
    var ttq = (w[t] = w[t] || []);
    (ttq.methods = ["page", "track", "identify", "instances", "debug", "on", "off", "once", "ready", "alias", "group", "enableCookie", "disableCookie", "holdConsent", "revokeConsent", "grantConsent"]),
      (ttq.setAndDefer = function (t, e) {
        t[e] = function () {
          t.push([e].concat(Array.prototype.slice.call(arguments, 0)));
        };
      });
    for (var i = 0; i < ttq.methods.length; i++) ttq.setAndDefer(ttq, ttq.methods[i]);
    (ttq.instance = function (t) {
      for (var e = ttq._i[t] || [], n = 0; n < ttq.methods.length; n++) ttq.setAndDefer(e, ttq.methods[n]);
      return e;
    }),
      (ttq.load = function (e, n) {
        var r = "https://analytics.tiktok.com/i18n/pixel/events.js",
          o = n && n.partner;
        (ttq._i = ttq._i || {}), (ttq._i[e] = []), (ttq._i[e]._u = r), (ttq._t = ttq._t || {}), (ttq._t[e] = +new Date()), (ttq._o = ttq._o || {}), (ttq._o[e] = n || {});
        n = d.createElement("script");
        (n.type = "text/javascript"), (n.async = !0), (n.src = r + "?sdkid=" + e + "&lib=" + t);
        e = d.getElementsByTagName("script")[0];
        e.parentNode.insertBefore(n, e);
      });
    ttq.load(PIXEL_ID);
    ttq.page();
  })(window, document, "ttq");
}

/** Counts each page (no cookies), and loads the pixel when the visitor accepted; the banner until they choose */
export function Consent() {
  const t = useTranslations("consent");
  const pathname = usePathname();
  const [show, setShow] = useState(false);
  const first = useRef(true);

  useEffect(() => {
    noteCampaign();
    countView(first.current);
    if (!first.current && window.ttq) window.ttq.page();
    first.current = false;
  }, [pathname]);

  useEffect(() => {
    const choice = readChoice();
    if (choice === "yes") loadPixel();
    else if (!choice) setShow(true);
    const open = () => setShow(true);
    addEventListener(OPEN_CONSENT, open);
    return () => removeEventListener(OPEN_CONSENT, open);
  }, []);

  const choose = (yes) => {
    try {
      localStorage.setItem(CHOICE, yes ? "yes" : "no");
    } catch {}
    setShow(false);
    if (yes) loadPixel();
    // Turning it off: a fresh page drops the pixel that already loaded
    else if (window.ttq) location.reload();
  };

  if (!show) return null;
  return (
    <div className="consent" role="dialog" aria-live="polite" aria-label={t("title")}>
      <p>
        <b>{t("title")}</b> {t("text")}{" "}
        <Link href="/privacy">{t("more")}</Link>
      </p>
      <div className="consent-btns">
        <button type="button" className="btn btn-ghost" onClick={() => choose(false)}>
          {t("decline")}
        </button>
        <button type="button" className="btn btn-ink" onClick={() => choose(true)}>
          {t("accept")}
        </button>
      </div>
    </div>
  );
}

/** The footer's "Cookie settings": the banner again */
export function CookieSettingsLink({ label }) {
  return (
    <button type="button" className="link-btn foot-link" onClick={() => dispatchEvent(new Event(OPEN_CONSENT))}>
      {label}
    </button>
  );
}
