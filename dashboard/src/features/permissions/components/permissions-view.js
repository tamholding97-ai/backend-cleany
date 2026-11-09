"use client";

import { Fragment, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useAuth } from "@/features/auth/auth-provider";
import { usePermissions, useSavePermissions } from "../hooks/use-permissions";

export function PermissionsView() {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const { can, refresh } = useAuth();
  const canManage = can("roles.manage");
  const { data, isPending, isError, error, refetch } = usePermissions();
  const save = useSavePermissions();
  const [confirm, confirmDialog] = useConfirm();
  const [draft, setDraft] = useState(null); // null = no unsaved changes

  const matrix = draft ?? data?.matrix;
  const groups = useMemo(() => {
    if (!data) return [];
    const map = new Map();
    data.permissions.forEach((p) => map.set(p.group, [...(map.get(p.group) ?? []), p]));
    return [...map.entries()];
  }, [data]);

  const toggle = (roleId, key) => {
    const current = matrix[roleId] ?? [];
    const next = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
    setDraft({ ...matrix, [roleId]: next });
  };

  const onSave = async () => {
    if (!(await confirm({ title: t("confirm.permissions.title"), description: t("confirm.permissions.description"), confirmLabel: t("common.saveChanges") }))) return;
    save.mutate(draft, {
      onSuccess: () => {
        setDraft(null);
        toast.success(t("permissions.saved"));
        // The signed-in admin's own role may have changed; update the menu and page access
        refresh().catch(() => {});
      },
      onError: (err) => toast.error(errorMessage(err)),
    });
  };

  return (
    <>
      {confirmDialog}
      <PageHeader
        title={t("permissions.title")}
        description={canManage ? t("permissions.description") : t("permissions.readOnly")}
        actions={
          draft && (
            <>
              <Button variant="secondary" onClick={() => setDraft(null)} disabled={save.isPending}>
                {t("common.discard")}
              </Button>
              <Button onClick={onSave} loading={save.isPending}>
                {t("common.saveChanges")}
              </Button>
            </>
          )
        }
      />
      <Panel>
        {isPending ? (
          <div className="grid h-64 place-items-center">
            <Spinner label={t("common.loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("permissions.loadFailed")}
            description={errorMessage(error)}
            action={<Button variant="secondary" onClick={() => refetch()}>{t("common.retry")}</Button>}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t("permissions.columns.permission")}</Th>
                {data.roles.map((role) => (
                  <Th key={role.id} className="text-center">
                    {role.name}
                  </Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map(([group, items]) => (
                <Fragment key={group}>
                  <tr>
                    <Td colSpan={data.roles.length + 1} className="bg-paper/60 py-2 text-[13px] font-semibold text-muted">
                      {t(`permissions.groups.${group}`)}
                    </Td>
                  </tr>
                  {items.map((permission) => (
                    <tr key={permission.key}>
                      <Td>{permission.name}</Td>
                      {data.roles.map((role) => {
                        const locked = role.key === "super_admin";
                        return (
                          <Td key={role.id} className="text-center">
                            <input
                              type="checkbox"
                              className="size-4 accent-[var(--color-brand)] disabled:opacity-50"
                              checked={matrix[role.id]?.includes(permission.key) ?? false}
                              disabled={locked || !canManage || save.isPending}
                              onChange={() => toggle(role.id, permission.key)}
                              aria-label={`${role.name}: ${permission.name}`}
                              title={locked ? t("permissions.lockedHint") : undefined}
                            />
                          </Td>
                        );
                      })}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
    </>
  );
}
