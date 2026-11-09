"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, Download, KeyRound, MailPlus, Pencil, Plus, Search, ShieldCheck, ShieldOff, UserPlus, UserX } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Input, Select } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useAuth } from "@/features/auth/auth-provider";
import { Tooltip } from "@/components/ui/tooltip";
import { FEATURES } from "@/lib/features";
import { usersService } from "@/services/users.service";
import { useRoles } from "@/features/roles/hooks/use-roles";
import { useResendInvite, useUpdateUser, useUsers } from "../hooks/use-users";
import { AddUserDialog } from "./add-user-dialog";
import { EditUserDialog } from "./edit-user-dialog";
import { SetPasswordDialog } from "./set-password-dialog";
import { InviteUserDialog } from "./invite-user-dialog";
import { inviteToast } from "./invite-toast";
import { StatusBadge } from "./status-badge";

export function UsersView() {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { can, user: me, isSuperAdmin } = useAuth();
  const canInvite = can("users.create");
  const canSuspend = can("users.suspend");
  const canEdit = can("users.edit");
  const canAddDirect = can("users.addDirect"); // super admin by default
  const canViewRoles = can("roles.view");
  const canView = can("users.view");
  const [exporting, setExporting] = useState(false);

  const [search, setSearch] = useState("");
  const [roleId, setRoleId] = useState("");
  const [status, setStatus] = useState("");
  const { page, setPage, pageSize, setPageSize } = usePagination("admins");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [settingPassword, setSettingPassword] = useState(null);
  const debouncedSearch = useDebouncedValue(search);

  const { data: roles = [] } = useRoles({ enabled: canViewRoles });
  const { data, isPending, isError, error, isFetching, refetch } = useUsers({
    page,
    pageSize,
    search: debouncedSearch,
    roleId,
    status,
  });
  const updateUser = useUpdateUser();
  const [confirm, confirmDialog] = useConfirm();
  const resendInvite = useResendInvite();

  const reinvite = (user) =>
    resendInvite.mutate(user.id, {
      onSuccess: (saved) => inviteToast(t, saved),
      onError: (err) => toast.error(errorMessage(err)),
    });

  const resetPage = (setter) => (e) => {
    setter(e.target.value);
    setPage(1);
  };

  const toggleSuspend = async (user) => {
    const nextStatus = user.status === "suspended" ? "active" : "suspended";
    const key = nextStatus === "suspended" ? "adminSuspend" : "adminReactivate";
    if (!(await confirm({ title: t(`confirm.${key}.title`, { name: user.name }), description: t(`confirm.${key}.description`), confirmLabel: t(`confirm.${key}.button`) }))) return;
    updateUser.mutate(
      { id: user.id, status: nextStatus },
      {
        onSuccess: () => toast.success(t(nextStatus === "suspended" ? "users.suspended" : "users.reactivated", { name: user.name })),
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      await usersService.exportCsv();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  // Super admin: an admin lost their phone and backup codes (after checking who they are)
  const resetTwoFactor = async (user) => {
    if (!(await confirm({ title: t("users.resetTwoFactor.title", { name: user.name }), description: t("users.resetTwoFactor.description"), confirmLabel: t("users.resetTwoFactor.confirm") }))) return;
    try {
      await usersService.resetTwoFactor(user.id);
      toast.success(t("users.resetTwoFactor.done", { name: user.name }));
      refetch();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const hasFilters = Boolean(debouncedSearch || roleId || status);

  return (
    <>
      {confirmDialog}
      <PageHeader
        title={t("users.title")}
        description={t("users.description")}
        actions={
          (canInvite || canAddDirect || canView) && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={exportCsv} loading={exporting}>
                <Download className="size-4" aria-hidden />
                {t("common.exportCsv")}
              </Button>
              {canAddDirect && (
                <Button variant="secondary" onClick={() => setAddOpen(true)} tooltip={t("users.add.tooltip")}>
                  <UserPlus className="size-4" aria-hidden />
                  {t("users.add.button")}
                </Button>
              )}
              {canInvite && (
                <Button onClick={() => setInviteOpen(true)} tooltip={t("users.invite.tooltip")}>
                  <Plus className="size-4" aria-hidden />
                  {t("users.inviteButton")}
                </Button>
              )}
            </div>
          )
        }
      />

      <Panel>
        <div className="border-b border-line px-5 pt-3">
          <StatusTabs
            label={t("users.fields.status")}
            value={status}
            onChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
            options={["", "active", "invited", "suspended"].map((value) => ({
              value,
              label: value ? t(`users.status.${value}`) : t("users.allStatuses"),
              tooltip: t(`users.statusTooltips.${value || "all"}`),
            }))}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <Input
              type="search"
              value={search}
              onChange={resetPage(setSearch)}
              placeholder={t("users.searchPlaceholder")}
              aria-label={t("users.searchPlaceholder")}
              className="ps-9"
            />
          </div>
          {canViewRoles && (
            <Select value={roleId} onChange={resetPage(setRoleId)} aria-label={t("users.fields.role")} className="w-auto min-w-40">
              <option value="">{t("users.allRoles")}</option>
              {roles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </Select>
          )}
          {isFetching && !isPending && <Spinner />}
        </div>

        {isPending ? (
          <div className="grid h-64 place-items-center">
            <Spinner label={t("common.loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("users.loadFailed")}
            description={errorMessage(error)}
            action={<Button variant="secondary" onClick={() => refetch()}>{t("common.retry")}</Button>}
          />
        ) : data.items.length === 0 ? (
          <StateMessage
            icon={UserX}
            title={hasFilters ? t("users.emptyFiltered") : t("users.empty")}
            description={hasFilters ? t("users.emptyFilteredHint") : t("users.emptyHint")}
            action={
              hasFilters ? (
                <Button variant="secondary" onClick={() => { setSearch(""); setRoleId(""); setStatus(""); setPage(1); }}>
                  {t("users.clearFilters")}
                </Button>
              ) : (
                canInvite && <Button onClick={() => setInviteOpen(true)}>{t("users.inviteButton")}</Button>
              )
            }
          />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t("users.fields.name")}</Th>
                  <Th>{t("users.fields.role")}</Th>
                  <Th>{t("users.fields.status")}</Th>
                  <Th>{t("users.fields.lastLogin")}</Th>
                  <Th className="w-px">
                    <span className="sr-only">{t("common.actions")}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((user) => (
                  <tr key={user.id} className="hover:bg-paper/50">
                    <Td>
                      <div className="flex items-center gap-3">
                        <Avatar name={user.name} />
                        <div className="min-w-0">
                          <p className="flex items-center gap-1 font-medium">
                            {user.name}
                            {FEATURES.adminTwoFactor && user.twoFactorEnabled && (
                              <Tooltip content={t("users.twoFactorOn")}>
                                <ShieldCheck className="text-success size-3.5" aria-label={t("users.twoFactorOn")} />
                              </Tooltip>
                            )}
                          </p>
                          <p className="truncate text-[13px] text-muted" dir="ltr">
                            {user.email}
                          </p>
                        </div>
                      </div>
                    </Td>
                    <Td>{user.role?.name}</Td>
                    <Td>
                      <StatusBadge status={user.status} />
                    </Td>
                    <Td className="whitespace-nowrap text-muted">
                      {user.lastLoginAt ? format.relativeTime(new Date(user.lastLoginAt), new Date()) : t("users.never")}
                    </Td>
                    <Td className="whitespace-nowrap text-end">
                      {canInvite && user.status === "invited" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => reinvite(user)}
                          loading={resendInvite.isPending && resendInvite.variables === user.id}
                          tooltip={t("users.resendInviteTooltip")}
                        >
                          <MailPlus className="size-4" aria-hidden />
                          {t("users.resendInvite")}
                        </Button>
                      )}
                      {canAddDirect && user.id !== me?.id && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setSettingPassword(user)}
                          aria-label={t("users.setPassword.button", { name: user.name })}
                        >
                          <KeyRound className="size-4" aria-hidden />
                        </Button>
                      )}
                      {isSuperAdmin && user.twoFactorEnabled && user.id !== me?.id && (
                        <Button variant="ghost" size="icon" onClick={() => resetTwoFactor(user)} aria-label={t("users.resetTwoFactor.button", { name: user.name })} tooltip={t("users.resetTwoFactor.tooltip")}>
                          <ShieldOff className="size-4" aria-hidden />
                        </Button>
                      )}
                      {canEdit && (
                        <Button variant="ghost" size="icon" onClick={() => setEditing(user)} aria-label={t("users.edit.button", { name: user.name })}>
                          <Pencil className="size-4" aria-hidden />
                        </Button>
                      )}
                      {canSuspend && user.status !== "invited" && user.id !== me?.id && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => toggleSuspend(user)}
                          loading={updateUser.isPending && updateUser.variables?.id === user.id}
                        >
                          {user.status === "suspended" ? t("users.reactivate") : t("users.suspend")}
                        </Button>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>

            <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}
      </Panel>

      {canInvite && <InviteUserDialog open={inviteOpen} onClose={() => setInviteOpen(false)} />}
      {canEdit && <EditUserDialog user={editing} onClose={() => setEditing(null)} />}
      {canAddDirect && <AddUserDialog open={addOpen} onClose={() => setAddOpen(false)} />}
      {canAddDirect && <SetPasswordDialog user={settingPassword} onClose={() => setSettingPassword(null)} />}
    </>
  );
}
