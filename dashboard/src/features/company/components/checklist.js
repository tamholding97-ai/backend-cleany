"use client";

import { Check, Clock, Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";

/**
 * The four steps before Cleany activates a company (the Team app's "Pending activation"), from GET /me's
 * checklist: the application, documents approved, the agreement verified, the activation amount in the
 * wallet, then a person at Cleany presses Activate. Funding alone never activates a company.
 */
export function ActivationChecklist({ checklist, locale, compact = false }) {
  const t = useTranslations("company.checklist");
  const steps = [
    { key: "applied", done: checklist.applied },
    { key: "documents", done: checklist.documents },
    { key: "agreement", done: checklist.agreement },
    { key: "funded", done: checklist.funded, values: { amount: formatMoney(checklist.activationAmount, locale), needed: formatMoney(checklist.needed, locale) } },
    { key: "activated", done: checklist.activated },
  ];
  const next = steps.findIndex((s) => !s.done);

  return (
    <ol className="flex flex-col">
      {steps.map((step, i) => {
        const state = step.done ? "done" : i === next ? "next" : "later";
        const Icon = state === "done" ? Check : state === "next" ? Clock : Lock;
        return (
          <li key={step.key} className="relative flex gap-4 pb-6 last:pb-0">
            {i < steps.length - 1 && <span className={cn("absolute start-[17px] top-9 h-[calc(100%-36px)] w-px", step.done ? "bg-gold" : "bg-line")} aria-hidden />}
            <span
              className={cn(
                "grid size-9 shrink-0 place-items-center rounded-full border",
                state === "done" && "border-transparent btn-champ text-[#1e1914]",
                state === "next" && "border-brand bg-brand-soft text-brand",
                state === "later" && "border-line bg-paper text-muted",
              )}
            >
              <Icon className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 pt-1">
              <p className={cn("text-[14.5px] font-semibold", state === "later" && "text-muted")}>{t(`${step.key}.title`, step.values)}</p>
              {!compact && <p className="mt-0.5 text-[13.5px] text-muted">{t(`${step.key}.${state === "done" ? "done" : "todo"}`, step.values)}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
