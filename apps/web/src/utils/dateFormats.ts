import { useMemo } from "react";
import { useT } from "../components/translation/Translation";

/**
 * Locale-dependent date formats, taken from the translation strings the same
 * way `decimalSeparator` is: a translation sets `dateInputFormat`
 * (date-fns tokens, e.g. `dd.MM.yyyy`, `MM/dd/yyyy`, `yyyy-MM-dd`) and
 * `dateTimeFormat` (e.g. `dd.MM.yyyy HH:mm`); an untranslated key falls back
 * to the German defaults below. The picker mask is DERIVED from the input
 * format so the two can never disagree.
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
