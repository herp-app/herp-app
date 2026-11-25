import type { IForm, ILayoutSidebarRailSection } from "herp-types";
import { getHid } from "../../../utils/helper";

/**
 * @file What the kanban view knows about its sidebar rail from the configuration alone, before a
 * card is chosen: the rail belongs to the card's form (`editForm`). Its first section is the form
 * itself, the sections of the form layout's own rail follow, as the layout renders them once a card
 * is chosen.
 */

/** The key the rail's width, collapsed state and open section are remembered under: the hid of the
 *  form's layout (as on a page), or of the form itself when it has no layout. */
export function kanbanRailKey(form: IForm): string {
    return getHid(form.layouts?.[0]?.layout?._hid) || getHid(form._hid);
}

/** The sections of the form layout's own rail; none while that rail is switched off or missing. */
export function kanbanRailSections(form: IForm): ILayoutSidebarRailSection[] {
    const rail = form.layouts?.[0]?.layout?.sidebarRail;
    if (rail?.enabled !== true) return [];
    return (rail.sections ?? []).filter((section) => !!section?.id);
}
