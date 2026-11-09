"use client";

import { useEffect, useId, useRef } from "react";
import { Plus, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "./button";
import { Input } from "./input";

/**
 * A list of points in English and Arabic together (e.g. an offer's terms and conditions): each point is
 * one row with an English box and an Arabic box, so "Add point" and remove act on both. Enter adds a row
 * below (the cursor stays in the same language).
 * `en`, `ar`: string[] (padded to the same length; one empty row when there are none). Empty rows are the
 * caller's to drop. `onChange(en, ar)`.
 */
export function BilingualPointsField({ label, hint, en, ar, onChange, error, max = 20, labels, addLabel, pointLabel, removeLabel, placeholders = {}, className }) {
  const id = useId();
  const count = Math.max(en.length, ar.length, 1);
  const rows = Array.from({ length: count }, (_, i) => ({ en: en[i] ?? "", ar: ar[i] ?? "" }));
  // A point written in one language only: just its empty box is marked (other errors mark them all)
  const missing = (r, lang) => !r[lang].trim() && Boolean(r[lang === "en" ? "ar" : "en"].trim());
  const anyMissing = rows.some((r) => missing(r, "en") || missing(r, "ar"));
  const focusNext = useRef(null);
  const inputs = useRef({});

  useEffect(() => {
    if (focusNext.current === null) return;
    inputs.current[focusNext.current]?.focus();
    focusNext.current = null;
  });

  const emit = (list) =>
    onChange(
      list.map((r) => r.en),
      list.map((r) => r.ar),
    );
  const set = (i, lang, v) => emit(rows.map((r, j) => (j === i ? { ...r, [lang]: v } : r)));
  const addAt = (i, lang = "en") => {
    if (rows.length >= max) return;
    focusNext.current = `${i}-${lang}`;
    emit([...rows.slice(0, i), { en: "", ar: "" }, ...rows.slice(i)]);
  };
  const remove = (i, lang = "en") => {
    focusNext.current = `${Math.max(0, i - 1)}-${lang}`;
    emit(rows.filter((_, j) => j !== i));
  };
  const box = (r, i, lang) => (
    <Input
      ref={(el) => (inputs.current[`${i}-${lang}`] = el)}
      dir={lang === "ar" ? "rtl" : "ltr"}
      lang={lang}
      value={r[lang]}
      placeholder={i === 0 ? placeholders[lang] : undefined}
      onChange={(e) => set(i, lang, e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          addAt(i + 1, lang);
        } else if (e.key === "Backspace" && !r.en && !r.ar && rows.length > 1) {
          e.preventDefault();
          remove(i, lang);
        }
      }}
      aria-label={pointLabel(i + 1, labels[lang])}
      aria-invalid={Boolean(error) && (anyMissing ? missing(r, lang) : true)}
    />
  );

  return (
    <fieldset className={cn("flex flex-col gap-2", className)} aria-describedby={`${id}-help`}>
      <legend className="text-ink mb-1 text-sm font-medium">{label}</legend>
      <div className="text-muted hidden grid-cols-[1.25rem_1fr_1fr_2.25rem] gap-2 text-[12px] font-medium sm:grid" aria-hidden>
        <span />
        <span>{labels.en}</span>
        <span dir="rtl" lang="ar" className="text-start">
          {labels.ar}
        </span>
        <span />
      </div>
      <ol className="flex flex-col gap-2">
        {rows.map((r, i) => (
          <li key={i} className="grid grid-cols-[1.25rem_1fr_2.25rem] items-center gap-2 sm:grid-cols-[1.25rem_1fr_1fr_2.25rem]">
            <span className="text-muted row-span-2 text-end text-sm tabular-nums sm:row-span-1" aria-hidden>
              {i + 1}.
            </span>
            {box(r, i, "en")}
            <Button
              variant="ghost"
              size="icon"
              className="row-span-2 sm:order-last sm:row-span-1"
              onClick={() => remove(i)}
              disabled={rows.length === 1 && !r.en && !r.ar}
              aria-label={removeLabel(i + 1)}
            >
              <X className="size-4" />
            </Button>
            {box(r, i, "ar")}
          </li>
        ))}
      </ol>
      {rows.length < max && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => addAt(rows.length)}>
          <Plus className="size-3.5" aria-hidden />
          {addLabel}
        </Button>
      )}
      {error ? (
        <p id={`${id}-help`} role="alert" className="text-danger text-[13px]">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-help`} className="text-muted text-[13px]">
            {hint}
          </p>
        )
      )}
    </fieldset>
  );
}
