"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, Download, FileText, Inbox, Mail, Phone, Plus, Settings2, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select, controlClass } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { attachmentsService } from "@/services/attachments.service";
import { leadsService } from "@/services/website-leads.service";

// Website -> Inquiries & leads: the website's contact form messages and company profile downloads, newest first, with
// the campaign each came from. Open one to call or email, move it (new -> contacted -> closed) and keep notes.
// Settings: who gets an email about a new lead, the company profile PDFs, the office's own connections.

const STATUSES = ["new", "contacted", "closed"];
const TONE = { new: "warning", contacted: "brand", closed: "neutral" };
const EMPTY = { status: "all", kind: "", q: "", campaign: "", from: "", to: "", sort: "newest" };

export function InquiriesView() {
  const t = useTranslations("inquiries");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const params = useSearchParams();
  const [f, setF] = useState(EMPTY);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [open, setOpen] = useState(params.get("lead"));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const query = { ...f, page, pageSize };
  const { data, isPending, isError, error, refetch, isFetching } = useQuery({ queryKey: ["website-leads", query], queryFn: () => leadsService.list(query), placeholderData: keepPreviousData });
  const set = (k) => (v) => {
    setF((s) => ({ ...s, [k]: v }));
    setPage(1);
  };
  const when = (iso) => format.dateTime(new Date(iso), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <>
            <Button
              variant="secondary"
              loading={exporting}
              onClick={async () => {
                setExporting(true);
                try {
                  await leadsService.exportCsv(f);
                } catch (err) {
                  toast.error(errorMessage(err));
                } finally {
                  setExporting(false);
                }
              }}
            >
              <Download className="size-4" aria-hidden />
              {t("csv")}
            </Button>
            <Button variant="secondary" onClick={() => setSettingsOpen(true)}>
              <Settings2 className="size-4" aria-hidden />
              {t("settings")}
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <StatusTabs
          label={t("status")}
          value={f.status}
          onChange={set("status")}
          options={["all", ...STATUSES].map((s) => ({ value: s, label: `${t(`st.${s}`)}${data?.counts ? ` (${data.counts[s]})` : ""}` }))}
        />
      </div>
      <Panel className="mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6">
        <Input className="lg:col-span-2" value={f.q} onChange={(e) => set("q")(e.target.value)} placeholder={t("search")} aria-label={t("search")} />
        <Select aria-label={t("kind")} value={f.kind} onChange={(e) => set("kind")(e.target.value)}>
          <option value="">{t("allKinds")}</option>
          <option value="inquiry">{t("k.inquiry")}</option>
          <option value="profile">{t("k.profile")}</option>
        </Select>
        <Select aria-label={t("campaign")} value={f.campaign} onChange={(e) => set("campaign")(e.target.value)}>
          <option value="">{t("allCampaigns")}</option>
          {(data?.campaigns ?? []).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
        <Input type="date" aria-label={t("from")} value={f.from} max={f.to || undefined} onChange={(e) => set("from")(e.target.value)} />
        <Input type="date" aria-label={t("to")} value={f.to} min={f.from || undefined} onChange={(e) => set("to")(e.target.value)} />
      </Panel>

      {isPending ? (
        <div className="grid h-64 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
      ) : data.items.length === 0 ? (
        <StateMessage icon={Inbox} title={t("none")} description={t("noneText")} />
      ) : (
        <Panel className={cn(isFetching && "opacity-70")}>
          <Table>
            <thead>
              <tr>
                <Th>{t("received")}</Th>
                <Th>{t("who")}</Th>
                <Th>{t("kind")}</Th>
                <Th>{t("about")}</Th>
                <Th>{t("source")}</Th>
                <Th>{t("status")}</Th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((l) => (
                <tr key={l.id} className="hover:bg-paper/60 cursor-pointer" onClick={() => setOpen(l.id)}>
                  <Td className="text-muted whitespace-nowrap">{when(l.createdAt)}</Td>
                  <Td>
                    <button type="button" className="text-ink text-start font-semibold hover:underline" onClick={() => setOpen(l.id)}>
                      {l.name}
                    </button>
                    <div className="text-muted text-[12px]" dir="ltr">
                      {[l.company, l.email, l.phone].filter(Boolean).join(" · ")}
                    </div>
                  </Td>
                  <Td>{t(`k.${l.kind}`)}</Td>
                  <Td className="text-muted max-w-80 truncate">{l.kind === "profile" ? t("profileLang", { lang: t(`lang.${l.lang}`) }) : l.message}</Td>
                  <Td className="text-muted text-[12.5px]">{[l.source.utmSource, l.source.utmCampaign].filter(Boolean).join(" / ") || l.source.referrer || t("direct")}</Td>
                  <Td>
                    <Badge tone={TONE[l.status]} dot>
                      {t(`st.${l.status}`)}
                    </Badge>
                    {l.notes > 0 && <span className="text-muted ms-2 text-[12px]">{t("notesCount", { count: l.notes })}</span>}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination
            page={page}
            pageSize={pageSize}
            total={data.total}
            onPageChange={setPage}
            onPageSizeChange={(n) => {
              setPageSize(n);
              setPage(1);
            }}
          />
        </Panel>
      )}

      {open && <LeadDialog id={open} onClose={() => setOpen(null)} />}
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </>
  );
}

// ---------------------------------------------------------------- one lead

function LeadDialog({ id, onClose }) {
  const t = useTranslations("inquiries");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [confirm, confirmDialog] = useConfirm();
  const [note, setNote] = useState("");
  const { data: lead, isPending, isError, error } = useQuery({ queryKey: ["website-lead", id], queryFn: () => leadsService.get(id) });
  const done = (fresh) => {
    queryClient.setQueryData(["website-lead", id], fresh);
    queryClient.invalidateQueries({ queryKey: ["website-leads"] });
  };
  const onError = (err) => toast.error(errorMessage(err));
  const status = useMutation({ mutationFn: (s) => leadsService.setStatus(id, s), onSuccess: done, onError });
  const addNote = useMutation({
    mutationFn: () => leadsService.addNote(id, note.trim()),
    onSuccess: (fresh) => {
      done(fresh);
      setNote("");
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: () => leadsService.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["website-leads"] });
      toast.success(t("removed"));
      onClose();
    },
    onError,
  });
  const when = (iso) => format.dateTime(new Date(iso), { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

  return (
    <Dialog open onClose={onClose} title={lead?.name ?? t("lead")} description={lead ? `${t(`k.${lead.kind}`)} · ${when(lead.createdAt)}` : undefined} wide>
      {isPending ? (
        <div className="grid h-40 place-items-center">
          <Spinner />
        </div>
      ) : isError ? (
        <p className="text-danger text-[13px]">{errorMessage(error)}</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            {lead.phone && (
              <a className="border-line hover:bg-paper inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium" href={`tel:${lead.phone.replace(/\s/g, "")}`} dir="ltr">
                <Phone className="size-4" aria-hidden />
                {lead.phone}
              </a>
            )}
            {lead.phone && (
              <a className="border-line hover:bg-paper inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium" href={`https://wa.me/${lead.phone.replace(/\D/g, "")}`} target="_blank" rel="noopener">
                WhatsApp
              </a>
            )}
            {lead.email && (
              <a className="border-line hover:bg-paper inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium" href={`mailto:${lead.email}`} dir="ltr">
                <Mail className="size-4" aria-hidden />
                {lead.email}
              </a>
            )}
          </div>
          <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
            {lead.company && <Row label={t("company")}>{lead.company}</Row>}
            <Row label={t("language")}>{t(`lang.${lead.lang}`)}</Row>
            <Row label={t("source")}>{[lead.source.utmSource, lead.source.utmMedium, lead.source.utmCampaign].filter(Boolean).join(" / ") || t("direct")}</Row>
            {lead.source.referrer && <Row label={t("fromSite")}>{lead.source.referrer}</Row>}
            {lead.source.page && <Row label={t("page")}>{lead.source.page}</Row>}
            {lead.handledBy && <Row label={t("handledBy")}>{lead.handledBy}</Row>}
          </dl>
          {lead.message && <p className="bg-paper text-ink rounded-xl px-4 py-3 text-[13.5px] whitespace-pre-line" dir="auto">{lead.message}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted text-[13px]">{t("status")}:</span>
            {STATUSES.map((s) => (
              <Button key={s} size="sm" variant={lead.status === s ? "primary" : "secondary"} disabled={status.isPending} onClick={() => lead.status !== s && status.mutate(s)}>
                {t(`st.${s}`)}
              </Button>
            ))}
          </div>
          <div>
            <h3 className="text-ink mb-2 text-[14px] font-semibold">{t("history")}</h3>
            {lead.history.length === 0 ? (
              <p className="text-muted text-[13px]">{t("noHistory")}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {lead.history.map((h) => (
                  <li key={h.id} className="text-[13px]">
                    <span className="text-muted">
                      {when(h.at)} · {h.by ?? "—"}:
                    </span>{" "}
                    {h.kind === "status" ? t("movedTo", { status: t(`st.${h.body}`) }) : <span className="whitespace-pre-line">{h.body}</span>}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex items-end gap-2">
              <textarea aria-label={t("addNote")} placeholder={t("addNote")} rows={2} maxLength={2000} className={cn(controlClass, "h-auto min-h-10 flex-1 py-2")} value={note} onChange={(e) => setNote(e.target.value)} />
              <Button disabled={!note.trim()} loading={addNote.isPending} onClick={() => addNote.mutate()}>
                <Plus className="size-4" aria-hidden />
                {t("add")}
              </Button>
            </div>
          </div>
          <div className="border-line flex justify-between border-t pt-3">
            <Button
              variant="ghost"
              className="text-danger"
              loading={remove.isPending}
              onClick={async () => {
                if (await confirm({ title: t("removeTitle"), description: t("removeText"), confirmLabel: t("remove") })) remove.mutate();
              }}
            >
              <Trash2 className="size-4" aria-hidden />
              {t("remove")}
            </Button>
            <Button variant="secondary" onClick={onClose}>
              {t("close")}
            </Button>
          </div>
        </div>
      )}
      {confirmDialog}
    </Dialog>
  );
}

function Row({ label, children }) {
  return (
    <div className="flex gap-2">
      <dt className="text-muted min-w-24">{label}</dt>
      <dd className="text-ink" dir="auto">
        {children}
      </dd>
    </div>
  );
}

// ---------------------------------------------------------------- settings

function SettingsDialog({ onClose }) {
  const t = useTranslations("inquiries");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const { data, isPending } = useQuery({ queryKey: ["website-lead-settings"], queryFn: leadsService.settings });
  const [v, setV] = useState(null);
  const [newEmail, setNewEmail] = useState("");
  const [uploading, setUploading] = useState(null);
  useEffect(() => {
    if (data && v === null) setV({ alertEmails: data.alertEmails, officeIps: data.officeIps });
  }, [data, v]);
  const save = useMutation({
    mutationFn: () => leadsService.saveSettings(v),
    onSuccess: (fresh) => {
      queryClient.setQueryData(["website-lead-settings"], fresh);
      setV({ alertEmails: fresh.alertEmails, officeIps: fresh.officeIps });
      toast.success(t("settingsSaved"));
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const upload = async (p, file) => {
    if (!file) return;
    if (file.type !== "application/pdf") return toast.error(t("pdfOnly"));
    setUploading(p.lang);
    try {
      await attachmentsService.upload({ ownerType: "website_profile", ownerId: p.ownerId, purpose: "pdf", file });
      await queryClient.invalidateQueries({ queryKey: ["website-lead-settings"] });
      toast.success(t("profileUploaded"));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(null);
    }
  };
  const removeFile = async (p) => {
    try {
      await attachmentsService.remove(p.file.id);
      await queryClient.invalidateQueries({ queryKey: ["website-lead-settings"] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail.trim());
  const changed = data && v && JSON.stringify(v) !== JSON.stringify({ alertEmails: data.alertEmails, officeIps: data.officeIps });
  const hasMine = data?.yourIp && v?.officeIps.some((o) => o.ip === data.yourIp);

  return (
    <Dialog open onClose={onClose} title={t("settings")} description={t("settingsText")} wide>
      {isPending || !v ? (
        <div className="grid h-40 place-items-center">
          <Spinner />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <section>
            <h3 className="text-ink text-[14px] font-semibold">{t("profiles")}</h3>
            <p className="text-muted mb-2 text-[12.5px]">{t("profilesText")}</p>
            <ul className="flex flex-col gap-2">
              {data.profiles.map((p) => (
                <li key={p.lang} className="border-line flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2">
                  <FileText className="text-muted size-5" aria-hidden />
                  <span className="text-ink w-20 text-[13px] font-medium">{t(`lang.${p.lang}`)}</span>
                  {p.file ? (
                    <a className="text-brand min-w-0 flex-1 truncate text-[13px] hover:underline" href={p.file.url} target="_blank" rel="noopener">
                      {p.file.originalName || t("openPdf")}
                    </a>
                  ) : (
                    <span className="text-muted flex-1 text-[13px]">{t("noProfile")}</span>
                  )}
                  <label className={cn("border-line hover:bg-paper inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium", uploading && "pointer-events-none opacity-60")}>
                    {uploading === p.lang ? <Spinner /> : <Upload className="size-4" aria-hidden />}
                    {p.file ? t("replace") : t("upload")}
                    <input type="file" accept="application/pdf" className="hidden" onChange={(e) => upload(p, e.target.files?.[0])} />
                  </label>
                  {p.file && (
                    <Button size="sm" variant="ghost" className="text-danger" aria-label={t("remove")} onClick={() => removeFile(p)}>
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h3 className="text-ink text-[14px] font-semibold">{t("alerts")}</h3>
            <p className="text-muted mb-2 text-[12.5px]">{t("alertsText")}</p>
            <div className="mb-2 flex flex-wrap gap-2">
              {v.alertEmails.map((e) => (
                <span key={e} className="bg-paper inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px]" dir="ltr">
                  {e}
                  <button type="button" aria-label={t("remove")} className="text-danger" onClick={() => setV((s) => ({ ...s, alertEmails: s.alertEmails.filter((x) => x !== e) }))}>
                    ×
                  </button>
                </span>
              ))}
              {v.alertEmails.length === 0 && <span className="text-muted text-[13px]">{t("noAlerts")}</span>}
            </div>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!emailOk) return;
                const email = newEmail.trim().toLowerCase();
                setV((s) => ({ ...s, alertEmails: s.alertEmails.includes(email) ? s.alertEmails : [...s.alertEmails, email] }));
                setNewEmail("");
              }}
            >
              <Input type="email" dir="ltr" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="sales@cleany.qa" aria-label={t("addEmail")} />
              <Button type="submit" variant="secondary" disabled={!emailOk || v.alertEmails.length >= 10}>
                {t("add")}
              </Button>
            </form>
          </section>

          <section>
            <h3 className="text-ink text-[14px] font-semibold">{t("office")}</h3>
            <p className="text-muted mb-2 text-[12.5px]">{t("officeText")}</p>
            {v.officeIps.length > 0 && (
              <Table dense>
                <tbody>
                  {v.officeIps.map((o, i) => (
                    <tr key={o.ip}>
                      <Td dir="ltr" className="w-44 font-mono text-[12.5px]">
                        {o.ip}
                      </Td>
                      <Td>
                        <Input aria-label={t("officeLabel")} value={o.label} maxLength={60} placeholder={t("officeLabel")} onChange={(e) => setV((s) => ({ ...s, officeIps: s.officeIps.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) }))} />
                      </Td>
                      <Td className="w-12 text-end">
                        <Button size="sm" variant="ghost" className="text-danger" aria-label={t("remove")} onClick={() => setV((s) => ({ ...s, officeIps: s.officeIps.filter((_, j) => j !== i) }))}>
                          <Trash2 className="size-4" aria-hidden />
                        </Button>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <Button variant="secondary" disabled={!data.yourIp || hasMine || v.officeIps.length >= 20} onClick={() => setV((s) => ({ ...s, officeIps: [...s.officeIps, { ip: data.yourIp, label: t("officeDefault") }] }))}>
                <Plus className="size-4" aria-hidden />
                {t("addMine")}
              </Button>
              <span className="text-muted text-[12.5px]" dir="auto">
                {data.yourIp ? (hasMine ? t("mineAdded") : t("yourIp", { ip: data.yourIp })) : t("noIp")}
              </span>
            </div>
          </section>

          <div className="border-line flex justify-end gap-2 border-t pt-3">
            <Button variant="secondary" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button disabled={!changed} loading={save.isPending} onClick={() => save.mutate()}>
              {tc("save")}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
