"use client";

import { useEffect, useId, useRef } from "react";
import { Plus, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "./button";
import { Input } from "./input";

/**
 * A list of points (e.g. terms and conditions), one box each, in order. Enter adds a point below.
 * `value`: string[] (one empty box is shown when there are none). Empty points are the caller's to drop.
 */
export function PointsField({ label, hint, value, onChange, error, max = 20, dir, lang, addLabel, pointLabel, removeLabel, placeholder, className }) {
  const id = useId();
  const list = value.length ? value : [""];
  const focusNext = useRef(null);
  const inputs = useRef([]);

  useEffect(() => {
    if (focusNext.current === null) return;
    inputs.current[focusNext.current]?.focus();
    focusNext.current = null;
  });

  const set = (i, v) => onChange(list.map((p, j) => (j === i ? v : p)));
  const addAt = (i) => {
    if (list.length >= max) return;
    focusNext.current = i;
    onChange([...list.slice(0, i), "", ...list.slice(i)]);
  };
  const remove = (i) => {
    focusNext.current = Math.max(0, i - 1);
    onChange(list.filter((_, j) => j !== i));
  };

  return (
    <fieldset className={cn("flex flex-col gap-2", className)} aria-describedby={`${id}-help`}>
      <legend className="text-ink mb-1 text-sm font-medium">{label}</legend>
      <ol className="flex flex-col gap-2">
        {list.map((point, i) => (
          <li key={i} className="flex items-center gap-2">
            <span className="text-muted w-5 shrink-0 text-end text-sm tabular-nums" aria-hidden>
              {i + 1}.
            </span>
            <Input
              ref={(el) => (inputs.current[i] = el)}
              dir={dir}
              lang={lang}
              value={point}
              placeholder={i === 0 ? placeholder : undefined}
              onChange={(e) => set(i, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addAt(i + 1);
                } else if (e.key === "Backspace" && point === "" && list.length > 1) {
                  e.preventDefault();
                  remove(i);
                }
              }}
              aria-label={pointLabel(i + 1)}
              aria-invalid={Boolean(error)}
            />
            <Button variant="ghost" size="icon" onClick={() => remove(i)} disabled={list.length === 1 && point === ""} aria-label={removeLabel(i + 1)}>
              <X className="size-4" />
            </Button>
          </li>
        ))}
      </ol>
      {list.length < max && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => addAt(list.length)}>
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
