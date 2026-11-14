"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ArrowDown, ArrowUp, ExternalLink, History, ImagePlus, RotateCcw, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, controlClass } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Switch } from "@/components/ui/switch";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { websiteUrl } from "@/lib/website";
import { attachmentsService } from "@/services/attachments.service";
import { websiteService } from "@/services/app-content.service";

// Website -> Website content: cleany.qa's texts (English and Arabic), the services' titles and descriptions, the contact
// details, the social links and the partner logos. Edits are a draft (Save draft); Publish puts the draft on the website
// (within a minute). A text left as the design's follows the design; "Back to the design's" undoes a change.

const NETWORKS = ["instagram", "facebook", "snapchat", "tiktok", "youtube"];
const MAX_PARTNERS = 30;
const LOCALES = ["en", "ar"];
const imgSrc = (img) => (img?.startsWith("/") ? websiteUrl(img) : img);

function TextBox({ id, value, fallback, onChange, dir, label }) {
  const long = (value || fallback || "").length > 70;
  return (
    <textarea
      id={id}
      aria-label={label}
      rows={long ? 3 : 1}
      maxLength={2000}
      dir={dir}
      className={cn(controlClass, "h-auto min-h-10 py-2 leading-snug")}
      value={value}
      placeholder={fallback}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function WebsiteContentView() {
  const t = useTranslations("websiteContent");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [confirm, confirmDialog] = useConfirm();
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: ["website-content"], queryFn: websiteService.get });
  const [draft, setDraft] = useState(null);
  const [tab, setTab] = useState("texts");
  const [section, setSection] = useState("hero");
  const [q, setQ] = useState("");
  const [changedOnly, setChangedOnly] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [note, setNote] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);

  useEffect(() => {
    if (data && draft === null) setDraft(data.draft);
  }, [data, draft]);

  const take = (fresh, message) => {
    queryClient.setQueryData(["website-content"], fresh);
    queryClient.invalidateQueries({ queryKey: ["website-history"] });
    setDraft(fresh.draft);
    if (message) toast.success(message);
  };
  const onError = (err) => toast.error(errorMessage(err));
  const save = useMutation({ mutationFn: () => websiteService.save(draft), onSuccess: (fresh) => take(fresh, t("saved")), onError });
  const publish = useMutation({
    mutationFn: async () => {
      if (dirty) await websiteService.save(draft);
      return websiteService.publish(note.trim());
    },
    onSuccess: (fresh) => {
      take(fresh, t("published"));
      setPublishing(false);
      setNote("");
    },
    onError,
  });
  const discard = useMutation({ mutationFn: websiteService.discard, onSuccess: (fresh) => take(fresh, t("discarded")), onError });

  const dirty = data && draft ? JSON.stringify(draft) !== JSON.stringify(data.draft) : false;

  // Leaving with unsaved edits
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  useEffect(() => {
    const warn = (e) => {
      if (dirtyRef.current) e.preventDefault();
    };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, []);

  if (isPending || (!isError && draft === null))
    return (
      <>
        <PageHeader title={t("title")} description={t("description")} />
        <div className="grid h-64 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      </>
    );
  if (isError)
    return (
      <>
        <PageHeader title={t("title")} description={t("description")} />
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
      </>
    );

  const d = data.defaults;
  const when = (iso) => format.dateTime(new Date(iso), { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  const unpublished = dirty || data.unpublished;

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <>
            <Button variant="ghost" onClick={() => setHistoryOpen(true)}>
              <History className="size-4" aria-hidden />
              {t("history")}
            </Button>
            <a className="text-brand inline-flex items-center gap-1.5 text-sm font-semibold hover:underline" href={websiteUrl("/en")} target="_blank" rel="noopener">
              {t("open")}
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          </>
        }
      />

      <Panel className="mb-4 flex flex-wrap items-center gap-3 px-5 py-3">
        {unpublished ? <Badge tone="warning" dot>{t("unpublished")}</Badge> : <Badge tone="success" dot>{t("live")}</Badge>}
        <p className="text-muted text-[13px]">
          {data.published ? t("lastPublished", { when: when(data.published.publishedAt), who: data.published.publishedBy ?? "none" }) : t("neverPublished")}
          {" · "}
          {t("changesFromDesign", { count: data.draftChanges })}
        </p>
        <div className="ms-auto flex flex-wrap gap-2">
          <Button
            variant="ghost"
            disabled={!data.unpublished || dirty || discard.isPending}
            onClick={async () => {
              if (await confirm({ title: t("discardTitle"), description: t("discardText"), confirmLabel: t("discard") })) discard.mutate();
            }}
          >
            {t("discard")}
          </Button>
          <Button variant="secondary" disabled={dirty === false || publish.isPending} onClick={() => setDraft(data.draft)}>
            {t("undoEdits")}
          </Button>
          <Button variant="secondary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
            {t("saveDraft")}
          </Button>
          <Button disabled={!unpublished || save.isPending} onClick={() => setPublishing(true)}>
            {t("publish")}
          </Button>
        </div>
      </Panel>

      <div className="mb-4">
        <StatusTabs
          label={t("parts")}
          value={tab}
          onChange={setTab}
          options={["texts", "services", "contact", "partners"].map((v) => ({ value: v, label: t(`tab.${v}`) }))}
        />
      </div>

      {tab === "texts" && (
        <TextsTab {...{ t, d, draft, setDraft, section, setSection, q, setQ, changedOnly, setChangedOnly }} />
      )}
      {tab === "services" && <ServicesTab {...{ t, d, draft, setDraft }} />}
      {tab === "contact" && <ContactTab {...{ t, d, draft, setDraft }} />}
      {tab === "partners" && <PartnersTab {...{ t, d, draft, setDraft, errorMessage }} />}

      <Dialog open={publishing} onClose={() => setPublishing(false)} title={t("publishTitle")} description={t("publishText")} closeLabel={tc("cancel")}>
        <Field label={t("note")} htmlFor="wc-note" hint={t("noteHint")}>
          <Input id="wc-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setPublishing(false)}>
            {tc("cancel")}
          </Button>
          <Button loading={publish.isPending} onClick={() => publish.mutate()}>
            {t("publish")}
          </Button>
        </div>
      </Dialog>
      {historyOpen && <HistoryDialog {...{ t, when, onClose: () => setHistoryOpen(false), dirty, confirm, onRestored: (fresh) => take(fresh, t("restored")), onError }} />}
      {confirmDialog}
    </>
  );
}

