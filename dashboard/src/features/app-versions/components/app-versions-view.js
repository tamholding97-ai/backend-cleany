"use client";

import { useState } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { AlertCircle, AlertTriangle, CheckCircle2, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field } from "@/components/ui/field";
import { controlClass, Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StatusTabs } from "@/components/ui/status-tabs";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { useAppVersions, useSaveAppVersion } from "../hooks/use-app-versions";

const VERSION = /^\d{1,4}(\.\d{1,4}){0,3}$/;
const NAMES = { android: "Android", ios: "iOS" };

/** -1 / 0 / 1 like a sort comparator ("2.10" is after "2.9"; "2.4.1+45" counts as 2.4.1). */
export function compareVersions(a, b) {
  const parts = (v) =>
    v
      .split(/[+-]/)[0]
      .split(".")
      .map((n) => Number.parseInt(n, 10) || 0);
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** Phones (and members) on a version older than `version`; phones that didn't say aren't counted. */
const olderThan = (usage, version) =>
  usage
    .filter((u) => u.version && compareVersions(u.version, version) < 0)
    .reduce((sum, u) => ({ devices: sum.devices + u.devices, members: sum.members + u.members }), {
      devices: 0,
      members: 0,
    });

/**
 * Super Admin -> App versions: per platform, the latest version in the store (older apps may update),
 * the minimum version (older apps must update before they can be used), the store link and a note. The
 * app reads them from GET /app/version within half a minute. Beside each, which versions members'
 * phones run, so a new minimum's effect is clear before saving. Every save is kept below.
 * Two apps: the customer app and the Team app for partner companies, each with its own versions.
 */
export function AppVersionsView() {
  const t = useTranslations("appVersions");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const [app, setApp] = useState("customer");
  const { data, isPending, isError, error, refetch } = useAppVersions(app);

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="mb-5">
        <StatusTabs
          label={t("apps.label")}
          value={app}
          onChange={setApp}
          options={[
            { value: "customer", label: t("apps.customer") },
            { value: "partner", label: t("apps.partner") },
          ]}
        />
      </div>
      {isPending ? (
        <div className="grid h-48 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
        <Panel>
          <StateMessage
            icon={AlertCircle}
            title={t("loadFailed")}
            description={errorMessage(error)}
            action={
              <Button variant="secondary" onClick={() => refetch()}>
                {tc("retry")}
              </Button>
            }
          />
        </Panel>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid gap-5 xl:grid-cols-2">
            {data.platforms.map((p) => (
              // A new key after each save starts the form from what was saved
              <PlatformPanel key={`${app}-${p.platform}-${p.updatedAt}`} app={app} settings={p} />
            ))}
          </div>
          <History items={data.history} app={app} />
        </div>
      )}
    </>
  );
}

