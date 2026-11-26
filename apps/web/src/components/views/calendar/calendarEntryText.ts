import type { IValues } from "herp-types";
import type { ICalendarOccurrence, ICalendarSetup } from "./calendarTypes";
import { addDays, formatInZone } from "herp-times";
import { resolveTemplate } from "../../../utils/referenceTemplate";
import { cssColorOf } from "../../../utils/colorValue";
import { dayLabelOf } from "../time/dayFormat";

/**
 * @file What an entry of the calendar shows, as pure functions. The title is the title template of
 * the view with pills, resolved against the record like the text displays of references
 * (`{{context(referencedContent:/title)}}`), or the label of the record. The colour is the fixed
 * colour of the view or the colour of the enumeration item of the record (cssColorOf, so a colour
 * looks the same as in a chip). The time text of the tooltip is in the display zone, plus the local
 * time of the entry's own zone when it lies in another zone (decision 20). No React here.
 */

/** The items of an enumeration field: a label alone or an item with label and colour. */
export type ICalendarColorItems = Record<string, string | { label?: string; color?: string }>;

/** The text of an entry: the resolved title template, else the label of the record. */
export function entryTitleOf(template: string | undefined, record: IValues): string {
    const resolved = template ? resolveTemplate(template, record).trim() : "";
    if (resolved) return resolved;
    return typeof record._label === "string" ? record._label : "";
}

/** The CSS colour of an entry, undefined for the neutral look. */
export function entryColorOf(setup: Pick<ICalendarSetup, "colorKey" | "colorToken">, items: ICalendarColorItems | undefined, record: IValues): string | undefined {
    if (setup.colorToken) return cssColorOf(setup.colorToken);
    if (!setup.colorKey || !items) return undefined;
    const value = record[setup.colorKey];
    if (typeof value !== "string" || !Object.hasOwn(items, value)) return undefined;
    const item = items[value];
    return typeof item === "object" && item ? cssColorOf(item.color) : undefined;
}

const timeOf = (local: string): string => local.slice(11, 16);
const dayOf = (local: string): string => local.slice(0, 10);

/** "09:00–10:30", with the end day when the entry ends on another day ("22:00–26.11. 01:00"). */
function timedText(startLocal: string, endLocal: string, locale: string): string {
    if (dayOf(startLocal) === dayOf(endLocal)) return `${timeOf(startLocal)}–${timeOf(endLocal)}`;
    return `${timeOf(startLocal)}–${dayLabelOf(dayOf(endLocal), locale).date} ${timeOf(endLocal)}`;
}

/** The time text of an entry in the display zone, with its own zone when that is another one. */
export function entryTimeTextOf(occurrence: ICalendarOccurrence, displayZone: string, locale: string): string {
    if (occurrence.allDay) {
        const first = dayLabelOf(occurrence.startLocal, locale).date;
        const lastDay = addDays(occurrence.endLocal, -1);
        return lastDay <= occurrence.startLocal ? first : `${first}–${dayLabelOf(lastDay, locale).date}`;
    }
    const shown = timedText(occurrence.startLocal, occurrence.endLocal, locale);
    const zone = occurrence.timeZone;
    if (!zone || zone === displayZone) return shown;
    const own = `${formatInZone(occurrence.start, zone, locale, "HH:mm")}–${formatInZone(occurrence.end, zone, locale, "HH:mm")}`;
    return `${shown} · ${zone} ${own}`;
}
