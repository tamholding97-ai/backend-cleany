"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ImagePlus, Trash2, Undo2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "./button";

const ACCEPT = "image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif";
const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Choose a picture in a form. Nothing is uploaded here: the form saves first, then uploads the file
 * (savePicture). `current` is the saved picture ({ id, urls }) or null. `value`: {} (keep),
 * { file } (new picture) or { remove: true }. `fallback` ({ urls }) is shown faded, with
 * `fallbackLabel`, when there's no picture (what's used instead, e.g. the partner's logo).
 * `boxClassName` adds to the picture box (e.g. a card's rounded corners).
 */
export function ImagePicker({ label, hint, current, value, onChange, aspect = "aspect-[16/9]", width = "w-56", className, boxClassName, fallback, fallbackLabel }) {
  const t = useTranslations("pictures");
  const inputId = useId();
  const inputRef = useRef(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!value?.file) return setPreview(null);
    const url = URL.createObjectURL(value.file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [value?.file]);

  const shown = preview ?? (value?.remove ? null : current?.urls?.medium ?? current?.urls?.small ?? null);
  const instead = shown ? null : (fallback?.urls?.medium ?? fallback?.urls?.small ?? null);
  const choose = (file) => {
    setError(null);
    if (!file) return;
    if (!file.type.startsWith("image/")) return setError(t("notImage"));
    if (file.size > MAX_BYTES) return setError(t("tooLarge"));
    onChange({ file });
  };

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={inputId} className="text-ink text-sm font-medium">
        {label}
      </label>
      <div className="flex flex-wrap items-start gap-3">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            choose(e.dataTransfer.files?.[0]);
          }}
          className={cn(
            "border-line bg-paper/60 hover:border-brand group relative cursor-pointer overflow-hidden rounded-xl border border-dashed",
            width,
            aspect,
            boxClassName,
          )}
          aria-label={shown ? t("change") : t("choose")}
        >
          {shown ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address */}
              <img src={shown} alt="" className="absolute inset-0 size-full object-cover" />
              <span className="absolute inset-x-0 bottom-0 bg-black/50 py-1 text-center text-xs font-medium text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                {t("change")}
              </span>
            </>
          ) : instead ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address */}
              <img src={instead} alt="" className="absolute inset-0 size-full object-cover opacity-40" />
              <span className="text-ink absolute inset-0 flex flex-col items-center justify-center gap-1 text-xs font-medium">
                <ImagePlus className="size-5" aria-hidden />
                {fallbackLabel ?? t("choose")}
              </span>
            </>
          ) : (
            <span className="text-muted absolute inset-0 flex flex-col items-center justify-center gap-1 text-xs">
              <ImagePlus className="size-5" aria-hidden />
              {t("choose")}
            </span>
          )}
        </button>
        {/* The picture box itself chooses / changes the picture */}
        <div className="flex flex-col gap-2">
          {value?.file || value?.remove ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange({})}>
              <Undo2 className="size-4" aria-hidden />
              {t("undo")}
            </Button>
          ) : (
            current && (
              <Button type="button" variant="ghost" size="sm" className="text-danger hover:bg-danger-soft" onClick={() => onChange({ remove: true })}>
                <Trash2 className="size-4" aria-hidden />
                {t("remove")}
              </Button>
            )
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {error ? (
        <p role="alert" className="text-danger text-[13px]">
          {error}
        </p>
      ) : (
        <p className="text-muted text-[13px]">{hint ?? t("hint")}</p>
      )}
    </div>
  );
}
