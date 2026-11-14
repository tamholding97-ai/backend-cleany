"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { apiFetch } from "@/lib/api-client";

// How a company shows in the customer app (a partner's, or Cleany's own): its badges, the languages its team speaks,
// its listing level (featured and premium show first), a promotion line on its card and where its cover photo is
// centred when cropped. Set by Cleany's team.

const BADGES = ["verified", "top_rated", "insured", "eco", "fast_response", "women_team"];
const LANGUAGES = ["en", "ar", "hi", "ur", "ml", "tl", "ne", "bn", "si", "fr", "sw", "am"];
const LEVELS = ["standard", "featured", "premium"];

const listingOf = (id) => apiFetch(`/api/v1/companies/${id}/listing`);
const saveListing = ({ id, ...body }) => apiFetch(`/api/v1/companies/${id}/listing`, { method: "PUT", body });

export function ListingPanel({ companyId }) {
  const t = useTranslations("partners.listing");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const { can } = useAuth();
  const canManage = can("companies.manage");
  const { data, isPending, isError, error } = useQuery({ queryKey: ["company-listing", companyId], queryFn: () => listingOf(companyId) });
  const [v, setV] = useState(null);
  useEffect(() => {
    if (data) setV({ badges: data.badges, languages: data.languages, listing: data.listing, promoEn: data.promoEn, promoAr: data.promoAr, coverPosition: data.coverPosition });
  }, [data]);
  const save = useMutation({
    mutationFn: saveListing,
    onSuccess: (fresh) => {
      queryClient.setQueryData(["company-listing", companyId], fresh);
      toast.success(t("saved"));
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const toggle = (key, item) => setV((s) => ({ ...s, [key]: s[key].includes(item) ? s[key].filter((x) => x !== item) : [...s[key], item] }));
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const [x, y] = (v?.coverPosition ?? "50% 50%").split(" ").map((p) => parseInt(p, 10));

  return (
    <Panel>
      <PanelHeader title={t("title")} description={t("description")} />
      {isPending || (!v && !isError) ? (
        <div className="grid h-24 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
        <p className="text-danger p-5 text-sm">{errorMessage(error)}</p>
      ) : (
        <form
          className="flex flex-col gap-4 p-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ id: companyId, ...v, promoEn: v.promoEn.trim(), promoAr: v.promoAr.trim() });
          }}
        >
          <fieldset disabled={!canManage} className="flex flex-col gap-4">
            <div>
              <p className="text-ink mb-2 text-sm font-medium">{t("badges")}</p>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {BADGES.map((b) => (
                  <label key={b} className="flex items-center gap-2 text-[13px]">
                    <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={v.badges.includes(b)} onChange={() => toggle("badges", b)} />
                    {t(`badgeNames.${b}`)}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <p className="text-ink mb-2 text-sm font-medium">{t("languages")}</p>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {LANGUAGES.map((l) => (
                  <label key={l} className="flex items-center gap-2 text-[13px]">
                    <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={v.languages.includes(l)} onChange={() => toggle("languages", l)} />
                    {t(`languageNames.${l}`)}
                  </label>
                ))}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={t("level")} htmlFor={`lst-level-${companyId}`} hint={t("levelHint")}>
                <Select id={`lst-level-${companyId}`} value={v.listing} onChange={set("listing")}>
                  {LEVELS.map((k) => (
                    <option key={k} value={k}>
                      {t(`levels.${k}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("promoEn")} htmlFor={`lst-promo-en-${companyId}`} hint={t("promoHint")}>
                <Input id={`lst-promo-en-${companyId}`} dir="ltr" maxLength={80} value={v.promoEn} onChange={set("promoEn")} />
              </Field>
              <Field label={t("promoAr")} htmlFor={`lst-promo-ar-${companyId}`}>
                <Input id={`lst-promo-ar-${companyId}`} dir="rtl" lang="ar" maxLength={80} value={v.promoAr} onChange={set("promoAr")} />
              </Field>
            </div>
            <div>
              <p className="text-ink text-sm font-medium">{t("cover")}</p>
              <p className="text-muted mb-2 text-[13px]">{t("coverHint")}</p>
              <div className="grid max-w-xl gap-2">
                {[
                  ["across", x, (n) => `${n}% ${y}%`],
                  ["down", y, (n) => `${x}% ${n}%`],
                ].map(([k, value, pos]) => (
                  <label key={k} className="flex items-center gap-3 text-[13px]">
                    <span className="text-muted w-20">{t(k)}</span>
                    <input type="range" min={0} max={100} value={value} onChange={(e) => setV((s) => ({ ...s, coverPosition: pos(Number(e.target.value)) }))} className="flex-1 accent-[var(--color-brand)]" />
                    <span className="w-10 text-end tabular-nums">{value}%</span>
                  </label>
                ))}
              </div>
            </div>
          </fieldset>
          {canManage && (
            <div className="flex justify-end">
              <Button type="submit" loading={save.isPending}>
                {tc("save")}
              </Button>
            </div>
          )}
        </form>
      )}
    </Panel>
  );
}
