"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { MapPin, Radio, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/cn";

// The shop order's pieces both dashboards show (Cleany's team: Cleany Shop → Shop orders; a partner: Shop orders), Cleany
// Mart step 4: the stage and its timeline (labels from the API in both languages), where the driver is (the live
// service), the delivery photo's place, a failed delivery.

export const STAGE_TONE = {
  new: "warning",
  accepted: "brand",
  ready: "warning",
  driver_assigned: "brand",
  picked_up: "warning",
  on_the_way: "warning",
  arrived: "warning",
  with_team: "warning",
  delivered: "success",
  failed: "danger",
  rejected: "neutral",
  cancelled: "neutral",
};

export function StageBadge({ stage }) {
  const t = useTranslations("shop.stage");
  return (
    <Badge tone={STAGE_TONE[stage] ?? "neutral"} dot>
      {t.has(stage) ? t(stage) : stage}
    </Badge>
  );
}

/** The timeline by stage: done ones filled, the current one ringed */
export function Stages({ stages }) {
  const locale = useLocale();
  const format = useFormatter();
  if (!stages?.length) return null;
  return (
    <ol className="flex flex-wrap items-center gap-x-1 gap-y-2 text-[12px]">
      {stages.map((s, i) => (
        <li key={s.key} className="flex items-center gap-1">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1",
              s.current ? (s.key === "failed" ? "border-danger text-danger" : "border-brand text-brand-strong") : s.done ? "border-line bg-paper text-ink" : "border-line text-muted border-dashed",
            )}
          >
            {(s.label?.[locale] ?? s.label?.en ?? s.key) || s.key}
            {s.at && s.done && (
              <span className="text-muted tabular-nums">{format.dateTime(new Date(s.at), { hour: "2-digit", minute: "2-digit", hour12: false })}</span>
            )}
          </span>
          {i < stages.length - 1 && <span className="text-muted">›</span>}
        </li>
      ))}
    </ol>
  );
}

/** Where its driver is now (from their phone): km and minutes left, a link to the map, how fresh it is */
export function LiveDriver({ live, connected }) {
  const t = useTranslations("shop.live");
  const format = useFormatter();
  if (!live) return null;
  const { lat, lng, at } = live.position;
  return (
    <div className="border-brand/40 bg-brand-soft/40 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border px-3 py-2 text-[13px]">
      <span className="text-brand-strong inline-flex items-center gap-1.5 font-medium">
        <Radio className="size-4" aria-hidden />
        {t("title")}
      </span>
      {live.km !== null && <span className="text-ink">{t("away", { km: format.number(live.km, { maximumFractionDigits: 1 }), min: live.etaMin })}</span>}
      <span className="text-muted">{t("updated", { when: format.relativeTime(new Date(at), new Date()) })}</span>
      <a href={`https://www.google.com/maps?q=${lat},${lng}`} target="_blank" rel="noreferrer" className="text-brand-strong inline-flex items-center gap-1 hover:underline">
        <MapPin className="size-3.5" aria-hidden />
        {t("map")}
      </a>
      {connected !== undefined && <span className="text-muted ms-auto text-[12px]">{connected ? t("connected") : t("offline")}</span>}
    </div>
  );
}

/** Where the delivery photo was taken, against the address's pin */
export function ProofNote({ proof }) {
  const t = useTranslations("shop.live");
  if (!proof) return null;
  return (
    <p className={cn("text-[12px]", proof.distanceM !== null && proof.distanceM > 300 ? "text-danger" : "text-muted")}>
      {proof.distanceM === null ? t("proofNoPin") : t("proof", { m: proof.distanceM })}{" "}
      <a href={`https://www.google.com/maps?q=${proof.lat},${proof.lng}`} target="_blank" rel="noreferrer" className="text-brand-strong hover:underline">
        {t("map")}
      </a>
    </p>
  );
}

