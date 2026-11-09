"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { controlClass } from "./input";
import { ChevronDown, Search } from "lucide-react";
// Flags as small SVGs (emoji flags don't show on Windows); only the countries below are bundled
import {
  QA, SA, AE, KW, BH, OM, AF, AL, DZ, AR, AM, AU, AT, AZ, BD, BY, BE, BA, BR, BG, CA, CL, CN, CO, HR, CY, CZ, DK, DJ, EG, ER, EE, ET, FI, FR, GE, DE, GH, GR, HK, HU, IN, ID, IR, IQ, IE, IT, JP, JO, KZ, KE, KR, KG, LB, LY, LT, LU, MY, MV, MT, MR, MX, MA, NP, NL, NZ, NG, NO, PK, PS, PH, PL, PT, RO, RU, RW, SN, RS, SG, SK, SI, SO, ZA, ES, LK, SD, SE, CH, SY, TW, TJ, TZ, TH, TN, TR, TM, UG, UA, GB, US, UZ, VN, YE,
} from "country-flag-icons/react/3x2";


// Country code + number. The form value stays one string ("+974 55123344"; "" when no number),
// which the API normalizes to "+97455123344". Qatar is the default.

const DEFAULT_COUNTRY = "QA";
// Shown first, in this order: Qatar, then the rest of the GCC
const TOP = ["QA", "SA", "AE", "KW", "BH", "OM"];

// ISO code -> dial code
const COUNTRIES = {
  QA: "974", SA: "966", AE: "971", KW: "965", BH: "973", OM: "968",
  AF: "93", AL: "355", DZ: "213", AR: "54", AM: "374", AU: "61", AT: "43", AZ: "994",
  BD: "880", BY: "375", BE: "32", BA: "387", BR: "55", BG: "359", CA: "1", CL: "56",
  CN: "86", CO: "57", HR: "385", CY: "357", CZ: "420", DK: "45", DJ: "253", EG: "20",
  ER: "291", EE: "372", ET: "251", FI: "358", FR: "33", GE: "995", DE: "49", GH: "233",
  GR: "30", HK: "852", HU: "36", IN: "91", ID: "62", IR: "98", IQ: "964", IE: "353",
  IT: "39", JP: "81", JO: "962", KZ: "7", KE: "254", KR: "82", KG: "996", LB: "961",
  LY: "218", LT: "370", LU: "352", MY: "60", MV: "960", MT: "356", MR: "222", MX: "52",
  MA: "212", NP: "977", NL: "31", NZ: "64", NG: "234", NO: "47", PK: "92", PS: "970",
  PH: "63", PL: "48", PT: "351", RO: "40", RU: "7", RW: "250", SN: "221", RS: "381",
  SG: "65", SK: "421", SI: "386", SO: "252", ZA: "27", ES: "34", LK: "94", SD: "249",
  SE: "46", CH: "41", SY: "963", TW: "886", TJ: "992", TZ: "255", TH: "66", TN: "216",
  TR: "90", TM: "993", UG: "256", UA: "380", GB: "44", US: "1", UZ: "998", VN: "84", YE: "967",
};
const FLAGS = { QA, SA, AE, KW, BH, OM, AF, AL, DZ, AR, AM, AU, AT, AZ, BD, BY, BE, BA, BR, BG, CA, CL, CN, CO, HR, CY, CZ, DK, DJ, EG, ER, EE, ET, FI, FR, GE, DE, GH, GR, HK, HU, IN, ID, IR, IQ, IE, IT, JP, JO, KZ, KE, KR, KG, LB, LY, LT, LU, MY, MV, MT, MR, MX, MA, NP, NL, NZ, NG, NO, PK, PS, PH, PL, PT, RO, RU, RW, SN, RS, SG, SK, SI, SO, ZA, ES, LK, SD, SE, CH, SY, TW, TJ, TZ, TH, TN, TR, TM, UG, UA, GB, US, UZ, VN, YE };

// When two countries share a code, this one is picked for a saved number
const PREFERRED = { 1: "US", 7: "RU" };

/** "+974 5512 3344" -> { country: "QA", number: "5512 3344" }. Unknown codes keep the whole value. */
export function splitPhone(value) {
  const raw = (value ?? "").trim();
  if (!raw) return { country: DEFAULT_COUNTRY, number: "" };
  if (!raw.startsWith("+") && !raw.startsWith("00")) return { country: DEFAULT_COUNTRY, number: raw };
  const digits = raw.replace(/^00/, "").replace(/[^\d]/g, "");
  for (const length of [3, 2, 1]) {
    const dial = digits.slice(0, length);
    const matches = Object.keys(COUNTRIES).filter((code) => COUNTRIES[code] === dial);
    if (matches.length) {
      const country = PREFERRED[dial] ?? matches[0];
      // Keep the number part as typed, minus the code
      const rest = raw.replace(/^(\+|00)\s*/, "").replace(new RegExp(`^${dial}[\\s-]*`), "");
      return { country, number: rest };
    }
  }
  return { country: DEFAULT_COUNTRY, number: raw };
}

const joinPhone = (country, number) => (number.trim() ? `+${COUNTRIES[country]} ${number.trim()}` : "");

/**
 * A controlled phone field (use with react-hook-form's Controller). `id` goes on the number box so
 * the field's label points at it.
 */
