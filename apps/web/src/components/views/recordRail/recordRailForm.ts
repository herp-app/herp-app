import type { IForm, ILayoutSidebarRailSection, IValues } from "herp-types";
import { isEqualWith } from "lodash";
import { getHid } from "../../../utils/helper";

/**
 * @file What a view knows about the record rail from the form alone, before a record is chosen.
 * The rail belongs to the form of the records. Its first section is the form itself. The sections
 * of the form layout's own rail follow, as the layout renders them once a record is chosen.
 * A save of the rail sends only the fields the person changed (changedValues). The form keeps the
 * values it started with, so a field that changed outside the form (a planner drop) is not sent back.
 * The form checks its values before a save, and that check turns a date field into a Date. A Date
 * is the same as the date text of the api when both are the same moment.
 */

/** The key the rail's width, collapsed state and open section are remembered under: the hid of the
 *  form's layout (as on a page), or of the form itself when it has no layout. */
export function recordRailKey(form: IForm): string {
    return getHid(form.layouts?.[0]?.layout?._hid) || getHid(form._hid);
}

/** The sections of the form layout's own rail. There are none while that rail is switched off or missing. */
export function recordRailSections(form: IForm): ILayoutSidebarRailSection[] {
    const rail = form.layouts?.[0]?.layout?.sidebarRail;
    if (rail?.enabled !== true) return [];
    return (rail.sections ?? []).filter((section) => !!section?.id);
}

const isEmpty = (value: unknown): boolean => value === null || value === undefined;

const timeOf = (value: unknown): number => {
    if (value instanceof Date) return value.getTime();
    return typeof value === "string" ? Date.parse(value) : Number.NaN;
};

/** A Date and the date text of the api are the same value at the same moment. Other values compare as usual. */
function sameMoment(value: unknown, other: unknown): boolean | undefined {
    if (!(value instanceof Date) && !(other instanceof Date)) return undefined;
    // NaN, a value that is no moment, is never equal
    return timeOf(value) === timeOf(other);
}

/**
 * The fields of `values` that differ from `start`, the values the form started with. Lists and
 * objects count by their content and go as a whole, a Date counts by its moment. null empties a
 * field and goes only when the field had a value. A field the form leaves undefined and the _hid never go.
 */
export function changedValues(values: IValues, start: IValues | undefined): Partial<IValues> {
    const changed: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(values)) {
        if (key === "_hid" || value === undefined) continue;
        const before = start?.[key];
        if (isEmpty(value) && isEmpty(before)) continue;
        if (isEqualWith(value, before, sameMoment)) continue;
        changed[key] = value;
    }
    return changed as Partial<IValues>;
}
