"use client";

import { useLocale, useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/page-header";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { Fact, FileList, pickName, StageBar } from "@/features/partners/partners-ui";
import { companyPartnerService } from "@/services/company-partner.service";
import { useApplication, useApplicationOptions } from "../hooks/use-company-partner";

// The partner application as the company sent it (Getting started -> Your application). Companies apply on the
// website's partner page (or in the Team app) and sign in here once Cleany approves them, so here it is read only.

const SECTIONS = ["company", "contact", "services", "operations", "documents"];
const optionLabel = (locale, o) => pickName(locale, o.en, o.ar);

export function ApplicationView() {
  const t = useTranslations("company.application");
  const tc = useTranslations("common");
  const tco = useTranslations("company");
  const locale = useLocale();
  const { data: app, isPending, isError } = useApplication();
  const { data: options } = useApplicationOptions();
  const crumbs = [{ label: t("crumb"), href: "/company/getting-started" }, { label: t("title") }];
  if (isPending || !options)
    return (
      <div className="grid h-64 place-items-center">
        <Spinner label={tc("loading")} />
      </div>
    );
  if (isError) return <p className="text-danger text-sm">{t("loadFailed")}</p>;
  return (
    <>
      <Breadcrumbs items={crumbs} label={tc("breadcrumb")} />
      <PageHeader title={t("sentTitle")} description={t("sentDescription")} />
      <Panel className="mb-5 p-5">
        <p className="text-ink font-semibold">{tco(`partnerStatus.${app.status}`)}</p>
        <div className="mt-2 max-w-xl">
          <StageBar stage={app.stage} />
        </div>
        {app.info && <p className="text-muted mt-2 text-[13.5px]">{locale === "ar" ? app.info.ar : app.info.en}</p>}
      </Panel>
      <Summary app={app} options={options} />
    </>
  );
}

/** What the company sent, section by section */
function Summary({ app, options }) {
  const t = useTranslations("company.application");
  const tf = useTranslations("partnerFields");
  const locale = useLocale();
  const a = app.application;
  const label = (list, key) => {
    const o = options[list].find((x) => x.key === key);
    return o ? optionLabel(locale, o) : null;
  };
  const docLabel = (kind) => {
    const d = options.documents.find((x) => x.kind === kind);
    return d ? optionLabel(locale, d) : kind;
  };
  const names = (list, keys) =>
    options[list]
      .filter((x) => keys.includes(x.key))
      .map((x) => pickName(locale, x.nameEn, x.nameAr))
      .join(locale === "ar" ? "، " : ", ") || null;
  const block = (i, children) => (
    <section className="border-line bg-surface rounded-xl border p-4">
      <p className="text-ink mb-3 text-sm font-semibold">{t(`steps.${SECTIONS[i]}`)}</p>
      {children}
    </section>
  );
  return (
    <div className="flex flex-col gap-3">
      {block(
        0,
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fact label={tf("legalName")}>{a.legalName}</Fact>
          <Fact label={tf("nameEn")} dir="ltr">
            {a.nameEn}
          </Fact>
          <Fact label={tf("nameAr")} dir="rtl">
            {a.nameAr}
          </Fact>
          <Fact label={tf("crNumber")} dir="ltr">
            {a.crNumber}
          </Fact>
          <Fact label={tf("companyType")}>{label("companyTypes", a.companyType)}</Fact>
          <Fact label={tf("city")}>{label("cities", a.city)}</Fact>
          <Fact label={tf("address")}>{a.address}</Fact>
          <Fact label={tf("website")} dir="ltr">
            {a.website}
          </Fact>
        </dl>,
      )}
      {block(
        1,
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fact label={tf("contactName")}>{[a.contactName, a.contactTitle].filter(Boolean).join(" · ")}</Fact>
          <Fact label={tf("contactPhone")} dir="ltr">
            {a.contactPhone}
          </Fact>
          <Fact label={tf("contactEmail")} dir="ltr">
            {a.contactEmail}
          </Fact>
          <Fact label={tf("contactQid")} dir="ltr">
            {a.contactQid}
          </Fact>
        </dl>,
      )}
      {block(
        2,
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fact label={tf("categories")}>{names("categories", a.categories)}</Fact>
          <Fact label={tf("servicesOther")}>{a.servicesOther}</Fact>
        </dl>,
      )}
      {block(
        3,
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fact label={tf("areas")} className="sm:col-span-2">
            {names("areas", a.areas)}
          </Fact>
          <Fact label={tf("employees")}>{label("employees", a.employees)}</Fact>
          <Fact label={tf("hours")}>{a.hours?.days ? `${label("days", a.hours.days)} · ${a.hours.from ?? "?"}–${a.hours.to ?? "?"}` : null}</Fact>
          <Fact label={tf("emergency")}>{label("emergency", a.emergency)}</Fact>
        </dl>,
      )}
      {block(
        4,
        app.documents.length ? (
          <FileList files={app.documents} load={companyPartnerService.file} kindLabel={(f) => docLabel(f.kind)} />
        ) : (
          <p className="text-muted text-sm">{t("noDocuments")}</p>
        ),
      )}
    </div>
  );
}