export function PhoneInput({ id, value, onChange, onBlur, invalid, disabled, placeholder = "5555 1234" }) {
  const t = useTranslations("phoneInput");
  const locale = useLocale();
  const [parts, setParts] = useState(() => splitPhone(value));

  // Follow outside changes (form reset, editing another record)
  useEffect(() => {
    if (joinPhone(parts.country, parts.number) !== (value ?? "")) setParts(splitPhone(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the form value changes
  }, [value]);

  // Country names (for the list and search), in the dashboard's language
  const names = useMemo(() => {
    try {
      const display = new Intl.DisplayNames([locale], { type: "region" });
      return (code) => display.of(code) ?? code;
    } catch {
      return (code) => code;
    }
  }, [locale]);

  const update = (next) => {
    setParts(next);
    onChange(joinPhone(next.country, next.number));
  };

  const onNumber = (event) => {
    const typed = event.target.value;
    // A pasted full number ("+971 50…" / "00971…") switches the country
    if (/^\s*(\+|00)/.test(typed)) {
      const split = splitPhone(typed);
      return update(split);
    }
    update({ ...parts, number: typed });
  };

  return (
    <div dir="ltr" className="flex gap-2">
      <CountryPicker
        value={parts.country}
        onChange={(country) => update({ ...parts, country })}
        onBlur={onBlur}
        names={names}
        label={t("countryCode")}
        searchLabel={t("search")}
        noMatch={t("noMatch")}
        invalid={invalid}
        disabled={disabled}
      />
      <input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="off"
        className={controlClass}
        placeholder={placeholder}
        value={parts.number}
        onChange={onNumber}
        onBlur={onBlur}
        disabled={disabled}
        aria-invalid={invalid || undefined}
      />
    </div>
  );
}

function Flag({ code, className }) {
  const Svg = FLAGS[code];
  return Svg ? (
    <Svg aria-hidden className={cn("h-3.5 w-5 shrink-0 rounded-[2px] shadow-[0_0_0_1px_rgb(0_0_0/0.08)]", className)} />
  ) : (
    <span aria-hidden className={cn("h-3.5 w-5 shrink-0 rounded-[2px] bg-line", className)} />
  );
}

/**
 * The country code: the flag on the left of the dial code (no country name in the field). Opens a
 * searchable list (flag, name, code): Qatar and the GCC first.
 */
function CountryPicker({ value, onChange, onBlur, names, label, searchLabel, noMatch, invalid, disabled }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const boxRef = useRef(null);
  const searchRef = useRef(null);
  const listId = useId();

  const all = useMemo(() => {
    const rest = Object.keys(COUNTRIES)
      .filter((code) => !TOP.includes(code))
      .sort((a, b) => names(a).localeCompare(names(b)));
    return { top: TOP, rest };
  }, [names]);

  const q = query.trim().toLowerCase().replace(/^\+/, "");
  const matches = (code) => !q || names(code).toLowerCase().includes(q) || COUNTRIES[code].startsWith(q) || code.toLowerCase() === q;
  const top = all.top.filter(matches);
  const rest = all.rest.filter(matches);

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const onDown = (event) => {
      if (!boxRef.current?.contains(event.target)) close();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- close is stable enough for this listener
  }, [open]);

  const close = () => {
    setOpen(false);
    setQuery("");
    onBlur?.();
  };
  const pick = (code) => {
    onChange(code);
    close();
  };

  const option = (code) => (
    <li key={code} role="option" aria-selected={code === value}>
      <button
        type="button"
        onClick={() => pick(code)}
        className={cn(
          "flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-start text-sm hover:bg-paper focus:bg-paper focus:outline-none",
          code === value && "bg-brand-soft/50 font-semibold",
        )}
      >
        <Flag code={code} />
        <span className="min-w-0 flex-1 truncate">{names(code)}</span>
        <span className="text-muted tabular-nums">+{COUNTRIES[code]}</span>
      </button>
    </li>
  );

  return (
    <div ref={boxRef} className="relative shrink-0">
      <button
        type="button"
        aria-label={`${label}: ${names(value)} +${COUNTRIES[value]}`}
        title={names(value)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            setOpen(true);
          } else if (event.key === "Escape" && open) {
            event.preventDefault();
            close();
          }
        }}
        className={cn(controlClass, "flex w-[7.5rem] cursor-pointer items-center gap-2 px-2.5")}
      >
        <Flag code={value} />
        <span className="flex-1 text-start tabular-nums">+{COUNTRIES[value]}</span>
        <ChevronDown className="text-muted size-4 shrink-0" aria-hidden />
      </button>

      {open && (
        <div
          className="border-line bg-surface absolute start-0 top-full z-50 mt-1 w-72 overflow-hidden rounded-[var(--radius-control)] border shadow-[0_16px_40px_-12px_rgb(19_35_43/0.35)]"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              // Closes the list only, not a dialog around the form
              event.preventDefault();
              event.stopPropagation();
              close();
            }
          }}
        >
          <div className="border-line flex items-center gap-2 border-b px-3">
            <Search className="text-muted size-4 shrink-0" aria-hidden />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  const first = top[0] ?? rest[0];
                  if (first) pick(first);
                }
              }}
              aria-label={searchLabel}
              placeholder={searchLabel}
              className="h-10 w-full bg-transparent text-sm focus:outline-none"
            />
          </div>
          <ul id={listId} role="listbox" aria-label={label} className="max-h-64 overflow-y-auto py-1">
            {top.map(option)}
            {top.length > 0 && rest.length > 0 && <li role="separator" className="bg-line my-1 h-px" />}
            {rest.map(option)}
            {top.length + rest.length === 0 && <li className="text-muted px-3 py-3 text-sm">{noMatch}</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