function PlatformPanel({ app, settings }) {
  const t = useTranslations("appVersions");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const save = useSaveAppVersion();
  const [confirm, confirmDialog] = useConfirm();
  const s = settings;
  const [v, setV] = useState({
    latestVersion: s.latestVersion ?? "",
    minVersion: s.minVersion ?? "",
    storeUrl: s.storeUrl ?? "",
    messageEn: s.messageEn ?? "",
    messageAr: s.messageAr ?? "",
  });
  const [errors, setErrors] = useState({});
  const set = (key) => (e) => setV((x) => ({ ...x, [key]: e.target.value }));
  const id = (key) => `${s.platform}-${key}`;
  const min = v.minVersion.trim();
  const latest = v.latestVersion.trim();
  const mustUpdate = min && VERSION.test(min) ? olderThan(s.usage, min) : null;
  // "Can update": older than the latest but not below the minimum (those must update)
  const canUpdate =
    latest && VERSION.test(latest)
      ? ((all) => ({
          devices: all.devices - (mustUpdate?.devices ?? 0),
          members: all.members - (mustUpdate?.members ?? 0),
        }))(olderThan(s.usage, latest))
      : null;
  const changed =
    !s.saved ||
    latest !== (s.latestVersion ?? "") ||
    min !== (s.minVersion ?? "") ||
    v.storeUrl.trim() !== (s.storeUrl ?? "") ||
    v.messageEn.trim() !== (s.messageEn ?? "") ||
    v.messageAr.trim() !== (s.messageAr ?? "");

  const check = () => {
    const e = {};
    if (latest && !VERSION.test(latest)) e.latestVersion = t("errors.version");
    if (min && !VERSION.test(min)) e.minVersion = t("errors.version");
    if (!e.latestVersion && !e.minVersion && min && latest && compareVersions(min, latest) > 0)
      e.minVersion = t("errors.minAfterLatest");
    if (v.storeUrl.trim() && !/^https:\/\/\S+$/.test(v.storeUrl.trim()))
      e.storeUrl = t("errors.storeUrl");
    if (v.messageEn.length > 300) e.messageEn = t("errors.message");
    if (v.messageAr.length > 300) e.messageAr = t("errors.message");
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const onSave = async (e) => {
    e.preventDefault();
    if (!check()) return;
    // A new or higher minimum stops older apps: say how many before saving
    const raisingMin = min && min !== (s.minVersion ?? "");
    const ok = await confirm({
      title: t("confirm.title", { platform: `${t(`apps.${app}`)} · ${NAMES[s.platform]}` }),
      description: raisingMin
        ? mustUpdate?.devices
          ? t(app === "partner" ? "confirm.blocksTeam" : "confirm.blocks", {
              version: min,
              devices: mustUpdate.devices,
              members: mustUpdate.members,
            })
          : t("confirm.blocksNone", { version: min })
        : t("confirm.plain"),
      confirmLabel: t("save"),
    });
    if (!ok) return;
    save.mutate(
      {
        app,
        platform: s.platform,
        latestVersion: latest || null,
        minVersion: min || null,
        storeUrl: v.storeUrl.trim() || null,
        messageEn: v.messageEn.trim() || null,
        messageAr: v.messageAr.trim() || null,
      },
      {
        onSuccess: () =>
          toast.success(t("saved", { platform: `${t(`apps.${app}`)} · ${NAMES[s.platform]}` })),
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  };

  const textarea = cn(controlClass, "h-auto min-h-16 py-2");
  return (
    <Panel className="flex flex-col">
      <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <h2 className="text-ink flex items-center gap-2 text-[16px] font-semibold">
          <Smartphone className="text-brand size-5" aria-hidden />
          {NAMES[s.platform]}
        </h2>
        {s.saved ? (
          <span className="text-muted text-[12.5px]">
            {t("savedBy", {
              name: s.updatedBy ?? "—",
              when: format.dateTime(new Date(s.updatedAt), {
                dateStyle: "medium",
                timeStyle: "short",
              }),
            })}
          </span>
        ) : (
          <Badge tone="warning">{t("notSaved")}</Badge>
        )}
      </div>

      <form onSubmit={onSave} noValidate className="flex flex-1 flex-col gap-4 p-5">
        {!s.saved && (
          <p className="text-muted text-[13px]">
            {t(app === "partner" ? "notSavedHintTeam" : "notSavedHint")}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t("fields.latest")}
            htmlFor={id("latest")}
            error={errors.latestVersion}
            hint={t("hints.latest")}
          >
            <Input
              id={id("latest")}
              dir="ltr"
              inputMode="decimal"
              placeholder="2.5.0"
              value={v.latestVersion}
              onChange={set("latestVersion")}
              aria-invalid={!!errors.latestVersion}
            />
          </Field>
          <Field
            label={t("fields.min")}
            htmlFor={id("min")}
            error={errors.minVersion}
            hint={t("hints.min")}
          >
            <Input
              id={id("min")}
              dir="ltr"
              inputMode="decimal"
              placeholder="2.0.0"
              value={v.minVersion}
              onChange={set("minVersion")}
              aria-invalid={!!errors.minVersion}
            />
          </Field>
        </div>

        {/* What these numbers mean for members' phones right now */}
        {(mustUpdate || canUpdate) && (
          <div className="flex flex-col gap-1.5 text-[13px]">
            {mustUpdate && (
              <p
                className={cn(
                  "flex items-start gap-2",
                  mustUpdate.devices ? "text-danger" : "text-success",
                )}
              >
                {mustUpdate.devices ? (
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                ) : (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
                )}
                {mustUpdate.devices
                  ? t(app === "partner" ? "impact.mustUpdateTeam" : "impact.mustUpdate", {
                      version: min,
                      devices: mustUpdate.devices,
                      members: mustUpdate.members,
                    })
                  : t("impact.noneOlder", { version: min })}
              </p>
            )}
            {canUpdate && canUpdate.devices > 0 && (
              <p className="text-muted flex items-start gap-2">
                <Smartphone className="mt-0.5 size-4 shrink-0" aria-hidden />
                {t("impact.canUpdate", { version: latest, devices: canUpdate.devices })}
              </p>
            )}
          </div>
        )}

        <Field
          label={t("fields.storeUrl")}
          htmlFor={id("store")}
          error={errors.storeUrl}
          hint={t(`hints.store.${s.platform}`)}
        >
          <Input
            id={id("store")}
            dir="ltr"
            type="url"
            placeholder={
              s.platform === "ios"
                ? "https://apps.apple.com/app/id…"
                : "https://play.google.com/store/apps/details?id=…"
            }
            value={v.storeUrl}
            onChange={set("storeUrl")}
            aria-invalid={!!errors.storeUrl}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t("fields.messageEn")}
            htmlFor={id("msg-en")}
            error={errors.messageEn}
            hint={t("hints.message")}
          >
            <textarea
              id={id("msg-en")}
              dir="ltr"
              rows={2}
              maxLength={300}
              className={textarea}
              placeholder="Faster offers and a new map view."
              value={v.messageEn}
              onChange={set("messageEn")}
            />
          </Field>
          <Field label={t("fields.messageAr")} htmlFor={id("msg-ar")} error={errors.messageAr}>
            <textarea
              id={id("msg-ar")}
              dir="rtl"
              lang="ar"
              rows={2}
              maxLength={300}
              className={textarea}
              value={v.messageAr}
              onChange={set("messageAr")}
            />
          </Field>
        </div>

        <Usage
          app={app}
          usage={s.usage}
          min={mustUpdate ? min : null}
          latest={canUpdate ? latest : null}
        />

        <div className="mt-auto flex justify-end">
          <Button type="submit" disabled={save.isPending || !changed}>
            {save.isPending && <Spinner />}
            {t("save")}
          </Button>
        </div>
      </form>
      {confirmDialog}
    </Panel>
  );
}

/** Which app versions members' phones ran in the last 90 days, newest first, and what each must do. */
function Usage({ app, usage, min, latest }) {
  const t = useTranslations("appVersions");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const state = (version) => {
    if (!version) return null;
    if (min && compareVersions(version, min) < 0) return ["danger", t("states.mustUpdate")];
    if (latest && compareVersions(version, latest) < 0) return ["warning", t("states.canUpdate")];
    return ["success", t("states.upToDate")];
  };
  return (
    <div>
      <h3 className="text-ink mb-2 text-sm font-semibold">{t("usage.title")}</h3>
      {usage.length === 0 ? (
        <p className="text-muted text-[13px]">{t("usage.empty")}</p>
      ) : (
        <div className="border-line overflow-hidden rounded-xl border">
          <Table dense>
            <thead>
              <tr>
                <Th>{t("usage.version")}</Th>
                <Th>{t("usage.devices")}</Th>
                <Th>{t(app === "partner" ? "usage.logins" : "usage.members")}</Th>
                <Th>{t("usage.lastSeen")}</Th>
                <Th>{t("usage.state")}</Th>
              </tr>
            </thead>
            <tbody>
              {usage.map((u) => {
                const s = state(u.version);
                return (
                  <tr key={u.version ?? "unknown"}>
                    <Td className="font-mono text-[13px]" dir="ltr">
                      {u.version ?? (
                        <span className="text-muted font-sans">{t("usage.unknown")}</span>
                      )}
                    </Td>
                    <Td className="tabular-nums">{format.number(u.devices)}</Td>
                    <Td className="tabular-nums">{format.number(u.members)}</Td>
                    <Td className="text-[13px] whitespace-nowrap">
                      {format.relativeTime(new Date(u.lastSeen), now)}
                    </Td>
                    <Td>
                      {s ? (
                        <Badge tone={s[0]}>{s[1]}</Badge>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </div>
      )}
    </div>
  );
}

/** Every save, newest first: who set what. */
function History({ items, app }) {
  const t = useTranslations("appVersions");
  const format = useFormatter();
  return (
    <Panel>
      <div className="border-line border-b px-5 py-4">
        <h2 className="text-ink text-[16px] font-semibold">
          {t("history.title")} · {t(`apps.${app}`)}
        </h2>
      </div>
      {items.length === 0 ? (
        <p className="text-muted px-5 py-6 text-[13px]">{t("history.empty")}</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{t("history.when")}</Th>
              <Th>{t("history.platform")}</Th>
              <Th>{t("fields.latest")}</Th>
              <Th>{t("fields.min")}</Th>
              <Th>{t("history.by")}</Th>
            </tr>
          </thead>
          <tbody>
            {items.map((h) => (
              <tr key={h.id}>
                <Td className="text-[13px] whitespace-nowrap">
                  {format.dateTime(new Date(h.changedAt), {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </Td>
                <Td>{NAMES[h.platform]}</Td>
                <Td className="font-mono text-[13px]" dir="ltr">
                  {h.latestVersion ?? "—"}
                </Td>
                <Td className="font-mono text-[13px]" dir="ltr">
                  {h.minVersion ?? "—"}
                </Td>
                <Td className="text-[13px]">{h.changedBy ?? "—"}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Panel>
  );
}
