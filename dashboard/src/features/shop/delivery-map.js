"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

// A shop order's map (25 November 2026): its branch, the customer's pin and, while it's on its way, the driver where
// their phone last was (moved as live positions arrive). Google Maps in the browser, with NEXT_PUBLIC_GOOGLE_MAPS_KEY
// (none: no map, the order shows as before).

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || "";

let loading = null;
/**
 * Google refused the key (an API not switched on, billing, the site not allowed): it calls gm_authFailure and paints its
 * own error box in the map. Every map on the page then hides itself, for the rest of the visit.
 */
let refused = false;
const refusedListeners = new Set();
if (typeof window !== "undefined") {
  window.gm_authFailure = () => {
    refused = true;
    console.error("[maps] Google Maps refused the key: check that the Maps JavaScript API is enabled for it");
    refusedListeners.forEach((fn) => fn());
  };
}

/** Google Maps' script, loaded once per page */
function loadMaps(locale) {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  if (window.google?.maps?.Map) return Promise.resolve(window.google.maps);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const callback = `__cleanyMaps${Date.now()}`;
      window[callback] = () => resolve(window.google.maps);
      const s = document.createElement("script");
      s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(KEY)}&language=${locale}&region=QA&callback=${callback}&loading=async`;
      s.async = true;
      s.onerror = () => {
        loading = null;
        reject(new Error("Google Maps didn't load"));
      };
      document.head.appendChild(s);
    });
  }
  return loading;
}

const pinOf = (p) => (p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)) ? { lat: Number(p.lat), lng: Number(p.lng) } : null);

/** A round marker: the branch (dark), the customer (brand), the driver (green, bigger) */
const dot = (maps, color, scale) => ({ path: maps.SymbolPath.CIRCLE, fillColor: color, fillOpacity: 1, strokeColor: "#ffffff", strokeWeight: 2, scale });

export const mapsReady = Boolean(KEY);

export function DeliveryMap({ branch, address, driver }) {
  const t = useTranslations("shop.live");
  const locale = useLocale();
  const box = useRef(null);
  const map = useRef(null);
  const markers = useRef({});
  const [failed, setFailed] = useState(refused);
  // Hidden as soon as Google refuses the key (its own error box would show otherwise)
  useEffect(() => {
    const hide = () => setFailed(true);
    refusedListeners.add(hide);
    return () => refusedListeners.delete(hide);
  }, []);
  const shop = pinOf(branch?.pin);
  const home = pinOf(address);
  const here = pinOf(driver?.position);
  const hasAny = Boolean(shop || home || here);

  // The map and its fixed pins, once
  useEffect(() => {
    if (!KEY || !hasAny || !box.current) return undefined;
    let alive = true;
    loadMaps(locale)
      .then((maps) => {
        if (!alive || !box.current) return;
        map.current = new maps.Map(box.current, { center: here ?? home ?? shop, zoom: 13, mapTypeControl: false, streetViewControl: false, fullscreenControl: true, clickableIcons: false });
        const bounds = new maps.LatLngBounds();
        if (shop) {
          markers.current.shop = new maps.Marker({ map: map.current, position: shop, title: t("mapShop"), icon: dot(maps, "#1f2933", 7) });
          bounds.extend(shop);
        }
        if (home) {
          markers.current.home = new maps.Marker({ map: map.current, position: home, title: t("mapCustomer"), icon: dot(maps, "#3E7C6B", 8) });
          bounds.extend(home);
        }
        if (here) {
          // The driver where they were when the map opened (moved by the effect below as positions arrive)
          markers.current.driver = new maps.Marker({ map: map.current, position: here, title: t("mapDriver"), icon: dot(maps, "#16a34a", 10), zIndex: 10 });
          bounds.extend(here);
        }
        if ([shop, home, here].filter(Boolean).length > 1) map.current.fitBounds(bounds, 48);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      Object.values(markers.current).forEach((m) => m?.setMap?.(null));
      markers.current = {};
      map.current = null;
    };
    // The fixed pins don't change for an order: drawn once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasAny, locale]);

  // The driver: moved with each position
  useEffect(() => {
    const maps = typeof window !== "undefined" ? window.google?.maps : null;
    if (!maps || !map.current) return;
    if (!here) {
      markers.current.driver?.setMap(null);
      markers.current.driver = null;
      return;
    }
    if (markers.current.driver) markers.current.driver.setPosition(here);
    else markers.current.driver = new maps.Marker({ map: map.current, position: here, title: t("mapDriver"), icon: dot(maps, "#16a34a", 10), zIndex: 10 });
  }, [here?.lat, here?.lng, t]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!KEY || !hasAny || failed) return null;
  return (
    <div>
      <div ref={box} className="border-line h-64 w-full overflow-hidden rounded-xl border" role="img" aria-label={t("mapLabel")} />
      <p className="text-muted mt-1.5 flex flex-wrap gap-x-4 text-[12px]">
        {shop && <span>● {t("mapShop")}</span>}
        {home && <span className="text-brand-strong">● {t("mapCustomer")}</span>}
        {here && <span className="text-success">● {t("mapDriver")}</span>}
      </p>
    </div>
  );
}
