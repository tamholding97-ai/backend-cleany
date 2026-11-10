"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowDown } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { fromField, pick } from "@/features/catalogue/catalogue-ui";
import { useCompanyErrorMessage } from "@/hooks/use-company-error-message";
import { formatMoney } from "@/lib/money";
import { useMoveMoney } from "../hooks/use-company-services";

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Moves money between the company's wallets (the owner): from the main wallet to a category (which opens it),
 * back, or from one category to another. Only money already in a wallet moves.
 */
export function MoveMoneyDialog({ wallets, initialTo, onClose }) {
  const t = useTranslations("company.services.moveDialog");
  const tc = useTranslations("common");
  const locale = useLocale();
  const errorMessage = useCompanyErrorMessage();
  const move = useMoveMoney();
  const all = [{ key: "main", name: t("main"), balance: wallets.main.balance, yours: true }, ...wallets.categories.map((c) => ({ key: c.key, name: pick(locale, c.nameEn, c.nameAr), balance: c.balance, yours: c.yours }))];
  const sources = all.filter((w) => w.balance > 0);
  // Opened from a category: into it. Otherwise into the first closed category (the usual reason to move money)
  const categories = all.filter((w) => w.key !== "main" && w.yours);
  const firstTo = initialTo ?? (categories.find((w) => w.balance <= 0) ?? categories[0])?.key ?? "main";
  const firstFrom = initialTo && initialTo !== "main" ? (sources.find((w) => w.key === "main") ?? sources.find((w) => w.key !== initialTo))?.key : sources[0]?.key;
  const [v, setV] = useState({ from: firstFrom ?? "main", to: firstTo, amount: "", note: "" });
  const [error, setError] = useState(null);
  const from = all.find((w) => w.key === v.from);
  const to = all.find((w) => w.key === v.to);
  const amount = fromField(v.amount);
  const valid = amount !== null && !Number.isNaN(amount) && amount > 0;
  const money = (n) => formatMoney(n, locale);

  const submit = (e) => {
    e.preventDefault();
    setError(null);
    if (v.from === v.to) return setError(t("same"));
    if (!valid) return setError(t("amountRequired"));
    if (amount > (from?.balance ?? 0)) return setError(t("tooMuch", { balance: money(from?.balance ?? 0) }));
    move.mutate(
      { from: v.from, to: v.to, amount: round2(amount), note: v.note.trim() || undefined },
      {
        onSuccess: () => {
          toast.success(t("moved", { amount: money(amount), to: to?.name ?? "" }));
          onClose();
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  if (!sources.length) {
    return (
      <Dialog open onClose={onClose} title={t("title")} description={t("empty")} closeLabel={tc("close")}>
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            {tc("close")}
          </Button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog open onClose={onClose} title={t("title")} description={t("description")} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <Field label={t("from")} htmlFor="move-from">
          <Select id="move-from" value={v.from} onChange={(e) => setV((s) => ({ ...s, from: e.target.value }))}>
            {sources.map((w) => (
              <option key={w.key} value={w.key}>
                {`${w.name} · ${money(w.balance)}`}
              </option>
            ))}
          </Select>
        </Field>
        <ArrowDown className="text-muted mx-auto size-4" aria-hidden />
        <Field label={t("to")} htmlFor="move-to">
          <Select id="move-to" value={v.to} onChange={(e) => setV((s) => ({ ...s, to: e.target.value }))}>
            {all
              .filter((w) => w.yours)
              .map((w) => (
                <option key={w.key} value={w.key}>
                  {`${w.name} · ${money(w.balance)}`}
                </option>
              ))}
          </Select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label={t("amount")} htmlFor="move-amount">
            <Input id="move-amount" inputMode="decimal" dir="ltr" value={v.amount} onChange={(e) => setV((s) => ({ ...s, amount: e.target.value }))} />
          </Field>
          {from && (
            <Button variant="ghost" size="sm" className="mb-1" onClick={() => setV((s) => ({ ...s, amount: String(from.balance) }))}>
              {t("all", { amount: money(from.balance) })}
            </Button>
          )}
        </div>
        <Field label={t("note")} htmlFor="move-note">
          <Input id="move-note" maxLength={200} value={v.note} onChange={(e) => setV((s) => ({ ...s, note: e.target.value }))} />
        </Field>
        {valid && from && to && v.from !== v.to && (
          <p className="bg-paper rounded-lg px-3 py-2 text-[13px]">
            {t("after", { from: from.name, fromBalance: money(round2(from.balance - amount)), to: to.name, toBalance: money(round2(to.balance + amount)) })}
            {v.from !== "main" && round2(from.balance - amount) <= 0 && <span className="text-warning block">{t("closes", { name: from.name })}</span>}
          </p>
        )}
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" loading={move.isPending}>
            {t("submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