// ---------------------------------------------------------------- texts

function TextsTab({ t, d, draft, setDraft, section, setSection, q, setQ, changedOnly, setChangedOnly }) {
  const own = (l, key) => draft.texts[l][key];
  const changed = (key) => own("en", key) !== undefined || own("ar", key) !== undefined;
  const counts = useMemo(() => {
    const n = {};
    for (const x of d.texts) if (draft.texts.en[x.key] !== undefined || draft.texts.ar[x.key] !== undefined) n[x.section] = (n[x.section] ?? 0) + 1;
    return n;
  }, [d.texts, draft.texts]);
  const needle = q.trim().toLowerCase();
  const rows = d.texts.filter((x) => {
    if (needle) {
      const hay = [x.key, x.en, x.ar, own("en", x.key), own("ar", x.key)].join(" ").toLowerCase();
      if (!hay.includes(needle)) return false;
    } else if (x.section !== section) return false;
    return !changedOnly || changed(x.key);
  });
  const set = (l, key, value) =>
    setDraft((dr) => {
      const texts = { ...dr.texts, [l]: { ...dr.texts[l] } };
      const design = d.texts.find((x) => x.key === key)?.[l] ?? "";
      if (value === design || value === "") delete texts[l][key];
      else texts[l][key] = value;
      return { ...dr, texts };
    });
  const reset = (key) =>
    setDraft((dr) => {
      const en = { ...dr.texts.en };
      const ar = { ...dr.texts.ar };
      delete en[key];
      delete ar[key];
      return { ...dr, texts: { en, ar } };
    });

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
      <Panel className="p-2">
        <nav aria-label={t("sections")} className="flex flex-col gap-0.5">
          {d.sections.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setSection(s);
                setQ("");
              }}
              className={cn(
                "flex items-center justify-between rounded-lg px-3 py-2 text-start text-[13.5px] font-medium",
                !needle && section === s ? "bg-brand-soft text-brand-strong" : "text-ink hover:bg-paper",
              )}
            >
              <span>{t(`section.${s}`)}</span>
              {counts[s] ? <Badge tone="warning">{counts[s]}</Badge> : null}
            </button>
          ))}
        </nav>
      </Panel>
      <Panel>
        <div className="border-line flex flex-wrap items-center gap-3 border-b px-5 py-3">
          <div className="relative min-w-56 flex-1">
            <Search className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
            <Input className="ps-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("searchTexts")} aria-label={t("searchTexts")} />
          </div>
          <span className="text-ink flex items-center gap-2 text-[13px]">
            <Switch checked={changedOnly} onChange={setChangedOnly} label={t("changedOnly")} />
            {t("changedOnly")}
          </span>
        </div>
        {rows.length === 0 ? (
          <p className="text-muted px-5 py-6 text-[13px]">{t("noTexts")}</p>
        ) : (
          <ul className="divide-line divide-y">
            {rows.map((x) => (
              <li key={x.key} className="px-5 py-4">
                <div className="mb-2 flex items-center gap-2">
                  <code className="text-muted text-[11.5px]">{x.key}</code>
                  {needle && <span className="text-muted text-[11.5px]">· {t(`section.${x.section}`)}</span>}
                  {changed(x.key) && (
                    <>
                      <Badge tone="warning">{t("changed")}</Badge>
                      <button type="button" className="text-brand ms-auto inline-flex items-center gap-1 text-[12px] font-semibold hover:underline" onClick={() => reset(x.key)}>
                        <RotateCcw className="size-3.5" aria-hidden />
                        {t("backToDesign")}
                      </button>
                    </>
                  )}
                </div>
                <div className="grid gap-2 md:grid-cols-2">
                  {LOCALES.map((l) => (
                    <TextBox
                      key={l}
                      id={`wt-${x.key}-${l}`}
                      label={`${x.key} (${t(`lang.${l}`)})`}
                      dir={l === "ar" ? "rtl" : "ltr"}
                      value={own(l, x.key) ?? x[l]}
                      fallback={x[l]}
                      onChange={(v) => set(l, x.key, v)}
                    />
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------- services

function ServicesTab({ t, d, draft, setDraft }) {
  const set = (k, l, f, value) =>
    setDraft((dr) => {
      const design = d.services.find((s) => s.k === k)[l][f];
      const svc = { ...(dr.services[k] ?? {}) };
      const lang = { ...(svc[l] ?? {}) };
      if (value === design || value === "") delete lang[f];
      else lang[f] = value;
      if (Object.keys(lang).length) svc[l] = lang;
      else delete svc[l];
      const services = { ...dr.services };
      if (Object.keys(svc).length) services[k] = svc;
      else delete services[k];
      return { ...dr, services };
    });
  return (
    <div className="flex flex-col gap-4">
      {["c", "a", "m"].map((g) => (
        <Panel key={g}>
          <h2 className="text-ink border-line border-b px-5 py-3 text-[15px] font-semibold">{t(`group.${g}`)}</h2>
          <ul className="divide-line divide-y">
            {d.services
              .filter((s) => s.group === g)
              .map((s) => (
                <li key={s.k} className="flex flex-col gap-3 px-5 py-4 md:flex-row">
                  {/* eslint-disable-next-line @next/next/no-img-element -- the website's own picture */}
                  <img src={websiteUrl(`/img/${s.img}.webp`)} alt="" className="border-line h-20 w-28 shrink-0 rounded-lg border object-cover" loading="lazy" />
                  <div className="grid flex-1 gap-2 md:grid-cols-2">
                    {LOCALES.map((l) => (
                      <div key={l} className="flex flex-col gap-2">
                        <Input
                          aria-label={`${t("serviceTitle")} (${t(`lang.${l}`)})`}
                          dir={l === "ar" ? "rtl" : "ltr"}
                          maxLength={200}
                          value={draft.services[s.k]?.[l]?.title ?? s[l].title}
                          onChange={(e) => set(s.k, l, "title", e.target.value)}
                          className="font-semibold"
                        />
                        <TextBox
                          id={`ws-${s.k}-${l}`}
                          label={`${t("serviceText")} (${t(`lang.${l}`)})`}
                          dir={l === "ar" ? "rtl" : "ltr"}
                          value={draft.services[s.k]?.[l]?.text ?? s[l].text}
                          fallback={s[l].text}
                          onChange={(v) => set(s.k, l, "text", v)}
                        />
                      </div>
                    ))}
                  </div>
                </li>
              ))}
          </ul>
        </Panel>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- contact & social

function ContactTab({ t, d, draft, setDraft }) {
  const contact = draft.contact ?? d.contact;
  const social = draft.social ?? d.social;
  const setContact = (k, v) => setDraft((dr) => ({ ...dr, contact: { ...(dr.contact ?? d.contact), [k]: v } }));
  const net = (k) => social.find((s) => s.k === k);
  const setNet = (k, patch) =>
    setDraft((dr) => {
      const list = dr.social ?? d.social;
      const cur = list.find((s) => s.k === k) ?? { k, url: "", handle: "" };
      const next = { ...cur, ...patch };
      // In the design's order; a network without a link isn't shown
      const all = NETWORKS.map((n) => (n === k ? next : list.find((s) => s.k === n))).filter(Boolean);
      return { ...dr, social: all };
    });
  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <Panel className="p-5">
        <h2 className="text-ink mb-1 text-[15px] font-semibold">{t("contact")}</h2>
        <p className="text-muted mb-4 text-[12.5px]">{t("contactText")}</p>
        <div className="flex flex-col gap-3">
          <Field label={t("phone")} htmlFor="wc-phone">
            <Input id="wc-phone" dir="ltr" value={contact.phone} maxLength={40} onChange={(e) => setContact("phone", e.target.value)} />
          </Field>
          <Field label={t("whatsapp")} htmlFor="wc-wa" hint={t("whatsappHint")}>
            <Input id="wc-wa" dir="ltr" inputMode="numeric" value={contact.whatsapp} maxLength={20} onChange={(e) => setContact("whatsapp", e.target.value.replace(/\D/g, ""))} />
          </Field>
          <Field label={t("email")} htmlFor="wc-email">
            <Input id="wc-email" dir="ltr" type="email" value={contact.email} maxLength={120} onChange={(e) => setContact("email", e.target.value)} />
          </Field>
          <p className="text-muted text-[12px]">{t("addressHint")}</p>
        </div>
      </Panel>
      <Panel>
        <div className="border-line border-b px-5 py-3">
          <h2 className="text-ink text-[15px] font-semibold">{t("social")}</h2>
          <p className="text-muted text-[12.5px]">{t("socialText")}</p>
        </div>
        <Table dense>
          <thead>
            <tr>
              <Th>{t("network")}</Th>
              <Th>{t("link")}</Th>
              <Th>{t("handle")}</Th>
            </tr>
          </thead>
          <tbody>
            {NETWORKS.map((k) => (
              <tr key={k}>
                <Td className="font-medium">{t(`net.${k}`)}</Td>
                <Td>
                  <Input dir="ltr" aria-label={`${t(`net.${k}`)} ${t("link")}`} placeholder="https://" value={net(k)?.url ?? ""} maxLength={500} onChange={(e) => setNet(k, { url: e.target.value })} />
                </Td>
                <Td>
                  <Input dir="ltr" aria-label={`${t(`net.${k}`)} ${t("handle")}`} value={net(k)?.handle ?? ""} maxLength={60} onChange={(e) => setNet(k, { handle: e.target.value })} />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------- partners

function PartnersTab({ t, d, draft, setDraft, errorMessage }) {
  const list = draft.partners ?? d.partners;
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const setList = (fn) => setDraft((dr) => ({ ...dr, partners: fn(dr.partners ?? d.partners) }));
  const move = (i, by) =>
    setList((l) => {
      const next = [...l];
      const [x] = next.splice(i, 1);
      next.splice(i + by, 0, x);
      return next;
    });
  const add = async (file) => {
    if (!file || !name.trim()) return;
    setBusy(true);
    try {
      const { id } = await websiteService.createLogo(name.trim());
      const pic = await attachmentsService.upload({ ownerType: "website_logo", ownerId: id, purpose: "logo", file });
      setList((l) => [...l, { name: name.trim(), img: pic.urls?.medium ?? pic.url, logoId: id }]);
      setName("");
      toast.success(t("partnerAdded"));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  return (
    <Panel>
      <div className="border-line border-b px-5 py-3">
        <h2 className="text-ink text-[15px] font-semibold">{t("partners")}</h2>
        <p className="text-muted text-[12.5px]">{t("partnersText")}</p>
      </div>
      <ul className="divide-line divide-y">
        {list.map((p, i) => (
          <li key={`${p.img}-${i}`} className="flex items-center gap-3 px-5 py-2.5">
            <span className="text-muted w-5 text-[12px] tabular-nums">{i + 1}</span>
            <span className="border-line grid h-12 w-24 shrink-0 place-items-center rounded-lg border bg-white p-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element -- a logo from the website or the uploads */}
              <img src={imgSrc(p.img)} alt="" className="max-h-full max-w-full object-contain" />
            </span>
            <Input aria-label={t("partnerName")} value={p.name} maxLength={80} onChange={(e) => setList((l) => l.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <Button size="sm" variant="ghost" aria-label={t("up")} disabled={i === 0} onClick={() => move(i, -1)}>
              <ArrowUp className="size-4" aria-hidden />
            </Button>
            <Button size="sm" variant="ghost" aria-label={t("down")} disabled={i === list.length - 1} onClick={() => move(i, 1)}>
              <ArrowDown className="size-4" aria-hidden />
            </Button>
            <Button size="sm" variant="ghost" className="text-danger" aria-label={t("remove")} onClick={() => setList((l) => l.filter((_, j) => j !== i))}>
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </li>
        ))}
        {list.length === 0 && <li className="text-muted px-5 py-4 text-[13px]">{t("noPartners")}</li>}
      </ul>
      <div className="border-line flex flex-wrap items-end gap-2 border-t px-5 py-3">
        <Field label={t("newPartner")} htmlFor="wp-name" className="min-w-56 flex-1">
          <Input id="wp-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={t("partnerName")} />
        </Field>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/avif" className="hidden" onChange={(e) => add(e.target.files?.[0])} />
        <Button variant="secondary" disabled={!name.trim() || list.length >= MAX_PARTNERS} loading={busy} onClick={() => fileRef.current?.click()}>
          <ImagePlus className="size-4" aria-hidden />
          {t("chooseLogo")}
        </Button>
        {draft.partners && (
          <Button variant="ghost" onClick={() => setDraft((dr) => ({ ...dr, partners: null }))}>
            <RotateCcw className="size-4" aria-hidden />
            {t("partnersBack")}
          </Button>
        )}
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------------- history

function HistoryDialog({ t, when, onClose, dirty, confirm, onRestored, onError }) {
  const { data, isPending } = useQuery({ queryKey: ["website-history"], queryFn: websiteService.history });
  const restore = useMutation({ mutationFn: websiteService.restore, onSuccess: (fresh) => (onRestored(fresh), onClose()), onError });
  return (
    <Dialog open onClose={onClose} title={t("history")} description={t("historyText")} wide>
      {isPending ? (
        <div className="grid h-32 place-items-center">
          <Spinner />
        </div>
      ) : !data?.items.length ? (
        <p className="text-muted text-[13px]">{t("noHistory")}</p>
      ) : (
        <Table dense>
          <thead>
            <tr>
              <Th>{t("when")}</Th>
              <Th>{t("by")}</Th>
              <Th>{t("note")}</Th>
              <Th className="text-end">{t("changes")}</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {data.items.map((r) => (
              <tr key={r.id}>
                <Td className="whitespace-nowrap">
                  {when(r.publishedAt)} {r.live && <Badge tone="success">{t("live")}</Badge>}
                </Td>
                <Td>{r.publishedBy ?? "—"}</Td>
                <Td className="text-muted">{r.note || "—"}</Td>
                <Td className="text-end tabular-nums">{r.changes}</Td>
                <Td className="text-end">
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={restore.isPending && restore.variables === r.id}
                    onClick={async () => {
                      if (dirty && !(await confirm({ title: t("restoreTitle"), description: t("restoreText"), confirmLabel: t("restore") }))) return;
                      restore.mutate(r.id);
                    }}
                  >
                    {t("restore")}
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Dialog>
  );
}
