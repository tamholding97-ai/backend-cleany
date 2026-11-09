"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, KeyRound, Pencil, Plus, PowerOff, RotateCcw, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { Link } from "@/i18n/navigation";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useAuth } from "@/features/auth/auth-provider";
import { useDeleteRole, useRoles, useUpdateRole } from "../hooks/use-roles";
import { RoleDialog } from "./role-dialog";

/**
 * Roles: each admin has one. Super admins (roles.manage) add, edit, make active / inactive and
 * delete roles; nothing is removed from the database. Permissions are set on the Permissions page.
 */
export function RolesView() {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canManage = can("roles.manage");
  const { data, isPending, isError, error, refetch } = useRoles();
  const update = useUpdateRole();
  const remove = useDeleteRole();

  const [tab, setTab] = useState("active"); // active | inactive
  const [editing, setEditing] = useState(undefined); // undefined = closed, null = new, object = edit
  const [confirm, setConfirm] = useState(null); // { role, action: "deactivate" | "delete" }

  const all = data ?? [];
  const counts = { active: all.filter((r) => r.isActive).length, inactive: all.filter((r) => !r.isActive).length };
  const roles = all.filter((r) => (tab === "active" ? r.isActive : !r.isActive));

  const activate = (role) =>
    update.mutate(
      { id: role.id, isActive: true },
      {
        onSuccess: () => toast.success(t("roles.activated", { name: role.name })),
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  const closeConfirm = () => {
    update.reset();
    remove.reset();
    setConfirm(null);
  };
  const runConfirm = () => {
    const { role, action } = confirm;
    const done = {
      onSuccess: () => {
        toast.success(t(`roles.${action}Dialog.done`, { name: role.name }));
        closeConfirm();
      },
      onError: (err) => toast.error(errorMessage(err)),
    };
    if (action === "delete") remove.mutate(role.id, done);
    else update.mutate({ id: role.id, isActive: false }, done);
  };

  return (
    <>
      <PageHeader
        title={t("roles.title")}
        description={t("roles.description")}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/permissions" className="text-brand text-sm font-medium hover:underline">
              {canManage ? t("roles.editPermissions") : t("roles.viewPermissions")}
            </Link>
            {canManage && (
              <Button onClick={() => setEditing(null)}>
                <Plus className="size-4" aria-hidden />
                {t("roles.add.button")}
              </Button>
            )}
          </div>
        }
      />
      <Panel>
        <div className="border-line border-b px-5 py-3">
          <StatusTabs
            label={t("roles.columns.status")}
            value={tab}
            onChange={setTab}
            options={["active", "inactive"].map((value) => ({
              value,
              label: data ? `${t(`roles.${value}`)} (${format.number(counts[value])})` : t(`roles.${value}`),
            }))}
          />
        </div>
        {isPending ? (
          <div className="grid h-48 place-items-center">
            <Spinner label={t("common.loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("roles.loadFailed")}
            description={errorMessage(error)}
            action={<Button variant="secondary" onClick={() => refetch()}>{t("common.retry")}</Button>}
          />
        ) : roles.length === 0 ? (
          <StateMessage icon={KeyRound} title={t(tab === "active" ? "roles.empty" : "roles.emptyInactive")} description={t(tab === "active" ? "roles.emptyHint" : "roles.emptyInactiveHint")} />
        ) : (
          <Table className="min-w-[640px]">
            <thead>
              <tr>
                <Th>{t("roles.columns.role")}</Th>
                <Th className="text-end">{t("roles.columns.users")}</Th>
                <Th className="text-end">{t("roles.columns.permissions")}</Th>
                <Th>{t("roles.columns.status")}</Th>
                {canManage && (
                  <Th className="w-px">
                    <span className="sr-only">{t("common.actions")}</span>
                  </Th>
                )}
              </tr>
            </thead>
            <tbody>
              {roles.map((role) => (
                <tr key={role.id} className="hover:bg-paper/50">
                  <Td>
                    <p className="flex items-center gap-1.5 font-medium">
                      {role.name}
                      {role.isSystem && <ShieldCheck className="text-brand size-4" aria-label={t("roles.system")} />}
                    </p>
                    {role.description && <p className="text-muted text-[13px]">{role.description}</p>}
                  </Td>
                  <Td className="text-end tabular-nums">{format.number(role.userCount)}</Td>
                  <Td className="text-end tabular-nums">{role.isSystem ? t("roles.allPermissions") : format.number(role.permissionCount)}</Td>
                  <Td>
                    <Badge tone={role.isActive ? "success" : "neutral"} dot>
                      {role.isActive ? t("roles.active") : t("roles.inactive")}
                    </Badge>
                  </Td>
                  {canManage && (
                    <Td>
                      {role.isSystem ? (
                        <span className="text-muted text-xs whitespace-nowrap">{t("roles.systemLocked")}</span>
                      ) : (
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="icon" onClick={() => setEditing(role)} aria-label={t("roles.editLabel", { name: role.name })}>
                            <Pencil className="size-4" />
                          </Button>
                          {role.isActive ? (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setConfirm({ role, action: "deactivate" })}
                              aria-label={t("roles.deactivateLabel", { name: role.name })}
                              className="text-warning hover:bg-warning-soft"
                            >
                              <PowerOff className="size-4" />
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => activate(role)}
                              loading={update.isPending && update.variables?.id === role.id && !confirm}
                              aria-label={t("roles.activateLabel", { name: role.name })}
                            >
                              <RotateCcw className="size-4" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setConfirm({ role, action: "delete" })}
                            aria-label={t("roles.deleteLabel", { name: role.name })}
                            className="text-danger hover:bg-danger-soft"
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      )}
                    </Td>
                  )}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>

      {canManage && <RoleDialog open={editing !== undefined} role={editing ?? null} roles={all} onClose={() => setEditing(undefined)} />}

      {confirm && (
        <Dialog
          open
          onClose={closeConfirm}
          title={t(`roles.${confirm.action}Dialog.title`, { name: confirm.role.name })}
          description={
            confirm.role.userCount > 0
              ? t("roles.inUse", { count: confirm.role.userCount })
              : t(`roles.${confirm.action}Dialog.body`, { name: confirm.role.name })
          }
          closeLabel={t("common.close")}
        >
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={closeConfirm} disabled={update.isPending || remove.isPending}>
              {t("common.cancel")}
            </Button>
            {confirm.role.userCount === 0 && (
              <Button variant="danger" onClick={runConfirm} loading={update.isPending || remove.isPending}>
                {t(`roles.${confirm.action}Dialog.submit`)}
              </Button>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
