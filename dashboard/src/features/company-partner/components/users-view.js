"use client";

import { useState } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { AlertCircle, MailPlus, MoreHorizontal, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { useColleagues, useInviteColleague, useRemoveColleague, useResendInvite, useUpdateColleague } from "../hooks/use-company-partner";

const STATUS_TONE = { invited: "brand", active: "success", suspended: "warning" };

/** In development without a mail server the API hands back the invitation link: offer to copy it */
function linkToast(t, result) {
  if (!result?.devLink) return toast.success(t("inviteSent", { email: result.user.email }));
  toast.success(t("inviteSentDev", { email: result.user.email }), {
    duration: 20_000,
    action: { label: t("copyLink"), onClick: () => navigator.clipboard?.writeText(result.devLink) },
  });
}

/** Account -> Users (the owner): the company's logins, invitations, roles; the same logins sign in to the Team app */
export function UsersView() {
  const t = useTranslations("company.users");
  const tc = useTranslations("common");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const errorMessage = useCompanyErrorMessage();
  const { data, isPending, isError, error, refetch } = useColleagues();
  const update = useUpdateColleague();
  const remove = useRemoveColleague();
  const resend = useResendInvite();
  const [confirm, confirmDialog] = useConfirm();
  const [inviting, setInviting] = useState(false);
  const [menu, setMenu] = useState(null);

  const act = async (u, action) => {
    setMenu(null);
    const onError = (err) => toast.error(errorMessage(err));
    if (action === "resend") return resend.mutate(u.id, { onSuccess: (r) => linkToast(t, r), onError });
    if (action === "remove") {
      if (!(await confirm({ title: t(u.status === "invited" ? "withdrawTitle" : "removeTitle", { name: u.name || u.email }), description: t("removeText"), confirmLabel: t(u.status === "invited" ? "withdraw" : "remove") }))) return;
      return remove.mutate(u.id, { onSuccess: () => toast.success(t("removed")), onError });
    }
    if (action === "suspend" || action === "reactivate") {
      if (action === "suspend" && !(await confirm({ title: t("suspendTitle", { name: u.name || u.email }), description: t("suspendText"), confirmLabel: t("suspend") }))) return;
      return update.mutate({ id: u.id, status: action === "suspend" ? "suspended" : "active" }, { onSuccess: () => toast.success(t(action === "suspend" ? "suspended" : "reactivated")), onError });
    }
    if (action === "owner" || action === "manager") return update.mutate({ id: u.id, role: action }, { onSuccess: () => toast.success(t("roleChanged")), onError });
  };

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Button onClick={() => setInviting(true)}>
            <UserPlus className="size-4" aria-hidden />
            {t("invite")}
          </Button>
        }
      />
      <Panel>
        {isPending ? (
          <div className="grid h-40 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t("person")}</Th>
                <Th>{t("role")}</Th>
                <Th>{t("status")}</Th>
                <Th className="max-md:hidden">{t("lastActive")}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.id}>
                  <Td>
                    <span className="text-ink block font-medium">
                      {u.name || "—"}
                      {u.you && <span className="text-muted ms-1.5 text-[12px] font-normal">{t("you")}</span>}
                    </span>
                    <span className="text-muted block text-[12.5px]" dir="ltr">
                      {u.email}
                    </span>
                  </Td>
                  <Td>{t(`roles.${u.role}`)}</Td>
                  <Td>
                    <Badge tone={STATUS_TONE[u.status]} dot>
                      {t(`statuses.${u.status}`)}
                    </Badge>
                    {u.status === "invited" && u.invitedBy && <span className="text-muted mt-0.5 block text-[12px]">{t("invitedBy", { name: u.invitedBy })}</span>}
                  </Td>
                  <Td className="text-muted max-md:hidden">{u.lastActiveAt ? format.relativeTime(new Date(u.lastActiveAt), now) : "—"}</Td>
                  <Td className="relative text-end">
                    {!u.you && (
                      <>
                        <Button variant="ghost" size="icon" onClick={() => setMenu(menu === u.id ? null : u.id)} aria-label={t("actions", { name: u.name || u.email })} aria-expanded={menu === u.id}>
                          <MoreHorizontal className="size-4" />
                        </Button>
                        {menu === u.id && (
                          <>
                            <div className="fixed inset-0 z-10" onClick={() => setMenu(null)} aria-hidden />
                            <div role="menu" className="border-line bg-surface absolute end-4 top-11 z-20 flex w-52 flex-col rounded-xl border p-1 text-start shadow-[0_16px_40px_-20px_rgb(19_35_43/0.5)]">
                              {u.status === "invited" && <MenuItem onClick={() => act(u, "resend")} icon={MailPlus} label={t("resend")} />}
                              {u.status !== "invited" && <MenuItem onClick={() => act(u, u.role === "owner" ? "manager" : "owner")} label={t(u.role === "owner" ? "makeManager" : "makeOwner")} />}
                              {u.status === "active" && <MenuItem onClick={() => act(u, "suspend")} label={t("suspend")} />}
                              {u.status === "suspended" && <MenuItem onClick={() => act(u, "reactivate")} label={t("reactivate")} />}
                              <MenuItem onClick={() => act(u, "remove")} label={t(u.status === "invited" ? "withdraw" : "remove")} danger />
                            </div>
                          </>
                        )}
                      </>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
      <p className="text-muted mt-3 text-[13px]">{t("rolesHint")}</p>
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
      {confirmDialog}
    </>
  );
}

function MenuItem({ onClick, label, icon: Icon, danger = false }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} className={`hover:bg-paper flex items-center gap-2 rounded-lg px-3 py-2 text-start text-sm ${danger ? "text-danger" : "text-ink"}`}>
      {Icon && <Icon className="size-4" aria-hidden />}
      {label}
    </button>
  );
}

function InviteDialog({ onClose }) {
  const t = useTranslations("company.users");
  const tc = useTranslations("common");
  const errorMessage = useCompanyErrorMessage();
  const invite = useInviteColleague();
  const [v, setV] = useState({ name: "", email: "", role: "manager" });
  const [error, setError] = useState(null);
  const submit = (e) => {
    e.preventDefault();
    if (!v.name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) return setError(t("inviteInvalid"));
    invite.mutate(
      { name: v.name.trim(), email: v.email.trim(), role: v.role },
      {
        onSuccess: (result) => {
          linkToast(t, result);
          onClose();
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };
  return (
    <Dialog open onClose={onClose} title={t("inviteTitle")} description={t("inviteText")} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label={t("name")} htmlFor="inv-name">
          <Input id="inv-name" maxLength={100} value={v.name} onChange={(e) => setV((s) => ({ ...s, name: e.target.value }))} />
        </Field>
        <Field label={t("email")} htmlFor="inv-email">
          <Input id="inv-email" type="email" dir="ltr" maxLength={200} value={v.email} onChange={(e) => setV((s) => ({ ...s, email: e.target.value }))} />
        </Field>
        <Field label={t("role")} htmlFor="inv-role" hint={t(`roleHint.${v.role}`)}>
          <Select id="inv-role" value={v.role} onChange={(e) => setV((s) => ({ ...s, role: e.target.value }))}>
            <option value="manager">{t("roles.manager")}</option>
            <option value="owner">{t("roles.owner")}</option>
          </Select>
        </Field>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" loading={invite.isPending}>
            {t("send")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