/** The last failed delivery: why, the driver's words, how many times; what to do next */
export function FailedNote({ failed, hint = true }) {
  const t = useTranslations("shop.live");
  const locale = useLocale();
  if (!failed) return null;
  return (
    <div className="border-danger/40 bg-danger-soft/40 flex gap-2 rounded-xl border px-3 py-2 text-[13px]">
      <TriangleAlert className="text-danger mt-0.5 size-4 shrink-0" aria-hidden />
      <div>
        <p className="text-ink font-medium">
          {t("failed", { reason: failed.reasonText?.[locale] ?? failed.reasonText?.en ?? failed.reason })}
          {failed.count > 1 && <span className="text-muted font-normal"> · {t("failedCount", { count: failed.count })}</span>}
        </p>
        {failed.note && <p className="text-muted">“{failed.note}”</p>}
        {hint && <p className="text-muted">{t("failedHint")}</p>}
      </div>
    </div>
  );
}

/** A private photo (signed-in download through `load`), shown when loaded; opens full size */
export function PrivatePhoto({ file, label, load }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let alive = true;
    let objectUrl = null;
    load(file.url)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (alive) setSrc(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.url, load]);
  if (!src)
    return (
      <div className="bg-paper grid h-28 place-items-center rounded-xl">
        <Spinner />
      </div>
    );
  return (
    <a href={src} target="_blank" rel="noreferrer" className="border-line block overflow-hidden rounded-xl border">
      {/* eslint-disable-next-line @next/next/no-img-element -- a private photo from an object URL */}
      <img src={src} alt={label} className="h-28 w-full object-cover" />
    </a>
  );
}

/** An event's note in words: a failed delivery's reason ("no_answer: Rang twice") in the dashboard's language */
export function useEventNote() {
  const t = useTranslations("shop.failReasons");
  return (e) => {
    if (e.kind !== "failed" || !e.note) return e.note;
    const [key, ...rest] = e.note.split(": ");
    return t.has(key) ? [t(key), rest.join(": ")].filter(Boolean).join(": ") : e.note;
  };
}

export function Info({ title, children }) {
  return (
    <div className="border-line text-muted flex flex-col gap-0.5 rounded-xl border p-3 text-[13px]">
      <h3 className="text-ink mb-1 text-[12px] font-semibold tracking-wide uppercase">{title}</h3>
      {children}
    </div>
  );
}

/**
 * The live service (Socket.IO), with a ticket from `getTicket` (GET /shop/live of the Dashboard API or the Companies
 * API): an order changed → the queries `keysOf(event)` are refreshed; a driver's position → kept by order id
 * (`positions[id]`, the same shape as an order's `live`). Without the live service (LIVE_OFF, offline) nothing happens:
 * the pages keep asking every minute. Returns { connected, positions }.
 */
export function useLiveOrders(getTicket, keysOf) {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);
  const [positions, setPositions] = useState({});
  const ticket = useRef(getTicket);
  const keys = useRef(keysOf);
  useEffect(() => {
    ticket.current = getTicket;
    keys.current = keysOf;
  });
  useEffect(() => {
    let socket = null;
    let stopped = false;
    (async () => {
      let first;
      try {
        first = await ticket.current();
      } catch {
        return;
      }
      const { io } = await import("socket.io-client");
      if (stopped) return;
      socket = io(first.url, {
        path: first.path,
        transports: ["websocket"],
        // The first connection uses the ticket in hand; each reconnection asks for a new one (they last 2 minutes)
        auth: (cb) => {
          if (first) {
            const t = first;
            first = null;
            cb({ ticket: t.ticket });
          } else
            ticket
              .current()
              .then((t) => cb({ ticket: t.ticket }))
              .catch(() => cb({}));
        },
      });
      socket.on("connect", () => setConnected(true));
      socket.on("disconnect", () => setConnected(false));
      socket.on("order", (m) => {
        for (const key of keys.current(m)) queryClient.invalidateQueries({ queryKey: key });
      });
      socket.on("position", (p) =>
        setPositions((cur) => {
          const next = { ...cur };
          for (const o of p.orders ?? []) next[o.id] = { position: { lat: p.lat, lng: p.lng, heading: p.heading, speedKmh: p.speedKmh, at: p.at }, km: o.km, etaMin: o.etaMin, eta: o.eta };
          return next;
        }),
      );
    })();
    return () => {
      stopped = true;
      socket?.close();
    };
  }, [queryClient]);
  return { connected, positions };
}
