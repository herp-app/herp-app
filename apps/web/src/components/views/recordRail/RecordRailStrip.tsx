import type { IForm } from "herp-types";
import type { SidebarRailSection } from "herp-ui";
import type { ReactElement } from "react";
import { useMemo } from "react";
import { SIDEBAR_RAIL_PAGE_SECTION, SidebarRailFrame } from "../../layout/LayoutSidebarRail";
import { useT } from "../../translation/Translation";
import { recordRailKey, recordRailSections } from "./recordRailForm";

/**
 * @file The record rail of a view while no record is chosen. The strip stays, as the rail of a form
 * or a display stays. It shows the icons of the sections a chosen record will have: the form as
 * "Edit", then the sections of the form layout's rail. It does not open, because there is no record
 * to show. A press on an icon remembers that section, so the next chosen record opens on it. This
 * holds for a record whose form has the same rail key as the strip's form. A record of a form with
 * another rail key opens on the section remembered under that key.
 * A section with an empty icon gets the default icon, as on the rail of a chosen record.
 */

export type RecordRailStripProps = {
    /** The form the chosen record will show in. It may change, e.g. with the source of a calendar. */
    form: IForm;
    /** The place of the rail beside the view. It is `null` while the place is not attached. */
    target: HTMLElement | null;
};

export default function RecordRailStrip({ form, target }: RecordRailStripProps): ReactElement | null {
    const t = useT();
    const sections = useMemo<SidebarRailSection[]>(() => [
        { id: SIDEBAR_RAIL_PAGE_SECTION, title: t("Edit"), icon: "edit" },
        ...recordRailSections(form).map((section) => ({ id: section.id, title: t(section.label), icon: section.icon || undefined })),
    ], [form, t]);
    return <SidebarRailFrame storageKey={recordRailKey(form)} target={target} sections={sections} stripOnly />;
}
