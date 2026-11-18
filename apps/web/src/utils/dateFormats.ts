import { useAtomValue } from "jotai";
import { useMemo } from "react";
import { useT } from "../components/translation/Translation";
import { userAtom } from "../components/user/UserContext";

/**
 * @file Locale-dependent date formats, taken from the translation strings the same
 * way `decimalSeparator` is: a translation sets `dateInputFormat`
 * (date-fns tokens, e.g. `dd.MM.yyyy`, `MM/dd/yyyy`, `yyyy-MM-dd`) and
 * `dateTimeFormat` (e.g. `dd.MM.yyyy HH:mm`); an untranslated key falls back
 * to the German defaults below. The picker mask is DERIVED from the input
 * format so the two can never disagree. The herp-ui DatePicker gets a locale
 * whose day, month and year order is the one of the input format
 * (`dateOrderOfFormat`, `datePickerLocale`), so its segments follow the translation.
 */
export const DATE_INPUT_FORMAT_KEY = "dateInputFormat";
export const DATE_TIME_FORMAT_KEY = "dateTimeFormat";
export const DEFAULT_DATE_INPUT_FORMAT = "dd.MM.yyyy";
export const DEFAULT_DATE_TIME_FORMAT = "dd.MM.yyyy HH:mm";

type Translate = (textId: string) => string;

/** The translated value, or the fallback when the key is untranslated (returned as itself) or empty. */
function translatedFormat(translate: Translate, key: string, fallback: string): string {
    const value = translate(key);
    return value && value !== key ? value : fallback;
}

/** `dd.MM.yyyy` → `__.__.____`: every format token becomes a mask slot, separators stay. */
export function maskForFormat(format: string): string {
    return format.replace(/[a-zA-Z]/g, "_");
}

/**
 * The picker parses on every keystroke: a half-typed year is an Invalid Date,
 * a short year ("01.01.2") is a valid one. Typed text counts as complete only
 * once it fills the whole mask; a calendar pick (no keyboard value) always does.
 */
export function isCompleteInput(keyboardInputValue: string | undefined, mask: string): boolean {
    return keyboardInputValue === undefined || keyboardInputValue.length >= mask.length;
}

/** Hover timestamps keep the seconds the translated date-time format leaves out. */
export function withSeconds(dateTimeFormat: string): string {
    return /HH:mm$/.test(dateTimeFormat) ? `${dateTimeFormat}:ss` : dateTimeFormat;
}

/** Input format and matching mask for the date pickers, per translation. */
export function useDateInputFormat(): { inputFormat: string; mask: string } {
    const t = useT();
    const inputFormat = translatedFormat(t, DATE_INPUT_FORMAT_KEY, DEFAULT_DATE_INPUT_FORMAT);
    return useMemo(() => ({ inputFormat, mask: maskForFormat(inputFormat) }), [inputFormat]);
}

/** Date-time display format, per translation. */
export function useDateTimeFormat(): string {
    const t = useT();
    return translatedFormat(t, DATE_TIME_FORMAT_KEY, DEFAULT_DATE_TIME_FORMAT);
}

/** Day, month and year order of a date-fns format or a locale, e.g. "dmy". */
type DateOrder = string;

/** `dd.MM.yyyy` → "dmy", `MM/dd/yyyy` → "mdy", `yyyy-MM-dd` → "ymd". */
export function dateOrderOfFormat(format: string): DateOrder {
    return format.replace(/[^dMy]/g, "").replace(/(.)\1+/g, "$1").toLowerCase();
}

/** The order in which a locale writes a numeric date; "" for an unknown locale. */
function dateOrderOfLocale(locale: string): DateOrder {
    try {
        return new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric" })
            .formatToParts(new Date(2026, 10, 4))
            .filter((part) => part.type === "day" || part.type === "month" || part.type === "year")
            .map((part) => part.type[0])
            .join("");
    } catch {
        return "";
    }
}

/** A region per order, tried with the user's language ("en" + "dmy" → "en-GB"). */
const ORDER_REGIONS: Record<DateOrder, string> = { dmy: "GB", mdy: "US", ymd: "CA" };
/** The last resort per order, whatever the language. */
const ORDER_LOCALES: Record<DateOrder, string> = { dmy: "de-DE", mdy: "en-US", ymd: "en-CA" };

/**
 * The locale for herp-ui's DatePicker, which orders its segments by locale: the user's language when
 * it writes dates in the translated input format's order, else the language in a region that does,
 * else a fixed locale of that order (so the translation keeps deciding the order, as with the MUI
 * picker's `inputFormat`, and month names follow the language where possible).
 */
export function datePickerLocale(language: string, inputFormat: string): string {
    const wanted = dateOrderOfFormat(inputFormat);
    const candidates = [language, `${language}-${ORDER_REGIONS[wanted] ?? "DE"}`];
    return candidates.find((candidate) => dateOrderOfLocale(candidate) === wanted) ?? ORDER_LOCALES[wanted] ?? "de-DE";
}

/** The DatePicker locale for the signed-in user and the translated input format. */
export function useDatePickerLocale(): string {
    const { inputFormat } = useDateInputFormat();
    const language = useAtomValue(userAtom).language || "en";
    return useMemo(() => datePickerLocale(language, inputFormat), [language, inputFormat]);
}
