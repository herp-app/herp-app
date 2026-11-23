import type { IForm } from "herp-types";
import type { SidebarRailSection } from "herp-ui";
import type { ReactElement } from "react";
import { useMemo } from "react";
import { SIDEBAR_RAIL_PAGE_SECTION, SidebarRailFrame } from "../../layout/LayoutSidebarRail";
import { useT } from "../../translation/Translation";
import { kanbanRailKey, kanbanRailSections } from "./kanbanRail";

/**
 * @file The kanban view's sidebar rail while no card is chosen: the strip stays, as the rail of a
 * form or a display stays, with the icons of the sections a chosen card will have (the card's form
 * as "Edit", then the sections of the form layout's rail). It does not open, there is no record to
 * show. A press on an icon remembers that section, so the next chosen card opens on it.
 */

type Props = {
    /** The form of the view's cards (`kanban.editForm`). */
    form: IForm;
    /** The place of the rail right of the board; `null` while it is not attached. */
    target: HTMLElement | null;
};

export default function ViewKanbanRailStrip({ form, target }: Props): ReactElement | null {
    const t = useT();
    const sections = useMemo<SidebarRailSection[]>(() => [
        { id: SIDEBAR_RAIL_PAGE_SECTION, title: t("Edit"), icon: "edit" },
        ...kanbanRailSections(form).map((section) => ({ id: section.id, title: t(section.label), icon: section.icon || undefined })),
    ], [form, t]);
    return <SidebarRailFrame storageKey={kanbanRailKey(form)} target={target} sections={sections} stripOnly />;
}
