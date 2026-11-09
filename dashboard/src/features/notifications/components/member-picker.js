"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useMembers } from "@/features/members/hooks/use-members";

/** Pick one member by name, email or card number. `value` is { id, name, email } or null. */
export function MemberPicker({ id, value, onChange, invalid }) {
  const t = useTranslations("notificationsPage.compose");
  const [text, setText] = useState("");
  const search = useDebouncedValue(text.trim());
  // Name, email or mobile number
  const { data, isFetching } = useMembers({ page: 1, pageSize: 6, status: "active", search }, { enabled: search.length >= 2 });

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-line bg-paper/60 px-3 py-2 text-sm">
        <span>
          <span className="font-medium">{value.name}</span> <span className="text-muted" dir="ltr">{value.email ?? value.phone}</span>
        </span>
        <Button variant="ghost" size="icon" className="size-7" onClick={() => onChange(null)} aria-label={t("clearMember")}>
          <X className="size-3.5" />
        </Button>
      </div>
    );
  }

  const results = search.length >= 2 ? (data?.items ?? []) : [];
  return (
    <div className="relative">
      <Input id={id} type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("memberSearch")} aria-invalid={invalid} />
      {isFetching && search.length >= 2 && <Spinner className="absolute end-3 top-3" />}
      {results.length > 0 && (
        <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-[var(--radius-control)] border border-line bg-surface shadow-lg">
          {results.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-start text-sm hover:bg-paper"
                onClick={() => {
                  onChange({ id: m.id, name: m.name, email: m.email, phone: m.phone });
                  setText("");
                }}
              >
                <span className="font-medium">{m.name}</span>
                <span className="truncate text-xs text-muted" dir="ltr">
                  {m.email ?? m.phone}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {search.length >= 2 && !isFetching && results.length === 0 && <p className="mt-1 text-xs text-muted">{t("noMemberFound")}</p>}
    </div>
  );
}
