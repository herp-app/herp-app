import type { IForm, ILayoutSidebarRailSection } from "herp-types";
import { getHid } from "../../../utils/helper";

/**
 * @file What a view knows about the record rail from the form alone, before a record is chosen.
 * The rail belongs to the form of the records. Its first section is the form itself. The sections
 * of the form layout's own rail follow, as the layout renders them once a record is chosen.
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
